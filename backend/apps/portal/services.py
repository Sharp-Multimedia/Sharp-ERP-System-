"""Customer app rules: sign-in with lockout, profile, and online orders.

Every customer can sign in with their mobile number. Until they choose their own password they use
the shop-wide starting password (settings.PORTAL_DEFAULT_PASSWORD, "CB2144"), and the app makes them
change it on first sign-in. Five wrong attempts lock that mobile for 15 minutes.
"""

from datetime import timedelta
from decimal import Decimal

from django.conf import settings
from django.contrib.auth.hashers import check_password, make_password
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import transaction
from django.utils import timezone

from apps.audit import services as audit
from apps.catalog.models import Product
from apps.catalog.services import unit_price
from apps.core.exceptions import ServiceError
from apps.core.money import money, qty
from apps.core.numbering import next_number
from apps.customers.models import Customer, normalize_phone

from .models import CustomerAccount, OnlineOrder, OnlineOrderItem

MAX_ATTEMPTS = 5
LOCK_MINUTES = 15
MAX_LINES = 200


def default_password() -> str:
    return getattr(settings, "PORTAL_DEFAULT_PASSWORD", "CB2144")


def ensure_account(customer) -> CustomerAccount:
    """Every customer has a login; existing customers get one the first time they are touched."""
    account, _ = CustomerAccount.objects.get_or_create(
        customer=customer, defaults={"password": make_password(default_password()), "must_change_password": True}
    )
    return account


def reset_password(ctx, customer, request=None):
    account = ensure_account(customer)
    account.password = make_password(default_password())
    account.must_change_password = True
    account.failed_attempts = 0
    account.locked_until = None
    account.save(update_fields=["password", "must_change_password", "failed_attempts", "locked_until", "updated_at"])
    audit.record("customer.portal_password_reset", request=request, actor=ctx.user, organization=ctx.organization,
                 entity=customer, summary=f"App password reset for {customer.name}")


_BAD = "Wrong mobile number or password."


