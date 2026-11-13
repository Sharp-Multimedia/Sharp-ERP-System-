"""Cross-tenant access prevention. Every tenant endpoint must refuse other tenants' data."""

import uuid

import pytest

from apps.audit.models import AuditLog
from apps.tenancy import services
from apps.tenancy.models import Device

pytestmark = pytest.mark.django_db


@pytest.fixture
def two_orgs(make_org):
    return make_org("Alpha Mart"), make_org("Beta Grocers")


def test_requires_org_header(two_orgs, client_for):
    a, _ = two_orgs
    r = client_for(a.owner).get("/api/v1/stores/")
    assert r.status_code == 400
    assert "X-Organization" in r.data["error"]["details"]


def test_cannot_use_another_orgs_header(two_orgs, client_for):
    a, b = two_orgs
    c = client_for(a.owner, org=b.org)
    for url in [
        "/api/v1/organization/",
        "/api/v1/stores/",
        "/api/v1/members/",
        "/api/v1/roles/",
        "/api/v1/devices/",
        "/api/v1/audit-logs/",
        "/api/v1/counters/",
    ]:
        r = c.get(url)
        assert r.status_code == 403, url
        assert r.data["error"]["message"] == "You do not have access to this organization."


def test_unknown_org_looks_identical_to_forbidden_org(two_orgs, client_for):
    a, b = two_orgs
    forbidden = client_for(a.owner, org=b.org).get("/api/v1/stores/")
    c = client_for(a.owner)
    c.credentials(HTTP_X_ORGANIZATION=str(uuid.uuid4()))
    unknown = c.get("/api/v1/stores/")
    assert forbidden.status_code == unknown.status_code == 403
    assert forbidden.data == unknown.data


def test_lists_only_contain_own_tenant(two_orgs, client_for):
    a, b = two_orgs
    c = client_for(a.owner, org=a.org)
    store_ids = {s["id"] for s in c.get("/api/v1/stores/").data["results"]}
    assert store_ids == {str(a.store.pk)}
    member_emails = {m["email"] for m in c.get("/api/v1/members/").data["results"]}
    assert member_emails == {a.owner.email}
    role_ids = {r["id"] for r in c.get("/api/v1/roles/").data}
    assert role_ids.isdisjoint({str(r.pk) for r in b.org.roles.all()})
    audit_orgs = set(
        AuditLog.objects.filter(
            pk__in=[x["id"] for x in c.get("/api/v1/audit-logs/").data["results"]]
        ).values_list("organization_id", flat=True)
    )
    assert audit_orgs == {a.org.pk}


def test_cannot_retrieve_or_modify_other_tenant_objects_by_id(two_orgs, client_for):
    a, b = two_orgs
    c = client_for(a.owner, org=a.org)
    assert c.get(f"/api/v1/stores/{b.store.pk}/").status_code == 404
    assert c.patch(f"/api/v1/stores/{b.store.pk}/", {"name": "Hijacked"}, format="json").status_code == 404
    b.store.refresh_from_db()
    assert b.store.name != "Hijacked"
    b_member = b.membership
    assert c.get(f"/api/v1/members/{b_member.pk}/").status_code == 404
    assert c.patch(f"/api/v1/members/{b_member.pk}/", {"is_active": False}, format="json").status_code == 404
    b_role = b.role("cashier")
    assert c.patch(f"/api/v1/roles/{b_role.pk}/", {"name": "x"}, format="json").status_code == 404


def test_cannot_reference_other_tenant_ids_in_payloads(two_orgs, client_for):
    a, b = two_orgs
    c = client_for(a.owner, org=a.org)
    # Another org's role in an invite.
    r = c.post(
        "/api/v1/members/",
        {"email": "x@example.com", "full_name": "X", "role": str(b.role("cashier").pk)},
        format="json",
    )
    assert r.status_code == 400 and "role" in r.data["error"]["details"]
    # Another org's store in store access.
    r = c.post(
        "/api/v1/members/",
        {
            "email": "x@example.com",
            "full_name": "X",
            "role": str(a.role("cashier").pk),
            "store_access": [{"store": str(b.store.pk)}],
        },
        format="json",
    )
    assert r.status_code == 400
    # Another org's store for a counter or device.
    r = c.post("/api/v1/counters/", {"store": str(b.store.pk), "code": "C9", "name": "x"}, format="json")
    assert r.status_code == 400
    r = c.post(
        "/api/v1/devices/register/",
        {"identifier": str(uuid.uuid4()), "name": "POS", "store": str(b.store.pk)},
        format="json",
    )
    assert r.status_code == 400
    assert not Device.objects.filter(store=b.store).exists()


def test_store_header_must_belong_to_org(two_orgs, client_for):
    a, b = two_orgs
    r = client_for(a.owner, org=a.org, store=b.store).get("/api/v1/stores/")
    assert r.status_code == 403
    assert r.data["error"]["message"] == "You do not have access to this store."


def test_deactivated_membership_loses_access(make_org, add_member, client_for):
    a = make_org()
    m = add_member(a, "store_manager", all_stores=True)
    c = client_for(m.user, org=a.org)
    assert c.get("/api/v1/stores/").status_code == 200
    services.update_member(a.ctx, m, {"is_active": False})
    assert c.get("/api/v1/stores/").status_code == 403


def test_deactivated_organization_loses_access(make_org, client_for):
    a = make_org()
    a.org.is_active = False
    a.org.save()
    assert client_for(a.owner, org=a.org).get("/api/v1/organization/").status_code == 403


def test_me_lists_only_own_memberships(two_orgs, client_for):
    a, b = two_orgs
    data = client_for(a.owner).get("/api/v1/auth/me/").data
    assert [m["organization"]["id"] for m in data["memberships"]] == [str(a.org.pk)]
