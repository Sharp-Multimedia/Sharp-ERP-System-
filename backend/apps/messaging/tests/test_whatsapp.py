"""WhatsApp bill sharing, public bill links, campaigns (consent only), and the Cloud API path (mocked)."""

import json
import uuid
from decimal import Decimal as D
from unittest import mock

import pytest
from rest_framework.test import APIClient

from apps.customers import services as customers
from apps.inventory import services as inv
from apps.inventory.models import StockAdjustment
from apps.messaging import services
from apps.messaging.models import CampaignRecipient, MessageLog, WhatsAppSettings
from apps.sales import services as sales
from apps.tenancy.models import BillingCounter, Device

pytestmark = pytest.mark.django_db


@pytest.fixture
def shop(make_org, make_product):
    ns = make_org(name="Patil Kirana")
    ns.rice = make_product(ns, sku="RICE", name="Rice 1kg", price="100.00")
    inv.create_adjustment(ns.ctx, store=ns.store, kind=StockAdjustment.Kind.OPENING, reason="Opening",
                          lines=[{"product": ns.rice, "quantity": D(100)}])
    counter = BillingCounter.objects.get(store=ns.store, code="C1")
    counter.assigned_user = ns.owner
    counter.save(update_fields=["assigned_user"])
    ns.counter = counter
    ns.device = Device.objects.create(organization=ns.org, store=ns.store, identifier=uuid.uuid4(), name="POS", code="D1")
    ns.shift = sales.open_shift(ns.ctx, store=ns.store, counter=counter, opening_cash=D(0), device=ns.device)
    return ns


def _sell(ns, phone="9876543210", name="Asha"):
    ns.device.refresh_from_db()
    invoice, _ = sales.checkout(ns.ctx, {
        "client_uuid": uuid.uuid4(), "store": ns.store, "counter": ns.counter, "shift": ns.shift,
        "device": ns.device.identifier, "number": sales.next_invoice_number(ns.store, ns.device),
        "customer_phone": phone, "customer_name": name,
        "items": [{"product": ns.rice, "quantity": D(2)}], "payments": [{"method": "cash", "amount": D("200.00")}],
    })
    return invoice


def _api_on(ns, **extra):
    WhatsAppSettings.objects.update_or_create(organization=ns.org, defaults={
        "mode": "cloud_api", "phone_number_id": "123", "access_token": "secret", "bill_template": "bill_ready", **extra})


class FakeResp:
    def __init__(self, body):
        self.body = json.dumps(body).encode()

    def read(self):
        return self.body

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False


def test_tap_to_send_bill_gives_whatsapp_link_with_bill_link(shop, client_for):
    invoice = _sell(shop)
    r = client_for(shop.owner, shop.org).post(f"/api/v1/whatsapp/bills/{invoice.pk}/send/")
    assert r.status_code == 200
    body = r.json()
    assert body["mode"] == "manual" and body["url"].startswith("https://wa.me/919876543210?text=")
    assert invoice.number in body["message"] and "/b/" in body["message"] and "Asha" in body["message"]
    assert MessageLog.objects.get().status == "opened"


def test_bill_message_follows_business_language(shop):
    shop.org.default_language = "mr"
    shop.org.save(update_fields=["default_language"])
    invoice = _sell(shop)
    assert "धन्यवाद" in services.bill_message(invoice)


def test_custom_bill_message_and_unknown_placeholder(shop):
    WhatsAppSettings.objects.update_or_create(organization=shop.org, defaults={"bill_message": "Hi {name}, ₹{amount} {oops}"})
    invoice = _sell(shop)
    assert services.bill_message(invoice) == "Hi Asha, ₹200.00 {oops}"


def test_bill_without_phone_cannot_be_shared(shop, client_for):
    invoice = _sell(shop, phone="", name="")
    assert client_for(shop.owner, shop.org).post(f"/api/v1/whatsapp/bills/{invoice.pk}/send/").status_code == 400


def test_public_bill_link_shows_the_bill_and_rejects_tampering(shop):
    invoice = _sell(shop)
    token = services.bill_token(invoice)
    r = APIClient().get(f"/api/v1/public/bills/{token}/")
    assert r.status_code == 200
    assert r.json()["number"] == invoice.number and r.json()["items"][0]["name"] == "Rice 1kg"
    assert APIClient().get(f"/api/v1/public/bills/{token}x/").status_code == 404


def test_api_mode_sends_bill_automatically_after_sale(shop, django_capture_on_commit_callbacks):
    _api_on(shop)
    with mock.patch("urllib.request.urlopen", return_value=FakeResp({"messages": [{"id": "wamid.1"}]})) as m:
        with django_capture_on_commit_callbacks(execute=True):
            _sell(shop)
    log = MessageLog.objects.get(kind="bill")
    assert (log.status, log.provider_id) == ("sent", "wamid.1")
    payload = json.loads(m.call_args.args[0].data)
    assert payload["to"] == "919876543210" and payload["template"]["name"] == "bill_ready"
    assert len(payload["template"]["components"][0]["parameters"]) == 4


