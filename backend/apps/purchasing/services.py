"""Purchasing workflows. Only posting a goods receipt changes stock."""

from datetime import timedelta
from decimal import Decimal

from django.db import transaction
from django.db.models import F, OuterRef, Subquery, Sum
from django.utils import timezone

from apps.audit import services as audit
from apps.catalog.models import Product, ProductPriceHistory, StoreProductSettings
from apps.catalog.services import to_base_quantity
from apps.core.exceptions import ServiceError
from apps.core.money import ZERO, money, qty
from apps.core.numbering import next_number
from apps.inventory import services as inv
from apps.inventory.models import Bucket, InventoryBalance, MovementType

from .models import (
    GoodsReceipt,
    GoodsReceiptItem,
    PurchaseOrder,
    PurchaseOrderItem,
    PurchaseReturn,
    PurchaseReturnItem,
    Supplier,
    SupplierInvoice,
    SupplierInvoiceItem,
    SupplierLedgerEntry,
    SupplierPayment,
    SupplierPriceHistory,
)

S = PurchaseOrder.Status


def _same_org(ctx, *objs):
    for o in objs:
        if o is not None and o.organization_id != ctx.organization.pk:
            raise ServiceError("Not found.", code="invalid_reference", status_code=404)


def unit_factor(product, unit) -> Decimal:
    if unit.pk == product.base_unit_id:
        return Decimal("1")
    conv = product.conversions.filter(unit=unit).first()
    if conv is None:
        raise ServiceError(f"{product.name} has no {unit.code} conversion.", code="invalid_unit")
    return conv.factor


def line_amounts(quantity, unit_cost, tax_rate, discount=ZERO):
    taxable = money(Decimal(quantity) * Decimal(unit_cost) - Decimal(discount))
    if taxable < 0:
        raise ServiceError("Discount cannot exceed the line amount.", code="invalid_discount")
    return taxable, money(taxable * Decimal(tax_rate) / 100)


def supplier_balance(supplier) -> Decimal:
    return supplier.ledger.aggregate(s=Sum("amount"))["s"] or ZERO


def _ledger(ctx, supplier, kind, amount, source_id, description):
    SupplierLedgerEntry.objects.create(
        organization=ctx.organization,
        supplier=supplier,
        kind=kind,
        amount=money(amount),
        source_id=str(source_id),
        description=description[:200],
        created_by=ctx.user,
    )


# ---------------------------------------------------------------- suppliers


@transaction.atomic
def create_supplier(ctx, data, request=None):
    if Supplier.objects.filter(organization=ctx.organization, name__iexact=data["name"]).exists():
        raise ServiceError(
            "A supplier with this name already exists.",
            code="duplicate_name",
            details={"name": ["A supplier with this name already exists."]},
        )
    supplier = Supplier(organization=ctx.organization, **data)
    supplier.full_clean()
    supplier.save()
    if supplier.opening_balance:
        _ledger(
            ctx,
            supplier,
            SupplierLedgerEntry.Kind.OPENING,
            supplier.opening_balance,
            supplier.pk,
            "Opening balance",
        )
    audit.record(
        "supplier.created",
        request=request,
        actor=ctx.user,
        organization=ctx.organization,
        entity=supplier,
        summary=f"Supplier {supplier.name} created",
    )
    return supplier


def update_supplier(ctx, supplier, data, request=None):
    data.pop("opening_balance", None)  # fixed after creation; corrections go through the ledger
    changes = audit.diff(supplier, data)
    for k, v in data.items():
        setattr(supplier, k, v)
    supplier.full_clean()
    supplier.save()
    if changes:
        audit.record(
            "supplier.updated",
            request=request,
            actor=ctx.user,
            organization=ctx.organization,
            entity=supplier,
            summary=f"Supplier {supplier.name} updated",
            changes=changes,
        )
    return supplier


# ---------------------------------------------------------------- purchase orders


def _set_po_items(order, items):
    order.items.all().delete()
    subtotal = tax_total = ZERO
    for it in items:
        product, unit = it["product"], it["unit"]
        if product.organization_id != order.organization_id or unit.organization_id != order.organization_id:
            raise ServiceError("Product not found.", code="invalid_product")
        quantity = qty(it["quantity"])
        if quantity <= 0:
            raise ServiceError("Quantities must be greater than zero.", code="invalid_quantity")
        factor = unit_factor(product, unit)
        base = to_base_quantity(quantity, factor, product.base_unit)
        cost = money(it.get("unit_cost", product.purchase_price * factor))
        taxable, tax = line_amounts(quantity, cost, product.tax_rate.rate)
        PurchaseOrderItem.objects.create(
            order=order,
            product=product,
            unit=unit,
            factor=factor,
            quantity=quantity,
            unit_cost=cost,
            tax_rate=product.tax_rate.rate,
            ordered_base_quantity=base,
        )
        subtotal += taxable
        tax_total += tax
    order.subtotal, order.tax_total, order.total = subtotal, tax_total, subtotal + tax_total


