"""In-app onboarding: platform Meta app settings and the business 'Get started' checklist."""

import json
from unittest import mock

import pytest
from django.contrib.auth import get_user_model

from apps.customers import services as customers
from apps.messaging import services
from apps.messaging.models import MessageLog, MessageTemplate, PlatformWhatsAppConfig, WhatsAppSettings

from .test_whatsapp import FakeResp, _api_on
from .test_whatsapp_meta import _post_webhook


@pytest.fixture
def root(db):
    return get_user_model().objects.create_superuser(email="root@sharp.test", password="Kirana#2026secure")


@pytest.fixture(autouse=True)
def no_env_meta(settings):
    settings.META_APP_ID = settings.META_APP_SECRET = settings.META_ES_CONFIG_ID = ""
    settings.META_WEBHOOK_VERIFY_TOKEN = ""


def test_platform_admin_configures_meta_app_in_web_app(root, client_for, shop, client):
    c = client_for(root)
    body = c.get("/api/v1/platform/whatsapp/").json()
    assert body["one_click_ready"] is False and body["webhook_url"].endswith("/api/v1/whatsapp/webhook/")
    token = body["webhook_verify_token"]

    r = c.patch("/api/v1/platform/whatsapp/", {"app_id": " 111 ", "app_secret": "sec ret", "config_id": "cfg9"}, format="json")
    assert r.status_code == 200 and r.json()["one_click_ready"] is True and r.json()["has_app_secret"]
    assert "app_secret" not in r.json()
    assert PlatformWhatsAppConfig.objects.get().app_secret == "secret"
    # businesses now see the one-click button, built from the saved values
    es = client_for(shop.owner, shop.org).get("/api/v1/whatsapp/settings/").json()["embedded_signup"]
    assert es == {"app_id": "111", "config_id": "cfg9", "graph_version": "v21.0"}

    # Meta verifies the webhook with the token shown on the page; verification is recorded
    ok = client.get("/api/v1/whatsapp/webhook/", {"hub.mode": "subscribe", "hub.verify_token": token, "hub.challenge": "7"})
    assert ok.content == b"7"
    assert c.get("/api/v1/platform/whatsapp/").json()["webhook_verified_at"]
    # and events signed with the saved app secret are accepted
    _api_on(shop)
    assert _post_webhook(client, {"entry": []}, secret="secret").status_code == 200
    assert c.get("/api/v1/platform/whatsapp/").json()["last_webhook_at"]


def test_platform_credentials_check(root, client_for):
    c = client_for(root)
    c.patch("/api/v1/platform/whatsapp/", {"app_id": "111", "app_secret": "s"}, format="json")
    with mock.patch("urllib.request.urlopen", side_effect=[FakeResp({"access_token": "111|x"}), FakeResp({"name": "Sharp ERP"})]):
        assert c.post("/api/v1/platform/whatsapp/").json() == {"ok": True, "app_name": "Sharp ERP"}


def test_only_platform_admin_can_see_meta_app(shop, client_for):
    assert client_for(shop.owner, shop.org).get("/api/v1/platform/whatsapp/").status_code == 403


def test_get_started_checklist_and_one_click_steps(shop, client_for, client, settings):
    settings.META_APP_SECRET = "s"
    c = client_for(shop.owner, shop.org)
    st = c.get("/api/v1/whatsapp/onboarding/").json()
    assert st["done"] == 0 and st["total"] == 6 and not st["steps"]["connect"]["done"]

    _api_on(shop, business_account_id="waba1", bill_template="")
    MessageLog.objects.create(organization=shop.org, kind="test", method="cloud_api", status="sent", phone="9")
    customers.create_customer(shop.ctx, {"name": "A", "phone": "9000000041", "consent_whatsapp": True})

    with mock.patch("urllib.request.urlopen", return_value=FakeResp({"id": "bill-1", "status": "PENDING", "category": "UTILITY"})) as m:
        st = c.post("/api/v1/whatsapp/onboarding/bill-template/", format="json").json()
    sent = json.loads(m.call_args_list[0][0][0].data)  # later calls: the backup status sync with Meta
    assert sent["category"] == "UTILITY" and sent["name"] == "bill_receipt_en"
    body = sent["components"][0]
    assert "{{4}}" in body["text"] and len(body["example"]["body_text"][0]) == 4
    assert st["steps"]["bill"] == {"done": False, "state": "PENDING", "reason": ""}

    # Meta approves -> bills now go out automatically with it
    _post_webhook(client, {"entry": [{"id": "waba1", "changes": [{"field": "message_template_status_update", "value": {
        "event": "APPROVED", "message_template_id": "bill-1"}}]}]}, secret="s")
    cfg = WhatsAppSettings.objects.get(organization=shop.org)
    assert cfg.bill_template == "bill_receipt_en" and cfg.auto_send_bills

    with mock.patch("urllib.request.urlopen", side_effect=[FakeResp({"id": f"s{i}", "status": "PENDING"}) for i in range(3)]):
        st = c.post("/api/v1/whatsapp/onboarding/starter-templates/", format="json").json()
    assert st["result"] == {"created": 3, "errors": []}
    starters = MessageTemplate.objects.filter(organization=shop.org).exclude(purpose="bill")
    assert sorted(t.template_name for t in starters) == ["festival_offer_en", "payment_reminder_en", "we_miss_you_en"]
    assert starters.get(template_name="payment_reminder_en").category == "UTILITY"
    # clicking again does not duplicate
    with mock.patch("urllib.request.urlopen") as m2:
        assert c.post("/api/v1/whatsapp/onboarding/starter-templates/", format="json").json()["result"]["created"] == 0
    assert m2.call_count == 0

    MessageTemplate.objects.filter(template_name="festival_offer_en").update(meta_status="APPROVED")
    st = c.post("/api/v1/whatsapp/onboarding/payment/", {"confirmed": True}, format="json").json()
    assert st["complete"] is True and st["done"] == 6


def test_starter_templates_follow_business_language(shop, client_for):
    shop.org.default_language = "mr"
    shop.org.save(update_fields=["default_language"])
    _api_on(shop, business_account_id="waba1")
    with mock.patch("urllib.request.urlopen", side_effect=[FakeResp({"id": f"s{i}", "status": "PENDING"}) for i in range(3)]):
        client_for(shop.owner, shop.org).post("/api/v1/whatsapp/onboarding/starter-templates/", format="json")
    t = MessageTemplate.objects.get(template_name="festival_offer_mr")
    assert t.language == "mr" and "{shop}" in t.message and t.buttons[0]["type"] == "QUICK_REPLY"


def test_stop_offers_button_unsubscribes(shop, client, settings):
    settings.META_APP_SECRET = "s"
    _api_on(shop)
    customers.create_customer(shop.ctx, {"name": "B", "phone": "9000000042", "consent_whatsapp": True})
    value = {
        "metadata": {"phone_number_id": "123"},
        "messages": [{"id": "b1", "from": "919000000042", "timestamp": "1", "type": "button", "button": {"text": "Stop offers"}}],
    }
    payload = {"entry": [{"id": "w", "changes": [{"field": "messages", "value": value}]}]}
    with mock.patch("urllib.request.urlopen", return_value=FakeResp({"messages": [{"id": "x"}]})):
        _post_webhook(client, payload, secret="s")
    from apps.customers.models import Customer

    assert Customer.objects.get(phone="+919000000042").consent_whatsapp is False
    assert services.embedded_signup_config() is None
