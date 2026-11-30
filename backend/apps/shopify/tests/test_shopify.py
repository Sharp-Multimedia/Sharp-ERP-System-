"""Shopify: connect, signed webhooks, abandoned-checkout reminders, orders into Online orders, order/shipped messages."""

import base64
import hashlib
import hmac
import json
from datetime import timedelta
from types import SimpleNamespace
from unittest import mock

import pytest
from django.utils import timezone

from apps.messaging.models import MessageLog, MessageTemplate, WhatsAppSettings
from apps.portal.models import OnlineOrder
from apps.shopify import services
from apps.shopify.models import ShopifyCheckout, ShopifyOrder, ShopifyStore

SECRET = "shpss_secret"


class FakeResp:
    def __init__(self, body):
        self.body = json.dumps(body).encode()

    def read(self):
        return self.body

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False


@pytest.fixture
def shop(make_org, make_product, settings):
    settings.FRONTEND_URL = "https://erp-test.example.com"
    ns = make_org(name="Shuddhayu Oils")
    ns.oil = make_product(ns, sku="GN-OIL-1L", name="Groundnut Oil 1L", price="300.00")
    WhatsAppSettings.objects.update_or_create(organization=ns.org, defaults={"mode": "cloud_api", "phone_number_id": "123", "access_token": "wa"})
    tpls = {}
    for key, cat in (("cart", "MARKETING"), ("order", "UTILITY"), ("shipped", "UTILITY")):
        tpls[key] = MessageTemplate.objects.create(organization=ns.org, name=key, template_name=f"t_{key}", category=cat, meta_status="APPROVED",
                                                   message="Hi {name}, order {order_no} total Rs {amount}: {link} thanks")
    ShopifyStore.objects.create(organization=ns.org, shop_domain="shuddhayu.myshopify.com", access_token="shpat", api_secret=SECRET,
                                store=ns.store, connected_at=timezone.now(), cart_template=tpls["cart"], order_template=tpls["order"],
                                shipped_template=tpls["shipped"], cart_marketing_only=False)
    ns.tpls = tpls
    return ns


def _post(client, topic, data, secret=SECRET, domain="shuddhayu.myshopify.com"):
    raw = json.dumps(data).encode()
    sig = base64.b64encode(hmac.new(secret.encode(), raw, hashlib.sha256).digest()).decode()
    return client.post("/api/v1/shopify/webhook/", data=raw, content_type="application/json", HTTP_X_SHOPIFY_TOPIC=topic,
                       HTTP_X_SHOPIFY_HMAC_SHA256=sig, HTTP_X_SHOPIFY_SHOP_DOMAIN=domain)


CHECKOUT = {"id": 9001, "token": "ck_tok", "phone": "+91 99705 39363", "email": "a@x.in", "total_price": "600.00", "currency": "INR",
            "buyer_accepts_marketing": True, "abandoned_checkout_url": "https://shuddhayu.myshopify.com/recover/abc",
            "updated_at": "2026-11-17T10:00:00+05:30", "customer": {"first_name": "Prajwal", "last_name": "W"},
            "line_items": [{"title": "Groundnut Oil 1L", "quantity": 2, "price": "300.00", "sku": "GN-OIL-1L"}]}
ORDER = {"id": 5001, "name": "#1001", "order_number": 1001, "checkout_token": "ck_tok", "total_price": "650.00", "financial_status": "paid",
         "order_status_url": "https://shuddhayu.myshopify.com/orders/xyz", "phone": "9970539363", "email": "a@x.in",
         "customer": {"first_name": "Prajwal", "last_name": "W"},
         "shipping_address": {"address1": "12 MG Road", "city": "Pune", "zip": "411001"},
         "line_items": [{"title": "Groundnut Oil 1L", "quantity": 2, "price": "300.00", "sku": "gn-oil-1l"},
                        {"title": "Gift box", "quantity": 1, "price": "50.00", "sku": "BOX-9"}]}


def test_webhook_needs_valid_signature(shop, client):
    assert _post(client, "orders/create", ORDER, secret="wrong").status_code == 401
    assert _post(client, "orders/create", ORDER, domain="other.myshopify.com").status_code == 401