def test_whatsapp_failure_never_breaks_billing(shop, django_capture_on_commit_callbacks):
    _api_on(shop)
    with mock.patch("urllib.request.urlopen", side_effect=OSError("network down")):
        with django_capture_on_commit_callbacks(execute=True):
            invoice = _sell(shop)  # must not raise
    assert invoice.status == "completed"


def test_no_auto_send_in_manual_mode(shop, django_capture_on_commit_callbacks):
    with mock.patch("urllib.request.urlopen") as m:
        with django_capture_on_commit_callbacks(execute=True):
            _sell(shop)
    m.assert_not_called()
    assert not MessageLog.objects.exists()


def test_campaign_only_reaches_customers_who_agreed(shop, client_for):
    customers.create_customer(shop.ctx, {"name": "Yes Customer", "phone": "9000000001", "consent_whatsapp": True})
    customers.create_customer(shop.ctx, {"name": "No Customer", "phone": "9000000002", "consent_whatsapp": False})
    c = client_for(shop.owner, shop.org)
    assert c.get("/api/v1/whatsapp/campaigns/preview/?audience=all").json() == {"matching": 2, "with_consent": 1}
    r = c.post("/api/v1/whatsapp/campaigns/", {"name": "Diwali", "audience": "all", "message": "Hi {name}, Diwali offer at {shop}!"}, format="json")
    assert r.status_code == 201 and r.json()["total"] == 1
    rec = CampaignRecipient.objects.get()
    assert rec.name == "Yes Customer" and rec.message == "Hi Yes Customer, Diwali offer at Patil Kirana!"
    rows = c.get(f"/api/v1/whatsapp/campaigns/{r.json()['id']}/recipients/").json()["results"]
    assert rows[0]["url"].startswith("https://wa.me/919000000001")
    # tap-to-send queue: mark as sent -> campaign done
    assert c.post(f"/api/v1/whatsapp/campaigns/{r.json()['id']}/recipients/{rec.pk}/mark/", {"status": "sent"}, format="json").status_code == 200
    assert c.get(f"/api/v1/whatsapp/campaigns/{r.json()['id']}/").json()["status"] == "done"


def test_campaign_with_nobody_consenting_is_refused(shop, client_for):
    customers.create_customer(shop.ctx, {"name": "No", "phone": "9000000003"})
    r = client_for(shop.owner, shop.org).post("/api/v1/whatsapp/campaigns/", {"name": "X", "audience": "all", "message": "Hello there"}, format="json")
    assert r.status_code == 400


def test_due_audience(shop):
    a = customers.create_customer(shop.ctx, {"name": "Owes", "phone": "9000000004", "consent_whatsapp": True}, opening_balance=D("500"))
    customers.create_customer(shop.ctx, {"name": "Clear", "phone": "9000000005", "consent_whatsapp": True})
    assert [c.pk for c in services.audience_queryset(shop.org, "due", 30)] == [a.pk]


def test_api_campaign_batch_send(shop):
    _api_on(shop)
    for i in range(3):
        customers.create_customer(shop.ctx, {"name": f"C{i}", "phone": f"900000001{i}", "consent_whatsapp": True})
    campaign = services.create_campaign(shop.ctx, {"name": "Offer", "audience": "all", "message": "Hi {name}", "template_name": "offer_1"})
    with mock.patch("urllib.request.urlopen", return_value=FakeResp({"messages": [{"id": "wamid.x"}]})):
        result = services.send_batch(shop.ctx, campaign)
    assert result == {"sent": 3, "failed": 0, "remaining": 0}
    campaign.refresh_from_db()
    assert campaign.status == "done"


def test_settings_never_return_the_token(shop, client_for):
    c = client_for(shop.owner, shop.org)
    r = c.patch("/api/v1/whatsapp/settings/", {"mode": "cloud_api", "phone_number_id": "111", "access_token": "TOPSECRET"}, format="json")
    assert r.status_code == 200 and "access_token" not in r.json() and r.json()["has_token"] is True
    # blank token keeps the saved one
    c.patch("/api/v1/whatsapp/settings/", {"access_token": ""}, format="json")
    assert WhatsAppSettings.objects.get(organization=shop.org).access_token == "TOPSECRET"


def test_cashier_cannot_manage_whatsapp(shop, add_member, client_for):
    cashier = add_member(shop, "cashier", stores=[shop.store]).user
    c = client_for(cashier, shop.org)
    assert c.get("/api/v1/whatsapp/settings/").status_code == 403
    assert c.get("/api/v1/whatsapp/campaigns/").status_code == 403


