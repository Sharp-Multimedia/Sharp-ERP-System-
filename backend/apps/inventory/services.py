"""Stock posting engine and inventory workflows.

Every stock change goes through `post()`:
- one atomic transaction; balance rows locked with SELECT ... FOR UPDATE in a stable order
  (avoids deadlocks between concurrent sales);
- `posting_key` is unique per organization, so retrying the same source document never
  posts twice;
- negative sellable stock is refused unless the store or caller explicitly allows it.
"""

from dataclasses import dataclass
from datetime import timedelta
from decimal import Decimal

from django.db import IntegrityError, transaction
from django.db.models import F, Q, Sum
from django.utils import timezone

from apps.audit import services as audit
from apps.core.exceptions import ServiceError
from apps.core.money import ZERO, money, qty
from apps.core.numbering import next_number

from .models import (
    Bucket,
    InventoryBalance,
    InventoryBatch,
    InventoryMovement,
    MovementType,
    StockAdjustment,
    StockAdjustmentLine,
    StockCount,
    StockCountLine,
    StockTransfer,
    StockTransferLine,
)


@dataclass
class Posting:
    batch: InventoryBatch
    quantity: Decimal  # signed, base units
    movement_type: str
    source_type: str
    source_id: str
    posting_key: str
    bucket: str = Bucket.SELLABLE
    unit_cost: Decimal | None = None
    reason: str = ""


def _check_integral(product, quantity):
    if not product.base_unit.allow_fraction and quantity != quantity.to_integral_value():
        raise ServiceError(
            f"{product.name}: quantity must be a whole number of {product.base_unit.code}.",
            code="fractional_quantity",
        )


def post(
    postings: list[Posting], *, actor=None, allow_negative: bool | None = None
) -> list[InventoryMovement]:
    """Apply postings atomically. Returns the movements (existing ones for replayed keys)."""
    if not postings:
        return []
    results = []
    with transaction.atomic():
        org_id = postings[0].batch.organization_id
        existing = {
            m.posting_key: m
            for m in InventoryMovement.objects.filter(
                organization_id=org_id, posting_key__in=[p.posting_key for p in postings]
            )
        }
        ordered = sorted(postings, key=lambda p: (str(p.batch.pk), p.bucket))
        for p in ordered:
            if p.posting_key in existing:
                results.append(existing[p.posting_key])
                continue
            batch, product = p.batch, p.batch.product
            quantity = qty(p.quantity)
            if quantity == 0:
                continue
            _check_integral(product, quantity)
            InventoryBalance.objects.get_or_create(
                batch=batch,
                bucket=p.bucket,
                defaults={
                    "organization_id": batch.organization_id,
                    "store_id": batch.store_id,
                    "product_id": batch.product_id,
                },
            )
            bal = InventoryBalance.objects.select_for_update().get(batch=batch, bucket=p.bucket)
            new_qty = bal.quantity + quantity
            negative_ok = allow_negative if allow_negative is not None else batch.store.allow_negative_stock
            if new_qty < 0 and not (negative_ok and p.bucket == Bucket.SELLABLE):
                raise ServiceError(
                    f"Not enough stock of {product.name}: {bal.quantity.normalize()} {product.base_unit.code} available.",
                    code="insufficient_stock",
                    status_code=409,
                    details={
                        "product": str(product.pk),
                        "available": str(bal.quantity),
                        "requested": str(-quantity),
                    },
                )
            bal.quantity = new_qty
            bal.save(update_fields=["quantity", "updated_at"])
            try:
                with transaction.atomic():
                    m = InventoryMovement.objects.create(
                        organization_id=batch.organization_id,
                        store_id=batch.store_id,
                        product_id=batch.product_id,
                        batch=batch,
                        bucket=p.bucket,
                        movement_type=p.movement_type,
                        quantity=quantity,
                        balance_after=new_qty,
                        unit_cost=money(p.unit_cost if p.unit_cost is not None else batch.cost_price),
                        source_type=p.source_type,
                        source_id=p.source_id,
                        posting_key=p.posting_key,
                        reason=p.reason[:300],
                        actor=actor,
                    )
            except IntegrityError:
                # A concurrent request posted the same key first; roll back and report it.
                raise ServiceError(
                    "This stock change was already recorded.", code="duplicate_posting", status_code=409
                ) from None
            results.append(m)
    return results