def test_abandoned_checkout_reminder_once_after_delay(shop, client):
    assert _post(client, "checkouts/create", CHECKOUT).status_code == 200
    c = ShopifyCheckout.objects.get()
    assert c.phone == "+919970539363" and c.name == "Prajwal W" and c.total == 600
    store = ShopifyStore.objects.get()
    ShopifyCheckout.objects.update(shop_updated_at=timezone.now() - timedelta(minutes=30))
    assert services.send_due_reminders() == 0  # not yet (60 min delay)
    ShopifyCheckout.objects.update(shop_updated_at=timezone.now() - timedelta(minutes=61))
    with mock.patch("urllib.request.urlopen", return_value=FakeResp({"messages": [{"id": "wamid.CART"}]})) as m:
        assert services.send_due_reminders() == 1
        assert services.send_due_reminders() == 0  # never twice
    sent = json.loads(m.call_args[0][0].data)
    assert sent["template"]["name"] == "t_cart"
    assert [p["text"] for p in sent["template"]["components"][0]["parameters"]][-1] == "https://shuddhayu.myshopify.com/recover/abc"
    c.refresh_from_db()
    assert c.reminder_status == "sent" and MessageLog.objects.get(provider_id="wamid.CART").kind == "auto"
    assert store.cart_delay_minutes == 60


def test_buying_cancels_the_reminder_and_order_becomes_online_order(shop, client):
    _post(client, "checkouts/create", CHECKOUT)
    ShopifyCheckout.objects.update(shop_updated_at=timezone.now() - timedelta(hours=2))
    with mock.patch("urllib.request.urlopen", return_value=FakeResp({"messages": [{"id": "wamid.ORDER"}]})) as m:
        assert _post(client, "orders/create", ORDER).status_code == 200
        _post(client, "orders/create", ORDER)  # Shopify retry: imported once
    assert ShopifyCheckout.objects.get().completed_at is not None
    assert services.send_due_reminders() == 0

    so = ShopifyOrder.objects.get()
    assert so.name == "#1001" and so.matched_items == 1 and so.unmatched_items[0]["sku"] == "BOX-9"
    assert so.confirmation_status == "sent"
    oo = so.online_order
    assert oo.number == "SH-1001" and oo.items_total == 650 and oo.fulfilment == "delivery" and "Pune" in oo.address
    assert "Paid" in oo.note and "1 item(s) not in catalogue" in oo.note
    item = oo.items.get()
    assert item.product == shop.oil and item.quantity == 2
    assert oo.customer.phone == "+919970539363"
    params = [p["text"] for p in json.loads(m.call_args_list[0][0][0].data)["template"]["components"][0]["parameters"]]
    assert params == ["Prajwal W", "#1001", "650.00", "https://shuddhayu.myshopify.com/orders/xyz"]


def test_fulfilment_sends_shipped_and_cancel_cancels(shop, client):
    with mock.patch("urllib.request.urlopen", return_value=FakeResp({"messages": [{"id": "w1"}]})):
        _post(client, "orders/create", ORDER)
        _post(client, "fulfillments/create", {"id": 1, "order_id": 5001, "tracking_url": "https://track.example/123"})
    so = ShopifyOrder.objects.get()
    assert so.shipped_status == "sent" and so.tracking_url == "https://track.example/123"
    assert so.online_order.status == OnlineOrder.Status.OUT_FOR_DELIVERY
    with mock.patch("urllib.request.urlopen", return_value=FakeResp({"messages": [{"id": "w2"}]})):
        _post(client, "orders/create", {**ORDER, "id": 5002, "name": "#1002"})
    _post(client, "orders/cancelled", {"id": 5002, "cancel_reason": "customer"})
    assert ShopifyOrder.objects.get(shopify_id="5002").online_order.status == OnlineOrder.Status.CANCELLED


def test_marketing_only_skips_checkouts_without_consent(shop, client):
    ShopifyStore.objects.update(cart_marketing_only=True)
    _post(client, "checkouts/create", {**CHECKOUT, "buyer_accepts_marketing": False})
    ShopifyCheckout.objects.update(shop_updated_at=timezone.now() - timedelta(hours=2))
    assert services.send_due_reminders() == 0


