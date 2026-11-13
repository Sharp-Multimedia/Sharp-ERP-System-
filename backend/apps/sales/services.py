"""POS business operations.

Checkout is idempotent on the POS-generated `client_uuid`: replaying the same bill (retries,
offline sync after a timeout) returns the original invoice and never moves stock twice.

Online bills are strict: stale prices, unauthorised discounts, credit over limit and
insufficient stock are refused so the cashier can fix the cart. Offline bills already
happened at the counter, so they are accepted and flagged `needs_review` with the reasons.
"""

import hashlib
import hmac
import json
import re
import uuid
from datetime import timedelta
from decimal import Decimal

from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import IntegrityError, transaction
from django.db.models import F, Q, Sum, Value
from django.db.models.functions import Greatest
from django.utils import timezone

from apps.audit import services as audit
from apps.catalog.models import Product, StoreProductSettings
from apps.catalog.services import to_base_quantity, unit_price
from apps.core.exceptions import ServiceError
from apps.core.money import ZERO, money, qty
from apps.core.numbering import fiscal_year, next_number
from apps.customers import services as customers
from apps.customers.models import Customer, CustomerLedgerEntry, normalize_phone
from apps.inventory import services as inv
from apps.inventory.models import MovementType
from apps.tenancy.models import BillingCounter, Device

from . import pricing
from .models import (
    CashierShift,
    Invoice,
    InvoiceItem,
    InvoiceItemAllocation,
    Payment,
    PaymentGatewayConfig,
    Promotion,
    SalesReturn,
    SalesReturnItem,
    WebhookEvent,
)

LOYALTY_RUPEES_PER_POINT = Decimal("100")
DIGITAL = (Payment.Method.UPI, Payment.Method.CARD, Payment.Method.OTHER)


# ---------------------------------------------------------------- shifts


@transaction.atomic
def open_shift(ctx, *, store, counter, opening_cash, device=None, request=None):
    ctx.require(store, "shift.manage")
    if counter.store_id != store.pk or not counter.is_active:
        raise ServiceError("Choose an active counter in this store.", code="invalid_counter")
    # Billing is done only by counter logins: each counter is opened by the user assigned to it
    if counter.assigned_user_id is None:
        raise ServiceError("This counter has no counter login yet. Create one in Stores → Counters.",
                           code="counter_without_login", status_code=403)
    if counter.assigned_user_id != ctx.user.pk:
        raise ServiceError("Only this counter's own login can bill on it.", code="not_counter_user", status_code=403)
    if device is not None and (device.store_id != store.pk or device.status != Device.Status.ACTIVE):
        raise ServiceError("This device is not active in this store.", code="device_inactive", status_code=403)
    if CashierShift.objects.filter(counter=counter, status="open").exists():
        raise ServiceError("A shift is already open on this counter.", code="counter_busy")
    if CashierShift.objects.filter(cashier=ctx.user, store=store, status="open").exists():
        raise ServiceError("You already have an open shift in this store.", code="shift_already_open")
    try:
        with transaction.atomic():
            shift = CashierShift.objects.create(organization=ctx.organization, store=store, counter=counter, device=device,
                                                cashier=ctx.user, opening_cash=money(opening_cash))
    except IntegrityError:
        raise ServiceError("A shift is already open on this counter.", code="counter_busy") from None
    audit.record("shift.opened", request=request, actor=ctx.user, organization=ctx.organization, store=store,
                 entity=shift, summary=f"Shift opened on {counter.code} with ₹{shift.opening_cash}")
    return shift


def shift_totals(shift) -> dict:
    """Live totals for a shift (also frozen into `summary` at closing)."""
    pay = Payment.objects.filter(shift=shift)
    by_method = {}
    for m in Payment.Method.values:
        sales = pay.filter(kind="sale", method=m, status="confirmed").aggregate(s=Sum("amount"))["s"] or ZERO
        pending = pay.filter(kind="sale", method=m, status="pending").aggregate(s=Sum("amount"))["s"] or ZERO
        refunds = pay.filter(kind="refund", method=m, status="confirmed").aggregate(s=Sum("amount"))["s"] or ZERO
        by_method[m] = {"sales": str(sales), "pending": str(pending), "refunds": str(refunds)}
    invoices = Invoice.objects.filter(shift=shift)
    completed = invoices.filter(status="completed")
    collections = shift.collections.all()
    cash_collections = collections.filter(method="cash").aggregate(s=Sum("amount"))["s"] or ZERO
    cash_sales = Decimal(by_method["cash"]["sales"])
    cash_refunds = Decimal(by_method["cash"]["refunds"])
    return {
        "invoice_count": completed.count(),
        "cancelled_count": invoices.filter(status="cancelled").count(),
        "gross_sales": str(completed.aggregate(s=Sum("grand_total"))["s"] or ZERO),
        "credit_sales": str(completed.aggregate(s=Sum("credit_total"))["s"] or ZERO),
        "discounts": str(completed.aggregate(s=Sum("discount_total"))["s"] or ZERO),
        "by_method": by_method,
        "collections": str(collections.aggregate(s=Sum("amount"))["s"] or ZERO),
        "cash_collections": str(cash_collections),
        "returns_count": shift.returns.filter(status="completed").count(),
        "expected_cash": str(shift.opening_cash + cash_sales + cash_collections - cash_refunds),
    }


