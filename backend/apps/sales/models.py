"""POS sales: cashier shifts, invoices (with historical item snapshots), payments, returns
and promotions. Invoices are created by checkout only and never edited; they can be
cancelled or partially returned, both of which leave a full trail."""

from decimal import Decimal

from django.conf import settings
from django.core.validators import MinValueValidator
from django.db import models
from django.db.models import Q

from apps.core.models import OrganizationScopedModel, UUIDModel
from apps.core.money import MoneyField, QuantityField


class CashierShift(OrganizationScopedModel):
    class Status(models.TextChoices):
        OPEN = "open", "Open"
        CLOSED = "closed", "Closed"

    store = models.ForeignKey("tenancy.Store", on_delete=models.PROTECT, related_name="+")
    counter = models.ForeignKey("tenancy.BillingCounter", on_delete=models.PROTECT, related_name="shifts")
    device = models.ForeignKey("tenancy.Device", null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    cashier = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="shifts")
    status = models.CharField(max_length=8, choices=Status.choices, default=Status.OPEN)
    opened_at = models.DateTimeField(auto_now_add=True)
    opening_cash = MoneyField(validators=[MinValueValidator(0)])
    closed_at = models.DateTimeField(null=True, blank=True)
    closed_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    counted_cash = MoneyField(null=True, blank=True, default=None)
    expected_cash = MoneyField(null=True, blank=True, default=None)
    variance = MoneyField(null=True, blank=True, default=None)
    closing_note = models.CharField(max_length=300, blank=True)
    summary = models.JSONField(default=dict, blank=True, help_text="Totals frozen at closing.")

    class Meta:
        ordering = ["-opened_at"]
        constraints = [
            models.UniqueConstraint(fields=["counter"], condition=Q(status="open"), name="one_open_shift_per_counter"),
            models.UniqueConstraint(fields=["cashier", "store"], condition=Q(status="open"), name="one_open_shift_per_cashier"),
        ]

    def __str__(self):
        return f"{self.counter_id} {self.opened_at:%Y-%m-%d %H:%M}"


class Promotion(OrganizationScopedModel):
    """Automatic line discount. The best eligible promotion applies per line."""

    class Kind(models.TextChoices):
        PERCENT = "percent", "Percent off"
        FLAT = "flat", "Flat off per unit"

    class Scope(models.TextChoices):
        PRODUCT = "product", "One product"
        CATEGORY = "category", "A category"
        ALL = "all", "All products"

    name = models.CharField(max_length=120)
    kind = models.CharField(max_length=8, choices=Kind.choices)
    value = models.DecimalField(max_digits=10, decimal_places=2, validators=[MinValueValidator(Decimal("0.01"))])
    scope = models.CharField(max_length=10, choices=Scope.choices)
    product = models.ForeignKey("catalog.Product", null=True, blank=True, on_delete=models.CASCADE, related_name="+")
    category = models.ForeignKey("catalog.Category", null=True, blank=True, on_delete=models.CASCADE, related_name="+")
    min_quantity = QuantityField(default=Decimal("1"), validators=[MinValueValidator(Decimal("0.001"))])
    starts_at = models.DateTimeField()
    ends_at = models.DateTimeField()
    stores = models.ManyToManyField("tenancy.Store", blank=True, related_name="+", help_text="Empty = every store.")
    is_active = models.BooleanField(default=True)

    class Meta:
        ordering = ["-starts_at"]
        constraints = [
            models.CheckConstraint(condition=Q(ends_at__gt=models.F("starts_at")), name="promotion_dates_valid"),
            models.CheckConstraint(condition=~Q(kind="percent") | Q(value__lte=100), name="promotion_percent_max_100"),
        ]

    def __str__(self):
        return self.name