def authenticate(org, phone, password):
    """Returns the customer, or raises. Same message for unknown mobile and wrong password."""
    normalized = normalize_phone(phone or "")
    customer = Customer.objects.filter(organization=org, phone=normalized, is_active=True).first() if normalized else None
    if customer is None:
        check_password(password, make_password("timing-equaliser"))  # don't reveal who is a customer by timing
        raise ServiceError(_BAD, code="invalid_credentials", status_code=401)
    # Errors are raised after the block, so the failed-attempt count is committed, not rolled back
    error = None
    with transaction.atomic():
        account = CustomerAccount.objects.select_for_update().filter(customer=customer).first() or ensure_account(customer)
        now = timezone.now()
        if account.locked_until and account.locked_until > now:
            minutes = max(1, int((account.locked_until - now).total_seconds() // 60) + 1)
            error = ServiceError(f"Too many wrong attempts. Try again in {minutes} minutes.", code="locked", status_code=429)
        elif not check_password(password, account.password):
            account.failed_attempts += 1
            if account.failed_attempts >= MAX_ATTEMPTS:
                account.locked_until = now + timedelta(minutes=LOCK_MINUTES)
                account.failed_attempts = 0
            account.save(update_fields=["failed_attempts", "locked_until", "updated_at"])
            error = ServiceError(_BAD, code="invalid_credentials", status_code=401)
        else:
            account.failed_attempts = 0
            account.locked_until = None
            account.last_login = now
            account.save(update_fields=["failed_attempts", "locked_until", "last_login", "updated_at"])
    if error is not None:
        raise error
    return customer, account


def change_password(customer, current, new):
    account = ensure_account(customer)
    if not check_password(current, account.password):
        raise ServiceError("Current password is wrong.", code="wrong_password", details={"current": ["Wrong password."]})
    if new == default_password():
        raise ServiceError("Choose a password different from the starting one.", code="weak_password",
                           details={"new": ["Different from the starting password."]})
    try:
        validate_password(new)
    except DjangoValidationError as e:
        raise ServiceError(" ".join(e.messages), code="weak_password", details={"new": e.messages}) from None
    account.password = make_password(new)
    account.must_change_password = False
    account.save(update_fields=["password", "must_change_password", "updated_at"])


# ---------------------------------------------------------------- online orders


def _history(order, status, by):
    order.history = [*order.history, {"status": status, "at": timezone.now().isoformat(), "by": by}]


@transaction.atomic
def place_order(customer, *, store, items, fulfilment, address="", note=""):
    """items: [{product, quantity}]. Prices are the shop's current prices; the bill is made at the counter."""
    org = customer.organization
    if store.organization_id != org.pk or not store.is_active:
        raise ServiceError("This store is not taking orders.", code="invalid_store")
    if not items:
        raise ServiceError("Add at least one item.", code="empty_order")
    if len(items) > MAX_LINES:
        raise ServiceError(f"An order can have at most {MAX_LINES} items.", code="too_many_items")
    if fulfilment == OnlineOrder.Fulfilment.DELIVERY and not (address or customer.address).strip():
        raise ServiceError("Add a delivery address.", code="address_required", details={"address": ["Required for delivery."]})

    products = {p.pk: p for p in Product.objects.filter(organization=org, status="active",
                                                      pk__in=[i["product"].pk for i in items]).select_related("base_unit")}
    order = OnlineOrder(organization=org, store=store, customer=customer, fulfilment=fulfilment,
                        address=(address or customer.address if fulfilment == OnlineOrder.Fulfilment.DELIVERY else "")[:1000],
                        note=note[:300], number=next_number(org, "ONL", prefix="ON"))
    lines, total = [], Decimal("0")
    for it in items:
        p = products.get(it["product"].pk)
        if p is None:
            raise ServiceError("One of the items is no longer sold.", code="inactive_product")
        q = qty(it["quantity"])
        if q <= 0:
            raise ServiceError("Quantity must be more than zero.", code="invalid_quantity")
        price = unit_price(p, store=store)
        line = money(price * q)
        total += line
        lines.append(OnlineOrderItem(order=order, product=p, product_name=p.name, unit_code=p.base_unit.code,
                                     quantity=q, unit_price=price, line_total=line))
    order.items_total = total
    _history(order, OnlineOrder.Status.PLACED, "customer")
    order.save()
    OnlineOrderItem.objects.bulk_create(lines)
    audit.record("online_order.placed", organization=org, store=store, entity=order,
                 summary=f"Online order {order.number} by {customer.name} (₹{total})")
    return order


def cancel_by_customer(customer, order, reason=""):
    if order.customer_id != customer.pk:
        raise ServiceError("Order not found.", status_code=404)
    if order.status != OnlineOrder.Status.PLACED:
        raise ServiceError("The shop has already started on this order. Please call the shop to cancel.",
                           code="cannot_cancel")
    order.status = OnlineOrder.Status.CANCELLED
    order.cancel_reason = (reason or "Cancelled by customer")[:200]
    _history(order, OnlineOrder.Status.CANCELLED, "customer")
    order.save(update_fields=["status", "cancel_reason", "history", "updated_at"])
    return order


# Allowed next steps for staff
FLOW = {
    "placed": {"confirmed", "cancelled"},
    "confirmed": {"ready", "cancelled"},
    "ready": {"out_for_delivery", "completed", "cancelled"},
    "out_for_delivery": {"completed", "cancelled"},
    "completed": set(),
    "cancelled": set(),
}


def update_status(ctx, order, status, *, reason="", invoice=None, request=None):
    ctx.require(order.store, "pos.sell")
    # Billing an order at the POS jumps it straight to ready (delivery) or completed (pickup)
    billed_jump = invoice is not None and status in ("ready", "completed") and order.status not in ("completed", "cancelled")
    if not billed_jump and status not in FLOW.get(order.status, set()):
        raise ServiceError(f"Cannot move an order from {order.get_status_display()} to {status}.", code="invalid_transition")
    if status == "out_for_delivery" and order.fulfilment != OnlineOrder.Fulfilment.DELIVERY:
        raise ServiceError("This order is a store pickup.", code="invalid_transition")
    if invoice is not None:
        if invoice.organization_id != order.organization_id:
            raise ServiceError("Bill not found.", status_code=404)
        order.invoice = invoice
    order.status = status
    order.handled_by = ctx.user
    if status == "cancelled":
        order.cancel_reason = (reason or "Cancelled by shop")[:200]
    _history(order, status, ctx.user.full_name or "shop")
    order.save(update_fields=["status", "handled_by", "cancel_reason", "invoice", "history", "updated_at"])
    audit.record("online_order.status", request=request, actor=ctx.user, organization=ctx.organization,
                 store=order.store, entity=order, summary=f"Online order {order.number}: {order.get_status_display()}")
    return order