# ---------------------------------------------------------------- batches & availability


def get_batch(
    store,
    product,
    batch_no="",
    *,
    expiry_date=None,
    mfg_date=None,
    best_before=None,
    cost_price=None,
    mrp=None,
    supplier=None,
    create=True,
):
    batch_no = (batch_no or "").strip()
    if product.track_batches and not batch_no:
        raise ServiceError(
            f"{product.name} needs a batch number.",
            code="batch_required",
            details={"batch_no": ["Required for this product."]},
        )
    if product.track_expiry and expiry_date is None:
        existing = InventoryBatch.objects.filter(store=store, product=product, batch_no=batch_no).first()
        if existing is None or existing.expiry_date is None:
            raise ServiceError(
                f"{product.name} needs an expiry date.",
                code="expiry_required",
                details={"expiry_date": ["Required for this product."]},
            )
    batch = InventoryBatch.objects.filter(store=store, product=product, batch_no=batch_no).first()
    if batch is None:
        if not create:
            raise ServiceError("Batch not found.", code="batch_not_found", status_code=404)
        try:
            with transaction.atomic():
                batch = InventoryBatch.objects.create(
                    organization_id=store.organization_id,
                    store=store,
                    product=product,
                    batch_no=batch_no,
                    expiry_date=expiry_date,
                    mfg_date=mfg_date,
                    best_before=best_before,
                    cost_price=money(cost_price if cost_price is not None else product.purchase_price),
                    mrp=money(mrp if mrp is not None else product.mrp),
                    supplier=supplier,
                )
        except IntegrityError:
            batch = InventoryBatch.objects.get(store=store, product=product, batch_no=batch_no)
    else:
        changed = []
        if expiry_date and batch.expiry_date and expiry_date != batch.expiry_date:
            raise ServiceError(
                f"Batch {batch_no} of {product.name} already exists with expiry {batch.expiry_date}.",
                code="batch_expiry_mismatch",
            )
        for field, value in (
            ("expiry_date", expiry_date),
            ("mfg_date", mfg_date),
            ("best_before", best_before),
        ):
            if value and getattr(batch, field) is None:
                setattr(batch, field, value)
                changed.append(field)
        if cost_price is not None and money(cost_price) != batch.cost_price:
            batch.cost_price = money(cost_price)
            changed.append("cost_price")
        if mrp is not None and money(mrp) != batch.mrp:
            batch.mrp = money(mrp)
            changed.append("mrp")
        if changed:
            batch.save(update_fields=[*changed, "updated_at"])
    return batch


# ---------------------------------------------------------------- serial numbers (IMEI)
# A serial-tracked product keeps every unit as its own batch whose batch_no is the serial number.


def clean_serials(values):
    return [str(v).strip().upper().replace(" ", "") for v in values if str(v).strip()]


def check_new_serials(org, product, serials):
    """Serials arriving into stock: required, no repeats, and not already in stock anywhere in the business."""
    if not serials:
        raise ServiceError(f"Enter the IMEI / serial number of every {product.name}.", code="serial_required")
    dupes = sorted({s for s in serials if serials.count(s) > 1})
    if dupes:
        raise ServiceError(f"Serial number entered twice: {', '.join(dupes)}.", code="serial_duplicate")
    in_stock = list(
        InventoryBalance.objects.filter(organization=org, product=product, batch__batch_no__in=serials, quantity__gt=0)
        .values_list("batch__batch_no", flat=True).distinct()
    )
    if in_stock:
        raise ServiceError(f"Already in stock: {', '.join(sorted(in_stock))}.", code="serial_in_stock",
                           details={"serials": sorted(in_stock)})


def allocate_serials(store, product, serials):
    """The batches holding these exact serials in this store's sellable stock, one unit each."""
    balances = {
        b.batch.batch_no: b
        for b in sellable_balances(store, product, include_expired=True).filter(batch__batch_no__in=serials)
    }
    missing = [s for s in serials if s not in balances or balances[s].quantity < 1]
    if missing:
        raise ServiceError(f"Not in stock at this store: {', '.join(missing)}.", code="serial_not_in_stock",
                           status_code=409, details={"serials": missing})
    return [(balances[s].batch, Decimal("1")) for s in serials]


