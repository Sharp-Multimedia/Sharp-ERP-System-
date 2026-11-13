from decimal import Decimal

from django.conf import settings
from django.core.validators import MinValueValidator, RegexValidator
from django.db import models
from django.db.models import Q

from apps.core.models import OrganizationScopedModel, TimeStampedModel
from apps.core.money import MoneyField, QuantityField

hsn_validator = RegexValidator(r"^\d{4,8}$", "HSN/SAC code must be 4 to 8 digits.")
barcode_validator = RegexValidator(r"^[0-9A-Za-z\-]{3,64}$", "Barcode may contain letters, digits and -.")
sku_validator = RegexValidator(r"^[A-Za-z0-9][A-Za-z0-9_\-./]*$", "SKU may contain letters, digits, - _ . /")


class Unit(OrganizationScopedModel):
    """Unit of measure. Discrete units (pieces, packets) never hold fractional quantities."""

    class Dimension(models.TextChoices):
        COUNT = "count", "Count"
        WEIGHT = "weight", "Weight"
        VOLUME = "volume", "Volume"
        LENGTH = "length", "Length"

    code = models.CharField(max_length=10)
    name = models.CharField(max_length=40)
    dimension = models.CharField(max_length=10, choices=Dimension.choices, default=Dimension.COUNT)
    allow_fraction = models.BooleanField(default=False)
    is_active = models.BooleanField(default=True)

    class Meta:
        ordering = ["code"]
        constraints = [models.UniqueConstraint(fields=["organization", "code"], name="uniq_unit_code")]

    def __str__(self):
        return self.code


class TaxRate(OrganizationScopedModel):
    """GST slab. `rate` is the total GST %; it is split CGST/SGST or charged as IGST."""

    name = models.CharField(max_length=40)
    rate = models.DecimalField(max_digits=5, decimal_places=2, validators=[MinValueValidator(0)])
    cess_rate = models.DecimalField(
        max_digits=5, decimal_places=2, default=Decimal("0"), validators=[MinValueValidator(0)]
    )
    is_active = models.BooleanField(default=True)

    class Meta:
        ordering = ["rate"]
        constraints = [models.UniqueConstraint(fields=["organization", "name"], name="uniq_tax_name")]

    def __str__(self):
        return self.name


class Category(OrganizationScopedModel):
    """Two-level tree is typical (category > subcategory) but depth is not limited."""

    name = models.CharField(max_length=100)
    parent = models.ForeignKey(
        "self", null=True, blank=True, on_delete=models.PROTECT, related_name="children"
    )
    is_active = models.BooleanField(default=True)

    class Meta:
        ordering = ["name"]
        verbose_name_plural = "categories"
        constraints = [
            models.UniqueConstraint(fields=["organization", "parent", "name"], name="uniq_category_name"),
            # NULL parents never collide in SQL, so root names need their own constraint.
            models.UniqueConstraint(
                fields=["organization", "name"],
                condition=Q(parent__isnull=True),
                name="uniq_root_category_name",
            ),
        ]

    def __str__(self):
        return self.name


class Brand(OrganizationScopedModel):
    name = models.CharField(max_length=100)
    is_active = models.BooleanField(default=True)

    class Meta:
        ordering = ["name"]
        constraints = [models.UniqueConstraint(fields=["organization", "name"], name="uniq_brand_name")]

    def __str__(self):
        return self.name


def product_image_path(instance, filename):
    return f"org/{instance.organization_id}/products/{instance.pk}/{filename}"