def test_connect_registers_webhooks(make_org, client_for, settings):
    settings.FRONTEND_URL = "https://erp-test.example.com"
    ns = make_org(name="New Shop")
    calls = []

    def fake(req, timeout=None):
        calls.append((req.get_method(), req.full_url))
        if req.full_url.endswith("/shop.json"):
            assert req.headers["X-shopify-access-token"] == "shpat_new"
            return FakeResp({"shop": {"name": "New Shop Online"}})
        if req.full_url.endswith("webhooks.json?limit=250"):
            return FakeResp({"webhooks": [{"id": 1, "topic": "orders/create", "address": "https://old-tunnel.example/api/v1/shopify/webhook/"}]})
        if req.get_method() == "DELETE":
            return FakeResp({})
        return FakeResp({"webhook": {"id": len(calls)}})

    c = client_for(ns.owner, ns.org)
    with mock.patch("urllib.request.urlopen", side_effect=fake):
        r = c.post("/api/v1/shopify/", {"shop": "https://newshop.myshopify.com/admin", "access_token": "shpat_new", "api_secret": "s"}, format="json")
    assert r.status_code == 200, r.json()
    body = r.json()
    assert body["connected"] and body["shop_name"] == "New Shop Online" and body["shop_domain"] == "newshop.myshopify.com"
    assert "access_token" not in body and "api_secret" not in body
    posts = [u for m, u in calls if m == "POST"]
    assert len(posts) == len(services.TOPICS)
    assert ("DELETE", "https://newshop.myshopify.com/admin/api/2026-04/webhooks/1.json") in calls  # old tunnel removed


def test_connect_needs_public_address(make_org, client_for, settings):
    settings.FRONTEND_URL = "http://localhost:5173"
    ns = make_org(name="Local")
    r = client_for(ns.owner, ns.org).post("/api/v1/shopify/", {"shop": "x.myshopify.com", "access_token": "a", "api_secret": "b"}, format="json")
    assert r.status_code == 400 and r.json()["error"]["code"] == "public_url_required"


def test_one_click_templates_and_settings(shop, client_for):
    MessageTemplate.objects.all().delete()
    WhatsAppSettings.objects.filter(organization=shop.org).update(business_account_id="waba1")
    c = client_for(shop.owner, shop.org)
    with mock.patch("urllib.request.urlopen", side_effect=[FakeResp({"id": f"m{i}", "status": "PENDING"}) for i in range(3)]):
        r = c.post("/api/v1/shopify/", {"action": "templates"}, format="json")
    assert r.status_code == 200 and r.json()["errors"] == []
    assert r.json()["cart_template"]["meta_status"] == "PENDING"
    names = set(MessageTemplate.objects.values_list("template_name", flat=True))
    assert names == {"shopify_cart_reminder", "shopify_order_confirmed", "shopify_order_shipped"}
    r = c.patch("/api/v1/shopify/", {"cart_delay_minutes": 0, "order_enabled": False}, format="json")
    assert r.json()["cart_delay_minutes"] == 1 and r.json()["order_enabled"] is False
    body = c.get("/api/v1/shopify/").json()
    assert body["stats"]["orders"] == 0 and body["checkouts"] == []


def test_clean_domain_accepts_admin_url():
    assert services.clean_domain("https://admin.shopify.com/store/shuddhayu-oils/settings") == "shuddhayu-oils.myshopify.com"
    assert services.clean_domain("shuddhayu-oils") == "shuddhayu-oils.myshopify.com"
    assert services.clean_domain("admin.shopify.com/store/735685-09?ui_locales=en-IN") == "735685-09.myshopify.com"
    assert services.clean_domain(".shuddhayuoils.com") == "shuddhayuoils.com"  # own domain: rejected by connect