@transaction.atomic
def close_shift(ctx, shift, *, counted_cash, note="", request=None):
    shift = CashierShift.objects.select_for_update().get(pk=shift.pk)
    if shift.status != CashierShift.Status.OPEN:
        raise ServiceError("This shift is already closed.", code="shift_closed")
    if shift.cashier_id != ctx.user.pk and "shift.view_all" not in ctx.permissions_for_store(shift.store):
        raise ServiceError("Only the cashier or a manager can close this shift.", code="permission_denied", status_code=403)
    totals = shift_totals(shift)
    expected = Decimal(totals["expected_cash"])
    shift.counted_cash = money(counted_cash)
    shift.expected_cash = expected
    shift.variance = shift.counted_cash - expected
    shift.status, shift.closed_at, shift.closed_by = CashierShift.Status.CLOSED, timezone.now(), ctx.user
    shift.closing_note, shift.summary = note, totals
    shift.save()
    audit.record("shift.closed", request=request, actor=ctx.user, organization=ctx.organization, store=shift.store,
                 entity=shift, summary=f"Shift closed: expected ₹{expected}, counted ₹{shift.counted_cash}",
                 changes={"variance": str(shift.variance)})
    return shift


# ---------------------------------------------------------------- promotions


def active_promotions(store, at=None):
    at = at or timezone.now()
    return (
        Promotion.objects.filter(organization_id=store.organization_id, is_active=True, starts_at__lte=at, ends_at__gte=at)
        .filter(Q(stores__isnull=True) | Q(stores=store))
        .distinct()
    )


def best_promotion(promos, product, gross, quantity):
    best, best_d = None, ZERO
    for p in promos:
        if p.scope == "product" and p.product_id != product.pk:
            continue
        if p.scope == "category" and p.category_id not in (product.category_id, getattr(product.category, "parent_id", None)):
            continue
        if quantity < p.min_quantity:
            continue
        d = pricing.promotion_discount(p.kind, p.value, gross, quantity)
        if d > best_d:
            best, best_d = p, d
    return best, best_d


# ---------------------------------------------------------------- checkout

INVOICE_NUMBER_RE = re.compile(r"^(?P<prefix>.+)-(?P<fy>\d{4})-(?P<seq>\d{1,8})$")


def expected_number_prefix(store, device):
    return f"{store.code}-{device.code}"


def _resolve_device(ctx, store, identifier):
    device = Device.objects.filter(organization=ctx.organization, identifier=identifier).first()
    if device is None or device.status != Device.Status.ACTIVE:
        raise ServiceError("This device is not registered or has been revoked.", code="device_inactive", status_code=403)
    if device.store_id != store.pk:
        raise ServiceError("This device belongs to another store.", code="device_wrong_store", status_code=403)
    return device


def _check_number(number, store, device):
    m = INVOICE_NUMBER_RE.match(number or "")
    if not m or m["prefix"] != expected_number_prefix(store, device):
        raise ServiceError(f"Invoice number must look like {expected_number_prefix(store, device)}-FY-000001.",
                           code="invalid_invoice_number")
    return int(m["seq"])


def _customer_for_phone(ctx, name, phone, request=None):
    """Attach the bill to the customer with this mobile, creating one on first purchase.

    Returns None (the typed name/phone stay on the bill as text) when the number is invalid or the
    cashier may not create customers.
    """
    normalized = normalize_phone(phone)
    if not normalized:
        return None
    existing = Customer.objects.filter(organization=ctx.organization, phone=normalized).first()
    if existing is not None or not ctx.has("customer.manage"):
        return existing
    try:
        with transaction.atomic():
            return customers.create_customer(ctx, {"name": name or normalized, "phone": normalized}, request=request)
    except IntegrityError:
        # Another counter created this mobile at the same moment
        return Customer.objects.filter(organization=ctx.organization, phone=normalized).first()
    except (DjangoValidationError, ServiceError):
        return None


def checkout(ctx, data, *, request=None) -> tuple[Invoice, bool]:
    """Create an invoice from a POS cart. Returns (invoice, created)."""
    existing = Invoice.objects.filter(organization=ctx.organization, client_uuid=data["client_uuid"]).first()
    if existing is not None:
        return existing, False
    try:
        with transaction.atomic():
            return _checkout(ctx, data, request=request), True
    except IntegrityError:
        # Same bill arriving twice at once: the other request won; return its invoice.
        existing = Invoice.objects.filter(organization=ctx.organization, client_uuid=data["client_uuid"]).first()
        if existing is None:
            raise ServiceError("This invoice number is already used. Resync the device.", code="duplicate_invoice_number",
                               status_code=409) from None
        return existing, False


