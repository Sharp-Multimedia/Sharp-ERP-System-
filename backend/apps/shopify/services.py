"""Shopify: connect a store, receive its webhooks, remind abandoned checkouts and send order updates on WhatsApp,
and turn Shopify orders into Online orders (items matched to the catalogue by SKU or barcode).

Shopify only reports a cart once the shopper types contact details at checkout (checkouts/create|update);
an "add to cart" without a phone number cannot be messaged by anyone.
"""

import base64
import hashlib
import hmac
import json
import logging
import urllib.error
import urllib.parse
import urllib.request
from datetime import timedelta
from decimal import Decimal, InvalidOperation

from django.conf import settings
from django.core.cache import cache
from django.db import transaction
from django.utils import timezone
from django.utils.dateparse import parse_datetime

from apps.audit import services as audit
from apps.core.exceptions import ServiceError

from .models import ShopifyCheckout, ShopifyOrder, ShopifyStore

log = logging.getLogger(__name__)
API_VERSION = getattr(settings, "SHOPIFY_API_VERSION", "2026-04")
TOPICS = ("checkouts/create", "checkouts/update", "orders/create", "orders/cancelled", "fulfillments/create", "app/uninstalled")
REMIND_WITHIN = timedelta(days=3)  # older abandoned checkouts are not reminded


def get_store(org) -> ShopifyStore:
    obj, _ = ShopifyStore.objects.get_or_create(organization=org)
    return obj


def clean_domain(value: str) -> str:
    """'shop.myshopify.com', 'https://shop.myshopify.com/admin', 'shop', or the admin URL
    'admin.shopify.com/store/shop' -> 'shop.myshopify.com'."""
    v = (value or "").strip().lower().removeprefix("https://").removeprefix("http://")
    v = v.split("?")[0].split("#")[0]  # admin links carry ?ui_locales=...
    if v.startswith("admin.shopify.com/store/"):
        v = v.split("/")[2]
    v = v.split("/")[0].strip(".")
    if v and "." not in v:
        v = f"{v}.myshopify.com"
    return v


TOKEN_MARGIN = timedelta(minutes=10)


