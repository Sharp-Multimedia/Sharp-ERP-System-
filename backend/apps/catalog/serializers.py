from rest_framework import serializers

from apps.tenancy.serializers import TenantRelatedField

from .models import (
    Brand,
    Category,
    Product,
    ProductPriceHistory,
    StoreProductSettings,
    TaxRate,
    Unit,
)

COST_PERMISSIONS = {"catalog.manage", "purchase.view", "report.financial"}


def can_see_cost(context) -> bool:
    ctx = context.get("tenant")
    return bool(ctx and COST_PERMISSIONS & ctx.permissions)


class UnitSerializer(serializers.ModelSerializer):
    class Meta:
        model = Unit
        fields = ["id", "code", "name", "dimension", "allow_fraction", "is_active"]
        validators = []

    def validate_code(self, v):
        return v.strip().upper()


class TaxRateSerializer(serializers.ModelSerializer):
    class Meta:
        model = TaxRate
        fields = ["id", "name", "rate", "cess_rate", "is_active"]
        validators = []


class CategorySerializer(serializers.ModelSerializer):
    parent = TenantRelatedField(Category, required=False, allow_null=True)
    path = serializers.SerializerMethodField()
    product_count = serializers.IntegerField(read_only=True, default=0)

    class Meta:
        model = Category
        fields = ["id", "name", "parent", "path", "is_active", "product_count"]
        validators = []

    def get_path(self, obj) -> str:
        names, node, depth = [obj.name], obj.parent, 0
        while node is not None and depth < 10:
            names.append(node.name)
            node, depth = node.parent, depth + 1
        return " / ".join(reversed(names))

    def validate_parent(self, parent):
        node, depth = parent, 0
        while node is not None and depth < 20:
            if self.instance is not None and node.pk == self.instance.pk:
                raise serializers.ValidationError("A category cannot be inside itself.")
            node, depth = node.parent, depth + 1
        return parent


class BrandSerializer(serializers.ModelSerializer):
    class Meta:
        model = Brand
        fields = ["id", "name", "is_active"]
        validators = []


class BarcodeSerializer(serializers.Serializer):
    barcode = serializers.RegexField(r"^[0-9A-Za-z\-]{3,64}$", max_length=64)
    unit = TenantRelatedField(Unit, required=False, allow_null=True)


class ConversionSerializer(serializers.Serializer):
    unit = TenantRelatedField(Unit)
    factor = serializers.DecimalField(max_digits=14, decimal_places=4, min_value=0)
    selling_price = serializers.DecimalField(
        max_digits=14, decimal_places=2, min_value=0, required=False, allow_null=True
    )


class TranslationsSerializer(serializers.Serializer):
    mr = serializers.CharField(max_length=200, required=False, allow_blank=True)
    hi = serializers.CharField(max_length=200, required=False, allow_blank=True)


class ProductSerializer(serializers.ModelSerializer):
    category = TenantRelatedField(Category, required=False, allow_null=True)
    brand = TenantRelatedField(Brand, required=False, allow_null=True)
    base_unit = TenantRelatedField(Unit)
    tax_rate = TenantRelatedField(TaxRate)
    translations = TranslationsSerializer(required=False)
    barcodes = BarcodeSerializer(many=True, required=False)
    conversions = ConversionSerializer(many=True, required=False)
    category_name = serializers.CharField(source="category.name", read_only=True, default=None)
    brand_name = serializers.CharField(source="brand.name", read_only=True, default=None)
    base_unit_code = serializers.CharField(source="base_unit.code", read_only=True)
    tax_rate_value = serializers.DecimalField(
        source="tax_rate.rate", max_digits=5, decimal_places=2, read_only=True
    )
    image = serializers.ImageField(read_only=True)

    class Meta:
        model = Product
        fields = [
            "id",
            "sku",
            "name",
            "translations",
            "category",
            "category_name",
            "brand",
            "brand_name",
            "base_unit",
            "base_unit_code",
            "tax_rate",
            "tax_rate_value",
            "hsn_code",
            "mrp",
            "selling_price",
            "purchase_price",
            "price_includes_tax",
            "track_batches",
            "track_expiry",
            "track_serials",
            "warranty_months",
            "size",
            "color",
            "design_code",
            "min_stock",
            "max_stock",
            "status",
            "image",
            "description",
            "barcodes",
            "conversions",
            "created_at",
            "updated_at",
        ]
        read_only_fields = ["id", "created_at", "updated_at"]
        validators = []

    def validate_sku(self, v):
        return v.strip()

    def validate(self, attrs):
        if attrs.get("track_serials", getattr(self.instance, "track_serials", False)):
            # A serial number is a one-unit batch, so serial tracking switches batch tracking on.
            attrs["track_batches"] = True
            unit = attrs.get("base_unit") or getattr(self.instance, "base_unit", None)
            if unit is not None and unit.allow_fraction:
                raise serializers.ValidationError({"track_serials": "Serial numbers need a whole-number unit such as PCS."})
        tb = attrs.get("track_batches", getattr(self.instance, "track_batches", False))
        te = attrs.get("track_expiry", getattr(self.instance, "track_expiry", False))
        if te and not tb:
            raise serializers.ValidationError({"track_expiry": "Expiry tracking needs batch tracking."})
        mn = attrs.get("min_stock", getattr(self.instance, "min_stock", 0))
        mx = attrs.get("max_stock", getattr(self.instance, "max_stock", 0))
        if mx and mx < mn:
            raise serializers.ValidationError({"max_stock": "Maximum stock must be at least the minimum."})
        return attrs

    def to_representation(self, instance):
        obj = instance
        data = super().to_representation(obj)
        data["translations"] = {t.language: t.name for t in obj.translations.all()}
        data["barcodes"] = [
            {
                "barcode": b.barcode,
                "unit": str(b.unit_id) if b.unit_id else None,
                "unit_code": b.unit.code if b.unit_id else None,
            }
            for b in obj.barcodes.all()
        ]
        data["conversions"] = [
            {
                "unit": str(c.unit_id),
                "unit_code": c.unit.code,
                "factor": str(c.factor),
                "selling_price": str(c.selling_price) if c.selling_price is not None else None,
            }
            for c in obj.conversions.all()
        ]
        if not can_see_cost(self.context):
            data["purchase_price"] = None
        return data


class StoreProductSettingsSerializer(serializers.ModelSerializer):
    store = serializers.UUIDField(source="store_id", read_only=True)

    class Meta:
        model = StoreProductSettings
        fields = ["store", "selling_price", "min_stock", "max_stock", "is_available"]


class PriceHistorySerializer(serializers.ModelSerializer):
    changed_by_name = serializers.CharField(source="changed_by.full_name", read_only=True, default=None)
    store_name = serializers.CharField(source="store.name", read_only=True, default=None)

    class Meta:
        model = ProductPriceHistory
        fields = [
            "id",
            "field",
            "old_value",
            "new_value",
            "store",
            "store_name",
            "changed_by_name",
            "source",
            "created_at",
        ]


class ImportResultSerializer(serializers.Serializer):
    rows = serializers.IntegerField()
    created = serializers.IntegerField()
    updated = serializers.IntegerField()
    applied = serializers.BooleanField()
    errors = serializers.ListField(child=serializers.DictField())
