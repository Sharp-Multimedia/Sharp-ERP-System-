from decimal import Decimal

from rest_framework import serializers

from apps.catalog.models import Product, Unit
from apps.customers.models import Customer
from apps.tenancy.models import BillingCounter, Store

from .models import CashierShift, Invoice, InvoiceItem, Payment


class CashierShiftSerializer(serializers.ModelSerializer):
    cashier_name = serializers.CharField(source="cashier.full_name", read_only=True)
    cashier_email = serializers.CharField(source="cashier.email", read_only=True)
    store_name = serializers.CharField(source="store.name", read_only=True)
    counter_code = serializers.CharField(source="counter.code", read_only=True)
    counter_name = serializers.CharField(source="counter.name", read_only=True)

    class Meta:
        model = CashierShift
        fields = [
            "id",
            "store",
            "store_name",
            "counter",
            "counter_code",
            "counter_name",
            "cashier",
            "cashier_name",
            "cashier_email",
            "status",
            "opened_at",
            "opening_cash",
            "closed_at",
            "counted_cash",
            "expected_cash",
            "variance",
            "closing_note",
            "summary",
        ]
        read_only_fields = fields


class OpenShiftInputSerializer(serializers.Serializer):
    store = serializers.PrimaryKeyRelatedField(queryset=Store.objects.all())
    counter = serializers.PrimaryKeyRelatedField(queryset=BillingCounter.objects.all())
    opening_cash = serializers.DecimalField(max_digits=12, decimal_places=2, min_value=Decimal("0"))
    device_identifier = serializers.UUIDField(required=False, allow_null=True)


class CloseShiftInputSerializer(serializers.Serializer):
    counted_cash = serializers.DecimalField(max_digits=12, decimal_places=2, min_value=Decimal("0"))
    note = serializers.CharField(required=False, allow_blank=True, max_length=300)


class InvoiceItemSerializer(serializers.ModelSerializer):
    class Meta:
        model = InvoiceItem
        fields = [
            "id",
            "line_no",
            "product",
            "product_name",
            "sku",
            "hsn_code",
            "serial_numbers",
            "warranty_months",
            "unit",
            "unit_code",
            "factor",
            "quantity",
            "unit_price",
            "mrp",
            "line_discount",
            "taxable_amount",
            "tax_rate",
            "cgst",
            "sgst",
            "igst",
            "line_total",
        ]


class PaymentSerializer(serializers.ModelSerializer):
    class Meta:
        model = Payment
        fields = ["id", "method", "amount", "status", "reference", "created_at"]


class InvoiceSerializer(serializers.ModelSerializer):
    items = InvoiceItemSerializer(many=True, read_only=True)
    payments = PaymentSerializer(many=True, read_only=True)
    cashier_name = serializers.CharField(source="cashier.full_name", read_only=True)
    store_name = serializers.CharField(source="store.name", read_only=True)
    store_code = serializers.CharField(source="store.code", read_only=True)
    counter_code = serializers.CharField(source="counter.code", read_only=True)
    revised_from_number = serializers.CharField(source="revised_from.number", read_only=True, default="")
    revised_to = serializers.SerializerMethodField()

    class Meta:
        model = Invoice
        fields = [
            "id",
            "number",
            "revised_from",
            "revised_from_number",
            "revised_to",
            "cancel_reason",
            "client_uuid",
            "status",
            "payment_status",
            "billed_at",
            "store",
            "store_name",
            "store_code",
            "counter",
            "counter_code",
            "shift",
            "cashier",
            "cashier_name",
            "customer",
            "customer_name",
            "customer_phone",
            "items_total",
            "discount_total",
            "bill_discount",
            "taxable_total",
            "cgst_total",
            "sgst_total",
            "igst_total",
            "cess_total",
            "round_off",
            "grand_total",
            "paid_total",
            "pending_total",
            "credit_total",
            "cash_tendered",
            "change_given",
            "notes",
            "items",
            "payments",
        ]

    def get_revised_to(self, obj):
        """The corrected bill that replaced this one, if it was edited."""
        rev = next(iter(obj.revisions.all()), None)
        return {"id": str(rev.pk), "number": rev.number} if rev else None


