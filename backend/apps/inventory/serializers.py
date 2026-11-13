from rest_framework import serializers

from apps.catalog.models import Product
from apps.tenancy.models import Store
from apps.tenancy.serializers import TenantRelatedField

from .models import (
    Bucket,
    InventoryBalance,
    InventoryBatch,
    InventoryMovement,
    StockAdjustment,
    StockAdjustmentLine,
    StockCount,
    StockCountLine,
    StockTransfer,
    StockTransferLine,
)


def product_brief(p) -> dict:
    return {
        "id": str(p.pk),
        "sku": p.sku,
        "name": p.name,
        "translations": {t.language: t.name for t in p.translations.all()},
        "base_unit_code": p.base_unit.code,
        "track_batches": p.track_batches,
        "track_expiry": p.track_expiry,
        "track_serials": p.track_serials,
    }


class StockRowSerializer(serializers.Serializer):
    """One product's stock in the selected store(s)."""

    product = serializers.SerializerMethodField()
    sellable = serializers.DecimalField(max_digits=14, decimal_places=3)
    quarantine = serializers.DecimalField(max_digits=14, decimal_places=3)
    damaged = serializers.DecimalField(max_digits=14, decimal_places=3)
    min_stock = serializers.DecimalField(max_digits=14, decimal_places=3)
    max_stock = serializers.DecimalField(max_digits=14, decimal_places=3)
    stock_value = serializers.DecimalField(max_digits=16, decimal_places=2, allow_null=True)
    status = serializers.SerializerMethodField()

    def get_product(self, obj) -> dict:
        return product_brief(obj)

    def get_status(self, obj) -> str:
        if obj.sellable <= 0:
            return "out"
        if obj.min_stock and obj.sellable < obj.min_stock:
            return "low"
        return "ok"

    def to_representation(self, instance):
        data = super().to_representation(instance)
        if not self.context.get("can_see_cost"):
            data["stock_value"] = None
        return data


class BatchBalanceSerializer(serializers.ModelSerializer):
    product = serializers.SerializerMethodField()
    store = serializers.UUIDField(source="store_id")
    store_name = serializers.CharField(source="store.name")
    batch = serializers.UUIDField(source="batch_id")
    batch_no = serializers.CharField(source="batch.batch_no")
    expiry_date = serializers.DateField(source="batch.expiry_date")
    mfg_date = serializers.DateField(source="batch.mfg_date")
    received_at = serializers.DateTimeField(source="batch.received_at")
    cost_price = serializers.DecimalField(source="batch.cost_price", max_digits=14, decimal_places=2)
    mrp = serializers.DecimalField(source="batch.mrp", max_digits=14, decimal_places=2)

    class Meta:
        model = InventoryBalance
        fields = [
            "id",
            "product",
            "store",
            "store_name",
            "batch",
            "batch_no",
            "expiry_date",
            "mfg_date",
            "received_at",
            "bucket",
            "quantity",
            "cost_price",
            "mrp",
        ]

    def get_product(self, obj) -> dict:
        return product_brief(obj.product)

    def to_representation(self, instance):
        data = super().to_representation(instance)
        if not self.context.get("can_see_cost"):
            data["cost_price"] = None
        return data


class MovementSerializer(serializers.ModelSerializer):
    product = serializers.SerializerMethodField()
    store_name = serializers.CharField(source="store.name")
    batch_no = serializers.CharField(source="batch.batch_no")
    actor_name = serializers.CharField(source="actor.full_name", default=None)

    class Meta:
        model = InventoryMovement
        fields = [
            "id",
            "created_at",
            "product",
            "store",
            "store_name",
            "batch",
            "batch_no",
            "bucket",
            "movement_type",
            "quantity",
            "balance_after",
            "unit_cost",
            "source_type",
            "source_id",
            "reason",
            "actor_name",
        ]

    def get_product(self, obj) -> dict:
        return product_brief(obj.product)

    def to_representation(self, instance):
        data = super().to_representation(instance)
        if not self.context.get("can_see_cost"):
            data["unit_cost"] = None
        return data


# ---------------------------------------------------------------- documents


class AdjustmentLineInput(serializers.Serializer):
    product = TenantRelatedField(Product)
    quantity = serializers.DecimalField(max_digits=14, decimal_places=3, min_value=0)
    batch = TenantRelatedField(InventoryBatch, required=False, allow_null=True)
    batch_no = serializers.CharField(max_length=60, required=False, allow_blank=True)
    expiry_date = serializers.DateField(required=False, allow_null=True)
    mfg_date = serializers.DateField(required=False, allow_null=True)
    unit_cost = serializers.DecimalField(
        max_digits=14, decimal_places=2, min_value=0, required=False, allow_null=True
    )
    from_bucket = serializers.ChoiceField(choices=Bucket.choices, required=False)


