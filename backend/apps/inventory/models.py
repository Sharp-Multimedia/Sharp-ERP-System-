"""Inventory: an append-only movement ledger is the source of truth; balances are a
projection updated in the same transaction under row locks."""

from django.conf import settings
from django.db import models
from django.db.models import Q
from django.utils import timezone

from apps.core.models import OrganizationScopedModel, UUIDModel
from apps.core.money import MoneyField, QuantityField


class Bucket(models.TextChoices):
    SELLABLE = "sellable", "Sellable"
    QUARANTINE = "quarantine", "Quarantined"
    DAMAGED = "damaged", "Damaged"


class InventoryBatch(OrganizationScopedModel):
    """A lot of one product in one store. Untracked products use a single default batch
    with an empty batch number, so every balance row always has a batch."""

    store = models.ForeignKey("tenancy.Store", on_delete=models.PROTECT, related_name="batches")
    product = models.ForeignKey("catalog.Product", on_delete=models.PROTECT, related_name="batches")
    batch_no = models.CharField(max_length=60, blank=True)
    mfg_date = models.DateField(null=True, blank=True)
    expiry_date = models.DateField(null=True, blank=True)
    best_before = models.DateField(null=True, blank=True)
    cost_price = MoneyField(help_text="Latest unit cost per base unit, before GST.")
    mrp = MoneyField()
    received_at = models.DateTimeField(default=timezone.now, help_text="First receipt; used for ageing.")
    supplier = models.ForeignKey(
        "purchasing.Supplier", null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )

    class Meta:
        ordering = ["expiry_date", "received_at"]
        constraints = [
            models.UniqueConstraint(
                fields=["store", "product", "batch_no"], name="uniq_batch_per_store_product"
            ),
        ]
        indexes = [models.Index(fields=["organization", "expiry_date"])]

    def __str__(self):
        return f"{self.product_id}/{self.batch_no or 'default'}"

    def is_expired(self, today=None):
        return self.expiry_date is not None and self.expiry_date < (today or timezone.localdate())


class InventoryBalance(UUIDModel):
    """Current quantity per batch and bucket, in base units."""

    organization = models.ForeignKey("tenancy.Organization", on_delete=models.PROTECT, related_name="+")
    store = models.ForeignKey("tenancy.Store", on_delete=models.PROTECT, related_name="+")
    product = models.ForeignKey("catalog.Product", on_delete=models.PROTECT, related_name="balances")
    batch = models.ForeignKey(InventoryBatch, on_delete=models.PROTECT, related_name="balances")
    bucket = models.CharField(max_length=12, choices=Bucket.choices, default=Bucket.SELLABLE)
    quantity = QuantityField()
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["batch", "bucket"], name="uniq_balance_batch_bucket")]
        indexes = [models.Index(fields=["store", "product", "bucket"])]


class MovementType(models.TextChoices):
    OPENING = "opening", "Opening stock"
    PURCHASE = "purchase_receipt", "Purchase receipt"
    PURCHASE_RETURN = "purchase_return", "Purchase return"
    SALE = "sale", "Sale"
    SALE_RETURN = "sale_return", "Customer return"
    SALE_CANCEL = "sale_cancel", "Bill cancellation"
    ADJUST_IN = "adjustment_in", "Adjustment (increase)"
    ADJUST_OUT = "adjustment_out", "Adjustment (decrease)"
    COUNT = "count_adjustment", "Stock count correction"
    DAMAGE = "damage", "Marked damaged"
    QUARANTINE = "quarantine", "Quarantined"
    RELEASE = "release", "Released from quarantine"
    WRITE_OFF = "write_off", "Written off"
    EXPIRY = "expiry_write_off", "Expired stock written off"
    TRANSFER_OUT = "transfer_out", "Transfer out"
    TRANSFER_IN = "transfer_in", "Transfer in"


class MovementQuerySet(models.QuerySet):
    def update(self, **kwargs):
        raise PermissionError("Inventory movements are append-only.")

    def delete(self):
        raise PermissionError("Inventory movements are append-only.")


class InventoryMovement(UUIDModel):
    """One signed quantity change. Never updated or deleted; corrections are new movements."""

    organization = models.ForeignKey("tenancy.Organization", on_delete=models.PROTECT, related_name="+")
    store = models.ForeignKey("tenancy.Store", on_delete=models.PROTECT, related_name="+")
    product = models.ForeignKey("catalog.Product", on_delete=models.PROTECT, related_name="movements")
    batch = models.ForeignKey(InventoryBatch, on_delete=models.PROTECT, related_name="movements")
    bucket = models.CharField(max_length=12, choices=Bucket.choices)
    movement_type = models.CharField(max_length=20, choices=MovementType.choices)
    quantity = QuantityField(help_text="Signed, base units.")
    balance_after = QuantityField()
    unit_cost = MoneyField()
    source_type = models.CharField(max_length=40, help_text="e.g. goods_receipt, invoice, adjustment")
    source_id = models.CharField(max_length=64)
    posting_key = models.CharField(max_length=160, help_text="Unique per posting; makes replays harmless.")
    reason = models.CharField(max_length=300, blank=True)
    actor = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="+"
    )
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    objects = MovementQuerySet.as_manager()

    class Meta:
        ordering = ["-created_at"]
        constraints = [
            models.UniqueConstraint(fields=["organization", "posting_key"], name="uniq_movement_posting_key"),
            models.CheckConstraint(condition=~Q(quantity=0), name="movement_nonzero"),
        ]
        indexes = [
            models.Index(fields=["store", "product", "-created_at"]),
            models.Index(fields=["source_type", "source_id"]),
        ]

    def __str__(self):
        return f"{self.movement_type} {self.quantity}"

    def save(self, *args, **kwargs):
        if not self._state.adding:
            raise PermissionError("Inventory movements are append-only.")
        super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        raise PermissionError("Inventory movements are append-only.")


