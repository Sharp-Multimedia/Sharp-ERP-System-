import pytest

from apps.audit import services as audit
from apps.audit.models import AuditLog

pytestmark = pytest.mark.django_db


def test_audit_log_is_append_only(make_org):
    a = make_org()
    entry = AuditLog.objects.filter(organization=a.org).first()
    entry.summary = "tampered"
    with pytest.raises(PermissionError):
        entry.save()
    with pytest.raises(PermissionError):
        entry.delete()
    with pytest.raises(PermissionError):
        AuditLog.objects.filter(organization=a.org).delete()
    with pytest.raises(PermissionError):
        AuditLog.objects.filter(organization=a.org).update(summary="x")


def test_audit_redacts_secrets(make_org):
    a = make_org()
    e = audit.record(
        "test.event",
        organization=a.org,
        changes={"password": "hunter2", "nested": {"api_token": "t"}, "ok": 1},
    )
    assert e.changes == {"password": "[redacted]", "nested": {"api_token": "[redacted]"}, "ok": 1}


def test_service_actions_are_audited_with_actor(make_org, client_for):
    a = make_org()
    c = client_for(a.owner, org=a.org)
    c.patch(f"/api/v1/stores/{a.store.pk}/", {"name": "Renamed"}, format="json")
    entry = AuditLog.objects.get(action="store.updated")
    assert entry.actor == a.owner
    assert entry.organization == a.org and entry.store == a.store
    assert entry.changes["name"][1] == "Renamed"


def test_audit_api_filters_and_has_no_write_endpoint(make_org, client_for):
    a = make_org()
    c = client_for(a.owner, org=a.org)
    r = c.get("/api/v1/audit-logs/", {"action": "store."})
    assert r.status_code == 200
    assert all(x["action"].startswith("store.") for x in r.data["results"])
    entry_id = r.data["results"][0]["id"]
    before = AuditLog.objects.count()
    # Undeclared write actions are refused (fail-closed 403, or 405 for unrouted methods).
    assert c.post("/api/v1/audit-logs/", {}).status_code in (403, 405)
    assert c.delete(f"/api/v1/audit-logs/{entry_id}/").status_code in (403, 405)
    assert AuditLog.objects.count() == before
