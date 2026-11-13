"""Role-based and store-level authorization."""

import uuid

import pytest

from apps.tenancy import services
from apps.tenancy.access import HasTenantPermission
from apps.tenancy.models import Device
from apps.tenancy.permissions_registry import ALL_PERMISSIONS

pytestmark = pytest.mark.django_db


def test_cashier_cannot_manage_stores_members_or_audit(make_org, add_member, client_for):
    a = make_org()
    cashier = add_member(a, "cashier", stores=[a.store])
    c = client_for(cashier.user, org=a.org)
    assert c.get("/api/v1/stores/").status_code == 200
    assert c.post("/api/v1/stores/", {"name": "New", "code": "NEW"}, format="json").status_code == 403
    assert c.get("/api/v1/members/").status_code == 403
    assert c.get("/api/v1/audit-logs/").status_code == 403
    assert c.patch("/api/v1/organization/", {"name": "x"}, format="json").status_code == 403
    assert c.get("/api/v1/devices/").status_code == 403


def test_cashier_sees_only_assigned_stores(make_org, add_member, client_for):
    a = make_org()
    second = services.create_store(a.ctx, {"name": "Branch", "code": "BR2"})
    cashier = add_member(a, "cashier", stores=[a.store])
    c = client_for(cashier.user, org=a.org)
    ids = {s["id"] for s in c.get("/api/v1/stores/").data["results"]}
    assert ids == {str(a.store.pk)}
    assert c.get(f"/api/v1/stores/{second.pk}/").status_code == 404
    assert client_for(cashier.user, org=a.org, store=second).get("/api/v1/stores/").status_code == 403


def test_store_level_role_override(make_org, add_member, client_for):
    """A member can be a cashier org-wide but a store manager in one branch."""
    a = make_org()
    branch = services.create_store(a.ctx, {"name": "Branch", "code": "BR2"})
    m = services.invite_member(
        a.ctx,
        email="mixed@example.com",
        full_name="Mixed",
        role=a.role("cashier"),
        store_access=[{"store": a.store, "role": None}, {"store": branch, "role": a.role("store_manager")}],
    )
    from apps.tenancy.access import TenantContext

    ctx = TenantContext(membership=m, permissions=m.role.effective_permissions())
    assert "counter.manage" not in ctx.permissions_for_store(a.store)
    assert "counter.manage" in ctx.permissions_for_store(branch)
    c = client_for(m.user, org=a.org)
    r = c.post(
        "/api/v1/counters/",
        {"store": str(branch.pk), "code": "C2", "name": "Two"},
        format="json",
        HTTP_X_STORE=str(branch.pk),
    )
    assert r.status_code == 201, r.data
    r = c.post(
        "/api/v1/counters/",
        {"store": str(a.store.pk), "code": "C2", "name": "Two"},
        format="json",
        HTTP_X_STORE=str(a.store.pk),
    )
    assert r.status_code == 403
    # Header names the branch they manage, payload targets the store where they are a cashier.
    r = c.post(
        "/api/v1/counters/",
        {"store": str(a.store.pk), "code": "C3", "name": "Three"},
        format="json",
        HTTP_X_STORE=str(branch.pk),
    )
    assert r.status_code == 403


def test_owner_role_always_has_every_permission(make_org):
    a = make_org()
    owner_role = a.role("owner")
    owner_role.permissions = []
    owner_role.save()
    assert owner_role.effective_permissions() == ALL_PERMISSIONS


def test_owner_role_permissions_are_locked(make_org, client_for):
    a = make_org()
    c = client_for(a.owner, org=a.org)
    r = c.patch(f"/api/v1/roles/{a.role('owner').pk}/", {"permissions": []}, format="json")
    assert r.status_code == 400 and r.data["error"]["code"] == "owner_role_locked"


def test_custom_role_crud_and_unknown_permission(make_org, client_for):
    a = make_org()
    c = client_for(a.owner, org=a.org)
    r = c.post(
        "/api/v1/roles/",
        {"code": "night-shift", "name": "Night shift", "permissions": ["pos.sell", "made.up"]},
        format="json",
    )
    assert r.status_code == 400 and r.data["error"]["code"] == "unknown_permission"
    r = c.post(
        "/api/v1/roles/",
        {"code": "night-shift", "name": "Night shift", "permissions": ["pos.sell", "store.view"]},
        format="json",
    )
    assert r.status_code == 201
    role_id = r.data["id"]
    r = c.patch(f"/api/v1/roles/{role_id}/", {"permissions": ["pos.sell"]}, format="json")
    assert r.data["permissions"] == ["pos.sell"]
    assert c.delete(f"/api/v1/roles/{role_id}/").status_code == 204
    r = c.delete(f"/api/v1/roles/{a.role('cashier').pk}/")
    assert r.status_code == 400 and r.data["error"]["code"] == "system_role"