def _checkout(ctx, data, *, request=None, revision_of=None) -> Invoice:
    """`revision_of`: the (already cancelled) bill being corrected. The new bill stays in that bill's
    counter/shift/device series and cashier, so counter-wise sales keep adding up."""
    offline = bool(data.get("offline"))
    store = data["store"]
    ctx.require(store, "pos.sell")
    perms = ctx.permissions_for_store(store)
    review: list[dict] = []

    device = revision_of.device if revision_of is not None else _resolve_device(ctx, store, data["device"])
    counter: BillingCounter = data["counter"]
    if counter.store_id != store.pk:
        raise ServiceError("Counter belongs to another store.", code="invalid_counter")
    shift: CashierShift = data["shift"]
    if shift.store_id != store.pk or shift.counter_id != counter.pk:
        raise ServiceError("Shift does not match this counter.", code="invalid_shift")
    if revision_of is None:
        if shift.status != "open":
            if not offline:
                raise ServiceError("Open a shift before billing.", code="shift_not_open")
            review.append({"code": "shift_closed", "message": "Synced after the shift was closed."})
        if shift.cashier_id != ctx.user.pk and not offline:
            raise ServiceError("This shift belongs to another cashier.", code="invalid_shift", status_code=403)
    original_prices = {
        (i.product_id, i.unit_id): i.unit_price for i in (revision_of.items.all() if revision_of is not None else [])
    }

    seq = _check_number(data["number"], store, device)
    customer: Customer | None = data.get("customer")
    if customer is not None and customer.organization_id != ctx.organization.pk:
        raise ServiceError("Customer not found.", code="invalid_customer")
    typed_name = (data.get("customer_name") or "").strip()[:150]
    typed_phone = (data.get("customer_phone") or "").strip()[:16]
    if customer is None and typed_phone:
        customer = _customer_for_phone(ctx, typed_name, typed_phone, request)

    billed_at = data.get("billed_at") or timezone.now()
    if billed_at > timezone.now() + timedelta(minutes=10):
        raise ServiceError("Bill time is in the future; check the device clock.", code="invalid_billed_at")
    promos = list(active_promotions(store, billed_at))

    # ---- lines: prices, units, discounts
    items = data["items"]
    if not items:
        raise ServiceError("A bill needs at least one item.", code="empty_bill")
    products = {
        p.pk: p for p in Product.objects.filter(organization=ctx.organization, pk__in=[i["product"].pk for i in items])
        .select_related("base_unit", "tax_rate", "category").prefetch_related("translations", "conversions")
    }
    store_settings = {s.product_id: s for s in StoreProductSettings.objects.filter(store=store, product_id__in=products)}
    line_inputs, prepared = [], []
    manual_discount = False
    for idx, it in enumerate(items, start=1):
        product = products[it["product"].pk]
        unit = it.get("unit") or product.base_unit
        if product.status != "active":
            (review.append if offline else _raise)({"code": "inactive_product", "message": f"{product.name} is not active."})
        factor = Decimal("1") if unit.pk == product.base_unit_id else next(
            (c.factor for c in product.conversions.all() if c.unit_id == unit.pk), None)
        if factor is None:
            raise ServiceError(f"{product.name} cannot be sold in {unit.code}.", code="invalid_unit")
        quantity = qty(it["quantity"])
        base_qty = to_base_quantity(quantity, factor, product.base_unit)
        server_price = unit_price(product, store=store, unit=unit, store_settings=store_settings.get(product.pk))
        price = money(it["unit_price"]) if it.get("unit_price") is not None else server_price
        if revision_of is not None and price != server_price:
            # Correcting a bill: keeping the price it was sold at is fine; any other price is a discount decision.
            if price != original_prices.get((product.pk, unit.pk)) and "pos.discount" not in perms:
                raise ServiceError(f"You may only use the original or current price for {product.name}.",
                                   code="price_not_allowed", status_code=403)
        elif price != server_price:
            if offline:
                review.append({"code": "price_mismatch", "line": idx,
                               "message": f"{product.name}: billed ₹{price}, current price ₹{server_price}."})
            else:
                raise ServiceError(f"The price of {product.name} changed to ₹{server_price}. Refresh prices.",
                                   code="price_changed", status_code=409,
                                   details={"product": str(product.pk), "price": str(server_price)})
        gross = pricing.r2(price * quantity)
        manual = money(it.get("discount") or 0)
        promo, promo_d = (None, ZERO) if manual else best_promotion(promos, product, gross, quantity)
        if manual:
            manual_discount = True
        prepared.append({"product": product, "unit": unit, "factor": factor, "quantity": quantity, "base_qty": base_qty,
                         "price": price, "promotion": promo, "line_no": it.get("line_no") or idx,
                         "serials": inv.clean_serials(it.get("serials") or [])})
        line_inputs.append(pricing.LineInput(unit_price=price, quantity=quantity, tax_rate=product.tax_rate.rate,
                                             cess_rate=product.tax_rate.cess_rate, line_discount=manual or promo_d,
                                             price_includes_tax=product.price_includes_tax))

    bill_discount = money(data.get("bill_discount") or 0)
    if (manual_discount or bill_discount) and "pos.discount" not in perms:
        if not offline:
            raise ServiceError("You are not allowed to give discounts.", code="discount_not_allowed", status_code=403)
        review.append({"code": "unauthorised_discount", "message": "Discount given without discount permission."})

    pos_state = (customer.state_code if customer and customer.gstin and customer.state_code else store.state_code) or ""
    interstate = bool(customer and customer.gstin and customer.state_code and store.state_code
                      and customer.state_code != store.state_code)
    results, totals = pricing.compute(line_inputs, bill_discount=bill_discount, interstate=interstate,
                                      round_total=store.round_invoice_total)
    client_total = data.get("client_total")
    if client_total is not None and money(client_total) != totals.grand_total:
        if offline:
            review.append({"code": "total_mismatch",
                           "message": f"Device showed ₹{money(client_total)}, server computed ₹{totals.grand_total}."})
        else:
            raise ServiceError(f"Bill total should be ₹{totals.grand_total}. Refresh and try again.",
                               code="total_mismatch", status_code=409, details={"grand_total": str(totals.grand_total)})

    # ---- payments
    payments = data.get("payments") or []
    if not payments and data.get("pay_method"):
        # Revised bill: one payment of whatever the corrected total comes to.
        payments = [{"method": data["pay_method"], "amount": totals.grand_total}]
    tendered = money(data.get("cash_tendered") or 0)
    paid_sum = sum((money(p["amount"]) for p in payments), ZERO)
    credit = money(data.get("credit_amount") or 0)
    if paid_sum + credit != totals.grand_total:
        raise ServiceError(f"Payments (₹{paid_sum}) and credit (₹{credit}) must add up to ₹{totals.grand_total}.",
                           code="payment_mismatch", details={"grand_total": str(totals.grand_total)})
    cash_due = sum((money(p["amount"]) for p in payments if p["method"] == "cash"), ZERO)
    if tendered and tendered < cash_due:
        raise ServiceError("Cash given is less than the cash amount.", code="insufficient_cash")
    if credit:
        if "pos.credit_sale" not in perms:
            if not offline:
                raise ServiceError("You are not allowed to make credit sales.", code="credit_not_allowed", status_code=403)
            review.append({"code": "unauthorised_credit", "message": "Credit sale without credit permission."})
        if customer is None:
            raise ServiceError("Enter the customer's mobile number to keep the balance on their account.",
                               code="customer_required")
        if not customer.credit_allowed and "pos.credit_sale" in perms:
            # Someone allowed to give credit is doing so: open this customer's credit account.
            Customer.objects.filter(pk=customer.pk).update(credit_allowed=True)
            customer.credit_allowed = True
            audit.record("customer.credit_enabled", request=request, actor=ctx.user, organization=ctx.organization,
                         store=store, entity=customer, summary=f"Credit enabled for {customer.name} at billing")
        try:
            customers.check_credit(customer, credit)
        except ServiceError as e:
            if not offline or e.get_codes() == "customer_required":
                raise
            review.append({"code": e.get_codes(), "message": str(e.detail)})

    # ---- stock (FEFO)
    allocations = []
    revised_serials = {}
    if revision_of is not None:  # a corrected bill re-sells the same units unless new serials were given
        for old in revision_of.items.all():
            revised_serials.setdefault(old.product_id, []).extend(old.serial_numbers or [])
    for prep in prepared:
        if prep["product"].track_serials:
            serials = prep["serials"] or revised_serials.get(prep["product"].pk, [])[: int(prep["base_qty"])]
            try:
                if prep["base_qty"] != int(prep["base_qty"]) or len(serials) != int(prep["base_qty"]) or len(set(serials)) != len(serials):
                    raise ServiceError(f"Scan the IMEI / serial number of each {prep['product'].name} sold.",
                                       code="serial_required", details={"product": str(prep["product"].pk)})
                allocations.append(inv.allocate_serials(store, prep["product"], serials))
                prep["serials"] = serials
                continue
            except ServiceError as e:
                if not offline:
                    raise
                review.append({"code": e.get_codes(), "line": prep["line_no"], "message": str(e.detail)})
                prep["serials"] = serials
        allocs, shortage = inv.allocate_fefo(store, prep["product"], prep["base_qty"])
        if shortage > 0:
            if not offline and not store.allow_negative_stock:
                raise ServiceError(
                    f"Not enough stock of {prep['product'].name}: {(prep['base_qty'] - shortage).normalize()} available.",
                    code="insufficient_stock", status_code=409,
                    details={"product": str(prep["product"].pk), "available": str(prep["base_qty"] - shortage)},
                )
            if not store.allow_negative_stock:
                review.append({"code": "stock_conflict", "line": prep["line_no"],
                               "message": f"{prep['product'].name}: sold {shortage.normalize()} more than in stock."})
            # Book the shortfall on the last batch drawn (or the default one) as a single allocation.
            if allocs:
                batch, taken = allocs[-1]
                allocs = [*allocs[:-1], (batch, taken + shortage)]
            else:
                allocs = [(inv.default_batch(store, prep["product"]), shortage)]
        allocations.append(allocs)

    # ---- persist
    invoice = Invoice.objects.create(
        organization=ctx.organization, store=store, counter=counter, shift=shift, device=device,
        cashier=revision_of.cashier if revision_of is not None else ctx.user, revised_from=revision_of,
        customer=customer, client_uuid=data["client_uuid"], number=data["number"], billed_at=billed_at, is_offline=offline,
        customer_name=customer.name if customer else typed_name, customer_phone=customer.phone if customer else typed_phone,
        customer_gstin=customer.gstin if customer else "", place_of_supply=pos_state, is_interstate=interstate,
        items_total=totals.items_total, discount_total=totals.discount_total, bill_discount=bill_discount,
        taxable_total=totals.taxable_total, cgst_total=totals.cgst_total, sgst_total=totals.sgst_total,
        igst_total=totals.igst_total, cess_total=totals.cess_total, round_off=totals.round_off,
        grand_total=totals.grand_total, credit_total=credit, cash_tendered=tendered,
        change_given=max(tendered - cash_due, ZERO) if tendered else ZERO, notes=(data.get("notes") or "")[:300],
        needs_review=bool(review), review_notes=review,
    )
    postings, cost_total = [], ZERO
    for prep, res, li, allocs in zip(prepared, results, line_inputs, allocations, strict=True):
        p = prep["product"]
        line_cost = sum((money(q * b.cost_price) for b, q in allocs), ZERO)
        cost_total += line_cost
        item = InvoiceItem.objects.create(
            invoice=invoice, line_no=prep["line_no"], product=p, product_name=p.name,
            product_names={t.language: t.name for t in p.translations.all()}, sku=p.sku, hsn_code=p.hsn_code,
            serial_numbers=prep.get("serials") or [], warranty_months=p.warranty_months if p.track_serials else 0,
            unit=prep["unit"], unit_code=prep["unit"].code, factor=prep["factor"], quantity=prep["quantity"],
            base_quantity=prep["base_qty"], unit_price=prep["price"], mrp=p.mrp, price_includes_tax=p.price_includes_tax,
            line_discount=li.line_discount, promotion=prep["promotion"], bill_discount_share=res.bill_share,
            taxable_amount=res.taxable, tax_rate=li.tax_rate, cess_rate=li.cess_rate, cgst=res.cgst, sgst=res.sgst,
            igst=res.igst, cess=res.cess, line_total=res.total, cost_amount=line_cost,
        )
        for batch, q in allocs:
            InvoiceItemAllocation.objects.create(item=item, batch=batch, base_quantity=q, unit_cost=batch.cost_price)
            postings.append(inv.Posting(batch, -q, MovementType.SALE, "invoice", str(invoice.pk),
                                        f"sale:{invoice.pk}:{item.pk}:{batch.pk}", unit_cost=batch.cost_price,
                                        reason=f"Invoice {invoice.number}"))
    inv.post(postings, actor=ctx.user, allow_negative=offline or store.allow_negative_stock)

    paid = pending = ZERO
    for p in payments:
        method, amount = p["method"], money(p["amount"])
        # Cash is always confirmed. Card/UPI are confirmed when the cashier verified them on
        # the terminal while online; offline digital payments stay pending until a manager confirms.
        confirmed = method == "cash" or (not offline and p.get("confirmed", True))
        Payment.objects.create(
            organization=ctx.organization, store=store, invoice=invoice, shift=shift, method=method, amount=amount,
            status=Payment.Status.CONFIRMED if confirmed else Payment.Status.PENDING, reference=p.get("reference", "")[:80],
            received_by=ctx.user, confirmed_by=ctx.user if confirmed else None, confirmed_at=timezone.now() if confirmed else None,
        )
        if confirmed:
            paid += amount
        else:
            pending += amount
    if credit:
        customers.ledger_entry(ctx, customer, CustomerLedgerEntry.Kind.CREDIT_SALE, credit, invoice.pk,
                               f"Credit sale {invoice.number}")
    if customer is not None:
        points = (totals.grand_total / LOYALTY_RUPEES_PER_POINT).to_integral_value(rounding="ROUND_FLOOR")
        if points:
            Customer.objects.filter(pk=customer.pk).update(loyalty_points=F("loyalty_points") + points)

    invoice.paid_total, invoice.pending_total, invoice.cost_total = paid, pending, cost_total
    invoice.payment_status = _payment_status(invoice)
    invoice.save(update_fields=["paid_total", "pending_total", "cost_total", "payment_status", "updated_at"])
    Device.objects.filter(pk=device.pk, last_invoice_seq__lt=seq).update(last_invoice_seq=seq, last_seen_at=timezone.now())
    if bill_discount or manual_discount:
        audit.record("invoice.discount", request=request, actor=ctx.user, organization=ctx.organization, store=store,
                     entity=invoice, summary=f"Discount ₹{totals.discount_total} on {invoice.number}")
    from apps.messaging.services import schedule_bill_notification

    schedule_bill_notification(invoice)  # WhatsApp bill (API mode); runs after commit, never blocks the sale
    return invoice