class AdjustmentInput(serializers.Serializer):
    store = TenantRelatedField(Store)
    kind = serializers.ChoiceField(choices=StockAdjustment.Kind.choices)
    reason = serializers.CharField(max_length=300)
    lines = AdjustmentLineInput(many=True)


class AdjustmentLineSerializer(serializers.ModelSerializer):
    product = serializers.SerializerMethodField()
    batch_no = serializers.CharField(source="batch.batch_no")
    expiry_date = serializers.DateField(source="batch.expiry_date")

    class Meta:
        model = StockAdjustmentLine
        fields = ["id", "product", "batch", "batch_no", "expiry_date", "quantity", "unit_cost"]

    def get_product(self, obj) -> dict:
        return product_brief(obj.product)


class AdjustmentSerializer(serializers.ModelSerializer):
    store_name = serializers.CharField(source="store.name")
    created_by_name = serializers.CharField(source="created_by.full_name", default=None)
    lines = AdjustmentLineSerializer(many=True, read_only=True)

    class Meta:
        model = StockAdjustment
        fields = [
            "id",
            "number",
            "store",
            "store_name",
            "kind",
            "reason",
            "created_by_name",
            "created_at",
            "lines",
        ]


class CountInput(serializers.Serializer):
    store = TenantRelatedField(Store)
    products = TenantRelatedField(Product, many=True, required=False)
    note = serializers.CharField(max_length=300, required=False, allow_blank=True)


class CountEntryInput(serializers.Serializer):
    line_id = serializers.UUIDField()
    counted_quantity = serializers.DecimalField(max_digits=14, decimal_places=3, allow_null=True)


class CountRecordInput(serializers.Serializer):
    entries = CountEntryInput(many=True)


class DecisionInput(serializers.Serializer):
    note = serializers.CharField(max_length=300, required=False, allow_blank=True, default="")


class CountLineSerializer(serializers.ModelSerializer):
    product = serializers.SerializerMethodField()
    batch_no = serializers.CharField(source="batch.batch_no")
    expiry_date = serializers.DateField(source="batch.expiry_date")
    variance = serializers.DecimalField(max_digits=14, decimal_places=3, read_only=True, allow_null=True)

    class Meta:
        model = StockCountLine
        fields = [
            "id",
            "product",
            "batch",
            "batch_no",
            "expiry_date",
            "system_quantity",
            "counted_quantity",
            "variance",
        ]

    def get_product(self, obj) -> dict:
        return product_brief(obj.product)


class CountSerializer(serializers.ModelSerializer):
    store_name = serializers.CharField(source="store.name")
    created_by_name = serializers.CharField(source="created_by.full_name", default=None)
    submitted_by_name = serializers.CharField(source="submitted_by.full_name", default=None)
    decided_by_name = serializers.CharField(source="decided_by.full_name", default=None)
    lines = CountLineSerializer(many=True, read_only=True)
    line_count = serializers.IntegerField(source="lines.count", read_only=True)

    class Meta:
        model = StockCount
        fields = [
            "id",
            "number",
            "store",
            "store_name",
            "status",
            "note",
            "created_by_name",
            "created_at",
            "submitted_by_name",
            "submitted_at",
            "decided_by_name",
            "decided_at",
            "decision_note",
            "line_count",
            "lines",
        ]


class TransferLineInput(serializers.Serializer):
    product = TenantRelatedField(Product)
    batch = TenantRelatedField(InventoryBatch, required=False, allow_null=True)
    quantity = serializers.DecimalField(max_digits=14, decimal_places=3, min_value=0)


class TransferInput(serializers.Serializer):
    from_store = TenantRelatedField(Store)
    to_store = TenantRelatedField(Store)
    note = serializers.CharField(max_length=300, required=False, allow_blank=True, default="")
    lines = TransferLineInput(many=True)


class TransferLineSerializer(serializers.ModelSerializer):
    product = serializers.SerializerMethodField()
    batch_no = serializers.CharField(source="batch.batch_no")
    expiry_date = serializers.DateField(source="batch.expiry_date")

    class Meta:
        model = StockTransferLine
        fields = ["id", "product", "batch", "batch_no", "expiry_date", "quantity"]

    def get_product(self, obj) -> dict:
        return product_brief(obj.product)


class TransferSerializer(serializers.ModelSerializer):
    from_store_name = serializers.CharField(source="from_store.name")
    to_store_name = serializers.CharField(source="to_store.name")
    created_by_name = serializers.CharField(source="created_by.full_name", default=None)
    lines = TransferLineSerializer(many=True, read_only=True)

    class Meta:
        model = StockTransfer
        fields = [
            "id",
            "number",
            "from_store",
            "from_store_name",
            "to_store",
            "to_store_name",
            "status",
            "note",
            "created_by_name",
            "created_at",
            "dispatched_at",
            "received_at",
            "lines",
        ]
