"""Website lead form, anonymous visit tracking, and the super-admin views over them."""

from datetime import timedelta

import pytest
from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.utils import timezone
from rest_framework.test import APIClient

from apps.marketing.models import KnownVisitor, Lead, SiteVisit
from apps.marketing.services import classify_source, device_from_user_agent
from apps.tenancy.models import Subscription

pytestmark = pytest.mark.django_db
VISITOR = "a1b2c3d4-e5f6-4711-8899-aabbccddeeff"


@pytest.fixture(autouse=True)
def _clear_throttle_cache():
    cache.clear()
    yield
    cache.clear()


@pytest.fixture
def admin_client():
    user = get_user_model().objects.create_superuser(email="root@sharp.test", password="Kirana#2026secure")
    c = APIClient()
    c.force_authenticate(user)
    return c


def test_classify_source():
    assert classify_source("", "https://www.google.com/search?q=billing") == "Google"
    assert classify_source("", "https://l.instagram.com/?u=x") == "Instagram"
    assert classify_source("", "") == "Direct"
    assert classify_source("", "https://erp.sharp.test/pricing", own_host="erp.sharp.test") == "Direct"
    assert classify_source("whatsapp", "https://www.google.com/") == "Whatsapp"  # campaign tag wins
    assert classify_source("", "https://some-blog.in/post") == "some-blog.in"


def test_device_from_user_agent():
    assert device_from_user_agent("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Mobile") == "mobile"
    assert device_from_user_agent("Mozilla/5.0 (Linux; Android 14; Pixel 8) Mobile Safari") == "mobile"
    assert device_from_user_agent("Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)") == "tablet"
    assert device_from_user_agent("Mozilla/5.0 (Windows NT 10.0; Win64; x64)") == "desktop"


def test_visit_is_recorded_anonymously():
    r = APIClient().post(
        "/api/v1/marketing/visit/",
        {"visitor_id": VISITOR, "path": "/", "referrer": "https://www.google.com/", "utm_campaign": "diwali"},
        format="json",
        HTTP_USER_AGENT="Mozilla/5.0 (iPhone) Mobile",
    )
    assert r.status_code == 204
    v = SiteVisit.objects.get()
    assert (v.source, v.device, v.utm_campaign) == ("Google", "mobile", "diwali")
    assert not any(f.name in ("ip", "ip_address", "user_agent") for f in SiteVisit._meta.fields)


def test_visit_rejects_bad_visitor_id():
    r = APIClient().post("/api/v1/marketing/visit/", {"visitor_id": "<script>"}, format="json")
    assert r.status_code == 400 and SiteVisit.objects.count() == 0


def test_lead_form_saves_lead_with_normalised_phone():
    r = APIClient().post(
        "/api/v1/marketing/leads/",
        {"name": "Ramesh Patil", "phone": "98765 43210", "business_name": "Patil Kirana", "city": "Pune", "store_type": "kirana", "form": "demo", "referrer": "https://l.facebook.com/"},
        format="json",
    )
    assert r.status_code == 201
    lead = Lead.objects.get()
    assert lead.phone == "+919876543210" and lead.source == "Facebook" and lead.status == "new"


def test_lead_form_validates_phone():
    r = APIClient().post("/api/v1/marketing/leads/", {"name": "Ramesh", "phone": "123"}, format="json")
    assert r.status_code == 400 and Lead.objects.count() == 0


def test_honeypot_drops_spam_silently():
    r = APIClient().post("/api/v1/marketing/leads/", {"name": "Bot", "phone": "9876543210", "website": "http://spam"}, format="json")
    assert r.status_code == 201 and Lead.objects.count() == 0


def test_lead_form_is_rate_limited(monkeypatch):
    from rest_framework.throttling import ScopedRateThrottle

    # Test settings relax every limit; put the production limit back for this one test.
    monkeypatch.setitem(ScopedRateThrottle.THROTTLE_RATES, "lead", "5/min")
    c = APIClient()
    codes = [c.post("/api/v1/marketing/leads/", {"name": f"Person {i}", "phone": "9876543210"}, format="json").status_code for i in range(7)]
    assert codes[:5] == [201] * 5 and codes[-1] == 429


def test_admin_lists_and_updates_leads(admin_client):
    lead = Lead.objects.create(name="Asha", phone="+919876543210")
    rows = admin_client.get("/api/v1/platform/leads/?status=new").json()["results"]
    assert [r["name"] for r in rows] == ["Asha"]
    r = admin_client.patch(f"/api/v1/platform/leads/{lead.pk}/", {"status": "contacted", "notes": "Call back Monday"}, format="json")
    assert r.status_code == 200
    lead.refresh_from_db()
    assert lead.status == "contacted" and lead.notes == "Call back Monday" and lead.contacted_at is not None