def _raise(issue):
    raise ServiceError(issue["message"], code=issue["code"])


def _payment_status(invoice):
    if invoice.credit_total and not invoice.paid_total and not invoice.pending_total:
        return Invoice.PaymentStatus.CREDIT
    if invoice.pending_total:
        return Invoice.PaymentStatus.PENDING
    if invoice.paid_total + invoice.credit_total < invoice.grand_total:
        return Invoice.PaymentStatus.PARTIAL
    return Invoice.PaymentStatus.CREDIT if invoice.credit_total else Invoice.PaymentStatus.PAID


def next_invoice_number(store, device):
    """What the POS should use next for this device (also used after a reinstall)."""
    return f"{expected_number_prefix(store, device)}-{fiscal_year()}-{device.last_invoice_seq + 1:06d}"


# ---------------------------------------------------------------- cancellation


@transaction.atomic
def cancel_invoice(ctx, invoice, *, reason, request=None, _authorized=False):
    """`_authorized`: the caller already checked the edit rules (revise_invoice)."""
    invoice = Invoice.objects.select_for_update().get(pk=invoice.pk, organization=ctx.organization)
    perms = ctx.permissions_for_store(invoice.store)
    if "pos.cancel" not in perms and not _authorized:
        raise ServiceError("You cannot cancel bills.", code="permission_denied", status_code=403)
    if invoice.status == Invoice.Status.CANCELLED:
        return invoice
    if invoice.returns.exclude(status="rejected").exists():
        raise ServiceError("This bill has returns; cancel is not possible.", code="has_returns")
    if invoice.shift.status != "open" and "pos.refund_approve" not in perms:
        raise ServiceError("The shift is closed; a manager must cancel this bill.", code="manager_required", status_code=403)
    if not reason.strip():
        raise ServiceError("A reason is required.", code="reason_required")
    postings = [
        inv.Posting(a.batch, a.base_quantity, MovementType.SALE_CANCEL, "invoice_cancel", str(invoice.pk),
                    f"cancel:{invoice.pk}:{a.pk}", unit_cost=a.unit_cost, reason=f"Cancelled {invoice.number}: {reason}")
        for item in invoice.items.all() for a in item.allocations.select_related("batch__product__base_unit", "batch__store")
    ]
    inv.post(postings, actor=ctx.user)
    open_shift_for_refund = CashierShift.objects.filter(store=invoice.store, cashier=ctx.user, status="open").first()
    for p in invoice.payments.filter(kind="sale").exclude(status__in=["failed", "refunded"]):
        if p.status == Payment.Status.CONFIRMED:
            Payment.objects.create(organization=ctx.organization, store=invoice.store, invoice=invoice,
                                   shift=open_shift_for_refund or invoice.shift, kind=Payment.Kind.REFUND, method=p.method,
                                   amount=p.amount, status=Payment.Status.CONFIRMED, received_by=ctx.user,
                                   confirmed_by=ctx.user, confirmed_at=timezone.now(),
                                   reference=f"Cancel {invoice.number}")
        p.status = Payment.Status.REFUNDED
        p.save(update_fields=["status", "updated_at"])
    if invoice.credit_total and invoice.customer_id:
        customers.ledger_entry(ctx, invoice.customer, CustomerLedgerEntry.Kind.CANCEL, -invoice.credit_total, invoice.pk,
                               f"Cancelled {invoice.number}")
    if invoice.customer_id:
        # Take back the loyalty points this bill earned (never below zero).
        points = (invoice.grand_total / LOYALTY_RUPEES_PER_POINT).to_integral_value(rounding="ROUND_FLOOR")
        if points:
            Customer.objects.filter(pk=invoice.customer_id).update(
                loyalty_points=Greatest(F("loyalty_points") - points, Value(ZERO)))
    invoice.status, invoice.cancelled_at, invoice.cancelled_by, invoice.cancel_reason = (
        Invoice.Status.CANCELLED, timezone.now(), ctx.user, reason[:300])
    invoice.save(update_fields=["status", "cancelled_at", "cancelled_by", "cancel_reason", "updated_at"])
    audit.record("invoice.cancelled", request=request, actor=ctx.user, organization=ctx.organization, store=invoice.store,
                 entity=invoice, summary=f"Bill {invoice.number} cancelled (₹{invoice.grand_total})", changes={"reason": reason})
    return invoice