def test_role_in_use_cannot_be_deleted(make_org, client_for):
    a = make_org()
    role = services.create_role(a.ctx, code="temp", name="Temp", permissions=["store.view"])
    services.invite_member(a.ctx, email="t@example.com", full_name="T", role=role)
    r = client_for(a.owner, org=a.org).delete(f"/api/v1/roles/{role.pk}/")
    assert r.status_code == 400 and r.data["error"]["code"] == "role_in_use"


def test_only_owner_can_grant_owner_role(make_org, add_member, client_for):
    a = make_org()
    manager_role = services.create_role(
        a.ctx, code="hr", name="HR", permissions=["member.view", "member.manage"]
    )
    hr = services.invite_member(a.ctx, email="hr@example.com", full_name="HR", role=manager_role)
    c = client_for(hr.user, org=a.org)
    r = c.post(
        "/api/v1/members/",
        {"email": "new@example.com", "full_name": "N", "role": str(a.role("owner").pk)},
        format="json",
    )
    assert r.status_code == 403 and r.data["error"]["code"] == "owner_only"
    # Nor demote/deactivate an existing owner.
    r = c.patch(f"/api/v1/members/{a.membership.pk}/", {"is_active": False}, format="json")
    assert r.status_code == 403


def test_last_owner_cannot_be_removed(make_org, client_for):
    a = make_org()
    c = client_for(a.owner, org=a.org)
    r = c.patch(f"/api/v1/members/{a.membership.pk}/", {"role": str(a.role("cashier").pk)}, format="json")
    assert r.status_code == 400 and r.data["error"]["code"] == "last_owner"


def test_invite_sends_setup_email_and_rejects_duplicates(
    make_org, client_for, mailoutbox, django_capture_on_commit_callbacks
):
    a = make_org()
    c = client_for(a.owner, org=a.org)
    payload = {
        "email": "Ravi@Example.com",
        "full_name": "Ravi",
        "role": str(a.role("cashier").pk),
        "store_access": [{"store": str(a.store.pk)}],
    }
    with django_capture_on_commit_callbacks(execute=True):
        r = c.post("/api/v1/members/", payload, format="json")
    assert r.status_code == 201, r.data
    assert r.data["email"] == "ravi@example.com"
    assert len(mailoutbox) == 1 and "reset-password" in mailoutbox[0].body
    r = c.post("/api/v1/members/", payload, format="json")
    assert r.status_code == 400 and r.data["error"]["code"] == "already_member"


def test_cashier_can_register_own_pos_device_but_not_revoke(make_org, add_member, client_for):
    a = make_org()
    cashier = add_member(a, "cashier", stores=[a.store])
    c = client_for(cashier.user, org=a.org)
    ident = str(uuid.uuid4())
    r = c.post(
        "/api/v1/devices/register/",
        {"identifier": ident, "name": "Counter 1 POS", "store": str(a.store.pk)},
        format="json",
    )
    assert r.status_code == 201, r.data
    # Registering again is idempotent.
    r2 = c.post(
        "/api/v1/devices/register/",
        {"identifier": ident, "name": "Counter 1 POS", "store": str(a.store.pk)},
        format="json",
    )
    assert r2.status_code == 200 and r2.data["id"] == r.data["id"]
    assert c.post(f"/api/v1/devices/{r.data['id']}/revoke/").status_code == 403


def test_revoked_device_cannot_heartbeat_or_reregister(make_org, client_for):
    a = make_org()
    c = client_for(a.owner, org=a.org)
    ident = str(uuid.uuid4())
    dev = c.post(
        "/api/v1/devices/register/",
        {"identifier": ident, "name": "POS", "store": str(a.store.pk)},
        format="json",
    ).data
    assert c.post(f"/api/v1/devices/heartbeat/{ident}/").status_code == 200
    r = c.post(f"/api/v1/devices/{dev['id']}/revoke/")
    assert r.status_code == 200 and r.data["status"] == "revoked"
    assert c.post(f"/api/v1/devices/heartbeat/{ident}/").status_code == 403
    r = c.post(
        "/api/v1/devices/register/",
        {"identifier": ident, "name": "POS", "store": str(a.store.pk)},
        format="json",
    )
    assert r.status_code == 403 and r.data["error"]["code"] == "device_revoked"
    assert Device.objects.get(identifier=ident).revoked_by == a.owner


def test_undeclared_action_is_denied():
    """The permission class fails closed for views that forget to declare a permission."""

    class View:
        action = "list"
        required_permissions = {}

    from apps.tenancy.access import _UNDECLARED, _required_for

    class Req:
        method = "GET"

    assert _required_for(View(), Req()) is _UNDECLARED
    assert HasTenantPermission  # imported for the public contract
