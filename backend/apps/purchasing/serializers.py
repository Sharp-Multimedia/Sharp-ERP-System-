from rest_framework import serializers

from apps.catalog.models import Product, Unit
from apps.core.money import money
from apps.inventory.models import Bucket, InventoryBatch
from apps.inventory.serializers import product_brief
from apps.tenancy.models import Store
from apps.tenancy.serializers import TenantRelatedField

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
)


class SupplierSerializer(serializers.ModelSerializer):
    balance = serializers.DecimalField(max_digits=16, decimal_places=2, read_only=True, default=None)

    class Meta:
        model = Supplier
        fields = [
            "id",
            "name",
            "code",
            "contact_person",
            "phone",
            "email",
            "gstin",
            "state_code",
            "address",
            "payment_terms_days",
            "opening_balance",
            "is_active",
            "notes",
            "balance",
            "created_at",
        ]
        read_only_fields = ["id", "created_at"]
        validators = []

    def validate_gstin(self, v):
        return v.strip().upper()


class LedgerEntrySerializer(serializers.ModelSerializer):
    class Meta:
        model = SupplierLedgerEntry
        fields = ["id", "kind", "amount", "source_id", "description", "created_at"]


# ---------------------------------------------------------------- purchase orders


class POItemInput(serializers.Serializer):
    product = TenantRelatedField(Product)
    unit = TenantRelatedField(Unit)
    quantity = serializers.DecimalField(max_digits=14, decimal_places=3, min_value=0)
    unit_cost = serializers.DecimalField(max_digits=14, decimal_places=2, min_value=0)


class POInput(serializers.Serializer):
    store = TenantRelatedField(Store)
    supplier = TenantRelatedField(Supplier)
    order_date = serializers.DateField(required=False)
    expected_date = serializers.DateField(required=False, allow_null=True)
    notes = serializers.CharField(required=False, allow_blank=True, default="")
    items = POItemInput(many=True)


class POUpdateInput(serializers.Serializer):
    order_date = serializers.DateField(required=False)
    expected_date = serializers.DateField(required=False, allow_null=True)
    notes = serializers.CharField(required=False, allow_blank=True)
    items = POItemInput(many=True, required=False)


class POItemSerializer(serializers.ModelSerializer):
    product = serializers.SerializerMethodField()
    unit_code = serializers.CharField(source="unit.code")
    pending_base_quantity = serializers.DecimalField(max_digits=14, decimal_places=3, read_only=True)

    class Meta:
        model = PurchaseOrderItem
        fields = [
            "id",
            "product",
            "unit",
            "unit_code",
            "factor",
            "quantity",
            "unit_cost",
            "tax_rate",
            "ordered_base_quantity",
            "received_base_quantity",
            "invoiced_base_quantity",
            "pending_base_quantity",
        ]

    def get_product(self, obj) -> dict:
        return product_brief(obj.product)


class POSerializer(serializers.ModelSerializer):
    store_name = serializers.CharField(source="store.name")
    supplier_name = serializers.CharField(source="supplier.name")
    created_by_name = serializers.CharField(source="created_by.full_name", default=None)
    approved_by_name = serializers.CharField(source="approved_by.full_name", default=None)
    items = POItemSerializer(many=True, read_only=True)

    class Meta:
        model = PurchaseOrder
        fields = [
            "id",
            "number",
            "status",
            "store",
            "store_name",
            "supplier",
            "supplier_name",
            "order_date",
            "expected_date",
            "notes",
            "subtotal",
            "tax_total",
            "total",
            "created_by_name",
            "approved_by_name",
            "approved_at",
            "created_at",
            "items",
        ]


# ---------------------------------------------------------------- goods receipts


class GRNItemInput(serializers.Serializer):
    po_item = TenantRelatedField(
        PurchaseOrderItem, org_field="order__organization", required=False, allow_null=True
    )
    product = TenantRelatedField(Product)
    unit = TenantRelatedField(Unit)
    quantity = serializers.DecimalField(max_digits=14, decimal_places=3, min_value=0)
    free_quantity = serializers.DecimalField(
        max_digits=14, decimal_places=3, min_value=0, required=False, default=0
    )
    unit_cost = serializers.DecimalField(max_digits=14, decimal_places=2, min_value=0)
    discount_amount = serializers.DecimalField(
        max_digits=14, decimal_places=2, min_value=0, required=False, default=0
    )
    batch_no = serializers.CharField(max_length=60, required=False, allow_blank=True, default="")
    mfg_date = serializers.DateField(required=False, allow_null=True)
    expiry_date = serializers.DateField(required=False, allow_null=True)
    mrp = serializers.DecimalField(
        max_digits=14, decimal_places=2, min_value=0, required=False, allow_null=True
    )

    def validate(self, attrs):
        if attrs.get("mfg_date") and attrs.get("expiry_date") and attrs["expiry_date"] <= attrs["mfg_date"]:
            raise serializers.ValidationError({"expiry_date": "Expiry must be after the manufacturing date."})
        return attrs