class StockAdjustment(OrganizationScopedModel):
    """Posted immediately on creation. Kinds map to movement types and buckets."""

    class Kind(models.TextChoices):
        OPENING = "opening", "Opening stock"
        INCREASE = "increase", "Increase"
        DECREASE = "decrease", "Decrease"
        DAMAGE = "damage", "Mark damaged"
        QUARANTINE = "quarantine", "Quarantine"
        RELEASE = "release", "Release from quarantine"
        WRITE_OFF = "write_off", "Write off damaged"
        EXPIRY = "expiry", "Write off expired"

    store = models.ForeignKey("tenancy.Store", on_delete=models.PROTECT, related_name="+")
    number = models.CharField(max_length=40)
    kind = models.CharField(max_length=12, choices=Kind.choices)
    reason = models.CharField(max_length=300)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="+"
    )

    class Meta:
        ordering = ["-created_at"]
        constraints = [
            models.UniqueConstraint(fields=["organization", "number"], name="uniq_adjustment_number")
        ]


class StockAdjustmentLine(UUIDModel):
    adjustment = models.ForeignKey(StockAdjustment, on_delete=models.CASCADE, related_name="lines")
    product = models.ForeignKey("catalog.Product", on_delete=models.PROTECT, related_name="+")
    batch = models.ForeignKey(InventoryBatch, on_delete=models.PROTECT, related_name="+")
    quantity = QuantityField(help_text="Positive, base units.")
    unit_cost = MoneyField()


class StockCount(OrganizationScopedModel):
    """Physical count. Variances post only after approval by someone with inventory.approve."""

    class Status(models.TextChoices):
        DRAFT = "draft", "Counting"
        SUBMITTED = "submitted", "Awaiting approval"
        APPROVED = "approved", "Approved and posted"
        REJECTED = "rejected", "Rejected"

    store = models.ForeignKey("tenancy.Store", on_delete=models.PROTECT, related_name="+")
    number = models.CharField(max_length=40)
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.DRAFT)
    note = models.CharField(max_length=300, blank=True)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="+"
    )
    submitted_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    submitted_at = models.DateTimeField(null=True, blank=True)
    decided_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    decided_at = models.DateTimeField(null=True, blank=True)
    decision_note = models.CharField(max_length=300, blank=True)

    class Meta:
        ordering = ["-created_at"]
        constraints = [models.UniqueConstraint(fields=["organization", "number"], name="uniq_count_number")]


class StockCountLine(UUIDModel):
    count = models.ForeignKey(StockCount, on_delete=models.CASCADE, related_name="lines")
    product = models.ForeignKey("catalog.Product", on_delete=models.PROTECT, related_name="+")
    batch = models.ForeignKey(InventoryBatch, on_delete=models.PROTECT, related_name="+")
    system_quantity = QuantityField(help_text="Sellable quantity when the count started.")
    counted_quantity = QuantityField(null=True, blank=True, default=None)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["count", "batch"], name="uniq_count_line_batch")]

    @property
    def variance(self):
        return None if self.counted_quantity is None else self.counted_quantity - self.system_quantity


class StockTransfer(OrganizationScopedModel):
    class Status(models.TextChoices):
        DRAFT = "draft", "Draft"
        DISPATCHED = "dispatched", "In transit"
        RECEIVED = "received", "Received"
        CANCELLED = "cancelled", "Cancelled"

    from_store = models.ForeignKey("tenancy.Store", on_delete=models.PROTECT, related_name="+")
    to_store = models.ForeignKey("tenancy.Store", on_delete=models.PROTECT, related_name="+")
    number = models.CharField(max_length=40)
    status = models.CharField(max_length=12, choices=Status.choices, default=Status.DRAFT)
    note = models.CharField(max_length=300, blank=True)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="+"
    )
    dispatched_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    dispatched_at = models.DateTimeField(null=True, blank=True)
    received_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    received_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-created_at"]
        constraints = [
            models.UniqueConstraint(fields=["organization", "number"], name="uniq_transfer_number"),
            models.CheckConstraint(
                condition=~Q(from_store=models.F("to_store")), name="transfer_different_stores"
            ),
        ]


class StockTransferLine(UUIDModel):
    transfer = models.ForeignKey(StockTransfer, on_delete=models.CASCADE, related_name="lines")
    product = models.ForeignKey("catalog.Product", on_delete=models.PROTECT, related_name="+")
    batch = models.ForeignKey(
        InventoryBatch,
        on_delete=models.PROTECT,
        related_name="+",
        help_text="Source batch in the sending store.",
    )
    quantity = QuantityField()