def find_serial(org, code, store=None):
    """The in-stock batch with this serial (this store first), for scan-to-sell."""
    code = clean_serials([code])[0] if code and code.strip() else ""
    if not code:
        return None
    qs = (InventoryBalance.objects.filter(organization=org, batch__batch_no=code, product__track_serials=True,
                                          bucket=Bucket.SELLABLE, quantity__gt=0)
          .select_related("batch", "product"))
    hit = (qs.filter(store=store).first() if store is not None else None) or qs.first()
    return hit.batch if hit else None


def sellable_balances(store, product, *, include_expired=None):
    """Positive sellable balances in FEFO order (earliest expiry first, then oldest)."""
    if include_expired is None:
        include_expired = not store.block_expired_sales
    qs = (
        InventoryBalance.objects.filter(store=store, product=product, bucket=Bucket.SELLABLE, quantity__gt=0)
        .select_related("batch")
        .order_by(F("batch__expiry_date").asc(nulls_last=True), "batch__received_at")
    )
    if not include_expired:
        qs = qs.filter(Q(batch__expiry_date__isnull=True) | Q(batch__expiry_date__gte=timezone.localdate()))
    return qs


def available(store, product) -> Decimal:
    return sellable_balances(store, product).aggregate(s=Sum("quantity"))["s"] or ZERO


def allocate_fefo(store, product, quantity: Decimal):
    """Split `quantity` across sellable batches. Returns (allocations, shortage)."""
    remaining, out = quantity, []
    for bal in sellable_balances(store, product):
        if remaining <= 0:
            break
        take = min(bal.quantity, remaining)
        out.append((bal.batch, take))
        remaining -= take
    return out, max(remaining, ZERO)


def default_batch(store, product):
    """Batch to use when the caller did not name one. Untracked products have a single
    default batch; tracked products use the FEFO batch that still holds stock."""
    if not product.track_batches:
        return get_batch(store, product, "")
    bal = sellable_balances(store, product, include_expired=True).first()
    if bal is not None:
        return bal.batch
    latest = InventoryBatch.objects.filter(store=store, product=product).order_by("-received_at").first()
    if latest is not None:
        return latest
    raise ServiceError(f"Choose a batch for {product.name}.", code="batch_required")


# ---------------------------------------------------------------- adjustments

ADJUSTMENT_RULES = {
    # kind: (from_bucket, to_bucket, movement_type for out, movement_type for in)
    StockAdjustment.Kind.OPENING: (None, Bucket.SELLABLE, None, MovementType.OPENING),
    StockAdjustment.Kind.INCREASE: (None, Bucket.SELLABLE, None, MovementType.ADJUST_IN),
    StockAdjustment.Kind.DECREASE: (Bucket.SELLABLE, None, MovementType.ADJUST_OUT, None),
    StockAdjustment.Kind.DAMAGE: (Bucket.SELLABLE, Bucket.DAMAGED, MovementType.DAMAGE, MovementType.DAMAGE),
    StockAdjustment.Kind.QUARANTINE: (
        Bucket.SELLABLE,
        Bucket.QUARANTINE,
        MovementType.QUARANTINE,
        MovementType.QUARANTINE,
    ),
    StockAdjustment.Kind.RELEASE: (
        Bucket.QUARANTINE,
        Bucket.SELLABLE,
        MovementType.RELEASE,
        MovementType.RELEASE,
    ),
    StockAdjustment.Kind.WRITE_OFF: (Bucket.DAMAGED, None, MovementType.WRITE_OFF, None),
    StockAdjustment.Kind.EXPIRY: (Bucket.SELLABLE, None, MovementType.EXPIRY, None),
}