class GRNInput(serializers.Serializer):
    store = TenantRelatedField(Store)
    supplier = TenantRelatedField(Supplier)
    purchase_order = TenantRelatedField(PurchaseOrder, required=False, allow_null=True)
    received_date = serializers.DateField(required=False)
    supplier_reference = serializers.CharField(max_length=60, required=False, allow_blank=True, default="")
    notes = serializers.CharField(required=False, allow_blank=True, default="")
    items = GRNItemInput(many=True)
    post = serializers.BooleanField(required=False, default=False, help_text="Post immediately after saving.")


class GRNUpdateInput(serializers.Serializer):
    received_date = serializers.DateField(required=False)
    supplier_reference = serializers.CharField(max_length=60, required=False, allow_blank=True)
    notes = serializers.CharField(required=False, allow_blank=True)
    items = GRNItemInput(many=True, required=False)


class GRNItemSerializer(serializers.ModelSerializer):
    product = serializers.SerializerMethodField()
    unit_code = serializers.CharField(source="unit.code")

    class Meta:
        model = GoodsReceiptItem
        fields = [
            "id",
            "po_item",
            "product",
            "unit",
            "unit_code",
            "factor",
            "quantity",
            "free_quantity",
            "base_quantity",
            "unit_cost",
            "discount_amount",
            "tax_rate",
            "taxable_amount",
            "tax_amount",
            "batch_no",
            "mfg_date",
            "expiry_date",
            "mrp",
            "batch",
            "invoiced_base_quantity",
        ]

    def get_product(self, obj) -> dict:
        return product_brief(obj.product)


class GRNSerializer(serializers.ModelSerializer):
    store_name = serializers.CharField(source="store.name")
    supplier_name = serializers.CharField(source="supplier.name")
    purchase_order_number = serializers.CharField(source="purchase_order.number", default=None)
    created_by_name = serializers.CharField(source="created_by.full_name", default=None)
    posted_by_name = serializers.CharField(source="posted_by.full_name", default=None)
    items = GRNItemSerializer(many=True, read_only=True)

    class Meta:
        model = GoodsReceipt
        fields = [
            "id",
            "number",
            "status",
            "store",
            "store_name",
            "supplier",
            "supplier_name",
            "purchase_order",
            "purchase_order_number",
            "received_date",
            "supplier_reference",
            "notes",
            "subtotal",
            "tax_total",
            "total",
            "created_by_name",
            "posted_by_name",
            "posted_at",
            "created_at",
            "items",
        ]


class UninvoicedItemSerializer(serializers.ModelSerializer):
    product = serializers.SerializerMethodField()
    receipt_number = serializers.CharField(source="receipt.number")
    received_date = serializers.DateField(source="receipt.received_date")
    billable_base_quantity = serializers.SerializerMethodField()
    base_unit_cost = serializers.SerializerMethodField()

    class Meta:
        model = GoodsReceiptItem
        fields = [
            "id",
            "receipt",
            "receipt_number",
            "received_date",
            "product",
            "billable_base_quantity",
            "base_unit_cost",
            "tax_rate",
        ]

    def get_product(self, obj) -> dict:
        return product_brief(obj.product)

    def get_billable_base_quantity(self, obj) -> str:
        return str(obj.quantity * obj.factor - obj.invoiced_base_quantity)

    def get_base_unit_cost(self, obj) -> str:
        return str(money(obj.unit_cost / obj.factor))


# ---------------------------------------------------------------- invoices, payments, returns


class InvoiceItemInput(serializers.Serializer):
    receipt_item = TenantRelatedField(GoodsReceiptItem, org_field="receipt__organization")
    base_quantity = serializers.DecimalField(
        max_digits=14, decimal_places=3, min_value=0, required=False, allow_null=True
    )
    unit_cost = serializers.DecimalField(
        max_digits=14, decimal_places=2, min_value=0, required=False, allow_null=True
    )


class InvoiceInput(serializers.Serializer):
    supplier = TenantRelatedField(Supplier)
    store = TenantRelatedField(Store)
    invoice_number = serializers.CharField(max_length=60)
    invoice_date = serializers.DateField()
    due_date = serializers.DateField(required=False, allow_null=True)
    round_off = serializers.DecimalField(max_digits=8, decimal_places=2, required=False, default=0)
    notes = serializers.CharField(required=False, allow_blank=True, default="")
    items = InvoiceItemInput(many=True)