@transaction.atomic
def create_po(ctx, *, store, supplier, order_date=None, expected_date=None, notes="", items, request=None):
    _same_org(ctx, store, supplier)
    if not items:
        raise ServiceError("Add at least one item.", code="empty_document")
    order = PurchaseOrder.objects.create(
        organization=ctx.organization,
        store=store,
        supplier=supplier,
        number=next_number(ctx.organization, "PO"),
        order_date=order_date or timezone.localdate(),
        expected_date=expected_date,
        notes=notes,
        created_by=ctx.user,
    )
    _set_po_items(order, items)
    order.save()
    audit.record(
        "purchase_order.created",
        request=request,
        actor=ctx.user,
        organization=ctx.organization,
        store=store,
        entity=order,
        summary=f"PO {order.number} for {supplier.name}: ₹{order.total}",
    )
    return order


@transaction.atomic
def update_po(ctx, order, data, items=None, request=None):
    order = PurchaseOrder.objects.select_for_update().get(pk=order.pk)
    if order.status != S.DRAFT:
        raise ServiceError("Only draft orders can be edited.", code="invalid_state")
    for k in ("expected_date", "notes", "order_date"):
        if k in data:
            setattr(order, k, data[k])
    if items is not None:
        if not items:
            raise ServiceError("Add at least one item.", code="empty_document")
        _set_po_items(order, items)
    order.save()
    return order


def _transition(ctx, order, allowed, new, action, request=None, **extra):
    order = PurchaseOrder.objects.select_for_update().get(pk=order.pk)
    if order.status not in allowed:
        raise ServiceError(
            f"Cannot {action} an order that is {order.get_status_display().lower()}.", code="invalid_state"
        )
    order.status = new
    for k, v in extra.items():
        setattr(order, k, v)
    order.save()
    audit.record(
        f"purchase_order.{action}",
        request=request,
        actor=ctx.user,
        organization=ctx.organization,
        store=order.store,
        entity=order,
        summary=f"PO {order.number} {action}",
    )
    return order


@transaction.atomic
def submit_po(ctx, order, request=None):
    return _transition(ctx, order, {S.DRAFT}, S.PENDING, "submitted", request)


@transaction.atomic
def approve_po(ctx, order, request=None):
    return _transition(
        ctx,
        order,
        {S.PENDING},
        S.APPROVED,
        "approved",
        request,
        approved_by=ctx.user,
        approved_at=timezone.now(),
    )


@transaction.atomic
def cancel_po(ctx, order, request=None):
    if order.receipts.filter(status=GoodsReceipt.Status.POSTED).exists():
        raise ServiceError(
            "Goods have been received against this order; close it instead.", code="has_receipts"
        )
    return _transition(ctx, order, {S.DRAFT, S.PENDING, S.APPROVED}, S.CANCELLED, "cancelled", request)


@transaction.atomic
def close_po(ctx, order, request=None):
    return _transition(ctx, order, {S.APPROVED, S.PARTIAL}, S.CLOSED, "closed", request)


# ---------------------------------------------------------------- goods receipts