class Invoice(OrganizationScopedModel):
    class Status(models.TextChoices):
        COMPLETED = "completed", "Completed"
        CANCELLED = "cancelled", "Cancelled"

    class PaymentStatus(models.TextChoices):
        PAID = "paid", "Paid"
        PENDING = "pending", "Payment pending confirmation"
        PARTIAL = "partial", "Partly paid"
        CREDIT = "credit", "On credit"

    store = models.ForeignKey("tenancy.Store", on_delete=models.PROTECT, related_name="+")
    counter = models.ForeignKey("tenancy.BillingCounter", on_delete=models.PROTECT, related_name="+")
    shift = models.ForeignKey(CashierShift, on_delete=models.PROTECT, related_name="invoices")
    device = models.ForeignKey("tenancy.Device", on_delete=models.PROTECT, related_name="+")
    cashier = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+")
    customer = models.ForeignKey("customers.Customer", null=True, blank=True, on_delete=models.PROTECT, related_name="invoices")
    client_uuid = models.UUIDField(help_text="Generated by the POS; makes checkout idempotent.")
    number = models.CharField(max_length=40)
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.COMPLETED)
    payment_status = models.CharField(max_length=10, choices=PaymentStatus.choices, default=PaymentStatus.PAID)
    billed_at = models.DateTimeField(help_text="When the bill was made at the counter (may be offline).")
    is_offline = models.BooleanField(default=False)
    # Customer snapshot at billing time.
    customer_name = models.CharField(max_length=150, blank=True)
    customer_phone = models.CharField(max_length=16, blank=True)
    customer_gstin = models.CharField(max_length=15, blank=True)
    place_of_supply = models.CharField(max_length=2, blank=True)
    is_interstate = models.BooleanField(default=False)
    # Totals.
    items_total = MoneyField(help_text="Sum of price x quantity as shown on the bill, before discounts.")
    discount_total = MoneyField()
    bill_discount = MoneyField()
    taxable_total = MoneyField()
    cgst_total = MoneyField()
    sgst_total = MoneyField()
    igst_total = MoneyField()
    cess_total = MoneyField()
    round_off = MoneyField()
    grand_total = MoneyField()
    paid_total = MoneyField(help_text="Confirmed payments.")
    pending_total = MoneyField(help_text="Digital payments awaiting confirmation.")
    credit_total = MoneyField(help_text="Put on the customer's account.")
    cash_tendered = MoneyField()
    change_given = MoneyField()
    cost_total = MoneyField(help_text="Cost of goods at billing time, for estimated margin.")
    notes = models.CharField(max_length=300, blank=True)
    needs_review = models.BooleanField(default=False)
    review_notes = models.JSONField(default=list, blank=True)
    cancelled_at = models.DateTimeField(null=True, blank=True)
    cancelled_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    cancel_reason = models.CharField(max_length=300, blank=True)
    revised_from = models.ForeignKey(
        "self", null=True, blank=True, on_delete=models.PROTECT, related_name="revisions",
        help_text="The cancelled bill this one corrects (bill edits are cancel + re-bill, never in place).",
    )

    class Meta:
        ordering = ["-billed_at"]
        constraints = [
            models.UniqueConstraint(fields=["organization", "client_uuid"], name="uniq_invoice_client_uuid"),
            models.UniqueConstraint(fields=["organization", "number"], name="uniq_invoice_number"),
        ]
        indexes = [models.Index(fields=["store", "-billed_at"]), models.Index(fields=["organization", "needs_review"])]

    def __str__(self):
        return self.number

    @property
    def tax_total(self):
        return self.cgst_total + self.sgst_total + self.igst_total + self.cess_total


class InvoiceItem(UUIDModel):
    """Historical snapshot: names, codes, prices and tax as billed, independent of later catalogue edits."""

    invoice = models.ForeignKey(Invoice, on_delete=models.CASCADE, related_name="items")
    line_no = models.PositiveSmallIntegerField()
    product = models.ForeignKey("catalog.Product", on_delete=models.PROTECT, related_name="+")
    product_name = models.CharField(max_length=200)
    product_names = models.JSONField(default=dict, blank=True, help_text="Translations at billing time.")
    serial_numbers = models.JSONField(default=list, blank=True, help_text="IMEI / serial numbers sold on this line.")
    warranty_months = models.PositiveSmallIntegerField(default=0)
    sku = models.CharField(max_length=40)
    hsn_code = models.CharField(max_length=8, blank=True)
    unit = models.ForeignKey("catalog.Unit", on_delete=models.PROTECT, related_name="+")
    unit_code = models.CharField(max_length=10)
    factor = models.DecimalField(max_digits=14, decimal_places=4)
    quantity = QuantityField()
    base_quantity = QuantityField()
    unit_price = MoneyField(help_text="Per unit, as shown (GST-inclusive if price_includes_tax).")
    mrp = MoneyField()
    price_includes_tax = models.BooleanField(default=True)
    line_discount = MoneyField()
    promotion = models.ForeignKey(Promotion, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    bill_discount_share = MoneyField()
    taxable_amount = MoneyField()
    tax_rate = models.DecimalField(max_digits=5, decimal_places=2)
    cess_rate = models.DecimalField(max_digits=5, decimal_places=2, default=Decimal("0"))
    cgst = MoneyField()
    sgst = MoneyField()
    igst = MoneyField()
    cess = MoneyField()
    line_total = MoneyField()
    cost_amount = MoneyField()
    returned_base_quantity = QuantityField()

    class Meta:
        ordering = ["line_no"]
        constraints = [models.UniqueConstraint(fields=["invoice", "line_no"], name="uniq_invoice_line")]


class InvoiceItemAllocation(UUIDModel):
    """Which batches a line drew stock from (FEFO); returns go back to the same batches."""

    item = models.ForeignKey(InvoiceItem, on_delete=models.CASCADE, related_name="allocations")
    batch = models.ForeignKey("inventory.InventoryBatch", on_delete=models.PROTECT, related_name="+")
    base_quantity = QuantityField()
    unit_cost = MoneyField()
    returned_base_quantity = QuantityField()


class Payment(OrganizationScopedModel):
    class Method(models.TextChoices):
        CASH = "cash", "Cash"
        UPI = "upi", "UPI"
        CARD = "card", "Card"
        OTHER = "other", "Other"

    class Status(models.TextChoices):
        PENDING = "pending", "Pending confirmation"
        CONFIRMED = "confirmed", "Confirmed"
        FAILED = "failed", "Failed"
        REFUNDED = "refunded", "Refunded"

    class Kind(models.TextChoices):
        SALE = "sale", "Sale"
        REFUND = "refund", "Refund"

    store = models.ForeignKey("tenancy.Store", on_delete=models.PROTECT, related_name="+")
    invoice = models.ForeignKey(Invoice, null=True, blank=True, on_delete=models.PROTECT, related_name="payments")
    sales_return = models.ForeignKey("SalesReturn", null=True, blank=True, on_delete=models.PROTECT, related_name="refunds")
    shift = models.ForeignKey(CashierShift, null=True, blank=True, on_delete=models.PROTECT, related_name="payments")
    kind = models.CharField(max_length=8, choices=Kind.choices, default=Kind.SALE)
    method = models.CharField(max_length=8, choices=Method.choices)
    amount = MoneyField(validators=[MinValueValidator(Decimal("0.01"))])
    status = models.CharField(max_length=10, choices=Status.choices)
    reference = models.CharField(max_length=80, blank=True, help_text="UTR / card approval code.")
    provider = models.CharField(max_length=30, default="manual")
    provider_payment_id = models.CharField(max_length=80, blank=True)
    received_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="+")
    confirmed_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    confirmed_at = models.DateTimeField(null=True, blank=True)
    failure_reason = models.CharField(max_length=200, blank=True)

    class Meta:
        ordering = ["-created_at"]
        constraints = [
            models.UniqueConstraint(fields=["provider", "provider_payment_id"], condition=~Q(provider_payment_id=""),
                                    name="uniq_provider_payment"),
        ]
        indexes = [models.Index(fields=["organization", "status"])]


