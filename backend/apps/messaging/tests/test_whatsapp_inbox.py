"""Shared inbox: list, read, reply within 24h, templates outside it, assign/resolve, new chats."""

import json
from datetime import timedelta
from unittest import mock

from django.utils import timezone

from apps.customers import services as customers
from apps.messaging.models import ChatMessage, Conversation, MessageTemplate

from .test_whatsapp import FakeResp, _api_on


def _incoming(shop, phone="+919000000051", body="Hi, is rice available?", hours_ago=1):
    conv = Conversation.objects.create(organization=shop.org, phone=phone, name="Asha", unread_count=1,
                                       last_inbound_at=timezone.now() - timedelta(hours=hours_ago),
                                       last_message_at=timezone.now(), last_message_preview=body)
    ChatMessage.objects.create(conversation=conv, direction="in", body=body, status="received")
    return conv


def test_inbox_list_read_and_reply(shop, client_for):
    _api_on(shop)
    conv = _incoming(shop)
    c = client_for(shop.owner, shop.org)
    rows = c.get("/api/v1/whatsapp/conversations/").json()["results"]
    assert rows[0]["id"] == str(conv.pk) and rows[0]["unread_count"] == 1 and rows[0]["window_open"] is True
    assert c.get("/api/v1/whatsapp/conversations/counts/").json() == {"open": 1, "unread": 1, "mine": 0}
    assert [m["body"] for m in c.get(f"/api/v1/whatsapp/conversations/{conv.pk}/messages/").json()] == ["Hi, is rice available?"]
    assert c.post(f"/api/v1/whatsapp/conversations/{conv.pk}/read/").json()["unread_count"] == 0

    with mock.patch("urllib.request.urlopen", return_value=FakeResp({"messages": [{"id": "wamid.R1"}]})) as m:
        r = c.post(f"/api/v1/whatsapp/conversations/{conv.pk}/reply/", {"text": "Yes, 25kg bags in stock"}, format="json")
    assert r.status_code == 200 and r.json()["status"] == "sent" and r.json()["sent_by"] == shop.owner.full_name
    sent = json.loads(m.call_args[0][0].data)
    assert sent["type"] == "text" and sent["to"] == "919000000051"
    conv.refresh_from_db()
    assert conv.last_message_preview == "Yes, 25kg bags in stock"


def test_reply_blocked_after_24_hours_but_template_allowed(shop, client_for):
    _api_on(shop)
    customers.create_customer(shop.ctx, {"name": "Asha K", "phone": "9000000052"})
    conv = _incoming(shop, phone="+919000000052", hours_ago=30)
    c = client_for(shop.owner, shop.org)
    r = c.post(f"/api/v1/whatsapp/conversations/{conv.pk}/reply/", {"text": "Hello again"}, format="json")
    assert r.status_code == 400 and r.json()["error"]["code"] == "window_closed"

    draft = MessageTemplate.objects.create(organization=shop.org, name="Draft", message="Hi {name} there friend")
    assert c.post(f"/api/v1/whatsapp/conversations/{conv.pk}/template/", {"template": str(draft.pk)}, format="json").status_code == 400
    tpl = MessageTemplate.objects.create(organization=shop.org, name="Offer", message="Hi {name}, offer at {shop} today",
                                         template_name="offer", meta_status="APPROVED")
    with mock.patch("urllib.request.urlopen", return_value=FakeResp({"messages": [{"id": "wamid.T1"}]})) as m:
        r = c.post(f"/api/v1/whatsapp/conversations/{conv.pk}/template/", {"template": str(tpl.pk)}, format="json")
    assert r.status_code == 200 and r.json()["body"] == "Hi Asha K, offer at Patil Kirana today"
    params = json.loads(m.call_args[0][0].data)["template"]["components"][0]["parameters"]
    assert [p["text"] for p in params] == ["Asha K", "Patil Kirana"]