class InvoiceDetailsInputSerializer(serializers.Serializer):
    """Edits that do not change what was sold."""

    customer_name = serializers.CharField(required=False, allow_blank=True, max_length=150)
    customer_phone = serializers.CharField(required=False, allow_blank=True, max_length=16)
    notes = serializers.CharField(required=False, allow_blank=True, max_length=300)
    payment_method = serializers.ChoiceField(choices=Payment.Method.choices, required=False)


class CheckoutItemInputSerializer(serializers.Serializer):
    product = serializers.PrimaryKeyRelatedField(queryset=Product.objects.all())
    unit = serializers.PrimaryKeyRelatedField(queryset=Unit.objects.all(), required=False, allow_null=True)
    quantity = serializers.DecimalField(max_digits=12, decimal_places=3, min_value=Decimal("0.001"))
    unit_price = serializers.DecimalField(max_digits=12, decimal_places=2, required=False, allow_null=True)
    discount = serializers.DecimalField(max_digits=12, decimal_places=2, required=False, default=Decimal("0"))
    serials = serializers.ListField(child=serializers.CharField(max_length=60), required=False, default=list)


class PaymentInputSerializer(serializers.Serializer):
    method = serializers.ChoiceField(choices=Payment.Method.choices)
    amount = serializers.DecimalField(max_digits=12, decimal_places=2, min_value=Decimal("0.01"))
    reference = serializers.CharField(required=False, allow_blank=True, max_length=80, default="")


class CheckoutInputSerializer(serializers.Serializer):
    client_uuid = serializers.UUIDField(required=False)
    store = serializers.PrimaryKeyRelatedField(queryset=Store.objects.all())
    counter = serializers.PrimaryKeyRelatedField(queryset=BillingCounter.objects.all())
    shift = serializers.PrimaryKeyRelatedField(queryset=CashierShift.objects.all())
    device = serializers.UUIDField()  # Device identifier UUID
    number = serializers.CharField(required=False, allow_blank=True)
    customer = serializers.PrimaryKeyRelatedField(queryset=Customer.objects.all(), required=False, allow_null=True)
    customer_name = serializers.CharField(required=False, allow_blank=True, default="")
    customer_phone = serializers.CharField(required=False, allow_blank=True, default="")
    items = CheckoutItemInputSerializer(many=True)
    payments = PaymentInputSerializer(many=True)
    credit_amount = serializers.DecimalField(
        max_digits=12, decimal_places=2, required=False, default=Decimal("0"), min_value=Decimal("0"),
        help_text="Unpaid part of the bill, put on the customer's account (needs a customer mobile).",
    )
    cash_tendered = serializers.DecimalField(max_digits=12, decimal_places=2, required=False, default=Decimal("0"))
    bill_discount = serializers.DecimalField(max_digits=12, decimal_places=2, required=False, default=Decimal("0"))
    client_total = serializers.DecimalField(max_digits=12, decimal_places=2, required=False, allow_null=True)
    notes = serializers.CharField(required=False, allow_blank=True, max_length=300, default="")


class ReviseInputSerializer(serializers.Serializer):
    """Corrected contents of a bill; the old bill is cancelled and a new one issued."""

    items = CheckoutItemInputSerializer(many=True)
    payments = PaymentInputSerializer(many=True, required=False)
    payment_method = serializers.ChoiceField(
        choices=Payment.Method.choices, required=False,
        help_text="Without `payments`: one payment of this method for the recalculated total (default: as before).",
    )
    cash_tendered = serializers.DecimalField(max_digits=12, decimal_places=2, required=False, default=Decimal("0"))
    bill_discount = serializers.DecimalField(max_digits=12, decimal_places=2, required=False, default=Decimal("0"))
    customer_name = serializers.CharField(required=False, allow_blank=True, max_length=150)
    customer_phone = serializers.CharField(required=False, allow_blank=True, max_length=16)
    notes = serializers.CharField(required=False, allow_blank=True, max_length=300)
    reason = serializers.CharField(required=False, allow_blank=True, max_length=200, default="")