class SalesReturn(OrganizationScopedModel):
    class Status(models.TextChoices):
        PENDING = "pending_approval", "Awaiting approval"
        COMPLETED = "completed", "Completed"
        REJECTED = "rejected", "Rejected"

    class RefundMethod(models.TextChoices):
        CASH = "cash", "Cash"
        UPI = "upi", "UPI"
        CARD = "card", "Card"
        CREDIT = "store_credit", "Customer account credit"

    store = models.ForeignKey("tenancy.Store", on_delete=models.PROTECT, related_name="+")
    invoice = models.ForeignKey(Invoice, on_delete=models.PROTECT, related_name="returns")
    shift = models.ForeignKey(CashierShift, null=True, blank=True, on_delete=models.PROTECT, related_name="returns")
    number = models.CharField(max_length=40)
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.PENDING)
    reason = models.CharField(max_length=300)
    refund_method = models.CharField(max_length=15, choices=RefundMethod.choices)
    refund_amount = MoneyField()
    requested_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="+")
    decided_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    decided_at = models.DateTimeField(null=True, blank=True)
    decision_note = models.CharField(max_length=300, blank=True)

    class Meta:
        ordering = ["-created_at"]
        constraints = [models.UniqueConstraint(fields=["organization", "number"], name="uniq_sales_return_number")]


class SalesReturnItem(UUIDModel):
    sales_return = models.ForeignKey(SalesReturn, on_delete=models.CASCADE, related_name="items")
    invoice_item = models.ForeignKey(InvoiceItem, on_delete=models.PROTECT, related_name="return_items")
    base_quantity = QuantityField()
    restock_bucket = models.CharField(max_length=12, default="sellable")
    taxable_amount = MoneyField()
    tax_amount = MoneyField()
    refund_amount = MoneyField()


class PaymentGatewayConfig(OrganizationScopedModel):
    """Webhook credentials for an online payment provider. The secret is never returned by the API."""

    class Provider(models.TextChoices):
        RAZORPAY = "razorpay", "Razorpay"

    provider = models.CharField(max_length=20, choices=Provider.choices)
    webhook_secret = models.CharField(max_length=200)
    is_active = models.BooleanField(default=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["organization", "provider"], name="uniq_gateway_per_org")]


class WebhookEvent(models.Model):
    """Every verified webhook delivery, for idempotency and audit."""

    organization = models.ForeignKey("tenancy.Organization", on_delete=models.PROTECT, related_name="+")
    provider = models.CharField(max_length=20)
    event_id = models.CharField(max_length=100)
    event_type = models.CharField(max_length=60)
    payload = models.JSONField()
    received_at = models.DateTimeField(auto_now_add=True)
    processed = models.BooleanField(default=False)
    result = models.CharField(max_length=200, blank=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["provider", "event_id"], name="uniq_webhook_event")]

    def __str__(self):
        return f"{self.provider}:{self.event_id}"
