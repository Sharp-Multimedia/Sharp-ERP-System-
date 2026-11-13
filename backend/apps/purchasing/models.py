"""Suppliers, purchase orders, goods receipts (GRN), supplier invoices, payments and returns.

Quantities are tracked three ways and never mixed: ordered (PO), received (GRN, the only
thing that moves stock) and invoiced (supplier bill). All stored in base units.
"""

from decimal import Decimal

from django.conf import settings
from django.core.validators import MinValueValidator
from django.db import models

from apps.core.models import OrganizationScopedModel, UUIDModel
from apps.core.money import MoneyField, QuantityField
from apps.tenancy.models import gstin_validator, state_code_validator


class Supplier(OrganizationScopedModel):
    name = models.CharField(max_length=150)
    code = models.CharField(max_length=20, blank=True)
    contact_person = models.CharField(max_length=100, blank=True)
    phone = models.CharField(max_length=20, blank=True)
    email = models.EmailField(blank=True)
    gstin = models.CharField(max_length=15, blank=True, validators=[gstin_validator])
    state_code = models.CharField(max_length=2, blank=True, validators=[state_code_validator])
    address = models.TextField(blank=True)
    payment_terms_days = models.PositiveIntegerField(default=0)
    opening_balance = MoneyField(help_text="Amount owed to the supplier when you started.")
    is_active = models.BooleanField(default=True)
    notes = models.TextField(blank=True)

    class Meta:
        ordering = ["name"]
        constraints = [models.UniqueConstraint(fields=["organization", "name"], name="uniq_supplier_name")]

    def __str__(self):
        return self.name


class SupplierPriceHistory(models.Model):
    """Unit cost (per base unit, before GST) each time a supplier delivers a product."""

    supplier = models.ForeignKey(Supplier, on_delete=models.CASCADE, related_name="price_history")
    product = models.ForeignKey("catalog.Product", on_delete=models.CASCADE, related_name="supplier_prices")
    unit_cost = MoneyField()
    goods_receipt = models.ForeignKey("GoodsReceipt", null=True, on_delete=models.SET_NULL, related_name="+")
    recorded_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ["-recorded_at"]

    def __str__(self):
        return f"{self.supplier_id}/{self.product_id} {self.unit_cost}"


class PurchaseOrder(OrganizationScopedModel):
    class Status(models.TextChoices):
        DRAFT = "draft", "Draft"
        PENDING = "pending_approval", "Awaiting approval"
        APPROVED = "approved", "Approved"
        PARTIAL = "partially_received", "Partially received"
        RECEIVED = "received", "Received"
        CLOSED = "closed", "Closed"
        CANCELLED = "cancelled", "Cancelled"

    store = models.ForeignKey("tenancy.Store", on_delete=models.PROTECT, related_name="+")
    supplier = models.ForeignKey(Supplier, on_delete=models.PROTECT, related_name="purchase_orders")
    number = models.CharField(max_length=40)
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.DRAFT)
    order_date = models.DateField()
    expected_date = models.DateField(null=True, blank=True)
    notes = models.TextField(blank=True)
    subtotal = MoneyField()
    tax_total = MoneyField()
    total = MoneyField()
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="+"
    )
    approved_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    approved_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-created_at"]
        constraints = [models.UniqueConstraint(fields=["organization", "number"], name="uniq_po_number")]

    def __str__(self):
        return self.number


class PurchaseOrderItem(UUIDModel):
    order = models.ForeignKey(PurchaseOrder, on_delete=models.CASCADE, related_name="items")
    product = models.ForeignKey("catalog.Product", on_delete=models.PROTECT, related_name="+")
    unit = models.ForeignKey("catalog.Unit", on_delete=models.PROTECT, related_name="+")
    factor = models.DecimalField(
        max_digits=14, decimal_places=4, help_text="Base units per `unit` at order time."
    )
    quantity = QuantityField(validators=[MinValueValidator(0)], help_text="In `unit`.")
    unit_cost = MoneyField(help_text="Per `unit`, before GST.")
    tax_rate = models.DecimalField(max_digits=5, decimal_places=2)
    ordered_base_quantity = QuantityField()
    received_base_quantity = QuantityField()
    invoiced_base_quantity = QuantityField()

    @property
    def pending_base_quantity(self):
        return max(self.ordered_base_quantity - self.received_base_quantity, 0)