# ---------------------------------------------------------------- editing old bills


def _check_can_edit(ctx, invoice):
    """Owner/manager (pos.cancel): any bill. A cashier: only their own bill, on the day it was made."""
    perms = ctx.permissions_for_store(invoice.store)
    if "pos.cancel" in perms:
        return
    if ("pos.sell" in perms and invoice.cashier_id == ctx.user.pk
            and timezone.localtime(invoice.billed_at).date() == timezone.localdate()):
        return
    raise ServiceError("You can edit only your own bills from today. Ask the owner or manager.",
                       code="edit_not_allowed", status_code=403)


@transaction.atomic
def update_invoice_details(ctx, invoice, data, request=None):
    """In-place edits that do not change what was sold: customer, notes, payment method."""
    invoice = Invoice.objects.select_for_update().select_related("store").get(pk=invoice.pk, organization=ctx.organization)
    if invoice.status != Invoice.Status.COMPLETED:
        raise ServiceError("A cancelled bill cannot be edited.", code="invoice_cancelled")
    _check_can_edit(ctx, invoice)
    changes = {}

    if "customer_name" in data or "customer_phone" in data:
        name = (data.get("customer_name", invoice.customer_name) or "").strip()[:150]
        phone = (data.get("customer_phone", invoice.customer_phone) or "").strip()[:16]
        customer = _customer_for_phone(ctx, name, phone, request) if phone else None
        if invoice.credit_total and (customer is None or customer.pk != invoice.customer_id):
            raise ServiceError("The customer of a credit bill cannot change.", code="credit_customer_locked")
        old = (invoice.customer_name, invoice.customer_phone)
        invoice.customer = customer
        invoice.customer_name = customer.name if customer else name
        invoice.customer_phone = customer.phone if customer else phone
        invoice.customer_gstin = customer.gstin if customer else ""
        if old != (invoice.customer_name, invoice.customer_phone):
            changes["customer"] = [" ".join(old).strip(), f"{invoice.customer_name} {invoice.customer_phone}".strip()]

    if "notes" in data and data["notes"] != invoice.notes:
        changes["notes"] = [invoice.notes, data["notes"][:300]]
        invoice.notes = data["notes"][:300]

    method = data.get("payment_method")
    if method:
        sale_payments = list(invoice.payments.filter(kind=Payment.Kind.SALE).exclude(status__in=["failed", "refunded"]))
        if len(sale_payments) != 1:
            raise ServiceError("This bill was paid in parts; edit the bill instead.", code="split_payment")
        payment = sale_payments[0]
        if payment.method != method:
            if payment.shift.status != "open":
                raise ServiceError("The shift is closed, so the payment method can no longer change.",
                                   code="shift_closed")
            changes["payment_method"] = [payment.method, method]
            payment.method = method
            payment.save(update_fields=["method", "updated_at"])

    invoice.save(update_fields=["customer", "customer_name", "customer_phone", "customer_gstin", "notes", "updated_at"])
    if changes:
        audit.record("invoice.edited", request=request, actor=ctx.user, organization=ctx.organization,
                     store=invoice.store, entity=invoice, summary=f"Bill {invoice.number} details edited", changes=changes)
    return invoice


