import re

import pytest
from django.contrib.sessions.models import Session
from django.core import mail
from rest_framework.test import APIClient

from apps.accounts.models import User, UserSession
from apps.audit.models import AuditLog
from apps.tenancy.models import Membership, Role, Subscription
from conftest import PASSWORD

pytestmark = pytest.mark.django_db


def csrf_client():
    """A client that enforces CSRF exactly like a browser would."""
    c = APIClient(enforce_csrf_checks=True)
    c.get("/api/v1/auth/csrf/")
    c.credentials(HTTP_X_CSRFTOKEN=c.cookies["csrftoken"].value)
    return c


def register(c, **overrides):
    payload = {
        "full_name": "Asha Patil",
        "email": "asha@example.com",
        "password": PASSWORD,
        "organization_name": "Patil Supermart",
        "preferred_language": "mr",
        **overrides,
    }
    return c.post("/api/v1/auth/register/", payload, format="json")


def test_register_creates_org_owner_roles_and_trial():
    c = csrf_client()
    r = register(c)
    assert r.status_code == 201, r.data
    user = User.objects.get(email="asha@example.com")
    m = Membership.objects.get(user=user)
    assert m.role.is_owner and m.all_stores
    assert Role.objects.filter(organization=m.organization, is_system=True).count() == 7
    assert m.organization.subscription.status == Subscription.Status.TRIALING
    assert r.data["memberships"][0]["organization"]["name"] == "Patil Supermart"
    assert "store.manage" in r.data["memberships"][0]["permissions"]
    # The new owner is signed in.
    assert c.get("/api/v1/auth/me/").status_code == 200
    assert AuditLog.objects.filter(action="organization.registered").exists()


def test_register_rejects_duplicate_email_and_weak_password():
    c = csrf_client()
    assert register(c).status_code == 201
    r = register(csrf_client())
    assert r.status_code == 400 and r.data["error"]["code"] == "email_taken"
    r = register(csrf_client(), email="other@example.com", password="12345678")
    assert r.status_code == 400 and r.data["error"]["code"] == "validation_error"


def test_login_requires_csrf_token():
    User.objects.create_user(email="a@example.com", password=PASSWORD, full_name="A")
    c = APIClient(enforce_csrf_checks=True)
    r = c.post("/api/v1/auth/login/", {"email": "a@example.com", "password": PASSWORD}, format="json")
    assert r.status_code == 403


def test_login_logout_and_session_tracking():
    User.objects.create_user(email="a@example.com", password=PASSWORD, full_name="A")
    c = csrf_client()
    r = c.post("/api/v1/auth/login/", {"email": "A@Example.com", "password": PASSWORD}, format="json")
    assert r.status_code == 200
    assert UserSession.objects.count() == 1
    sessions = c.get("/api/v1/auth/sessions/").data
    assert len(sessions) == 1 and sessions[0]["is_current"]
    c.credentials(HTTP_X_CSRFTOKEN=c.cookies["csrftoken"].value)
    assert c.post("/api/v1/auth/logout/").status_code == 204
    assert UserSession.objects.count() == 0
    assert c.get("/api/v1/auth/me/").status_code == 403


def test_login_wrong_password_and_inactive_user():
    User.objects.create_user(email="a@example.com", password=PASSWORD, full_name="A")
    User.objects.create_user(email="off@example.com", password=PASSWORD, full_name="B", is_active=False)
    c = csrf_client()
    r = c.post("/api/v1/auth/login/", {"email": "a@example.com", "password": "nope"}, format="json")
    assert r.status_code == 401 and r.data["error"]["code"] == "invalid_credentials"
    r = c.post("/api/v1/auth/login/", {"email": "off@example.com", "password": PASSWORD}, format="json")
    assert r.status_code == 401


def test_password_reset_flow_is_single_use_and_revokes_sessions():
    user = User.objects.create_user(email="a@example.com", password=PASSWORD, full_name="A")
    other = csrf_client()
    other.post("/api/v1/auth/login/", {"email": "a@example.com", "password": PASSWORD}, format="json")
    assert Session.objects.count() == 1

    c = csrf_client()
    assert (
        c.post("/api/v1/auth/password/reset/", {"email": "a@example.com"}, format="json").status_code == 202
    )
    assert len(mail.outbox) == 1
    uid, token = re.search(r"uid=([^&\s]+)&token=([^\s]+)", mail.outbox[0].body).groups()

    new = "Brand-New#Pass99"
    r = c.post(
        "/api/v1/auth/password/reset/confirm/",
        {"uid": uid, "token": token, "new_password": new},
        format="json",
    )
    assert r.status_code == 204
    user.refresh_from_db()
    assert user.check_password(new)
    assert Session.objects.count() == 0  # all existing sessions revoked
    r = c.post(
        "/api/v1/auth/password/reset/confirm/",
        {"uid": uid, "token": token, "new_password": "Another#Pass77"},
        format="json",
    )
    assert r.status_code == 400 and r.data["error"]["code"] == "invalid_token"


def test_password_reset_does_not_reveal_unknown_email():
    c = csrf_client()
    r = c.post("/api/v1/auth/password/reset/", {"email": "nobody@example.com"}, format="json")
    assert r.status_code == 202
    assert len(mail.outbox) == 0


def test_password_change_signs_out_other_sessions():
    User.objects.create_user(email="a@example.com", password=PASSWORD, full_name="A")
    first, second = csrf_client(), csrf_client()
    for c in (first, second):
        c.post("/api/v1/auth/login/", {"email": "a@example.com", "password": PASSWORD}, format="json")
        c.credentials(HTTP_X_CSRFTOKEN=c.cookies["csrftoken"].value)
    r = first.post(
        "/api/v1/auth/password/change/",
        {"current_password": PASSWORD, "new_password": "Changed#Pass55"},
        format="json",
    )
    assert r.status_code == 204
    assert first.get("/api/v1/auth/me/").status_code == 200
    assert second.get("/api/v1/auth/me/").status_code == 403


def test_user_can_only_revoke_own_sessions():
    User.objects.create_user(email="a@example.com", password=PASSWORD, full_name="A")
    User.objects.create_user(email="b@example.com", password=PASSWORD, full_name="B")
    a, b = csrf_client(), csrf_client()
    a.post("/api/v1/auth/login/", {"email": "a@example.com", "password": PASSWORD}, format="json")
    b.post("/api/v1/auth/login/", {"email": "b@example.com", "password": PASSWORD}, format="json")
    b_session = UserSession.objects.get(user__email="b@example.com")
    a.credentials(HTTP_X_CSRFTOKEN=a.cookies["csrftoken"].value)
    assert a.delete(f"/api/v1/auth/sessions/{b_session.pk}/").status_code == 404
    assert UserSession.objects.filter(pk=b_session.pk).exists()


def test_profile_update_cannot_change_email():
    user = User.objects.create_user(email="a@example.com", password=PASSWORD, full_name="A")
    c = APIClient()
    c.force_authenticate(user)
    r = c.patch(
        "/api/v1/auth/me/",
        {"full_name": "आशा पाटील", "email": "x@example.com", "preferred_language": "hi"},
        format="json",
    )
    assert r.status_code == 200
    user.refresh_from_db()
    assert user.full_name == "आशा पाटील"  # Devanagari round-trips
    assert user.email == "a@example.com"
    assert user.preferred_language == "hi"