def _set_grn_items(grn, items):
    grn.items.all().delete()
    subtotal = tax_total = ZERO
    po = grn.purchase_order
    serials_seen = {}
    for it in items:
        product, unit = it["product"], it["unit"]
        if product.organization_id != grn.organization_id:
            raise ServiceError("Product not found.", code="invalid_product")
        po_item = it.get("po_item")
        if po_item is not None and (
            po is None or po_item.order_id != po.pk or po_item.product_id != product.pk
        ):
            raise ServiceError("Order line does not match this receipt.", code="invalid_po_item")
        quantity, free = qty(it["quantity"]), qty(it.get("free_quantity") or 0)
        if quantity < 0 or free < 0 or quantity + free <= 0:
            raise ServiceError("Enter a received quantity.", code="invalid_quantity")
        factor = unit_factor(product, unit)
        base = to_base_quantity(quantity + free, factor, product.base_unit)
        cost = money(it["unit_cost"])
        taxable, tax = line_amounts(quantity, cost, product.tax_rate.rate, it.get("discount_amount") or ZERO)
        if product.track_expiry and not it.get("expiry_date"):
            raise ServiceError(f"{product.name} needs an expiry date.", code="expiry_required")
        if product.track_serials:
            if base != 1:
                raise ServiceError(f"{product.name}: add one line per IMEI / serial number (quantity 1).",
                                   code="serial_quantity")
            it["batch_no"] = inv.clean_serials([it.get("batch_no") or ""])[0] if (it.get("batch_no") or "").strip() else ""
            serials_seen.setdefault(product.pk, []).append(it["batch_no"])
        if product.track_batches and not (it.get("batch_no") or "").strip():
            raise ServiceError(
                f"{product.name} needs {'an IMEI / serial' if product.track_serials else 'a batch'} number.",
                code="batch_required",
            )
        GoodsReceiptItem.objects.create(
            receipt=grn,
            po_item=po_item,
            product=product,
            unit=unit,
            factor=factor,
            quantity=quantity,
            free_quantity=free,
            base_quantity=base,
            unit_cost=cost,
            discount_amount=money(it.get("discount_amount") or 0),
            tax_rate=product.tax_rate.rate,
            taxable_amount=taxable,
            tax_amount=tax,
            batch_no=(it.get("batch_no") or "").strip(),
            mfg_date=it.get("mfg_date"),
            expiry_date=it.get("expiry_date"),
            mrp=it.get("mrp"),
        )
        subtotal += taxable
        tax_total += tax
    for product_id, serials in serials_seen.items():
        product = next(p for p in Product.objects.filter(pk=product_id))
        inv.check_new_serials(grn.organization, product, serials)
    grn.subtotal, grn.tax_total, grn.total = subtotal, tax_total, subtotal + tax_total


@transaction.atomic
def create_grn(
    ctx,
    *,
    store,
    supplier,
    purchase_order=None,
    received_date=None,
    supplier_reference="",
    notes="",
    items,
    request=None,
):
    _same_org(ctx, store, supplier, purchase_order)
    if purchase_order is not None:
        if purchase_order.supplier_id != supplier.pk or purchase_order.store_id != store.pk:
            raise ServiceError("The order belongs to a different supplier or store.", code="po_mismatch")
        if purchase_order.status not in (S.APPROVED, S.PARTIAL):
            raise ServiceError(
                "Goods can be received only against an approved order.", code="po_not_approved"
            )
    if not items:
        raise ServiceError("Add at least one item.", code="empty_document")
    grn = GoodsReceipt.objects.create(
        organization=ctx.organization,
        store=store,
        supplier=supplier,
        purchase_order=purchase_order,
        number=next_number(ctx.organization, "GRN"),
        received_date=received_date or timezone.localdate(),
        supplier_reference=supplier_reference,
        notes=notes,
        created_by=ctx.user,
    )
    _set_grn_items(grn, items)
    grn.save()
    audit.record(
        "goods_receipt.created",
        request=request,
        actor=ctx.user,
        organization=ctx.organization,
        store=store,
        entity=grn,
        summary=f"GRN {grn.number} drafted",
    )
    return grn


@transaction.atomic
def update_grn(ctx, grn, data, items=None, request=None):
    grn = GoodsReceipt.objects.select_for_update().get(pk=grn.pk)
    if grn.status != GoodsReceipt.Status.DRAFT:
        raise ServiceError("A posted receipt cannot be edited.", code="invalid_state")
    for k in ("received_date", "supplier_reference", "notes"):
        if k in data:
            setattr(grn, k, data[k])
    if items is not None:
        _set_grn_items(grn, items)
    grn.save()
    return grn