@transaction.atomic
def revise_invoice(ctx, invoice, data, request=None):
    """Changing items/qty/price: cancel the bill (stock back, payments refunded) and issue a corrected bill
    with a new number in the same series, linked via `revised_from`. Returns the new bill."""
    original = Invoice.objects.select_for_update().select_related("store", "counter", "shift", "device", "cashier").get(
        pk=invoice.pk, organization=ctx.organization)
    if original.status != Invoice.Status.COMPLETED:
        raise ServiceError("This bill is already cancelled or revised.", code="invoice_cancelled")
    _check_can_edit(ctx, original)
    store = original.store
    number = next_invoice_number(store, original.device)
    reason = (data.get("reason") or "").strip() or "Bill edited"
    cancel_invoice(ctx, original, reason=f"Revised as {number}: {reason}"[:300], request=request, _authorized=True)
    original.refresh_from_db()
    revised = _checkout(ctx, {
        "client_uuid": uuid.uuid4(),
        "store": store,
        "counter": original.counter,
        "shift": original.shift,
        "device": original.device.identifier,
        "number": number,
        "customer_name": data.get("customer_name", original.customer_name),
        "customer_phone": data.get("customer_phone", original.customer_phone),
        "items": data["items"],
        "payments": data.get("payments") or [],
        "pay_method": data.get("payment_method") or next(
            (p.method for p in original.payments.filter(kind=Payment.Kind.SALE)), Payment.Method.CASH),
        "cash_tendered": data.get("cash_tendered") or 0,
        "bill_discount": data.get("bill_discount") or 0,
        "notes": data.get("notes", original.notes),
    }, request=request, revision_of=original)
    audit.record("invoice.revised", request=request, actor=ctx.user, organization=ctx.organization, store=store,
                 entity=revised, summary=f"Bill {original.number} (₹{original.grand_total}) revised as "
                                         f"{revised.number} (₹{revised.grand_total})", changes={"reason": reason})
    return revised


