"""Webhook (status, replies, opt-out, template review), template submission/sync and campaigns with templates."""

import hashlib
import hmac
import json
from unittest import mock

import pytest

from apps.customers import services as customers
from apps.customers.models import Customer
from apps.messaging import meta_templates, services
from apps.messaging.models import (
    CampaignRecipient,
    ChatMessage,
    Conversation,
    MessageLog,
    MessageTemplate,
    WhatsAppSettings,
)

from .test_whatsapp import FakeResp, _api_on

SECRET = "app-secret"


@pytest.fixture(autouse=True)
def meta_settings(settings):
    settings.META_APP_SECRET = SECRET
    settings.META_WEBHOOK_VERIFY_TOKEN = "verify-me"


def _post_webhook(client, payload, secret=SECRET):
    raw = json.dumps(payload).encode()
    sig = "sha256=" + hmac.new(secret.encode(), raw, hashlib.sha256).hexdigest()
    return client.post("/api/v1/whatsapp/webhook/", data=raw, content_type="application/json", HTTP_X_HUB_SIGNATURE_256=sig)


def _messages_change(value, pnid="123"):
    return {"entry": [{"id": "waba1", "changes": [{"field": "messages", "value": {
        "messaging_product": "whatsapp", "metadata": {"phone_number_id": pnid}, **value}}]}]}


def test_webhook_verification(client, db):
    ok = client.get("/api/v1/whatsapp/webhook/", {"hub.mode": "subscribe", "hub.verify_token": "verify-me", "hub.challenge": "42"})
    assert ok.status_code == 200 and ok.content == b"42"
    assert client.get("/api/v1/whatsapp/webhook/", {"hub.mode": "subscribe", "hub.verify_token": "nope", "hub.challenge": "42"}).status_code == 403


def test_webhook_rejects_bad_signature(shop, client):
    _api_on(shop)
    assert _post_webhook(client, _messages_change({"statuses": []}), secret="wrong").status_code == 403


def test_business_own_app_secret_is_accepted(shop, client, settings):
    settings.META_APP_SECRET = ""
    _api_on(shop, app_secret="their-secret")
    assert _post_webhook(client, _messages_change({"statuses": []}), secret="their-secret").status_code == 200


def test_campaign_funnel_from_status_webhooks(shop, client, client_for):
    _api_on(shop)
    customers.create_customer(shop.ctx, {"name": "Asha", "phone": "9000000031", "consent_whatsapp": True})
    tpl = MessageTemplate.objects.create(organization=shop.org, name="Offer", message="Hi {name}, offer at {shop} today",
                                         template_name="offer", meta_status="APPROVED", meta_id="t1")
    campaign = services.create_campaign(shop.ctx, {"name": "Offer", "audience": "all", "message": "x", "template": tpl})
    rec = campaign.recipients.get()
    assert rec.message == "Hi Asha, offer at Patil Kirana today"
    with mock.patch("urllib.request.urlopen", return_value=FakeResp({"messages": [{"id": "wamid.A"}]})) as m:
        services.send_batch(shop.ctx, campaign)
    sent = json.loads(m.call_args[0][0].data)
    assert sent["template"]["name"] == "offer"
    assert [p["text"] for p in sent["template"]["components"][0]["parameters"]] == ["Asha", "Patil Kirana"]

    for st in ("delivered", "read"):
        r = _post_webhook(client, _messages_change({"statuses": [{"id": "wamid.A", "status": st, "timestamp": "1790000000",
                                                                    "recipient_id": "919000000031"}]}))
        assert r.status_code == 200
    # a late "sent" never moves the status back
    _post_webhook(client, _messages_change({"statuses": [{"id": "wamid.A", "status": "sent", "timestamp": "1790000000"}]}))
    rec.refresh_from_db()
    assert rec.delivered_at and rec.read_at
    assert MessageLog.objects.get(provider_id="wamid.A").status == "read"
    assert ChatMessage.objects.get(provider_id="wamid.A").status == "read"

    # the customer replies -> chat + replied
    _post_webhook(client, _messages_change({
        "contacts": [{"wa_id": "919000000031", "profile": {"name": "Asha P"}}],
        "messages": [{"id": "wamid.IN1", "from": "919000000031", "timestamp": "1790000100", "type": "text", "text": {"body": "Is it on rice?"}}],
    }))
    rec.refresh_from_db()
    assert rec.replied_at
    conv = Conversation.objects.get(organization=shop.org, phone="+919000000031")
    assert conv.unread_count == 1 and conv.last_message_preview == "Is it on rice?" and conv.customer.name == "Asha"
    row = client_for(shop.owner, shop.org).get(f"/api/v1/whatsapp/campaigns/{campaign.pk}/").json()
    assert (row["sent"], row["delivered"], row["read"], row["replied"]) == (1, 1, 1, 1)


