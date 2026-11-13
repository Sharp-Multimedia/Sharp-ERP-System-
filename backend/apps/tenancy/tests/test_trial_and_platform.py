"""Trial countdown in the session payload, and the super-admin dashboard summary."""

from datetime import timedelta

import pytest
from django.contrib.auth import get_user_model
from django.utils import timezone

from apps.tenancy.models import Subscription
from apps.tenancy.services import TRIAL_DAYS, trial_days_left

pytestmark = pytest.mark.django_db


@pytest.fixture
def platform_admin(db):
    return get_user_model().objects.create_superuser(email="root@xspert.test", password="Kirana#2026secure")


def _sub(ns):
    return Subscription.objects.get(organization=ns.org)


def test_trial_days_left_rounds_up_and_stops_at_zero(make_org):
    ns = make_org()
    sub = _sub(ns)
    now = timezone.now()
    sub.trial_ends_at = now + timedelta(hours=2)
    assert trial_days_left(sub, now) == 1  # part of a day still counts as a day
    sub.trial_ends_at = now + timedelta(days=3)
    assert trial_days_left(sub, now) == 3
    sub.trial_ends_at = now - timedelta(days=1)
    assert trial_days_left(sub, now) == 0
    sub.status = Subscription.Status.ACTIVE
    assert trial_days_left(sub, now) is None  # paying customers have no countdown


def test_me_includes_trial_countdown(make_org, client_for):
    ns = make_org()
    body = client_for(ns.owner).get("/api/v1/auth/me/").json()
    sub = body["memberships"][0]["organization"]["subscription"]
    assert sub["status"] == "trialing"
    assert sub["trial_days"] == TRIAL_DAYS
    assert sub["trial_days_left"] == TRIAL_DAYS
    assert sub["trial_expired"] is False


def test_me_flags_expired_trial(make_org, client_for):
    ns = make_org()
    Subscription.objects.filter(organization=ns.org).update(trial_ends_at=timezone.now() - timedelta(days=2))
    sub = client_for(ns.owner).get("/api/v1/auth/me/").json()["memberships"][0]["organization"]["subscription"]
    assert sub["trial_days_left"] == 0 and sub["trial_expired"] is True


def test_platform_summary_reports_trials_and_signups(make_org, platform_admin, client_for):
    soon = make_org(name="Ending Soon Mart")
    make_org(name="Fresh Mart")
    Subscription.objects.filter(organization=soon.org).update(trial_ends_at=timezone.now() + timedelta(days=3))

    data = client_for(platform_admin).get("/api/v1/platform/summary/").json()
    assert data["businesses"] == 2 and data["trialing"] == 2 and data["paying"] == 0
    assert data["signups_this_month"] == 2
    assert len(data["signups"]) == 30 and data["signups"][-1]["count"] == 2
    assert len(data["sales_trend"]) == 14
    # Only the trial ending within 7 days is on the follow-up list.
    assert [t["name"] for t in data["trials_ending"]] == ["Ending Soon Mart"]
    assert data["trials_ending"][0]["days_left"] == 3
    assert {p["plan"] for p in data["plans"]} == {"Growth"}


def test_platform_rows_include_trial_days(make_org, platform_admin, client_for):
    make_org(name="Row Mart")
    row = client_for(platform_admin).get("/api/v1/platform/organizations/").json()["results"][0]
    assert row["trial_days_left"] == TRIAL_DAYS


def test_platform_summary_is_admin_only(make_org, client_for):
    ns = make_org()
    assert client_for(ns.owner, ns.org).get("/api/v1/platform/summary/").status_code == 403