class GoodsReceipt(OrganizationScopedModel):
    """Goods received note. Posting it moves stock exactly once."""

    class Status(models.TextChoices):
        DRAFT = "draft", "Draft"
        POSTED = "posted", "Posted"

    store = models.ForeignKey("tenancy.Store", on_delete=models.PROTECT, related_name="+")
    supplier = models.ForeignKey(Supplier, on_delete=models.PROTECT, related_name="receipts")
    purchase_order = models.ForeignKey(
        PurchaseOrder, null=True, blank=True, on_delete=models.PROTECT, related_name="receipts"
    )
    number = models.CharField(max_length=40)
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.DRAFT)
    received_date = models.DateField()
    supplier_reference = models.CharField(
        max_length=60, blank=True, help_text="Delivery challan / bill number."
    )
    notes = models.TextField(blank=True)
    subtotal = MoneyField()
    tax_total = MoneyField()
    total = MoneyField()
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="+"
    )
    posted_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    posted_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-created_at"]
        constraints = [models.UniqueConstraint(fields=["organization", "number"], name="uniq_grn_number")]

    def __str__(self):
        return self.number


class GoodsReceiptItem(UUIDModel):
    receipt = models.ForeignKey(GoodsReceipt, on_delete=models.CASCADE, related_name="items")
    po_item = models.ForeignKey(
        PurchaseOrderItem, null=True, blank=True, on_delete=models.PROTECT, related_name="receipt_items"
    )
    product = models.ForeignKey("catalog.Product", on_delete=models.PROTECT, related_name="+")
    unit = models.ForeignKey("catalog.Unit", on_delete=models.PROTECT, related_name="+")
    factor = models.DecimalField(max_digits=14, decimal_places=4)
    quantity = QuantityField(validators=[MinValueValidator(0)], help_text="Paid quantity, in `unit`.")
    free_quantity = QuantityField(
        validators=[MinValueValidator(0)], help_text="Scheme / free goods, in `unit`."
    )
    base_quantity = QuantityField(help_text="(quantity + free) x factor")
    unit_cost = MoneyField(help_text="Per `unit`, before GST.")
    discount_amount = MoneyField()
    tax_rate = models.DecimalField(max_digits=5, decimal_places=2)
    taxable_amount = MoneyField()
    tax_amount = MoneyField()
    batch_no = models.CharField(max_length=60, blank=True)
    mfg_date = models.DateField(null=True, blank=True)
    expiry_date = models.DateField(null=True, blank=True)
    mrp = MoneyField(null=True, blank=True, default=None)
    batch = models.ForeignKey(
        "inventory.InventoryBatch", null=True, blank=True, on_delete=models.PROTECT, related_name="+"
    )
    invoiced_base_quantity = QuantityField()


class SupplierInvoice(OrganizationScopedModel):
    class Status(models.TextChoices):
        UNPAID = "unpaid", "Unpaid"
        PARTIAL = "partial", "Partly paid"
        PAID = "paid", "Paid"

    supplier = models.ForeignKey(Supplier, on_delete=models.PROTECT, related_name="invoices")
    store = models.ForeignKey("tenancy.Store", on_delete=models.PROTECT, related_name="+")
    invoice_number = models.CharField(max_length=60)
    invoice_date = models.DateField()
    due_date = models.DateField(null=True, blank=True)
    subtotal = MoneyField()
    tax_total = MoneyField()
    round_off = MoneyField()
    total = MoneyField()
    paid_amount = MoneyField()
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.UNPAID)
    notes = models.TextField(blank=True)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="+"
    )

    class Meta:
        ordering = ["-invoice_date", "-created_at"]
        constraints = [
            models.UniqueConstraint(
                fields=["supplier", "invoice_number"], name="uniq_supplier_invoice_number"
            ),
        ]

    def __str__(self):
        return self.invoice_number

    @property
    def balance_due(self):
        return self.total - self.paid_amount


