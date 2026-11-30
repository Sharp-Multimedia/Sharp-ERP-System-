"""GoKwik checkout: abandoned carts sent by GoKwik's "Abandoned Cart Configure Webhooks" (provider: Custom).

GoKwik replaces Shopify's checkout, so Shopify never sees these carts. GoKwik posts each abandoned cart to our
URL with the X-API-KEY header we generated; we store it as a ShopifyCheckout ("gk-<id>") so the same WhatsApp
reminder, "Recent checkouts" list and recovery stats apply. GoKwik's field names are not fixed here: the reader
looks for the usual keys anywhere in the event, and the last raw event is kept so the mapping can be checked.
"""

import secrets
from decimal import Decimal, InvalidOperation

from django.utils import timezone
from django.utils.dateparse import parse_datetime

from .models import ShopifyCheckout, ShopifyStore

PHONE_KEYS = ("phone", "mobile", "phone_number", "mobile_number", "customer_phone", "customer_mobile", "contact", "msisdn")
NAME_KEYS = ("firstname", "first_name", "customer_name", "full_name", "name")
LAST_NAME_KEYS = ("lastname", "last_name")
EMAIL_KEYS = ("email", "customer_email")
TOTAL_KEYS = ("total_price", "cart_total", "total_amount", "grand_total", "order_value", "cart_value", "total",
              "items_subtotal_price", "subtotal_price", "amount")
LINK_KEYS = ("kwik_link", "kwiklink", "abc_link", "abandoned_checkout_url", "abc_url", "recovery_url", "recovery_link",
             "checkout_url", "cart_url", "abandoned_cart_url", "checkout_link", "link", "url")
ID_KEYS = ("cart_id", "checkout_id", "abandoned_cart_id", "request_id", "token", "cart_token", "id")
ITEM_LIST_KEYS = ("line_items", "items", "products", "cart_items", "lineItems")
CONSENT_KEYS = ("accepts_marketing", "whatsapp_optin", "whatsapp_opt_in", "wa_optin", "marketing_consent", "buyer_accepts_marketing", "opt_in")
DONE_STATUSES = {"completed", "converted", "order_placed", "ordered", "recovered", "success"}


def new_key() -> str:
    return secrets.token_urlsafe(32)


def _find(data, keys, *, depth=0):
    """First non-empty value for any of `keys`, searching nested dicts (and the first element of lists)."""
    if depth > 4:
        return None
    if isinstance(data, dict):
        lowered = {str(k).lower(): v for k, v in data.items()}
        for k in keys:
            v = lowered.get(k.lower())
            if v not in (None, "", [], {}) and not isinstance(v, (dict, list)):
                return v
        for v in data.values():
            if isinstance(v, (dict, list)):
                found = _find(v, keys, depth=depth + 1)
                if found not in (None, ""):
                    return found
    elif isinstance(data, list) and data:
        return _find(data[0], keys, depth=depth + 1)
    return None


def _find_list(data, keys, depth=0):
    if depth > 4 or not isinstance(data, dict):
        return []
    for k, v in data.items():
        if str(k) in keys and isinstance(v, list):
            return v
    for v in data.values():
        if isinstance(v, dict):
            found = _find_list(v, keys, depth + 1)
            if found:
                return found
    return []


def _money(v) -> Decimal:
    try:
        d = Decimal(str(v).replace(",", "").replace("₹", "").strip() or "0")
    except InvalidOperation:
        return Decimal("0.00")
    return d.quantize(Decimal("0.01"))


def parse(event: dict) -> dict:
    """GoKwik event -> the fields we keep for a checkout."""
    from .services import _phone

    data = event.get("data") if isinstance(event.get("data"), dict) else event
    person = next((data[k] for k in ("customer", "user", "shipping_address", "billing_address", "address")
                   if isinstance(data.get(k), dict) and _find(data[k], PHONE_KEYS + NAME_KEYS)), {})
    who = {**{k: v for k, v in data.items() if not isinstance(v, (dict, list))}, **person}
    first = _find(who, NAME_KEYS) or ""
    last = _find(who, LAST_NAME_KEYS) or ""
    name = f"{first} {last}".strip() if last and str(last) not in str(first) else str(first)
    items = []
    for it in _find_list(data, ITEM_LIST_KEYS)[:50]:
        if isinstance(it, dict):
            items.append({"title": str(it.get("title") or it.get("name") or it.get("product_name") or it.get("product_title") or "Item")[:120],
                          "quantity": it.get("quantity") or it.get("qty") or 1,
                          "price": str(it.get("price") or it.get("final_price") or it.get("unit_price") or ""),
                          "sku": str(it.get("sku") or it.get("variant_sku") or "")})
    status = str(_find(data, ("status", "cart_status", "event", "event_type")) or "").lower()
    consent = _find(data, CONSENT_KEYS)
    return {
        "id": str(_find(data, ID_KEYS) or "")[:36],
        "phone": _phone(_find(who, PHONE_KEYS) or _find(data, PHONE_KEYS)),
        "name": name[:150],
        "email": str(_find(who, EMAIL_KEYS) or _find(data, EMAIL_KEYS) or "")[:200],
        "total": _money(_find(data, TOTAL_KEYS)),
        "items": items,
        "link": str(_find(data, LINK_KEYS) or "")[:600],
        "completed": status in DONE_STATUSES or bool(_find(data, ("order_id", "shopify_order_id", "order_number"))),
        "accepts_marketing": str(consent).lower() in ("true", "1", "yes", "y") if consent is not None else False,
        "updated_at": parse_datetime(str(_find(data, ("updated_at", "created_at", "timestamp")) or "")) or timezone.now(),
    }


def on_event(store: ShopifyStore, event: dict) -> ShopifyCheckout | None:
    ShopifyStore.objects.filter(pk=store.pk).update(gokwik_last_at=timezone.now(), gokwik_last_payload=event)
    f = parse(event)
    if not f["phone"] and not f["id"]:
        return None  # GoKwik "Send test" without data, or an event we cannot use
    checkout_id = f"gk-{f['id'] or f['phone']}"[:40]
    obj, _ = ShopifyCheckout.objects.update_or_create(
        organization=store.organization, checkout_id=checkout_id,
        defaults={"token": "", "name": f["name"], "phone": f["phone"], "email": f["email"], "accepts_marketing": f["accepts_marketing"],
                  "total": f["total"], "currency": "INR", "items": f["items"], "recovery_url": f["link"],
                  "shop_updated_at": f["updated_at"],
                  **({"completed_at": timezone.now()} if f["completed"] else {})},
    )
    return obj