@transaction.atomic
def create_adjustment(ctx, *, store, kind, reason, lines, request=None):
    """lines: [{product, quantity (>0, base units), batch?, batch_no?, expiry_date?, mfg_date?, unit_cost?, from_bucket?}]"""
    if not lines:
        raise ServiceError("Add at least one line.", code="empty_document")
    if not reason.strip():
        raise ServiceError("A reason is required.", code="reason_required", details={"reason": ["Required."]})
    from_bucket, to_bucket, out_type, in_type = ADJUSTMENT_RULES[kind]
    adj = StockAdjustment.objects.create(
        organization=ctx.organization,
        store=store,
        kind=kind,
        reason=reason.strip(),
        number=next_number(ctx.organization, "ADJ"),
        created_by=ctx.user,
    )
    postings = []
    for i, line in enumerate(lines):
        product = line["product"]
        if product.organization_id != ctx.organization.pk:
            raise ServiceError("Product not found.", code="invalid_product")
        quantity = qty(line["quantity"])
        if quantity <= 0:
            raise ServiceError("Quantities must be greater than zero.", code="invalid_quantity")
        if line.get("batch") is not None:
            batch = line["batch"]
            if batch.store_id != store.pk or batch.product_id != product.pk:
                raise ServiceError("Batch does not belong to this product and store.", code="invalid_batch")
        elif from_bucket is None:  # stock coming in: create or reuse the named batch
            if product.track_serials:
                if quantity != 1:
                    raise ServiceError(f"{product.name}: add one line per serial number (quantity 1).",
                                       code="serial_quantity")
                line["batch_no"] = clean_serials([line.get("batch_no", "")])[0] if line.get("batch_no") else ""
                check_new_serials(ctx.organization, product, [line["batch_no"]] if line["batch_no"] else [])
            batch = get_batch(
                store,
                product,
                line.get("batch_no", ""),
                expiry_date=line.get("expiry_date"),
                mfg_date=line.get("mfg_date"),
                cost_price=line.get("unit_cost"),
            )
        else:
            batch = default_batch(store, product)
        if kind == StockAdjustment.Kind.EXPIRY and not batch.is_expired():
            raise ServiceError(
                f"Batch {batch.batch_no or '-'} of {product.name} has not expired.", code="not_expired"
            )
        source_bucket = line.get("from_bucket") or from_bucket
        if kind == StockAdjustment.Kind.WRITE_OFF and source_bucket not in (
            Bucket.DAMAGED,
            Bucket.QUARANTINE,
        ):
            source_bucket = Bucket.DAMAGED
        unit_cost = line.get("unit_cost") if line.get("unit_cost") is not None else batch.cost_price
        StockAdjustmentLine.objects.create(
            adjustment=adj, product=product, batch=batch, quantity=quantity, unit_cost=money(unit_cost)
        )
        key = f"adj:{adj.pk}:{i}"
        if source_bucket:
            postings.append(
                Posting(
                    batch,
                    -quantity,
                    out_type,
                    "adjustment",
                    str(adj.pk),
                    f"{key}:out",
                    bucket=source_bucket,
                    unit_cost=unit_cost,
                    reason=reason,
                )
            )
        if to_bucket:
            postings.append(
                Posting(
                    batch,
                    quantity,
                    in_type,
                    "adjustment",
                    str(adj.pk),
                    f"{key}:in",
                    bucket=to_bucket,
                    unit_cost=unit_cost,
                    reason=reason,
                )
            )
    post(postings, actor=ctx.user, allow_negative=False)
    audit.record(
        "inventory.adjusted",
        request=request,
        actor=ctx.user,
        organization=ctx.organization,
        store=store,
        entity=adj,
        summary=f"{adj.get_kind_display()} {adj.number}: {len(lines)} lines",
        changes={"reason": reason},
    )
    return adj


# ---------------------------------------------------------------- stock counts


@transaction.atomic
def start_count(ctx, *, store, products=None, note="", request=None):
    """Snapshot sellable quantities. `products` limits the count; default is every product
    with a sellable balance row in the store."""
    count = StockCount.objects.create(
        organization=ctx.organization,
        store=store,
        note=note,
        number=next_number(ctx.organization, "CNT"),
        created_by=ctx.user,
    )
    qs = InventoryBalance.objects.filter(store=store, bucket=Bucket.SELLABLE).select_related("batch")
    if products is not None:
        qs = qs.filter(product__in=products)
    seen = set()
    for bal in qs:
        StockCountLine.objects.create(
            count=count, product_id=bal.product_id, batch=bal.batch, system_quantity=bal.quantity
        )
        seen.add(bal.product_id)
    for product in products or []:
        # Counted items with no stock row yet. Batch-tracked items need a real batch first.
        if product.pk not in seen and not product.track_batches:
            StockCountLine.objects.create(
                count=count, product=product, batch=default_batch(store, product), system_quantity=ZERO
            )
    audit.record(
        "stock_count.started",
        request=request,
        actor=ctx.user,
        organization=ctx.organization,
        store=store,
        entity=count,
        summary=f"Stock count {count.number} started",
    )
    return count


