"""GoKwik abandoned carts -> same reminder flow as Shopify checkouts."""

import json
from datetime import timedelta
from unittest import mock

from django.utils import timezone

from apps.shopify import services
from apps.shopify.gokwik import parse
from apps.shopify.models import ShopifyCheckout, ShopifyStore

from .test_shopify import ORDER, FakeResp, _post

EVENT = {"event": "abandoned_cart", "data": {
    "cart_id": "GK-77", "customer": {"first_name": "Prajwal", "last_name": "W", "phone": "+91 9970539363", "email": "p@x.in"},
    "total_price": "599.00", "abc_url": "https://pay.gokwik.co/recover/abc",
    "line_items": [{"name": "Groundnut Oil 1L", "qty": 2, "price": "299.50", "sku": "GN-OIL-1L"}]}}


def test_parse_finds_fields_anywhere():
    f = parse(EVENT)
    assert (f["id"], f["phone"], f["name"], f["total"]) == ("GK-77", "+919970539363", "Prajwal W", 599)
    assert f["link"] == "https://pay.gokwik.co/recover/abc" and f["items"][0]["quantity"] == 2 and not f["completed"]
    flat = parse({"mobile": "9970539363", "customer_name": "Asha", "cart_value": 1200, "checkout_url": "https://x/y", "status": "converted"})
    assert flat["phone"] == "+919970539363" and flat["completed"] and flat["total"] == 1200


def test_key_url_and_webhook_flow(shop, client_for, client):
    c = client_for(shop.owner, shop.org)
    body = c.post("/api/v1/shopify/", {"action": "gokwik_on"}, format="json").json()["gokwik"]
    assert body["enabled"] and body["header"] == "X-API-KEY" and body["url"].endswith("/api/v1/shopify/gokwik/webhook/")
    key = body["key"]

    url = "/api/v1/shopify/gokwik/webhook/"
    assert client.post(url, data=json.dumps(EVENT), content_type="application/json").status_code == 401
    assert client.post(url, data=json.dumps(EVENT), content_type="application/json", HTTP_X_API_KEY="wrong").status_code == 401
    assert client.post(url, data=json.dumps({"test": True}), content_type="application/json", HTTP_X_API_KEY=key).status_code == 200
    assert client.post(url, data=json.dumps(EVENT), content_type="application/json", HTTP_X_API_KEY=key).status_code == 200

    ck = ShopifyCheckout.objects.get(checkout_id="gk-GK-77")
    assert ck.phone == "+919970539363" and ck.recovery_url == "https://pay.gokwik.co/recover/abc"
    assert ShopifyStore.objects.get(organization=shop.org).gokwik_last_payload == EVENT

    # reminder goes out after the delay, with GoKwik's recovery link
    ShopifyCheckout.objects.update(shop_updated_at=timezone.now() - timedelta(hours=2))
    with mock.patch("urllib.request.urlopen", return_value=FakeResp({"messages": [{"id": "w"}]})) as m:
        assert services.send_due_reminders() == 1
    params = [p["text"] for p in json.loads(m.call_args[0][0].data)["template"]["components"][0]["parameters"]]
    assert "https://pay.gokwik.co/recover/abc" in params

    # turning it off makes the old key useless
    c.post("/api/v1/shopify/", {"action": "gokwik_off"}, format="json")
    assert client.post(url, data=json.dumps(EVENT), content_type="application/json", HTTP_X_API_KEY=key).status_code == 401


def test_order_placed_through_gokwik_stops_the_reminder(shop, client):
    store = ShopifyStore.objects.get(organization=shop.org)
    from apps.shopify.gokwik import on_event

    on_event(store, EVENT)
    ShopifyCheckout.objects.update(shop_updated_at=timezone.now() - timedelta(hours=2))
    with mock.patch("urllib.request.urlopen", return_value=FakeResp({"messages": [{"id": "w"}]})):
        _post(client, "orders/create", ORDER)  # GoKwik creates the order in Shopify (same phone)
    assert ShopifyCheckout.objects.get(checkout_id="gk-GK-77").completed_at is not None
    assert services.send_due_reminders() == 0


# GoKwik's real "Send test" event (Abandoned Cart Configure Webhooks, provider Custom)
REAL = {"address": {"city": "Bengaluru", "country": "India", "line1": "123 Test Street", "pincode": "560001", "state": "Karnataka"},
        "created_at": "2026-11-23T10:24:39Z", "customer": {"email": "test@example.com", "firstname": "Test", "lastname": "User", "phone": "+919999999999"},
        "gokwik_source_channel": "shopify_checkout", "is_abandoned": True,
        "items": [{"name": "Sample Product", "price": "499.00", "product_id": "TEST-SKU-1", "quantity": 1}],
        "items_subtotal_price": "499.00", "request_id": "abc-test-1795429479", "source": "gokwik-abc-webhook-test"}


def test_parse_real_gokwik_event():
    f = parse(REAL)
    assert f["name"] == "Test User" and f["phone"] == "+919999999999" and f["email"] == "test@example.com"
    assert f["total"] == 499 and f["id"] == "abc-test-1795429479" and f["items"][0]["title"] == "Sample Product"
    assert not f["completed"]