def test_failed_reply_is_kept_with_reason(shop, client_for):
    import io
    import urllib.error

    _api_on(shop)
    conv = _incoming(shop)
    err = urllib.error.HTTPError("u", 400, "bad", {}, io.BytesIO(b'{"error": {"message": "Recipient not on WhatsApp"}}'))
    with mock.patch("urllib.request.urlopen", side_effect=err):
        r = client_for(shop.owner, shop.org).post(f"/api/v1/whatsapp/conversations/{conv.pk}/reply/", {"text": "Hello"}, format="json")
    assert r.json()["status"] == "failed" and "not on WhatsApp" in r.json()["error"]


def test_assign_resolve_filters_and_new_chat(shop, client_for):
    _api_on(shop)
    conv = _incoming(shop)
    c = client_for(shop.owner, shop.org)
    assert c.post(f"/api/v1/whatsapp/conversations/{conv.pk}/assign/", {"me": True}, format="json").json()["assigned_name"] == shop.owner.full_name
    assert len(c.get("/api/v1/whatsapp/conversations/?mine=1").json()["results"]) == 1
    assert c.post(f"/api/v1/whatsapp/conversations/{conv.pk}/status/", {"status": "resolved"}, format="json").json()["status"] == "resolved"
    assert c.get("/api/v1/whatsapp/conversations/?status=open").json()["results"] == []
    assert len(c.get("/api/v1/whatsapp/conversations/?search=rice").json()["results"]) == 1

    r = c.post("/api/v1/whatsapp/conversations/start/", {"phone": "98765 43210"}, format="json")
    assert r.status_code == 200 and r.json()["phone"] == "+919876543210" and r.json()["window_open"] is False
    assert c.post("/api/v1/whatsapp/conversations/start/", {"phone": "123"}, format="json").status_code == 400


def test_inbox_is_private_to_the_business(shop, make_org, client_for, add_member):
    conv = _incoming(shop)
    other = make_org(name="Other")
    assert client_for(other.owner, other.org).get(f"/api/v1/whatsapp/conversations/{conv.pk}/").status_code == 404
    cashier = add_member(shop, "cashier", stores=[shop.store]).user
    assert client_for(cashier, shop.org).get("/api/v1/whatsapp/conversations/").status_code == 403


def test_overview_numbers(shop, client_for):
    _api_on(shop)
    conv = _incoming(shop)
    ChatMessage.objects.create(conversation=conv, direction="out", body="Hi", status="read", provider_id="w1")
    ChatMessage.objects.create(conversation=conv, direction="out", body="Hi", status="failed")
    customers.create_customer(shop.ctx, {"name": "A", "phone": "9000000091", "consent_whatsapp": True})
    body = client_for(shop.owner, shop.org).get("/api/v1/whatsapp/overview/?days=7").json()
    assert body["messages"] == {"sent": 1, "delivered": 1, "read": 1, "failed": 1, "received": 1}
    assert body["inbox"]["unread"] == 1 and body["contacts"]["opted_in"] == 1 and len(body["daily"]) == 7
    assert body["daily"][-1]["sent"] == 1 and body["daily"][-1]["received"] == 1


def test_list_shows_last_message_ticks_and_profile(shop, client_for):
    from .test_whatsapp import _sell

    customers.create_customer(shop.ctx, {"name": "Asha K", "phone": "9000000053", "consent_whatsapp": True})
    _sell(shop, phone="9000000053", name="Asha K")
    conv = _incoming(shop, phone="+919000000053")
    ChatMessage.objects.create(conversation=conv, direction="out", kind="template", body="Offer", status="read")
    c = client_for(shop.owner, shop.org)
    row = c.get("/api/v1/whatsapp/conversations/").json()["results"][0]
    assert (row["last_direction"], row["last_status"], row["last_kind"]) == ("out", "read", "template")
    p = c.get(f"/api/v1/whatsapp/conversations/{conv.pk}/profile/").json()
    assert p["messages"] == 2 and p["customer"]["name"] == "Asha K" and p["customer"]["bills"] == 1
    assert p["customer"]["total_spent"] == "200.00" and p["customer"]["consent_whatsapp"] is True