def record_counts(ctx, count, entries):
    """entries: [{line_id, counted_quantity}]"""
    if count.status != StockCount.Status.DRAFT:
        raise ServiceError("This count is no longer editable.", code="invalid_state")
    lines = {str(line.pk): line for line in count.lines.select_related("product__base_unit")}
    for e in entries:
        line = lines.get(str(e["line_id"]))
        if line is None:
            raise ServiceError("Unknown count line.", code="invalid_line")
        value = e["counted_quantity"]
        if value is not None:
            value = qty(value)
            if value < 0:
                raise ServiceError("Counted quantity cannot be negative.", code="invalid_quantity")
            _check_integral(line.product, value)
        line.counted_quantity = value
        line.save(update_fields=["counted_quantity"])
    return count


def submit_count(ctx, count, request=None):
    if count.status != StockCount.Status.DRAFT:
        raise ServiceError("Only a count in progress can be submitted.", code="invalid_state")
    if count.lines.filter(counted_quantity__isnull=True).exists():
        raise ServiceError(
            "Enter a counted quantity for every line before submitting.", code="incomplete_count"
        )
    count.status = StockCount.Status.SUBMITTED
    count.submitted_by, count.submitted_at = ctx.user, timezone.now()
    count.save(update_fields=["status", "submitted_by", "submitted_at", "updated_at"])
    audit.record(
        "stock_count.submitted",
        request=request,
        actor=ctx.user,
        organization=ctx.organization,
        store=count.store,
        entity=count,
        summary=f"Stock count {count.number} submitted",
    )
    return count


@transaction.atomic
def decide_count(ctx, count, *, approve: bool, note="", request=None):
    count = StockCount.objects.select_for_update().get(pk=count.pk)
    if count.status != StockCount.Status.SUBMITTED:
        raise ServiceError("Only a submitted count can be approved or rejected.", code="invalid_state")
    count.status = StockCount.Status.APPROVED if approve else StockCount.Status.REJECTED
    count.decided_by, count.decided_at, count.decision_note = ctx.user, timezone.now(), note
    count.save(update_fields=["status", "decided_by", "decided_at", "decision_note", "updated_at"])
    if approve:
        postings = [
            Posting(
                line.batch,
                line.variance,
                MovementType.COUNT,
                "stock_count",
                str(count.pk),
                f"count:{count.pk}:{line.pk}",
                reason=f"Stock count {count.number}",
            )
            for line in count.lines.select_related("batch__product__base_unit", "batch__store")
            if line.variance
        ]
        # A count records reality: allow the balance to land wherever was physically counted.
        post(postings, actor=ctx.user, allow_negative=True)
    audit.record(
        "stock_count.approved" if approve else "stock_count.rejected",
        request=request,
        actor=ctx.user,
        organization=ctx.organization,
        store=count.store,
        entity=count,
        summary=f"Stock count {count.number} {'approved' if approve else 'rejected'}",
        changes={"note": note},
    )
    return count


# ---------------------------------------------------------------- transfers


@transaction.atomic
def create_transfer(ctx, *, from_store, to_store, lines, note="", request=None):
    if from_store.pk == to_store.pk:
        raise ServiceError("Choose two different stores.", code="same_store")
    if not lines:
        raise ServiceError("Add at least one line.", code="empty_document")
    transfer = StockTransfer.objects.create(
        organization=ctx.organization,
        from_store=from_store,
        to_store=to_store,
        note=note,
        number=next_number(ctx.organization, "TRF"),
        created_by=ctx.user,
    )
    for line in lines:
        quantity = qty(line["quantity"])
        if quantity <= 0:
            raise ServiceError("Quantities must be greater than zero.", code="invalid_quantity")
        batch = line.get("batch") or default_batch(from_store, line["product"])
        if batch.store_id != from_store.pk or batch.product_id != line["product"].pk:
            raise ServiceError("Batch does not belong to the sending store.", code="invalid_batch")
        StockTransferLine.objects.create(
            transfer=transfer, product=line["product"], batch=batch, quantity=quantity
        )
    audit.record(
        "transfer.created",
        request=request,
        actor=ctx.user,
        organization=ctx.organization,
        store=from_store,
        entity=transfer,
        summary=f"Transfer {transfer.number} to {to_store.name}",
    )
    return transfer