def test_failed_status_marks_recipient_failed(shop, client):
    _api_on(shop)
    c = customers.create_customer(shop.ctx, {"name": "B", "phone": "9000000032", "consent_whatsapp": True})
    campaign = services.create_campaign(shop.ctx, {"name": "X", "audience": "all", "message": "Hi {name} there", "template_name": "x"})
    CampaignRecipient.objects.filter(campaign=campaign, customer=c).update(status="sent", provider_id="wamid.F")
    _post_webhook(client, _messages_change({"statuses": [{"id": "wamid.F", "status": "failed", "timestamp": "1790000000",
                                                         "errors": [{"code": 131026, "title": "Message undeliverable"}]}]}))
    rec = CampaignRecipient.objects.get(provider_id="wamid.F")
    assert rec.status == "failed" and "undeliverable" in rec.error


def test_stop_and_start_change_consent_and_confirm(shop, client):
    _api_on(shop)
    customers.create_customer(shop.ctx, {"name": "C", "phone": "9000000033", "consent_whatsapp": True})
    with mock.patch("urllib.request.urlopen", return_value=FakeResp({"messages": [{"id": "wamid.R"}]})) as m:
        _post_webhook(client, _messages_change({"messages": [
            {"id": "wamid.S", "from": "919000000033", "timestamp": "1790000000", "type": "text", "text": {"body": " STOP "}}]}))
        # Meta retries the same delivery: stored once
        _post_webhook(client, _messages_change({"messages": [
            {"id": "wamid.S", "from": "919000000033", "timestamp": "1790000000", "type": "text", "text": {"body": " STOP "}}]}))
    assert Customer.objects.get(phone="+919000000033").consent_whatsapp is False
    assert m.call_count == 1 and json.loads(m.call_args[0][0].data)["type"] == "text"
    assert ChatMessage.objects.filter(direction="in").count() == 1
    with mock.patch("urllib.request.urlopen", return_value=FakeResp({"messages": [{"id": "wamid.R2"}]})):
        _post_webhook(client, _messages_change({"messages": [
            {"id": "wamid.T", "from": "919000000033", "timestamp": "1790000200", "type": "text", "text": {"body": "start"}}]}))
    assert Customer.objects.get(phone="+919000000033").consent_whatsapp is True


def test_unknown_number_is_ignored(shop, client):
    _api_on(shop)
    r = _post_webhook(client, _messages_change({"messages": [
        {"id": "wamid.X", "from": "919000000099", "timestamp": "1", "type": "text", "text": {"body": "hi"}}]}, pnid="999"))
    assert r.status_code == 200 and not ChatMessage.objects.exists()


def test_submit_template_to_meta_and_review_webhook(shop, client, client_for):
    _api_on(shop, business_account_id="waba1")
    c = client_for(shop.owner, shop.org)
    r = c.post("/api/v1/whatsapp/templates/", {
        "name": "Diwali Offer", "category": "MARKETING", "language": "en", "header_type": "TEXT", "header_text": "Diwali Sale",
        "message": "Hi {name}, 20% off at {shop} till Sunday.", "footer": "Reply STOP to unsubscribe",
        "buttons": [{"type": "URL", "text": "Shop now", "url": "https://example.com"}, {"type": "QUICK_REPLY", "text": "Stop offers"}],
    }, format="json")
    assert r.status_code == 201, r.json()
    tid = r.json()["id"]
    assert r.json()["slots"] == 2 and r.json()["meta_status"] == "DRAFT"
    with mock.patch("urllib.request.urlopen", return_value=FakeResp({"id": "meta-77", "status": "PENDING", "category": "MARKETING"})) as m:
        r = c.post(f"/api/v1/whatsapp/templates/{tid}/submit/", format="json")
    assert r.status_code == 200 and r.json()["meta_status"] == "PENDING" and r.json()["template_name"] == "diwali_offer"
    req = m.call_args[0][0]
    assert req.full_url.endswith("/waba1/message_templates")
    sent = json.loads(req.data)
    body = next(x for x in sent["components"] if x["type"] == "BODY")
    assert body["text"] == "Hi {{1}}, 20% off at {{2}} till Sunday." and body["example"]["body_text"] == [["Rahul", "Patil Kirana"]]
    assert [x["type"] for x in sent["components"]] == ["HEADER", "BODY", "FOOTER", "BUTTONS"]
    # locked while Meta reviews it
    assert c.patch(f"/api/v1/whatsapp/templates/{tid}/", {"message": "Changed text here ok"}, format="json").status_code == 400

    _post_webhook(client, {"entry": [{"id": "waba1", "changes": [{"field": "message_template_status_update", "value": {
        "event": "APPROVED", "message_template_id": "meta-77", "message_template_name": "diwali_offer", "reason": "NONE"}}]}]})
    assert MessageTemplate.objects.get(pk=tid).meta_status == "APPROVED"