def test_leads_and_traffic_are_admin_only(make_org, client_for):
    ns = make_org()
    c = client_for(ns.owner, ns.org)
    assert c.get("/api/v1/platform/leads/").status_code == 403
    assert c.get("/api/v1/platform/traffic/").status_code == 403
    assert c.get("/api/v1/platform/visitors/").status_code == 403
    assert APIClient().get("/api/v1/platform/leads/").status_code in (401, 403)


def test_traffic_summary(admin_client):
    for vid in ("visitor-aaaa-1111", "visitor-aaaa-1111", "visitor-bbbb-2222"):
        SiteVisit.objects.create(visitor_id=vid, source="Google", device="mobile")
    Lead.objects.create(name="Asha", phone="+919876543210", source="Google")
    d = admin_client.get("/api/v1/platform/traffic/").json()
    assert d["views_today"] == 3 and d["visitors_today"] == 2 and d["leads_30d"] == 1
    assert d["sources"][0] == {"name": "Google", "visitors": 2, "views": 3}
    assert len(d["daily"]) == 30 and d["daily"][-1]["leads"] == 1


def test_admin_manages_subscription(make_org, admin_client):
    ns = make_org()
    url = f"/api/v1/platform/organizations/{ns.org.pk}/subscription/"
    before = Subscription.objects.get(organization=ns.org).trial_ends_at

    body = admin_client.post(url, {"extend_trial_days": 7}, format="json").json()
    sub = Subscription.objects.get(organization=ns.org)
    assert abs((sub.trial_ends_at - before) - timedelta(days=7)) < timedelta(seconds=5)
    assert body["setup"]["store"] is True and body["setup"]["first_bill"] is False

    admin_client.post(url, {"plan": "starter", "status": "active", "current_period_end": str(timezone.localdate() + timedelta(days=30))}, format="json")
    sub.refresh_from_db()
    assert sub.plan.code == "starter" and sub.status == "active" and sub.current_period_end is not None

    assert admin_client.post(url, {"plan": "nope"}, format="json").status_code == 400


def test_visitor_gets_a_name_from_the_demo_form(admin_client):
    for path in ("/", "/billing-software/kirana-store/", "/billing-software/kirana-store"):
        APIClient().post("/api/v1/marketing/visit/", {"visitor_id": VISITOR, "path": path, "utm_source": "google"}, format="json")
    SiteVisit.objects.create(visitor_id="stranger-0000-1111", path="/", source="Direct")
    r = APIClient().post(
        "/api/v1/marketing/leads/",
        {"name": "Ramesh Patil", "phone": "9876543210", "business_name": "Patil Kirana", "visitor_id": VISITOR},
        format="json",
    )
    assert r.status_code == 201

    body = admin_client.get("/api/v1/platform/visitors/").json()
    assert body["visitor_count"] == 2 and body["known_count"] == 1
    named = next(v for v in body["results"] if v["visitor_id"] == VISITOR)
    assert (named["name"], named["kind"], named["phone"], named["business_name"]) == ("Ramesh Patil", "lead", "+919876543210", "Patil Kirana")
    assert named["views"] == 3 and named["pages"] == ["/", "/billing-software/kirana-store"] and named["source"] == "Google"
    stranger = next(v for v in body["results"] if v["visitor_id"] != VISITOR)
    assert stranger["name"] == "" and stranger["kind"] == ""

    only_known = admin_client.get("/api/v1/platform/visitors/?known=1").json()
    assert [v["visitor_id"] for v in only_known["results"]] == [VISITOR]
    assert admin_client.get("/api/v1/platform/visitors/?search=patil").json()["count"] == 1


def test_signed_in_user_names_their_browser(make_org, client_for, admin_client):
    ns = make_org("Gupta Stores")
    SiteVisit.objects.create(visitor_id=VISITOR, path="/", source="Instagram")
    Lead.objects.create(name="R Gupta", phone="+919800000000", visitor_id=VISITOR)
    c = client_for(ns.owner)
    assert c.post("/api/v1/marketing/identify/", {"visitor_id": "<bad>"}, format="json").status_code == 400
    assert c.post("/api/v1/marketing/identify/", {"visitor_id": VISITOR}, format="json").status_code == 204

    k = KnownVisitor.objects.get(visitor_id=VISITOR)
    assert (k.kind, k.name, k.business_name, k.organization_id) == ("account", ns.owner.full_name, "Gupta Stores", ns.org.pk)
    # A later demo form from the same browser does not overwrite the account
    APIClient().post("/api/v1/marketing/leads/", {"name": "Someone Else", "phone": "9811111111", "visitor_id": VISITOR}, format="json")
    k.refresh_from_db()
    assert k.kind == "account" and k.name == ns.owner.full_name
    assert APIClient().post("/api/v1/marketing/identify/", {"visitor_id": VISITOR}, format="json").status_code in (401, 403)