@transaction.atomic
def dispatch_transfer(ctx, transfer, request=None):
    transfer = StockTransfer.objects.select_for_update().get(pk=transfer.pk)
    if transfer.status != StockTransfer.Status.DRAFT:
        raise ServiceError("Only a draft transfer can be dispatched.", code="invalid_state")
    postings = [
        Posting(
            line.batch,
            -line.quantity,
            MovementType.TRANSFER_OUT,
            "transfer",
            str(transfer.pk),
            f"trf:{transfer.pk}:{line.pk}:out",
            reason=f"Transfer {transfer.number}",
        )
        for line in transfer.lines.select_related("batch__product__base_unit", "batch__store")
    ]
    post(postings, actor=ctx.user, allow_negative=False)
    transfer.status, transfer.dispatched_by, transfer.dispatched_at = (
        StockTransfer.Status.DISPATCHED,
        ctx.user,
        timezone.now(),
    )
    transfer.save(update_fields=["status", "dispatched_by", "dispatched_at", "updated_at"])
    audit.record(
        "transfer.dispatched",
        request=request,
        actor=ctx.user,
        organization=ctx.organization,
        store=transfer.from_store,
        entity=transfer,
        summary=f"Transfer {transfer.number} dispatched",
    )
    return transfer


@transaction.atomic
def receive_transfer(ctx, transfer, request=None):
    transfer = StockTransfer.objects.select_for_update().get(pk=transfer.pk)
    if transfer.status != StockTransfer.Status.DISPATCHED:
        raise ServiceError("Only a dispatched transfer can be received.", code="invalid_state")
    postings = []
    for line in transfer.lines.select_related("batch__product__base_unit"):
        src = line.batch
        dest = get_batch(
            transfer.to_store,
            src.product,
            src.batch_no,
            expiry_date=src.expiry_date,
            mfg_date=src.mfg_date,
            cost_price=src.cost_price,
            mrp=src.mrp,
        )
        postings.append(
            Posting(
                dest,
                line.quantity,
                MovementType.TRANSFER_IN,
                "transfer",
                str(transfer.pk),
                f"trf:{transfer.pk}:{line.pk}:in",
                unit_cost=src.cost_price,
                reason=f"Transfer {transfer.number}",
            )
        )
    post(postings, actor=ctx.user)
    transfer.status, transfer.received_by, transfer.received_at = (
        StockTransfer.Status.RECEIVED,
        ctx.user,
        timezone.now(),
    )
    transfer.save(update_fields=["status", "received_by", "received_at", "updated_at"])
    audit.record(
        "transfer.received",
        request=request,
        actor=ctx.user,
        organization=ctx.organization,
        store=transfer.to_store,
        entity=transfer,
        summary=f"Transfer {transfer.number} received",
    )
    return transfer


def cancel_transfer(ctx, transfer, request=None):
    if transfer.status != StockTransfer.Status.DRAFT:
        raise ServiceError("Only a draft transfer can be cancelled.", code="invalid_state")
    transfer.status = StockTransfer.Status.CANCELLED
    transfer.save(update_fields=["status", "updated_at"])
    audit.record(
        "transfer.cancelled",
        request=request,
        actor=ctx.user,
        organization=ctx.organization,
        store=transfer.from_store,
        entity=transfer,
        summary=f"Transfer {transfer.number} cancelled",
    )
    return transfer


# ---------------------------------------------------------------- alerts


def near_expiry_batches(stores, days=None):
    today = timezone.localdate()
    qs = InventoryBalance.objects.filter(store__in=stores, quantity__gt=0, batch__expiry_date__isnull=False)
    out = []
    for bal in qs.select_related("batch", "product", "store"):
        horizon = today + timedelta(days=days or bal.store.near_expiry_days)
        if bal.batch.expiry_date <= horizon:
            out.append(bal)
    return sorted(out, key=lambda b: b.batch.expiry_date)