def test_template_rules(shop, client_for):
    c = client_for(shop.owner, shop.org)
    bad = [
        {"name": "a", "message": "{name}, offer for you today"},
        {"name": "b", "message": "Big offer for {name}"},
        {"name": "c", "message": "Hello there friend", "buttons": [{"type": "URL", "text": "Go", "url": "http://x.com"}]},
        {"name": "d", "message": "Hello there friend", "template_name": "Bad Name"},
    ]
    for body in bad:
        assert c.post("/api/v1/whatsapp/templates/", body, format="json").status_code == 400, body


def test_campaign_needs_approved_template_in_api_mode(shop, client_for):
    _api_on(shop)
    customers.create_customer(shop.ctx, {"name": "D", "phone": "9000000034", "consent_whatsapp": True})
    tpl = MessageTemplate.objects.create(organization=shop.org, name="Draft one", message="Hi {name} welcome here")
    r = client_for(shop.owner, shop.org).post("/api/v1/whatsapp/campaigns/", {
        "name": "X", "audience": "all", "message": "Hi {name} welcome here", "template": str(tpl.pk)}, format="json")
    assert r.status_code == 400 and "not approved" in r.json()["error"]["message"]


def test_sync_updates_and_imports(shop):
    _api_on(shop, business_account_id="waba1")
    mine = MessageTemplate.objects.create(organization=shop.org, name="Mine", message="Hi {name} there", template_name="mine",
                                          meta_id="m1", meta_status="PENDING")
    page = {"data": [
        {"id": "m1", "name": "mine", "status": "REJECTED", "language": "en", "category": "MARKETING", "rejected_reason": "PROMOTIONAL"},
        {"id": "m2", "name": "order_ready", "status": "APPROVED", "language": "en", "category": "UTILITY",
         "components": [{"type": "BODY", "text": "Hi {{1}}, your order {{2}} is ready."}]},
    ]}
    with mock.patch("urllib.request.urlopen", return_value=FakeResp(page)):
        assert meta_templates.sync(shop.ctx) == {"updated": 1, "imported": 1}
    mine.refresh_from_db()
    assert mine.meta_status == "REJECTED" and mine.meta_reason == "PROMOTIONAL"
    imp = MessageTemplate.objects.get(meta_id="m2")
    assert imp.category == "UTILITY" and imp.variables == ["name", ""] and meta_templates.slot_count(imp) == 2


def test_settings_show_webhook_details(shop, client_for):
    body = client_for(shop.owner, shop.org).get("/api/v1/whatsapp/settings/").json()
    assert body["webhook_url"].endswith("/api/v1/whatsapp/webhook/") and len(body["webhook_verify_token"]) > 20
    assert "app_secret" not in body
    assert WhatsAppSettings.objects.get(organization=shop.org).webhook_verify_token == body["webhook_verify_token"]


def test_saving_manual_connection_subscribes_account_to_webhooks(shop, client_for):
    _api_on(shop, business_account_id="waba9")
    with mock.patch("urllib.request.urlopen", return_value=FakeResp({"success": True})) as m:
        r = client_for(shop.owner, shop.org).patch("/api/v1/whatsapp/settings/", {"auto_send_bills": True}, format="json")
    assert r.status_code == 200 and r.json()["last_error"] == ""
    assert m.call_args[0][0].full_url.endswith("/waba9/subscribed_apps") and m.call_args[0][0].get_method() == "POST"