@transaction.atomic
def post_grn(ctx, grn, request=None):
    """Moves stock. Safe to call twice: the second call changes nothing."""
    grn = GoodsReceipt.objects.select_for_update().get(pk=grn.pk)
    if grn.status == GoodsReceipt.Status.POSTED:
        return grn
    items = list(grn.items.select_related("product__base_unit", "product__tax_rate", "unit", "po_item"))
    if not items:
        raise ServiceError("This receipt has no items.", code="empty_document")

    # Over-receipt guard against the order (paid quantity only; free goods are extra).
    if grn.purchase_order_id:
        order = PurchaseOrder.objects.select_for_update().get(pk=grn.purchase_order_id)
        po_items = {pi.pk: pi for pi in order.items.select_for_update()}
        incoming = {}
        for it in items:
            if it.po_item_id:
                incoming[it.po_item_id] = incoming.get(it.po_item_id, ZERO) + it.quantity * it.factor
        for pid, add in incoming.items():
            pi = po_items[pid]
            if pi.received_base_quantity + add > pi.ordered_base_quantity:
                raise ServiceError(
                    f"{pi.product.name}: receiving {add.normalize()} would exceed the ordered "
                    f"{pi.ordered_base_quantity.normalize()} ({pi.received_base_quantity.normalize()} already received).",
                    code="over_receipt",
                )

    postings = []
    for it in items:
        product = it.product
        base_cost = money(it.taxable_amount / it.base_quantity) if it.base_quantity else ZERO
        batch = inv.get_batch(
            grn.store,
            product,
            it.batch_no,
            expiry_date=it.expiry_date,
            mfg_date=it.mfg_date,
            cost_price=base_cost,
            mrp=it.mrp,
            supplier=grn.supplier,
        )
        it.batch = batch
        it.save(update_fields=["batch"])
        postings.append(
            inv.Posting(
                batch,
                it.base_quantity,
                MovementType.PURCHASE,
                "goods_receipt",
                str(grn.pk),
                f"grn:{grn.pk}:{it.pk}",
                unit_cost=base_cost,
                reason=f"GRN {grn.number}",
            )
        )
        paid_base_cost = money(it.unit_cost / it.factor)
        if product.purchase_price != paid_base_cost:
            ProductPriceHistory.objects.create(
                product=product,
                field="purchase_price",
                old_value=product.purchase_price,
                new_value=paid_base_cost,
                changed_by=ctx.user,
                source="goods_receipt",
            )
            product.purchase_price = paid_base_cost
            product.save(update_fields=["purchase_price", "updated_at"])
        SupplierPriceHistory.objects.create(
            supplier=grn.supplier, product=product, unit_cost=paid_base_cost, goods_receipt=grn
        )
        if it.po_item_id:
            PurchaseOrderItem.objects.filter(pk=it.po_item_id).update(
                received_base_quantity=F("received_base_quantity") + it.quantity * it.factor
            )
    inv.post(postings, actor=ctx.user)

    grn.status, grn.posted_by, grn.posted_at = GoodsReceipt.Status.POSTED, ctx.user, timezone.now()
    grn.save(update_fields=["status", "posted_by", "posted_at", "updated_at"])
    if grn.purchase_order_id:
        order = PurchaseOrder.objects.get(pk=grn.purchase_order_id)
        done = all(pi.received_base_quantity >= pi.ordered_base_quantity for pi in order.items.all())
        order.status = S.RECEIVED if done else S.PARTIAL
        order.save(update_fields=["status", "updated_at"])
    audit.record(
        "goods_receipt.posted",
        request=request,
        actor=ctx.user,
        organization=ctx.organization,
        store=grn.store,
        entity=grn,
        summary=f"GRN {grn.number} posted: {len(items)} lines, ₹{grn.total}",
    )
    return grn


# ---------------------------------------------------------------- supplier invoices & payments