def fetch_client_token(domain: str, client_id: str, client_secret: str) -> tuple[str, int]:
    """Dev Dashboard apps: swap Client ID + secret for an Admin API token (client credentials grant).
    The token is short-lived (about 24 h); ensure_token() renews it."""
    data = urllib.parse.urlencode({"grant_type": "client_credentials", "client_id": client_id, "client_secret": client_secret}).encode()
    req = urllib.request.Request(f"https://{domain}/admin/oauth/access_token", data=data, method="POST",
                                 headers={"Content-Type": "application/x-www-form-urlencoded", "Accept": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=20) as resp:  # noqa: S310 - https Shopify
            body = json.loads(resp.read() or b"{}")
    except urllib.error.HTTPError as e:
        try:
            err = json.loads(e.read() or b"{}")
            reason = err.get("error_description") or err.get("error") or err.get("errors") or str(e)
        except ValueError:
            reason = str(e)
        if e.code in (400, 401):
            reason = (f"{reason}. Check the Client ID and Client secret, and that the app is installed on this store "
                      "(Dev Dashboard → your app → Overview → Install).")
        raise ServiceError(f"Shopify: {reason}"[:300], code="shopify_auth") from None
    except (urllib.error.URLError, TimeoutError) as e:
        raise ServiceError(f"Shopify is not reachable: {e}"[:300], code="shopify_unreachable") from None
    token = body.get("access_token", "")
    if not token:
        raise ServiceError("Shopify did not return an access token.", code="shopify_auth")
    return token, int(body.get("expires_in") or 0)


def ensure_token(store: ShopifyStore) -> None:
    """Renew a client-credentials token shortly before it expires (no-op for permanent shpat_ tokens)."""
    if not store.client_id or not store.api_secret:
        return
    if store.access_token and store.token_expires_at and store.token_expires_at - timezone.now() > TOKEN_MARGIN:
        return
    token, expires = fetch_client_token(store.shop_domain, store.client_id, store.api_secret)
    store.access_token = token
    store.token_expires_at = timezone.now() + timedelta(seconds=expires) if expires else None
    if store.pk:
        ShopifyStore.objects.filter(pk=store.pk).update(access_token=token, token_expires_at=store.token_expires_at)


def webhook_url() -> str:
    return f"{settings.FRONTEND_URL.rstrip('/')}/api/v1/shopify/webhook/"


def _api(store: ShopifyStore, method: str, path: str, payload: dict | None = None, *, token: str | None = None, domain: str | None = None) -> dict:
    if token is None:
        ensure_token(store)
    url = f"https://{domain or store.shop_domain}/admin/api/{API_VERSION}/{path}"
    req = urllib.request.Request(url, data=json.dumps(payload).encode() if payload is not None else None, method=method,
                                 headers={"X-Shopify-Access-Token": token or store.access_token, "Content-Type": "application/json",
                                          "Accept": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=20) as resp:  # noqa: S310 - https Shopify admin API
            return json.loads(resp.read() or b"{}")
    except urllib.error.HTTPError as e:
        try:
            body = json.loads(e.read() or b"{}")
            reason = body.get("errors") or body.get("error") or str(e)
        except ValueError:
            reason = str(e)
        if e.code == 401:
            reason = "Shopify did not accept the access token. Connect again with the app's Client ID and Client secret."
        elif e.code == 403:
            reason = f"The Shopify app is missing a permission ({reason}). Give it the scopes listed on this page."
        raise ServiceError(f"Shopify: {reason}"[:300], code="shopify_error") from None
    except (urllib.error.URLError, TimeoutError) as e:
        raise ServiceError(f"Shopify is not reachable: {e}"[:300], code="shopify_unreachable") from None


# ---------------------------------------------------------------- connect


def _clean(v: str) -> str:
    return "".join((v or "").split())


@transaction.atomic
def connect(ctx, *, shop: str, access_token: str = "", api_secret: str = "", client_id: str = "", store=None, request=None) -> ShopifyStore:
    """Two ways in: a Dev Dashboard app (client_id + api_secret = client secret, token fetched and renewed here),
    or an older admin custom app (access_token shpat_... + api_secret)."""
    domain = clean_domain(shop)
    token, secret, cid = _clean(access_token), _clean(api_secret), _clean(client_id)
    if token.startswith("shpss_") and not secret:  # the client secret pasted into the token box
        token, secret = "", token
    if not domain.endswith(".myshopify.com"):
        raise ServiceError("Enter the store's .myshopify.com address (it is in your Shopify admin web address: "
                           "admin.shopify.com/store/<name> means <name>.myshopify.com), not your own domain.",
                           code="invalid_shop", details={"shop": ["Use the .myshopify.com address."]})
    if not secret:
        raise ServiceError("Enter the Client secret (starts with shpss_).", code="missing_keys", details={"api_secret": ["Required."]})
    if not cid and not token:
        raise ServiceError("Enter the app's Client ID.", code="missing_keys", details={"client_id": ["Required."]})
    if "localhost" in webhook_url() or "127.0.0.1" in webhook_url():
        raise ServiceError("Shopify needs a public address to send orders to. Set FRONTEND_URL to your public "
                           "(https) address first.", code="public_url_required")
    obj = ShopifyStore.objects.select_for_update().get(pk=get_store(ctx.organization).pk)
    expires = 0
    if cid:
        token, expires = fetch_client_token(domain, cid, secret)
    info = _api(obj, "GET", "shop.json", token=token, domain=domain).get("shop", {})
    if store is not None and store.organization_id != ctx.organization.pk:
        raise ServiceError("Store not found.", code="invalid_store")
    obj.shop_domain, obj.shop_name, obj.access_token, obj.api_secret = domain, str(info.get("name", ""))[:150], token, secret
    obj.client_id = cid
    obj.token_expires_at = timezone.now() + timedelta(seconds=expires) if expires else None
    obj.store = store or obj.store or ctx.organization.stores.filter(is_active=True).order_by("created_at").first()
    obj.connected_at = timezone.now()
    obj.webhook_ids, missing = _register_webhooks(obj)
    obj.last_error = missing_message(missing)
    obj.save()
    audit.record("shopify.connected", request=request, actor=ctx.user, organization=ctx.organization, entity=obj,
                 summary=f"Shopify store {obj.shop_name or domain} connected")
    return obj


# Which Shopify permission each notification needs (Shopify refuses the topic without it).
TOPIC_SCOPE = {"checkouts/create": "read_orders", "checkouts/update": "read_orders", "orders/create": "read_orders",
               "orders/cancelled": "read_orders", "fulfillments/create": "read_fulfillments"}


def missing_message(missing: list[str]) -> str:
    if not missing:
        return ""
    scopes = sorted({TOPIC_SCOPE.get(t, t) for t in missing})
    return (f"Shopify did not allow: {', '.join(missing)}. Needs {', '.join(scopes)} (approved in your Shopify admin) and, "
            "for orders/checkouts, Protected customer data access in the Dev Dashboard. Then click Re-check permissions.")[:300]


def recheck(ctx, request=None) -> ShopifyStore:
    """After adding permissions in Shopify: register the missing notifications again (keys are kept)."""
    obj = get_store(ctx.organization)
    if not obj.connected:
        raise ServiceError("Connect Shopify first.", code="not_connected")
    if obj.client_id:
        # A client-credentials token keeps the scopes it was issued with: get a new one so freshly approved
        # permissions (e.g. read_orders) take effect now, not when the old token expires in up to 24 h.
        obj.token_expires_at = None
        ensure_token(obj)
    obj.webhook_ids, missing = _register_webhooks(obj)
    obj.last_error = missing_message(missing)
    obj.save(update_fields=["webhook_ids", "last_error", "access_token", "token_expires_at", "updated_at"])
    return obj


def _register_webhooks(obj: ShopifyStore) -> tuple[list, list]:
    """Returns (webhook ids, topics Shopify refused). One refused topic never blocks the others."""
    address = webhook_url()
    existing = _api(obj, "GET", "webhooks.json?limit=250").get("webhooks", [])
    for w in existing:  # an old address (e.g. a previous tunnel) would keep receiving our topics
        if w.get("topic") in TOPICS and w.get("address") != address:
            try:
                _api(obj, "DELETE", f"webhooks/{w['id']}.json")
            except ServiceError:
                pass
    have = {w.get("topic") for w in existing if w.get("address") == address}
    ids = [w["id"] for w in existing if w.get("address") == address]
    missing = []
    for topic in TOPICS:
        if topic in have:
            continue
        try:
            w = _api(obj, "POST", "webhooks.json", {"webhook": {"topic": topic, "address": address, "format": "json"}}).get("webhook", {})
        except ServiceError as e:
            if "topic" in str(e.detail).lower() or "scope" in str(e.detail).lower():
                missing.append(topic)
                continue
            raise
        if w.get("id"):
            ids.append(w["id"])
    return ids, missing


def disconnect(ctx, request=None) -> ShopifyStore:
    obj = get_store(ctx.organization)
    for wid in obj.webhook_ids or []:
        try:
            _api(obj, "DELETE", f"webhooks/{wid}.json")
        except ServiceError:
            pass
    old = obj.shop_name or obj.shop_domain
    obj.access_token = obj.api_secret = obj.last_error = obj.client_id = ""
    obj.token_expires_at = None
    obj.webhook_ids, obj.connected_at = [], None
    obj.save()
    audit.record("shopify.disconnected", request=request, actor=ctx.user, organization=ctx.organization, entity=obj,
                 summary=f"Shopify store {old} disconnected")
    return obj


# ---------------------------------------------------------------- webhooks


def verify(raw: bytes, header: str, secret: str) -> bool:
    if not (header and secret):
        return False
    digest = base64.b64encode(hmac.new(secret.encode(), raw, hashlib.sha256).digest()).decode()
    return hmac.compare_digest(digest, header)


def handle(store: ShopifyStore, topic: str, data: dict) -> None:
    ShopifyStore.objects.filter(pk=store.pk).update(last_webhook_at=timezone.now())
    try:
        if topic in ("checkouts/create", "checkouts/update"):
            on_checkout(store, data)
        elif topic == "orders/create":
            on_order(store, data)
        elif topic == "orders/cancelled":
            on_cancelled(store, data)
        elif topic == "fulfillments/create":
            on_fulfillment(store, data)
        elif topic == "app/uninstalled":
            ShopifyStore.objects.filter(pk=store.pk).update(access_token="", webhook_ids=[], connected_at=None,
                                                             last_error="The app was uninstalled in Shopify.")
    except Exception:  # noqa: BLE001 - always 200 to Shopify, keep the error for the owner
        log.exception("Shopify webhook %s failed", topic)
        ShopifyStore.objects.filter(pk=store.pk).update(last_error=f"Could not process {topic}. See server log."[:300])


def _money(v) -> Decimal:
    try:
        return Decimal(str(v or "0")).quantize(Decimal("0.01"))
    except InvalidOperation:
        return Decimal("0.00")


def _phone(*candidates) -> str:
    from apps.messaging.contacts_import import normalize

    for c in candidates:
        p = normalize(str(c or ""))
        if p:
            return p
    return ""


def _person(data: dict) -> tuple[str, str]:
    cust = data.get("customer") or {}
    ship, bill = data.get("shipping_address") or {}, data.get("billing_address") or {}
    phone = _phone(data.get("phone"), cust.get("phone"), ship.get("phone"), bill.get("phone"),
                   (cust.get("default_address") or {}).get("phone"))
    name = " ".join(x for x in [cust.get("first_name") or ship.get("first_name") or bill.get("first_name"),
                                cust.get("last_name") or ship.get("last_name") or bill.get("last_name")] if x).strip()
    return name[:150], phone


def _items_text(items: list) -> str:
    parts = [f"{int(_money(i.get('quantity')))} x {i.get('title') or i.get('name') or 'Item'}" for i in items[:3]]
    more = len(items) - 3
    return ", ".join(parts) + (f" +{more} more" if more > 0 else "")


def on_checkout(store: ShopifyStore, d: dict) -> ShopifyCheckout | None:
    org = store.organization
    if not (d.get("id") or d.get("token") or d.get("cart_token")):
        return None  # cannot tell checkouts apart without an id
    name, phone = _person(d)
    accepts = bool(d.get("buyer_accepts_marketing") or d.get("buyer_accepts_sms_marketing")
                   or ((d.get("customer") or {}).get("accepts_marketing")))
    obj, _ = ShopifyCheckout.objects.update_or_create(
        organization=org, checkout_id=str(d.get("id") or d.get("token") or d.get("cart_token") or "")[:40],
        defaults={
            "token": str(d.get("token") or d.get("cart_token") or "")[:80], "name": name, "phone": phone,
            "email": str(d.get("email") or "")[:200], "accepts_marketing": accepts, "total": _money(d.get("total_price")),
            "currency": str(d.get("currency") or d.get("presentment_currency") or "INR")[:3],
            "items": [{"title": i.get("title", ""), "quantity": i.get("quantity", 1), "price": str(i.get("price", "")),
                       "sku": i.get("sku", "")} for i in (d.get("line_items") or [])][:50],
            "recovery_url": str(d.get("abandoned_checkout_url") or "")[:600],
            "shop_updated_at": parse_datetime(str(d.get("updated_at") or "")) or timezone.now(),
            "completed_at": parse_datetime(str(d.get("completed_at") or "")) if d.get("completed_at") else None,
        },
    )
    return obj


def _match_products(org, lines: list):
    from apps.catalog.models import Product, ProductBarcode

    skus = {str(li.get("sku") or "").strip() for li in lines if li.get("sku")}
    from django.db.models import Q

    q = Q()
    for s_ in skus:
        q |= Q(sku__iexact=s_)
    by_sku = {p.sku.lower(): p for p in Product.objects.filter(q, organization=org, status="active").select_related("base_unit")} if skus else {}
    if len(by_sku) < len(skus):
        for b in ProductBarcode.objects.filter(organization=org, barcode__in=list(skus)).select_related("product__base_unit"):
            by_sku.setdefault(b.barcode.lower(), b.product)
    matched, unmatched = [], []
    for li in lines:
        p = by_sku.get(str(li.get("sku") or "").strip().lower())
        entry = {"title": li.get("title") or li.get("name") or "", "sku": li.get("sku") or "", "quantity": li.get("quantity", 1),
                 "price": str(li.get("price", ""))}
        (matched if p else unmatched).append((p, li) if p else entry)
    return matched, unmatched


def _customer(org, name: str, phone: str, email: str, accepts: bool):
    from apps.customers.models import Customer

    c = Customer.objects.filter(organization=org, phone=phone).first() if phone else None
    if c is None:
        c = Customer.objects.create(organization=org, name=name or phone or "Shopify customer", phone=phone, email=email[:254],
                                    consent_whatsapp=accepts, consent_updated_at=timezone.now() if accepts else None)
    return c


@transaction.atomic
def on_order(store: ShopifyStore, d: dict) -> ShopifyOrder | None:
    from apps.core.money import money
    from apps.portal.models import OnlineOrder, OnlineOrderItem

    org = store.organization
    sid = str(d.get("id", ""))
    if not sid or ShopifyOrder.objects.filter(organization=org, shopify_id=sid).exists():
        return None  # Shopify retries; import once
    name, phone = _person(d)
    accepts = bool(d.get("buyer_accepts_marketing") or (d.get("customer") or {}).get("accepts_marketing"))
    ShopifyCheckout.objects.filter(organization=org, token__in=[t for t in (d.get("checkout_token"), d.get("cart_token")) if t]) \
        .update(completed_at=timezone.now())
    if phone:  # bought another way: no reminder for their open checkouts either
        ShopifyCheckout.objects.filter(organization=org, phone=phone, completed_at__isnull=True).update(completed_at=timezone.now())
    lines = d.get("line_items") or []
    matched, unmatched = _match_products(org, lines)
    order_name = str(d.get("name") or f"#{d.get('order_number', sid)}")
    so = ShopifyOrder(organization=org, shopify_id=sid, name=order_name[:40], customer_name=name, phone=phone,
                      total=_money(d.get("total_price")), financial_status=str(d.get("financial_status") or "")[:30],
                      status_url=str(d.get("order_status_url") or "")[:600], matched_items=len(matched), unmatched_items=unmatched)
    if store.store_id:
        customer = _customer(org, name, phone, str(d.get("email") or ""), accepts)
        ship = d.get("shipping_address") or {}
        address = ", ".join(x for x in [ship.get("address1"), ship.get("address2"), ship.get("city"), ship.get("province"), ship.get("zip")] if x)
        pay = "Paid" if so.financial_status == "paid" else ("Cash on delivery" if "cash" in " ".join(d.get("payment_gateway_names") or []).lower() else so.financial_status.title())
        note = f"Shopify {order_name} · {pay}" + (f" · {len(unmatched)} item(s) not in catalogue" if unmatched else "")
        oo = OnlineOrder(organization=org, store=store.store, customer=customer, number=f"SH-{order_name.lstrip('#')}"[:40],
                         fulfilment=OnlineOrder.Fulfilment.DELIVERY if address else OnlineOrder.Fulfilment.PICKUP,
                         address=address[:1000], note=note[:300], items_total=so.total,
                         history=[{"status": "placed", "at": timezone.now().isoformat(), "by": "shopify"}])
        oo.save()
        OnlineOrderItem.objects.bulk_create([
            OnlineOrderItem(order=oo, product=p, product_name=(li.get("title") or p.name)[:200], unit_code=p.base_unit.code,
                            quantity=_money(li.get("quantity")), unit_price=_money(li.get("price")),
                            line_total=money(_money(li.get("price")) * _money(li.get("quantity"))))
            for p, li in matched
        ])
        so.online_order = oo
    so.save()
    if store.order_enabled and phone:
        so.confirmation_status, so.error = _send(store, store.order_template, phone, {
            "name": name or "there", "order_no": order_name, "amount": f"{so.total:,.2f}", "items": _items_text(lines),
            "link": so.status_url or "", "phone": phone,
        }, f"Shopify order {order_name}")
        so.save(update_fields=["confirmation_status", "error", "updated_at"])
    audit.record("shopify.order", organization=org, entity=so, summary=f"Shopify order {order_name} received (₹{so.total})")
    return so


def on_cancelled(store, d):
    from apps.portal.models import OnlineOrder

    so = ShopifyOrder.objects.filter(organization=store.organization, shopify_id=str(d.get("id", ""))).select_related("online_order").first()
    if so and so.online_order and so.online_order.status not in (OnlineOrder.Status.COMPLETED, OnlineOrder.Status.CANCELLED):
        oo = so.online_order
        oo.status, oo.cancel_reason = OnlineOrder.Status.CANCELLED, f"Cancelled in Shopify ({d.get('cancel_reason') or 'no reason'})"[:200]
        oo.history = [*oo.history, {"status": "cancelled", "at": timezone.now().isoformat(), "by": "shopify"}]
        oo.save(update_fields=["status", "cancel_reason", "history", "updated_at"])


def on_fulfillment(store, d):
    from apps.portal.models import OnlineOrder

    so = ShopifyOrder.objects.filter(organization=store.organization, shopify_id=str(d.get("order_id", ""))).select_related("online_order").first()
    if so is None:
        return
    so.tracking_url = str(d.get("tracking_url") or (d.get("tracking_urls") or [""])[0] or so.status_url)[:600]
    oo = so.online_order
    if oo and oo.status in (OnlineOrder.Status.PLACED, OnlineOrder.Status.CONFIRMED, OnlineOrder.Status.READY):
        oo.status = OnlineOrder.Status.OUT_FOR_DELIVERY
        oo.history = [*oo.history, {"status": "out_for_delivery", "at": timezone.now().isoformat(), "by": "shopify"}]
        oo.save(update_fields=["status", "history", "updated_at"])
    if store.shipped_enabled and so.phone and not so.shipped_status:
        so.shipped_status, so.error = _send(store, store.shipped_template, so.phone, {
            "name": so.customer_name or "there", "order_no": so.name, "amount": f"{so.total:,.2f}", "link": so.tracking_url,
            "phone": so.phone,
        }, f"Shopify {so.name} shipped")
    so.save(update_fields=["tracking_url", "shipped_status", "error", "updated_at"])


def _send(store, tpl, phone, values, label) -> tuple[str, str]:
    from apps.messaging.services import send_automation

    if tpl is None:
        return "skipped", "No WhatsApp template chosen for this message."
    return send_automation(store.organization, tpl, phone, values, label=label)


# ---------------------------------------------------------------- abandoned checkout reminders


def due_checkouts(store: ShopifyStore):
    now = timezone.now()
    qs = ShopifyCheckout.objects.filter(organization=store.organization, completed_at__isnull=True, reminder_sent_at__isnull=True,
                                        shop_updated_at__lte=now - timedelta(minutes=store.cart_delay_minutes),
                                        shop_updated_at__gte=now - REMIND_WITHIN).exclude(phone="")
    return qs.filter(accepts_marketing=True) if store.cart_marketing_only else qs


def send_due_reminders() -> int:
    """Called every minute (job runner / any open screen). Sends at most 50 reminders per store per run."""
    sent = 0
    stores = ShopifyStore.objects.filter(cart_enabled=True, cart_template__isnull=False).exclude(access_token="").select_related(
        "organization", "cart_template")
    for store in stores:
        for c in due_checkouts(store)[:50]:
            # claim it first so two runners never send twice
            if not ShopifyCheckout.objects.filter(pk=c.pk, reminder_sent_at__isnull=True).update(reminder_sent_at=timezone.now()):
                continue
            status, error = _send(store, store.cart_template, c.phone, {
                "name": c.name or "there", "link": c.recovery_url, "amount": f"{c.total:,.2f}", "items": _items_text(c.items),
                "phone": c.phone,
            }, "Shopify abandoned checkout")
            ShopifyCheckout.objects.filter(pk=c.pk).update(reminder_status=status, reminder_error=error)
            sent += status == "sent"
    return sent


def run_jobs_throttled() -> None:
    """Opportunistic runner: open Sharp ERP screens poll the inbox; at most once a minute that sends due reminders."""
    if cache.add("shopify-jobs", 1, 60):
        try:
            send_due_reminders()
        except Exception:  # noqa: BLE001
            log.exception("Shopify reminder job failed")


# ---------------------------------------------------------------- one-click templates

TEMPLATES = {
    "cart": ("Shopify: cart reminder", "MARKETING", "shopify_cart_reminder",
             "Hi {name}! You left some items in your cart at {shop}: {items}. Complete your order here: {link} We have saved them for you.",
             "Reply STOP to unsubscribe"),
    "order": ("Shopify: order confirmed", "UTILITY", "shopify_order_confirmed",
              "Hi {name}, thank you for your order {order_no} at {shop}! Total: Rs {amount}. Track your order here: {link} We will update you when it ships.",
              ""),
    "shipped": ("Shopify: order shipped", "UTILITY", "shopify_order_shipped",
                "Hi {name}, good news! Your order {order_no} from {shop} is on its way. Track it here: {link} Thank you for shopping with us!",
                ""),
}


def create_templates(ctx, request=None) -> dict:
    """Create and submit the three Shopify templates, and use them for the automations."""
    from apps.messaging import meta_templates
    from apps.messaging.models import MessageTemplate

    store = get_store(ctx.organization)
    errors = []
    for key, (name, category, meta_name, body, footer) in TEMPLATES.items():
        tpl = MessageTemplate.objects.filter(organization=ctx.organization, template_name=meta_name).first()
        if tpl is None:
            tpl = MessageTemplate.objects.create(
                organization=ctx.organization, name=name, category=category, language="en", message=body, footer=footer,
                template_name=meta_name, buttons=[{"type": "QUICK_REPLY", "text": "Stop offers"}] if category == "MARKETING" else [])
        if tpl.meta_status in ("DRAFT", "REJECTED", "PAUSED"):
            try:
                meta_templates.submit(ctx, tpl, request=request)
            except ServiceError as e:
                errors.append(f"{name}: {e.detail}")
        setattr(store, f"{key}_template", tpl)
    store.save()
    return {"errors": errors}


def stats(store: ShopifyStore, days: int = 30) -> dict:
    from django.db.models import Count, F, Q, Sum

    since = timezone.now() - timedelta(days=days)
    ck = ShopifyCheckout.objects.filter(organization=store.organization, created_at__gte=since)
    abandoned = ck.filter(Q(completed_at__isnull=True) | Q(reminder_sent_at__isnull=False))
    reminded = ck.filter(reminder_status="sent")
    recovered = reminded.filter(completed_at__isnull=False, completed_at__gt=F("reminder_sent_at"))
    orders = ShopifyOrder.objects.filter(organization=store.organization, created_at__gte=since)
    agg = orders.aggregate(n=Count("id"), total=Sum("total"), unmatched=Count("id", filter=~Q(unmatched_items=[])))
    return {
        "days": days, "abandoned": abandoned.count(), "reminded": reminded.count(), "recovered": recovered.count(),
        "recovered_value": str(recovered.aggregate(s=Sum("total"))["s"] or Decimal("0.00")),
        "orders": agg["n"], "orders_value": str(agg["total"] or Decimal("0.00")), "orders_unmatched": agg["unmatched"],
        "waiting": due_checkouts(store).count() if store.connected else 0,
    }