def test_saved_templates_and_campaign_from_template(shop, make_org, client_for):
    customers.create_customer(shop.ctx, {"name": "Asha", "phone": "9000000021", "consent_whatsapp": True})
    c = client_for(shop.owner, shop.org)
    r = c.post("/api/v1/whatsapp/templates/", {"name": "Diwali", "message": "Hi {name}, Diwali sale at {shop}!", "template_name": "diwali_1"}, format="json")
    assert r.status_code == 201
    tpl = r.json()["id"]
    c.post("/api/v1/whatsapp/templates/", {"name": "Due reminder", "message": "Hi {name}, Rs {due} is due."}, format="json")
    assert [t["name"] for t in c.get("/api/v1/whatsapp/templates/").json()] == ["Diwali", "Due reminder"]
    # names are unique per business, ignoring case
    assert c.post("/api/v1/whatsapp/templates/", {"name": "diwali", "message": "Another one"}, format="json").status_code == 400
    assert c.patch(f"/api/v1/whatsapp/templates/{tpl}/", {"message": "Hi {name}, big Diwali sale at {shop}!"}, format="json").status_code == 200

    r = c.post("/api/v1/whatsapp/campaigns/", {"name": "Diwali 2026", "audience": "all", "template": tpl,
                                               "message": "Hi {name}, big Diwali sale at {shop}!", "template_name": "diwali_1"}, format="json")
    assert r.status_code == 201 and r.json()["template"] == tpl and r.json()["template_title"] == "Diwali"
    # deleting the template keeps the campaign and its text
    assert c.delete(f"/api/v1/whatsapp/templates/{tpl}/").status_code == 204
    camp = c.get(f"/api/v1/whatsapp/campaigns/{r.json()['id']}/").json()
    assert camp["template"] is None and camp["message"].startswith("Hi {name}, big Diwali")

    # another business cannot see or use these templates
    other = make_org(name="Other Shop")
    oc = client_for(other.owner, other.org)
    assert oc.get("/api/v1/whatsapp/templates/").json() == []
    mine = c.post("/api/v1/whatsapp/templates/", {"name": "Mine", "message": "Hello {name}, welcome"}, format="json").json()["id"]
    r = oc.post("/api/v1/whatsapp/campaigns/", {"name": "X", "audience": "all", "template": mine, "message": "Hello {name}, welcome"}, format="json")
    assert r.status_code == 400


def test_one_click_connect_and_disconnect(shop, client_for, settings):
    c = client_for(shop.owner, shop.org)
    # not configured on this server -> the UI only offers the manual form
    settings.META_APP_ID = settings.META_APP_SECRET = settings.META_ES_CONFIG_ID = ""
    assert c.get("/api/v1/whatsapp/settings/").json()["embedded_signup"] is None
    assert c.post("/api/v1/whatsapp/connect/", {"code": "x", "waba_id": "1", "phone_number_id": "2"}, format="json").status_code == 400

    settings.META_APP_ID, settings.META_APP_SECRET, settings.META_ES_CONFIG_ID = "app1", "appsecret", "cfg1"
    assert c.get("/api/v1/whatsapp/settings/").json()["embedded_signup"]["config_id"] == "cfg1"
    calls = []

    def fake_urlopen(req, timeout=None):
        calls.append((req.get_method(), req.full_url))
        if "oauth/access_token" in req.full_url:
            assert "client_secret=appsecret" in req.full_url and "code=thecode" in req.full_url
            return FakeResp({"access_token": "BUSINESS_TOKEN"})
        if req.full_url.endswith("/555/subscribed_apps") or req.full_url.endswith("/777/register"):
            assert req.headers["Authorization"] == "Bearer BUSINESS_TOKEN"
            return FakeResp({"success": True})
        if "/777?" in req.full_url:
            return FakeResp({"display_phone_number": "+91 99705 39363", "verified_name": "Shuddhayu Oils", "quality_rating": "GREEN"})
        raise AssertionError(req.full_url)

    with mock.patch("urllib.request.urlopen", side_effect=fake_urlopen):
        r = c.post("/api/v1/whatsapp/connect/", {"code": "thecode", "waba_id": "555", "phone_number_id": "777"}, format="json")
    assert r.status_code == 200, r.json()
    body = r.json()
    assert body["api_ready"] and body["mode"] == "cloud_api" and body["connected_via"] == "embedded"
    assert body["display_phone_number"] == "+91 99705 39363" and body["verified_name"] == "Shuddhayu Oils"
    assert "access_token" not in body and "registration_pin" not in body
    cfg = WhatsAppSettings.objects.get(organization=shop.org)
    assert cfg.access_token == "BUSINESS_TOKEN" and len(cfg.registration_pin) == 6
    assert [m for m, _ in calls] == ["GET", "POST", "POST", "GET"]

    with mock.patch("urllib.request.urlopen", return_value=FakeResp({"success": True})):
        r = c.post("/api/v1/whatsapp/disconnect/", format="json")
    assert r.status_code == 200 and r.json()["mode"] == "manual" and not r.json()["api_ready"]
    assert WhatsAppSettings.objects.get(organization=shop.org).access_token == ""


def test_cashier_cannot_connect_whatsapp(shop, add_member, client_for):
    cashier = add_member(shop, "cashier", stores=[shop.store]).user
    r = client_for(cashier, shop.org).post("/api/v1/whatsapp/connect/", {"code": "x", "waba_id": "1", "phone_number_id": "2"}, format="json")
    assert r.status_code == 403