def test_connect_with_dev_dashboard_client_credentials_and_renewal(make_org, client_for, settings):
    settings.FRONTEND_URL = "https://erp-test.example.com"
    ns = make_org(name="Dev Dash Shop")
    calls = []

    def fake(req, timeout=None):
        calls.append((req.get_method(), req.full_url, req.data))
        if req.full_url.endswith("/admin/oauth/access_token"):
            assert b"grant_type=client_credentials" in req.data and b"client_id=CID123" in req.data and b"client_secret=shpss_abc" in req.data
            return FakeResp({"access_token": f"tok{len(calls)}", "expires_in": 86399})
        if req.full_url.endswith("/shop.json"):
            return FakeResp({"shop": {"name": "Shuddhayu Oils"}})
        if "webhooks.json?limit" in req.full_url:
            return FakeResp({"webhooks": []})
        return FakeResp({"webhook": {"id": len(calls)}})

    c = client_for(ns.owner, ns.org)
    with mock.patch("urllib.request.urlopen", side_effect=fake):
        r = c.post("/api/v1/shopify/", {"shop": "admin.shopify.com/store/shuddhayu-oils", "client_id": "CID123", "api_secret": "shpss_abc"}, format="json")
    assert r.status_code == 200, r.json()
    assert r.json()["auth"] == "client_credentials" and r.json()["shop_domain"] == "shuddhayu-oils.myshopify.com"
    obj = ShopifyStore.objects.get(organization=ns.org)
    assert obj.access_token == "tok1" and obj.client_id == "CID123" and obj.token_expires_at > timezone.now() + timedelta(hours=23)

    # near expiry -> a new token is fetched before the next Shopify call
    ShopifyStore.objects.filter(pk=obj.pk).update(token_expires_at=timezone.now() + timedelta(minutes=2))
    obj.refresh_from_db()
    with mock.patch("urllib.request.urlopen", side_effect=fake):
        services._api(obj, "GET", "shop.json")
    assert calls[-2][1].endswith("/admin/oauth/access_token")
    assert ShopifyStore.objects.get(pk=obj.pk).access_token.startswith("tok")


def test_connect_explains_wrong_store_address(make_org, client_for, settings):
    settings.FRONTEND_URL = "https://erp-test.example.com"
    ns = make_org(name="X")
    r = client_for(ns.owner, ns.org).post("/api/v1/shopify/", {"shop": ".shuddhayuoils.com", "access_token": "shpss_x", "api_secret": "442c"}, format="json")
    assert r.status_code == 400 and r.json()["error"]["code"] == "invalid_shop" and "myshopify.com" in r.json()["error"]["message"]


def test_missing_permission_does_not_block_connect_and_recheck(make_org, client_for, settings):
    import io
    import urllib.error

    settings.FRONTEND_URL = "https://erp-test.example.com"
    ns = make_org(name="Scopes Shop")
    allowed = {"app/uninstalled"}

    def fake(req, timeout=None):
        if req.full_url.endswith("/shop.json"):
            return FakeResp({"shop": {"name": "Scopes"}})
        if "webhooks.json?limit" in req.full_url:
            return FakeResp({"webhooks": []})
        topic = json.loads(req.data)["webhook"]["topic"]
        if topic not in allowed:
            body = {"errors": {"topic": [f"Invalid topic specified: {topic}. Does it exist? Is there a missing access scope?"]}}
            raise urllib.error.HTTPError(req.full_url, 422, "x", {}, io.BytesIO(json.dumps(body).encode()))
        return FakeResp({"webhook": {"id": 1}})

    c = client_for(ns.owner, ns.org)
    with mock.patch("urllib.request.urlopen", side_effect=fake):
        r = c.post("/api/v1/shopify/", {"shop": "scopes.myshopify.com", "access_token": "shpat_x", "api_secret": "s"}, format="json")
    assert r.status_code == 200 and r.json()["connected"]
    assert "read_orders" in r.json()["last_error"] and "read_fulfillments" in r.json()["last_error"]

    allowed.update(services.TOPICS)  # permissions added in Shopify
    with mock.patch("urllib.request.urlopen", side_effect=fake):
        r = c.post("/api/v1/shopify/", {"action": "recheck"}, format="json")
    assert r.status_code == 200 and r.json()["last_error"] == ""


def test_recheck_gets_a_fresh_token_for_new_permissions(shop):
    store = ShopifyStore.objects.get(organization=shop.org)
    ShopifyStore.objects.filter(pk=store.pk).update(client_id="CID", access_token="old", token_expires_at=timezone.now() + timedelta(hours=20))
    seen = []

    def fake(req, timeout=None):
        if req.full_url.endswith("/admin/oauth/access_token"):
            return FakeResp({"access_token": "fresh", "expires_in": 86399})
        seen.append(req.headers.get("X-shopify-access-token"))
        if "webhooks.json?limit" in req.full_url:
            return FakeResp({"webhooks": []})
        return FakeResp({"webhook": {"id": 1}})

    with mock.patch("urllib.request.urlopen", side_effect=fake):
        services.recheck(SimpleNamespace(organization=shop.org, user=shop.owner))
    assert set(seen) == {"fresh"} and ShopifyStore.objects.get(pk=store.pk).access_token == "fresh"