def test_unknown_bill_template_gives_clear_message(shop):
    import io
    import urllib.error

    _api_on(shop, bill_template="bill")
    err = urllib.error.HTTPError("u", 404, "x", {}, io.BytesIO(b'{"error": {"message": "(#132001) Template name does not exist in the translation", "code": 132001}}'))
    with mock.patch("urllib.request.urlopen", side_effect=err):
        with pytest.raises(services.ServiceError) as e:
            services.send_template(WhatsAppSettings.objects.get(organization=shop.org), "9000000061", "bill", ["A"])
    assert "no approved template named 'bill'" in str(e.value.detail) and "Set up bill messages" in str(e.value.detail)


def test_bill_uses_chosen_template_by_display_name_with_its_own_placeholders(shop, django_capture_on_commit_callbacks, settings):
    from .test_whatsapp import _sell

    settings.WHATSAPP_SEND_IN_BACKGROUND = False
    # owner typed the display name 'bill'; the WhatsApp ID is bill_11 and it has {name}, {bill_no}, {amount} and {link}
    MessageTemplate.objects.create(organization=shop.org, name="bill", template_name="bill_11", language="en",
                                   category="UTILITY", meta_status="APPROVED",
                                   message="Hi {name}! Bill {bill_no} for Rs {amount}: {link} Thank you!")
    _api_on(shop, bill_template="bill", template_language="en")
    with mock.patch("urllib.request.urlopen", return_value=FakeResp({"messages": [{"id": "wamid.B"}]})) as m:
        with django_capture_on_commit_callbacks(execute=True):
            inv = _sell(shop, name="Asha")
    sent = json.loads(m.call_args[0][0].data)["template"]
    assert sent["name"] == "bill_11" and sent["language"]["code"] == "en"
    params = [p["text"] for p in sent["components"][0]["parameters"]]
    assert params[0] == "Asha" and params[1] == inv.number and params[2] == "200.00" and "/b/" in params[3]
    log = MessageLog.objects.get(kind="bill")
    assert log.status == "sent" and log.body.startswith(f"Hi Asha! Bill {inv.number}")


def test_bill_template_with_two_placeholders_sends_two_values(shop, django_capture_on_commit_callbacks, settings):
    from .test_whatsapp import _sell

    settings.WHATSAPP_SEND_IN_BACKGROUND = False
    MessageTemplate.objects.create(organization=shop.org, name="bill", template_name="bill_11", language="en",
                                   category="UTILITY", meta_status="APPROVED", message="Hii {name}! check your bill {shop} here")
    _api_on(shop, bill_template="bill_11")
    with mock.patch("urllib.request.urlopen", return_value=FakeResp({"messages": [{"id": "wamid.C"}]})) as m:
        with django_capture_on_commit_callbacks(execute=True):
            _sell(shop, name="Asha")
    params = [p["text"] for p in json.loads(m.call_args[0][0].data)["template"]["components"][0]["parameters"]]
    assert params == ["Asha", "Patil Kirana"]


def test_header_emoji_blocked_before_meta(shop, client_for):
    r = client_for(shop.owner, shop.org).post("/api/v1/whatsapp/templates/", {
        "name": "Cart", "header_type": "TEXT", "header_text": "You left something behind 🛒",
        "message": "Hi {name}, your cart at {shop} is waiting today."}, format="json")
    assert r.status_code == 400 and "emoji" in r.json()["error"]["details"]["header_text"][0]


def test_meta_rejection_shows_reason_on_the_field(shop, client_for, settings):
    import io
    import urllib.error

    settings.FRONTEND_URL = "http://localhost:5173"
    _api_on(shop, business_account_id="waba1")
    c = client_for(shop.owner, shop.org)
    tid = c.post("/api/v1/whatsapp/templates/", {"name": "Cart", "message": "Hi {name}, finish here {link} today."}, format="json").json()["id"]
    body = {"error": {"message": "Invalid parameter", "code": 100, "error_user_title": "Invalid button URL",
                      "error_user_msg": "The button URL is not a valid web address."}}
    err = urllib.error.HTTPError("u", 400, "x", {}, io.BytesIO(json.dumps(body).encode()))
    with mock.patch("urllib.request.urlopen", side_effect=err) as m:
        r = c.post(f"/api/v1/whatsapp/templates/{tid}/submit/")
    assert r.status_code == 400
    assert r.json()["error"]["details"]["buttons"][0] == "WhatsApp: Invalid button URL: The button URL is not a valid web address."
    example = json.loads(m.call_args[0][0].data)["components"][0]["example"]["body_text"][0]
    assert "localhost" not in example[-1]  # Meta never gets a sample link it cannot open