# ---------------------------------------------------------------- returns


@transaction.atomic
def create_return(ctx, invoice, *, items, reason, refund_method, request=None):
    """items: [{invoice_item, base_quantity, restock_bucket?}]. Completes immediately when the
    requester may approve refunds; otherwise waits for approval."""
    invoice = Invoice.objects.select_for_update().get(pk=invoice.pk, organization=ctx.organization)
    perms = ctx.permissions_for_store(invoice.store)
    if "pos.refund" not in perms:
        raise ServiceError("You cannot process returns.", code="permission_denied", status_code=403)
    if invoice.status != Invoice.Status.COMPLETED:
        raise ServiceError("Cancelled bills cannot be returned.", code="invoice_cancelled")
    if not reason.strip():
        raise ServiceError("A reason is required.", code="reason_required")
    if refund_method == SalesReturn.RefundMethod.CREDIT and not invoice.customer_id:
        raise ServiceError("Account credit needs a customer on the bill.", code="customer_required")
    if not items:
        raise ServiceError("Choose items to return.", code="empty_document")
    ret = SalesReturn.objects.create(
        organization=ctx.organization, store=invoice.store, invoice=invoice, reason=reason[:300],
        refund_method=refund_method, number=next_number(ctx.organization, "RET"), requested_by=ctx.user,
    )
    total = ZERO
    pending_by_item = {}
    for r in SalesReturnItem.objects.filter(sales_return__invoice=invoice, sales_return__status="pending_approval"):
        pending_by_item[r.invoice_item_id] = pending_by_item.get(r.invoice_item_id, ZERO) + r.base_quantity
    for it in items:
        item = InvoiceItem.objects.select_for_update().get(pk=it["invoice_item"].pk, invoice=invoice)
        q = qty(it["base_quantity"])
        available = item.base_quantity - item.returned_base_quantity - pending_by_item.get(item.pk, ZERO)
        if q <= 0 or q > available:
            raise ServiceError(f"{item.product_name}: at most {available.normalize()} can be returned.", code="over_return")
        share = q / item.base_quantity
        taxable = money(item.taxable_amount * share)
        refund = money(item.line_total * share)
        SalesReturnItem.objects.create(sales_return=ret, invoice_item=item, base_quantity=q,
                                       restock_bucket=it.get("restock_bucket") or "sellable",
                                       taxable_amount=taxable, tax_amount=refund - taxable, refund_amount=refund)
        total += refund
    ret.refund_amount = total
    ret.save(update_fields=["refund_amount", "updated_at"])
    audit.record("sales_return.requested", request=request, actor=ctx.user, organization=ctx.organization,
                 store=invoice.store, entity=ret, summary=f"Return {ret.number} on {invoice.number}: ₹{total}",
                 changes={"reason": reason})
    if "pos.refund_approve" in perms:
        return _complete_return(ctx, ret, request=request)
    return ret


@transaction.atomic
def decide_return(ctx, ret, *, approve, note="", request=None):
    ret = SalesReturn.objects.select_for_update().get(pk=ret.pk, organization=ctx.organization)
    if "pos.refund_approve" not in ctx.permissions_for_store(ret.store):
        raise ServiceError("You cannot approve refunds.", code="permission_denied", status_code=403)
    if ret.status != SalesReturn.Status.PENDING:
        raise ServiceError("This return was already decided.", code="invalid_state")
    ret.decision_note = note[:300]
    if not approve:
        ret.status, ret.decided_by, ret.decided_at = SalesReturn.Status.REJECTED, ctx.user, timezone.now()
        ret.save(update_fields=["status", "decided_by", "decided_at", "decision_note", "updated_at"])
        audit.record("sales_return.rejected", request=request, actor=ctx.user, organization=ctx.organization,
                     store=ret.store, entity=ret, summary=f"Return {ret.number} rejected", changes={"note": note})
        return ret
    return _complete_return(ctx, ret, request=request)


