import pytest


@pytest.mark.django_db
def test_health_and_request_id(api):
    r = api.get("/api/v1/health/", HTTP_X_REQUEST_ID="abcdef12-3456")
    assert r.status_code == 200 and r.data["status"] == "ok"
    assert r["X-Request-ID"] == "abcdef12-3456"
    r = api.get("/api/v1/health/", HTTP_X_REQUEST_ID="bad id with spaces")
    assert r["X-Request-ID"] != "bad id with spaces"


@pytest.mark.django_db
def test_error_envelope_for_unauthenticated(api):
    r = api.get("/api/v1/stores/")
    assert r.status_code == 403
    assert set(r.data["error"]) >= {"code", "message"}


@pytest.mark.django_db
def test_openapi_schema_served(client_for, django_user_model):
    user = django_user_model.objects.create_user(email="s@example.com", password="x", full_name="S")
    r = client_for(user).get("/api/v1/schema/")
    assert r.status_code == 200