class SupplierInvoiceItem(UUIDModel):
    invoice = models.ForeignKey(SupplierInvoice, on_delete=models.CASCADE, related_name="items")
    receipt_item = models.ForeignKey(GoodsReceiptItem, on_delete=models.PROTECT, related_name="invoice_items")
    base_quantity = QuantityField()
    unit_cost = MoneyField(help_text="Per base unit, before GST, as billed.")
    tax_rate = models.DecimalField(max_digits=5, decimal_places=2)
    taxable_amount = MoneyField()
    tax_amount = MoneyField()


class SupplierPayment(OrganizationScopedModel):
    class Method(models.TextChoices):
        CASH = "cash", "Cash"
        BANK = "bank_transfer", "Bank transfer / NEFT / RTGS"
        UPI = "upi", "UPI"
        CHEQUE = "cheque", "Cheque"
        OTHER = "other", "Other"

    supplier = models.ForeignKey(Supplier, on_delete=models.PROTECT, related_name="payments")
    invoice = models.ForeignKey(
        SupplierInvoice, null=True, blank=True, on_delete=models.PROTECT, related_name="payments"
    )
    amount = MoneyField(validators=[MinValueValidator(Decimal("0.01"))])
    method = models.CharField(max_length=15, choices=Method.choices)
    reference = models.CharField(max_length=80, blank=True)
    paid_on = models.DateField()
    notes = models.CharField(max_length=300, blank=True)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="+"
    )

    class Meta:
        ordering = ["-paid_on", "-created_at"]


class PurchaseReturn(OrganizationScopedModel):
    """Goods sent back to a supplier (expired, damaged, wrong). Posts stock out once."""

    store = models.ForeignKey("tenancy.Store", on_delete=models.PROTECT, related_name="+")
    supplier = models.ForeignKey(Supplier, on_delete=models.PROTECT, related_name="returns")
    number = models.CharField(max_length=40)
    reason = models.CharField(max_length=300)
    total = MoneyField()
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="+"
    )

    class Meta:
        ordering = ["-created_at"]
        constraints = [
            models.UniqueConstraint(fields=["organization", "number"], name="uniq_purchase_return_number")
        ]


class PurchaseReturnItem(UUIDModel):
    purchase_return = models.ForeignKey(PurchaseReturn, on_delete=models.CASCADE, related_name="items")
    product = models.ForeignKey("catalog.Product", on_delete=models.PROTECT, related_name="+")
    batch = models.ForeignKey("inventory.InventoryBatch", on_delete=models.PROTECT, related_name="+")
    bucket = models.CharField(max_length=12, default="sellable")
    base_quantity = QuantityField()
    unit_cost = MoneyField(help_text="Per base unit, before GST.")
    tax_rate = models.DecimalField(max_digits=5, decimal_places=2)
    amount = MoneyField(help_text="Including GST.")


class SupplierLedgerEntry(models.Model):
    """Append-only payables ledger. Positive = we owe more."""

    class Kind(models.TextChoices):
        OPENING = "opening", "Opening balance"
        INVOICE = "invoice", "Supplier invoice"
        PAYMENT = "payment", "Payment"
        RETURN = "return", "Purchase return (debit note)"

    organization = models.ForeignKey("tenancy.Organization", on_delete=models.PROTECT, related_name="+")
    supplier = models.ForeignKey(Supplier, on_delete=models.PROTECT, related_name="ledger")
    kind = models.CharField(max_length=10, choices=Kind.choices)
    amount = MoneyField()
    source_id = models.CharField(max_length=64)
    description = models.CharField(max_length=200)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="+"
    )
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ["created_at"]
        constraints = [
            models.UniqueConstraint(
                fields=["supplier", "kind", "source_id"], name="uniq_supplier_ledger_source"
            ),
        ]

    def __str__(self):
        return f"{self.kind} {self.amount}"

    def save(self, *args, **kwargs):
        if not self._state.adding:
            raise PermissionError("Ledger entries are append-only.")
        super().save(*args, **kwargs)