def _complete_return(ctx, ret, request=None):
    invoice = ret.invoice
    postings = []
    for ri in ret.items.select_related("invoice_item"):
        item = ri.invoice_item
        remaining = ri.base_quantity
        # Put stock back into the batches the sale drew from (latest allocation first).
        for a in item.allocations.select_related("batch__product__base_unit", "batch__store").order_by("-batch__expiry_date"):
            take = min(remaining, a.base_quantity - a.returned_base_quantity)
            if take <= 0:
                continue
            postings.append(inv.Posting(a.batch, take, MovementType.SALE_RETURN, "sales_return", str(ret.pk),
                                        f"ret:{ret.pk}:{a.pk}", bucket=ri.restock_bucket, unit_cost=a.unit_cost,
                                        reason=f"Return {ret.number}"))
            a.returned_base_quantity += take
            a.save(update_fields=["returned_base_quantity"])
            remaining -= take
            if remaining <= 0:
                break
        item.returned_base_quantity += ri.base_quantity
        item.save(update_fields=["returned_base_quantity"])
    inv.post(postings, actor=ctx.user)

    shift = CashierShift.objects.filter(store=ret.store, cashier=ctx.user, status="open").first()
    if ret.refund_method == SalesReturn.RefundMethod.CREDIT:
        customers.ledger_entry(ctx, invoice.customer, CustomerLedgerEntry.Kind.RETURN, -ret.refund_amount, ret.pk,
                               f"Return {ret.number} on {invoice.number}")
    elif ret.refund_amount:
        if ret.refund_method == SalesReturn.RefundMethod.CASH and shift is None:
            raise ServiceError("Open a shift to pay a cash refund.", code="shift_not_open")
        Payment.objects.create(organization=ctx.organization, store=ret.store, invoice=invoice, sales_return=ret, shift=shift,
                               kind=Payment.Kind.REFUND, method=ret.refund_method, amount=ret.refund_amount,
                               status=Payment.Status.CONFIRMED, received_by=ctx.user, confirmed_by=ctx.user,
                               confirmed_at=timezone.now(), reference=f"Return {ret.number}")
    ret.status, ret.decided_by, ret.decided_at, ret.shift = SalesReturn.Status.COMPLETED, ctx.user, timezone.now(), shift
    ret.save(update_fields=["status", "decided_by", "decided_at", "shift", "decision_note", "updated_at"])
    audit.record("sales_return.completed", request=request, actor=ctx.user, organization=ctx.organization,
                 store=ret.store, entity=ret, summary=f"Return {ret.number} refunded ₹{ret.refund_amount} by {ret.get_refund_method_display()}")
    return ret


# ---------------------------------------------------------------- payment confirmation


def _refresh_invoice_payments(invoice):
    pays = invoice.payments.filter(kind="sale")
    invoice.paid_total = pays.filter(status="confirmed").aggregate(s=Sum("amount"))["s"] or ZERO
    invoice.pending_total = pays.filter(status="pending").aggregate(s=Sum("amount"))["s"] or ZERO
    invoice.payment_status = _payment_status(invoice)
    if pays.filter(status="failed").exists() and not invoice.needs_review:
        invoice.needs_review = True
        invoice.review_notes = [*invoice.review_notes, {"code": "payment_failed", "message": "A payment failed after billing."}]
    invoice.save(update_fields=["paid_total", "pending_total", "payment_status", "needs_review", "review_notes", "updated_at"])


@transaction.atomic
def set_payment_status(ctx, payment, *, confirmed, reference="", reason="", request=None):
    payment = Payment.objects.select_for_update().get(pk=payment.pk, organization=ctx.organization)
    if "payment.manage" not in ctx.permissions_for_store(payment.store):
        raise ServiceError("You cannot confirm payments.", code="permission_denied", status_code=403)
    if payment.status != Payment.Status.PENDING:
        raise ServiceError("Only pending payments can be confirmed or failed.", code="invalid_state")
    if confirmed:
        payment.status, payment.confirmed_by, payment.confirmed_at = Payment.Status.CONFIRMED, ctx.user, timezone.now()
        if reference:
            payment.reference = reference[:80]
    else:
        payment.status, payment.failure_reason = Payment.Status.FAILED, reason[:200]
    payment.save()
    if payment.invoice_id:
        _refresh_invoice_payments(payment.invoice)
    audit.record("payment.confirmed" if confirmed else "payment.failed", request=request, actor=ctx.user,
                 organization=ctx.organization, store=payment.store, entity=payment,
                 summary=f"₹{payment.amount} {payment.get_method_display()} {'confirmed' if confirmed else 'failed'}",
                 changes={"reference": reference, "reason": reason})
    return payment


# ---------------------------------------------------------------- verified webhooks


def verify_razorpay_signature(body: bytes, signature: str, secret: str) -> bool:
    expected = hmac.new(secret.encode(), body, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, signature or "")


@transaction.atomic
def process_razorpay_webhook(organization, body: bytes, signature: str) -> str:
    """Confirms a pending payment only when the signature verifies and the amount matches."""
    config = PaymentGatewayConfig.objects.filter(organization=organization, provider="razorpay", is_active=True).first()
    if config is None or not verify_razorpay_signature(body, signature, config.webhook_secret):
        raise ServiceError("Invalid signature.", code="invalid_signature", status_code=400)
    event = json.loads(body)
    event_id = event.get("id") or hashlib.sha256(body).hexdigest()
    record, created = WebhookEvent.objects.get_or_create(
        provider="razorpay", event_id=event_id,
        defaults={"organization": organization, "event_type": event.get("event", ""), "payload": event},
    )
    if not created:
        return "duplicate"
    entity = (event.get("payload", {}).get("payment") or {}).get("entity") or {}
    our_id = (entity.get("notes") or {}).get("payment_id")
    payment = Payment.objects.select_for_update().filter(organization=organization, pk=our_id).first() if our_id else None
    if payment is None:
        result = "unknown payment"
    elif event.get("event") == "payment.captured":
        if int(entity.get("amount", -1)) != int(payment.amount * 100):
            result = "amount mismatch"
        elif payment.status == Payment.Status.PENDING:
            payment.status, payment.confirmed_at = Payment.Status.CONFIRMED, timezone.now()
            payment.provider, payment.provider_payment_id = "razorpay", str(entity.get("id", ""))[:80]
            payment.save()
            if payment.invoice_id:
                _refresh_invoice_payments(payment.invoice)
            result = "confirmed"
        else:
            result = f"ignored ({payment.status})"
    elif event.get("event") == "payment.failed" and payment.status == Payment.Status.PENDING:
        payment.status, payment.failure_reason = Payment.Status.FAILED, str(entity.get("error_description", ""))[:200]
        payment.save()
        if payment.invoice_id:
            _refresh_invoice_payments(payment.invoice)
        result = "failed"
    else:
        result = "ignored"
    record.processed, record.result = True, result
    record.save(update_fields=["processed", "result"])
    return result