@transaction.atomic
def create_supplier_invoice(
    ctx,
    *,
    supplier,
    store,
    invoice_number,
    invoice_date,
    due_date=None,
    items,
    round_off=ZERO,
    notes="",
    request=None,
):
    """items: [{receipt_item, base_quantity?, unit_cost? (per base unit)}]; defaults bill everything not yet invoiced."""
    _same_org(ctx, supplier, store)
    if SupplierInvoice.objects.filter(supplier=supplier, invoice_number=invoice_number).exists():
        raise ServiceError(
            "This supplier invoice number is already recorded.",
            code="duplicate_invoice",
            details={"invoice_number": ["Already recorded for this supplier."]},
        )
    if not items:
        raise ServiceError("Add at least one received item.", code="empty_document")
    invoice = SupplierInvoice.objects.create(
        organization=ctx.organization,
        supplier=supplier,
        store=store,
        invoice_number=invoice_number,
        invoice_date=invoice_date,
        notes=notes,
        created_by=ctx.user,
        due_date=due_date or invoice_date + timedelta(days=supplier.payment_terms_days),
    )
    subtotal = tax_total = ZERO
    for it in items:
        ri = (
            GoodsReceiptItem.objects.select_for_update()
            .select_related("receipt", "po_item")
            .get(pk=it["receipt_item"].pk)
        )
        if ri.receipt.supplier_id != supplier.pk or ri.receipt.status != GoodsReceipt.Status.POSTED:
            raise ServiceError(
                "Only posted receipts from this supplier can be invoiced.", code="invalid_receipt_item"
            )
        remaining = ri.quantity * ri.factor - ri.invoiced_base_quantity  # free goods are not billed
        base_qty = qty(it.get("base_quantity") if it.get("base_quantity") is not None else remaining)
        if base_qty <= 0 or base_qty > remaining:
            raise ServiceError(
                f"{ri.product.name}: you can bill at most {remaining.normalize()} more.", code="over_invoice"
            )
        cost = money(it["unit_cost"]) if it.get("unit_cost") is not None else money(ri.unit_cost / ri.factor)
        taxable, tax = line_amounts(base_qty, cost, ri.tax_rate)
        SupplierInvoiceItem.objects.create(
            invoice=invoice,
            receipt_item=ri,
            base_quantity=base_qty,
            unit_cost=cost,
            tax_rate=ri.tax_rate,
            taxable_amount=taxable,
            tax_amount=tax,
        )
        ri.invoiced_base_quantity += base_qty
        ri.save(update_fields=["invoiced_base_quantity"])
        if ri.po_item_id:
            PurchaseOrderItem.objects.filter(pk=ri.po_item_id).update(
                invoiced_base_quantity=F("invoiced_base_quantity") + base_qty
            )
        subtotal += taxable
        tax_total += tax
    invoice.subtotal, invoice.tax_total, invoice.round_off = subtotal, tax_total, money(round_off)
    invoice.total = subtotal + tax_total + invoice.round_off
    invoice.save()
    _ledger(
        ctx,
        supplier,
        SupplierLedgerEntry.Kind.INVOICE,
        invoice.total,
        invoice.pk,
        f"Invoice {invoice_number}",
    )
    audit.record(
        "supplier_invoice.created",
        request=request,
        actor=ctx.user,
        organization=ctx.organization,
        store=store,
        entity=invoice,
        summary=f"Supplier invoice {invoice_number}: ₹{invoice.total}",
    )
    return invoice


@transaction.atomic
def record_supplier_payment(
    ctx, *, supplier, amount, method, paid_on=None, reference="", invoice=None, notes="", request=None
):
    _same_org(ctx, supplier, invoice)
    amount = money(amount)
    if amount <= 0:
        raise ServiceError("Amount must be greater than zero.", code="invalid_amount")
    if invoice is not None:
        invoice = SupplierInvoice.objects.select_for_update().get(pk=invoice.pk)
        if invoice.supplier_id != supplier.pk:
            raise ServiceError("Invoice belongs to another supplier.", code="invalid_invoice")
        if amount > invoice.balance_due:
            raise ServiceError(f"Only ₹{invoice.balance_due} is due on this invoice.", code="overpayment")
    payment = SupplierPayment.objects.create(
        organization=ctx.organization,
        supplier=supplier,
        invoice=invoice,
        amount=amount,
        method=method,
        reference=reference,
        paid_on=paid_on or timezone.localdate(),
        notes=notes,
        created_by=ctx.user,
    )
    if invoice is not None:
        invoice.paid_amount += amount
        invoice.status = (
            SupplierInvoice.Status.PAID
            if invoice.paid_amount >= invoice.total
            else SupplierInvoice.Status.PARTIAL
        )
        invoice.save(update_fields=["paid_amount", "status", "updated_at"])
    _ledger(
        ctx,
        supplier,
        SupplierLedgerEntry.Kind.PAYMENT,
        -amount,
        payment.pk,
        f"Payment {payment.get_method_display()} {reference}".strip(),
    )
    audit.record(
        "supplier_payment.recorded",
        request=request,
        actor=ctx.user,
        organization=ctx.organization,
        entity=payment,
        summary=f"Paid ₹{amount} to {supplier.name}",
    )
    return payment


# ---------------------------------------------------------------- purchase returns