class InvoiceItemSerializer(serializers.ModelSerializer):
    product = serializers.SerializerMethodField()
    receipt_number = serializers.CharField(source="receipt_item.receipt.number")

    class Meta:
        model = SupplierInvoiceItem
        fields = [
            "id",
            "receipt_item",
            "receipt_number",
            "product",
            "base_quantity",
            "unit_cost",
            "tax_rate",
            "taxable_amount",
            "tax_amount",
        ]

    def get_product(self, obj) -> dict:
        return product_brief(obj.receipt_item.product)


class InvoiceSerializer(serializers.ModelSerializer):
    supplier_name = serializers.CharField(source="supplier.name")
    store_name = serializers.CharField(source="store.name")
    balance_due = serializers.DecimalField(max_digits=14, decimal_places=2, read_only=True)
    items = InvoiceItemSerializer(many=True, read_only=True)

    class Meta:
        model = SupplierInvoice
        fields = [
            "id",
            "supplier",
            "supplier_name",
            "store",
            "store_name",
            "invoice_number",
            "invoice_date",
            "due_date",
            "subtotal",
            "tax_total",
            "round_off",
            "total",
            "paid_amount",
            "balance_due",
            "status",
            "notes",
            "created_at",
            "items",
        ]


class PaymentInput(serializers.Serializer):
    supplier = TenantRelatedField(Supplier)
    invoice = TenantRelatedField(SupplierInvoice, required=False, allow_null=True)
    amount = serializers.DecimalField(max_digits=14, decimal_places=2, min_value=0)
    method = serializers.ChoiceField(choices=SupplierPayment.Method.choices)
    reference = serializers.CharField(max_length=80, required=False, allow_blank=True, default="")
    paid_on = serializers.DateField(required=False)
    notes = serializers.CharField(max_length=300, required=False, allow_blank=True, default="")


class PaymentSerializer(serializers.ModelSerializer):
    supplier_name = serializers.CharField(source="supplier.name")
    invoice_number = serializers.CharField(source="invoice.invoice_number", default=None)

    class Meta:
        model = SupplierPayment
        fields = [
            "id",
            "supplier",
            "supplier_name",
            "invoice",
            "invoice_number",
            "amount",
            "method",
            "reference",
            "paid_on",
            "notes",
            "created_at",
        ]


class ReturnItemInput(serializers.Serializer):
    batch = TenantRelatedField(InventoryBatch)
    base_quantity = serializers.DecimalField(max_digits=14, decimal_places=3, min_value=0)
    bucket = serializers.ChoiceField(choices=Bucket.choices, required=False, default=Bucket.SELLABLE)
    unit_cost = serializers.DecimalField(
        max_digits=14, decimal_places=2, min_value=0, required=False, allow_null=True
    )


class ReturnInput(serializers.Serializer):
    store = TenantRelatedField(Store)
    supplier = TenantRelatedField(Supplier)
    reason = serializers.CharField(max_length=300)
    items = ReturnItemInput(many=True)


class ReturnItemSerializer(serializers.ModelSerializer):
    product = serializers.SerializerMethodField()
    batch_no = serializers.CharField(source="batch.batch_no")

    class Meta:
        model = PurchaseReturnItem
        fields = [
            "id",
            "product",
            "batch",
            "batch_no",
            "bucket",
            "base_quantity",
            "unit_cost",
            "tax_rate",
            "amount",
        ]

    def get_product(self, obj) -> dict:
        return product_brief(obj.product)


class ReturnSerializer(serializers.ModelSerializer):
    supplier_name = serializers.CharField(source="supplier.name")
    store_name = serializers.CharField(source="store.name")
    items = ReturnItemSerializer(many=True, read_only=True)

    class Meta:
        model = PurchaseReturn
        fields = [
            "id",
            "number",
            "store",
            "store_name",
            "supplier",
            "supplier_name",
            "reason",
            "total",
            "created_at",
            "items",
        ]


class ReorderRowSerializer(serializers.Serializer):
    product = serializers.SerializerMethodField()
    on_hand = serializers.DecimalField(max_digits=14, decimal_places=3)
    min_stock = serializers.DecimalField(max_digits=14, decimal_places=3)
    max_stock = serializers.DecimalField(max_digits=14, decimal_places=3)
    suggested_quantity = serializers.DecimalField(max_digits=14, decimal_places=3)
    last_supplier = serializers.SerializerMethodField()
    last_unit_cost = serializers.DecimalField(max_digits=14, decimal_places=2)

    def get_product(self, obj) -> dict:
        return product_brief(obj["product"])

    def get_last_supplier(self, obj) -> dict | None:
        s = obj["last_supplier"]
        return {"id": str(s.pk), "name": s.name} if s else None