class Product(OrganizationScopedModel):
    """Prices are per *base unit*. `price_includes_tax` follows Indian MRP practice."""

    class Status(models.TextChoices):
        ACTIVE = "active", "Active"
        INACTIVE = "inactive", "Inactive"
        DISCONTINUED = "discontinued", "Discontinued"

    sku = models.CharField(max_length=40, validators=[sku_validator])
    name = models.CharField(max_length=200, help_text="English name; other languages in translations.")
    category = models.ForeignKey(
        Category, null=True, blank=True, on_delete=models.PROTECT, related_name="products"
    )
    brand = models.ForeignKey(Brand, null=True, blank=True, on_delete=models.PROTECT, related_name="products")
    base_unit = models.ForeignKey(Unit, on_delete=models.PROTECT, related_name="+")
    tax_rate = models.ForeignKey(TaxRate, on_delete=models.PROTECT, related_name="products")
    hsn_code = models.CharField(max_length=8, blank=True, validators=[hsn_validator])
    mrp = MoneyField(validators=[MinValueValidator(0)])
    selling_price = MoneyField(validators=[MinValueValidator(0)])
    purchase_price = MoneyField(validators=[MinValueValidator(0)])
    price_includes_tax = models.BooleanField(default=True)
    track_batches = models.BooleanField(default=False)
    track_expiry = models.BooleanField(default=False)
    track_serials = models.BooleanField(
        default=False, help_text="Every unit has its own IMEI / serial number (kept as a one-unit batch)."
    )
    warranty_months = models.PositiveSmallIntegerField(default=0)
    # Clothing / footwear: each size-colour is its own product (own code, barcode, stock), grouped by design.
    size = models.CharField(max_length=20, blank=True)
    color = models.CharField(max_length=30, blank=True)
    design_code = models.CharField(max_length=40, blank=True, db_index=True)
    min_stock = QuantityField(validators=[MinValueValidator(0)])
    max_stock = QuantityField(validators=[MinValueValidator(0)])
    status = models.CharField(max_length=15, choices=Status.choices, default=Status.ACTIVE)
    image = models.ImageField(upload_to=product_image_path, blank=True)
    description = models.TextField(blank=True)

    class Meta:
        ordering = ["name"]
        constraints = [
            models.UniqueConstraint(fields=["organization", "sku"], name="uniq_product_sku"),
            models.CheckConstraint(
                condition=Q(track_expiry=False) | Q(track_batches=True), name="expiry_requires_batches"
            ),
            models.CheckConstraint(
                condition=Q(track_serials=False) | Q(track_batches=True), name="serials_require_batches"
            ),
            models.CheckConstraint(
                condition=Q(max_stock=0) | Q(max_stock__gte=models.F("min_stock")), name="max_stock_gte_min"
            ),
        ]
        indexes = [models.Index(fields=["organization", "status"])]

    def __str__(self):
        return f"{self.name} ({self.sku})"


class ProductTranslation(TimeStampedModel):
    class Language(models.TextChoices):
        MARATHI = "mr", "Marathi"
        HINDI = "hi", "Hindi"

    product = models.ForeignKey(Product, on_delete=models.CASCADE, related_name="translations")
    language = models.CharField(max_length=5, choices=Language.choices)
    name = models.CharField(max_length=200)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["product", "language"], name="uniq_product_translation"),
        ]


class ProductUnitConversion(TimeStampedModel):
    """`factor` base units make one `unit` (e.g. BOX = 12 PCS). For a discrete base unit the
    factor must be a whole number, so converting can never create or destroy stock."""

    product = models.ForeignKey(Product, on_delete=models.CASCADE, related_name="conversions")
    unit = models.ForeignKey(Unit, on_delete=models.PROTECT, related_name="+")
    factor = models.DecimalField(
        max_digits=14, decimal_places=4, validators=[MinValueValidator(Decimal("0.0001"))]
    )
    selling_price = MoneyField(
        null=True, blank=True, default=None, help_text="Pack price; defaults to factor x base price."
    )

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["product", "unit"], name="uniq_product_unit"),
            models.CheckConstraint(condition=Q(factor__gt=0), name="conversion_factor_positive"),
        ]


class ProductBarcode(OrganizationScopedModel):
    """Barcodes are unique across the organization's catalogue, including pack barcodes."""

    product = models.ForeignKey(Product, on_delete=models.CASCADE, related_name="barcodes")
    barcode = models.CharField(max_length=64, validators=[barcode_validator])
    unit = models.ForeignKey(
        Unit,
        null=True,
        blank=True,
        on_delete=models.PROTECT,
        related_name="+",
        help_text="Scanning this barcode adds one of this unit (defaults to base).",
    )

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["organization", "barcode"], name="uniq_barcode"),
        ]

    def __str__(self):
        return self.barcode


class StoreProductSettings(TimeStampedModel):
    """Per-store overrides. Null fields fall back to the product."""

    store = models.ForeignKey("tenancy.Store", on_delete=models.CASCADE, related_name="product_settings")
    product = models.ForeignKey(Product, on_delete=models.CASCADE, related_name="store_settings")
    selling_price = MoneyField(null=True, blank=True, default=None, validators=[MinValueValidator(0)])
    min_stock = QuantityField(null=True, blank=True, default=None, validators=[MinValueValidator(0)])
    max_stock = QuantityField(null=True, blank=True, default=None, validators=[MinValueValidator(0)])
    is_available = models.BooleanField(default=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["store", "product"], name="uniq_store_product_settings"),
        ]


class ProductPriceHistory(models.Model):
    """Append-only record of every price change."""

    class Field(models.TextChoices):
        MRP = "mrp", "MRP"
        SELLING = "selling_price", "Selling price"
        PURCHASE = "purchase_price", "Purchase price"

    product = models.ForeignKey(Product, on_delete=models.CASCADE, related_name="price_history")
    store = models.ForeignKey(
        "tenancy.Store", null=True, blank=True, on_delete=models.CASCADE, related_name="+"
    )
    field = models.CharField(max_length=20, choices=Field.choices)
    old_value = MoneyField(null=True)
    new_value = MoneyField(null=True)
    changed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="+"
    )
    source = models.CharField(max_length=40, blank=True, help_text="manual, import, goods_receipt…")
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self):
        return f"{self.product_id} {self.field} {self.old_value}->{self.new_value}"