@transaction.atomic
def create_purchase_return(ctx, *, store, supplier, reason, items, request=None):
    """items: [{batch, base_quantity, bucket?='sellable', unit_cost?}]"""
    _same_org(ctx, store, supplier)
    if not items:
        raise ServiceError("Add at least one item.", code="empty_document")
    if not reason.strip():
        raise ServiceError("A reason is required.", code="reason_required")
    ret = PurchaseReturn.objects.create(
        organization=ctx.organization,
        store=store,
        supplier=supplier,
        reason=reason,
        number=next_number(ctx.organization, "PR"),
        created_by=ctx.user,
    )
    total, postings = ZERO, []
    for i, it in enumerate(items):
        batch = it["batch"]
        if batch.store_id != store.pk:
            raise ServiceError("Batch belongs to another store.", code="invalid_batch")
        bucket = it.get("bucket") or Bucket.SELLABLE
        base_qty = qty(it["base_quantity"])
        if base_qty <= 0:
            raise ServiceError("Quantities must be greater than zero.", code="invalid_quantity")
        cost = money(it["unit_cost"]) if it.get("unit_cost") is not None else batch.cost_price
        rate = batch.product.tax_rate.rate
        taxable, tax = line_amounts(base_qty, cost, rate)
        PurchaseReturnItem.objects.create(
            purchase_return=ret,
            product=batch.product,
            batch=batch,
            bucket=bucket,
            base_quantity=base_qty,
            unit_cost=cost,
            tax_rate=rate,
            amount=taxable + tax,
        )
        total += taxable + tax
        postings.append(
            inv.Posting(
                batch,
                -base_qty,
                MovementType.PURCHASE_RETURN,
                "purchase_return",
                str(ret.pk),
                f"pr:{ret.pk}:{i}",
                bucket=bucket,
                unit_cost=cost,
                reason=reason,
            )
        )
    inv.post(postings, actor=ctx.user, allow_negative=False)
    ret.total = total
    ret.save(update_fields=["total", "updated_at"])
    _ledger(ctx, supplier, SupplierLedgerEntry.Kind.RETURN, -total, ret.pk, f"Return {ret.number}")
    audit.record(
        "purchase_return.created",
        request=request,
        actor=ctx.user,
        organization=ctx.organization,
        store=store,
        entity=ret,
        summary=f"Purchase return {ret.number} to {supplier.name}: ₹{total}",
    )
    return ret


# ---------------------------------------------------------------- reorder suggestions


def reorder_suggestions(store):
    """Products below their minimum in `store`, with a suggested order up to the maximum."""
    from apps.catalog.models import Product

    overrides = {s.product_id: s for s in StoreProductSettings.objects.filter(store=store)}
    stock = dict(
        InventoryBalance.objects.filter(store=store, bucket=Bucket.SELLABLE)
        .values_list("product_id")
        .annotate(q=Sum("quantity"))
    )
    out = []
    # Only fields needed to decide; translations are loaded later for the rows that are actually low
    products = (
        Product.objects.filter(organization_id=store.organization_id, status="active")
        .exclude(min_stock=0)
        .only("id", "min_stock", "max_stock", "purchase_price")
    )
    for p in products.iterator(chunk_size=5000):
        o = overrides.get(p.pk)
        if o is not None and not o.is_available:
            continue
        min_q = o.min_stock if o and o.min_stock is not None else p.min_stock
        max_q = o.max_stock if o and o.max_stock is not None else p.max_stock
        if not min_q:
            continue
        on_hand = stock.get(p.pk, ZERO)
        if on_hand < min_q:
            target = max_q if max_q and max_q > min_q else min_q * 2
            out.append({"product_id": p.pk, "on_hand": on_hand, "min_stock": min_q, "max_stock": max_q,
                        "suggested_quantity": target - on_hand, "purchase_price": p.purchase_price})
    if not out:
        return []

    # Two batched lookups instead of one query per low product (a 40k-item shop can have thousands low)
    ids = [r["product_id"] for r in out]
    full = {}
    latest = {}
    for i in range(0, len(ids), 900):  # keep IN lists under SQLite's variable limit
        chunk = ids[i:i + 900]
        full.update(Product.objects.filter(pk__in=chunk).select_related("base_unit").prefetch_related("translations").in_bulk())
        newest = SupplierPriceHistory.objects.filter(product=OuterRef("pk")).order_by("-recorded_at").values("pk")[:1]
        hist_ids = [h for _, h in Product.objects.filter(pk__in=chunk).annotate(h=Subquery(newest)).values_list("pk", "h") if h]
        for h in SupplierPriceHistory.objects.filter(pk__in=hist_ids).select_related("supplier"):
            latest[h.product_id] = h
    for r in out:
        last = latest.get(r["product_id"])
        r["product"] = full[r.pop("product_id")]
        r["last_supplier"] = last.supplier if last else None
        r["last_unit_cost"] = last.unit_cost if last else r.pop("purchase_price")
        r.pop("purchase_price", None)
    return sorted(out, key=lambda r: r["on_hand"] / r["min_stock"])
