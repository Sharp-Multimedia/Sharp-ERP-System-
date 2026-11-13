"""Catalogue business rules: defaults, product writes, barcodes, unit conversions, pricing."""

import re
from decimal import Decimal

from django.db import transaction
from django.db.models import Q

from apps.audit import services as audit
from apps.core.exceptions import ServiceError
from apps.core.money import money

from .models import (
    Brand,
    Category,
    Product,
    ProductBarcode,
    ProductPriceHistory,
    ProductTranslation,
    ProductUnitConversion,
    StoreProductSettings,
    TaxRate,
    Unit,
)

DEFAULT_UNITS = [
    # code, name, dimension, allow_fraction
    ("PCS", "Pieces", "count", False),
    ("PKT", "Packets", "count", False),
    ("BOX", "Boxes", "count", False),
    ("CTN", "Cartons", "count", False),
    ("KG", "Kilograms", "weight", True),
    ("G", "Grams", "weight", True),
    ("L", "Litres", "volume", True),
    ("ML", "Millilitres", "volume", True),
]

# GST slabs after the September 2025 rationalisation. Organizations can add others.
DEFAULT_TAX_RATES = [("GST Exempt", "0"), ("GST 5%", "5"), ("GST 18%", "18"), ("GST 40%", "40")]

PRICE_FIELDS = ("mrp", "selling_price", "purchase_price")


def seed_defaults(organization):
    for code, name, dimension, frac in DEFAULT_UNITS:
        Unit.objects.get_or_create(
            organization=organization,
            code=code,
            defaults={"name": name, "dimension": dimension, "allow_fraction": frac},
        )
    for name, rate in DEFAULT_TAX_RATES:
        TaxRate.objects.get_or_create(organization=organization, name=name, defaults={"rate": Decimal(rate)})


# ---------------------------------------------------------------- validation helpers


def _check_same_org(org, **objs):
    for field, obj in objs.items():
        if obj is not None and obj.organization_id != org.pk:
            raise ServiceError(f"Invalid {field}.", code="invalid_reference", details={field: ["Not found."]})


def validate_conversion(base_unit: Unit, unit: Unit, factor: Decimal):
    """A conversion must map exactly onto the base unit; discrete bases need whole factors."""
    if unit.pk == base_unit.pk:
        raise ServiceError("The base unit does not need a conversion.", code="invalid_conversion")
    if factor <= 0:
        raise ServiceError("Conversion factor must be greater than zero.", code="invalid_conversion")
    if not base_unit.allow_fraction and factor != factor.to_integral_value():
        raise ServiceError(
            f"{unit.code} must contain a whole number of {base_unit.code}.",
            code="fractional_conversion",
            details={"factor": [f"Use a whole number: {base_unit.code} cannot be split."]},
        )


def to_base_quantity(quantity: Decimal, factor: Decimal, base_unit: Unit) -> Decimal:
    """Converts a quantity in a pack unit to base units without silently rounding stock."""
    base = quantity * factor
    if not base_unit.allow_fraction and base != base.to_integral_value():
        raise ServiceError(
            f"Quantity must be a whole number of {base_unit.code}.", code="fractional_quantity"
        )
    return base


def _check_barcodes(org, barcodes, product=None):
    seen = set()
    for code in barcodes:
        if code in seen:
            raise ServiceError(
                f"Barcode {code} is listed twice.",
                code="duplicate_barcode",
                details={"barcodes": [f"{code} is listed twice."]},
            )
        seen.add(code)
    clash = ProductBarcode.objects.filter(organization=org, barcode__in=seen)
    if product is not None:
        clash = clash.exclude(product=product)
    clash = clash.select_related("product").first()
    if clash:
        raise ServiceError(
            f"Barcode {clash.barcode} already belongs to {clash.product.name}.",
            code="duplicate_barcode",
            details={
                "barcodes": [
                    f"{clash.barcode} already belongs to {clash.product.name} ({clash.product.sku})."
                ]
            },
        )
    sku_clash = Product.objects.filter(organization=org, sku__in=seen)
    if product is not None:
        sku_clash = sku_clash.exclude(pk=product.pk)
    sku_clash = sku_clash.first()
    if sku_clash:
        raise ServiceError(
            f"Barcode {sku_clash.sku} is the SKU of {sku_clash.name}.",
            code="barcode_sku_conflict",
            details={
                "barcodes": [
                    f"{sku_clash.sku} is already the SKU of {sku_clash.name}; scans would be ambiguous."
                ]
            },
        )


# ---------------------------------------------------------------- products


def _has_stock_history(product) -> bool:
    from django.apps import apps as django_apps

    if not django_apps.is_installed("apps.inventory"):
        return False
    movement = django_apps.get_model("inventory", "InventoryMovement")
    return movement.objects.filter(product=product).exists()


def _record_price_changes(product, old, user, source, store=None):
    for field in PRICE_FIELDS:
        before, after = old.get(field), getattr(product, field)
        if before is None or money(before) != money(after):
            ProductPriceHistory.objects.create(
                product=product,
                store=store,
                field=field,
                old_value=before,
                new_value=after,
                changed_by=user,
                source=source,
            )


def _apply_children(product, translations, barcodes, conversions):
    org = product.organization
    if translations is not None:
        keep = []
        for lang, name in translations.items():
            name = (name or "").strip()
            if name:
                ProductTranslation.objects.update_or_create(
                    product=product, language=lang, defaults={"name": name}
                )
                keep.append(lang)
        product.translations.exclude(language__in=keep).delete()

    if conversions is not None:
        units = []
        for c in conversions:
            unit = c["unit"]
            _check_same_org(org, unit=unit)
            validate_conversion(product.base_unit, unit, Decimal(c["factor"]))
            ProductUnitConversion.objects.update_or_create(
                product=product,
                unit=unit,
                defaults={"factor": c["factor"], "selling_price": c.get("selling_price")},
            )
            units.append(unit.pk)
        if len(units) != len(set(units)):
            raise ServiceError("Each unit can have only one conversion.", code="duplicate_conversion")
        product.conversions.exclude(unit_id__in=units).delete()

    if barcodes is not None:
        codes = [b["barcode"].strip() for b in barcodes]
        _check_barcodes(org, codes, product=product)
        allowed_units = {product.base_unit_id} | set(product.conversions.values_list("unit_id", flat=True))
        for b in barcodes:
            unit = b.get("unit")
            if unit is not None and unit.pk not in allowed_units:
                raise ServiceError(
                    f"Barcode {b['barcode']} uses a unit without a conversion.", code="invalid_barcode_unit"
                )
        product.barcodes.exclude(barcode__in=codes).delete()
        for b in barcodes:
            ProductBarcode.objects.update_or_create(
                organization=org,
                barcode=b["barcode"].strip(),
                defaults={"product": product, "unit": b.get("unit")},
            )


@transaction.atomic
def create_product(
    ctx, data, *, translations=None, barcodes=None, conversions=None, request=None, source="manual"
):
    org = ctx.organization
    _check_same_org(
        org,
        category=data.get("category"),
        brand=data.get("brand"),
        base_unit=data.get("base_unit"),
        tax_rate=data.get("tax_rate"),
    )
    if Product.objects.filter(organization=org, sku=data["sku"]).exists():
        raise ServiceError(
            "A product with this SKU already exists.",
            code="duplicate_sku",
            details={"sku": ["A product with this SKU already exists."]},
        )
    if ProductBarcode.objects.filter(organization=org, barcode=data["sku"]).exists():
        raise ServiceError(
            "This SKU is already used as a barcode.",
            code="barcode_sku_conflict",
            details={"sku": ["This SKU is already used as another product's barcode."]},
        )
    product = Product(organization=org, **data)
    product.full_clean(exclude=["image"])
    product.save()
    _apply_children(product, translations, barcodes, conversions)
    _record_price_changes(product, {}, ctx.user, source)
    if request is not None or source == "manual":
        audit.record(
            "product.created",
            request=request,
            actor=ctx.user,
            organization=org,
            entity=product,
            summary=f"Product {product.sku} created",
        )
    return product


@transaction.atomic
def update_product(
    ctx, product, data, *, translations=None, barcodes=None, conversions=None, request=None, source="manual"
):
    org = ctx.organization
    product = Product.objects.select_for_update().get(pk=product.pk, organization=org)
    _check_same_org(
        org,
        category=data.get("category"),
        brand=data.get("brand"),
        base_unit=data.get("base_unit"),
        tax_rate=data.get("tax_rate"),
    )
    for flag in ("track_serials", "track_batches"):
        if flag in data and data[flag] != getattr(product, flag) and _has_stock_history(product):
            raise ServiceError(
                "Batch / serial tracking cannot change once stock has moved. Create a new product instead.",
                code="tracking_locked",
            )
    if "base_unit" in data and data["base_unit"].pk != product.base_unit_id:
        if _has_stock_history(product):
            raise ServiceError("The base unit cannot change once stock has moved.", code="base_unit_locked")
    if "sku" in data and data["sku"] != product.sku:
        if Product.objects.filter(organization=org, sku=data["sku"]).exclude(pk=product.pk).exists():
            raise ServiceError(
                "A product with this SKU already exists.",
                code="duplicate_sku",
                details={"sku": ["A product with this SKU already exists."]},
            )
    old_prices = {f: getattr(product, f) for f in PRICE_FIELDS}
    changes = audit.diff(product, data)
    for k, v in data.items():
        setattr(product, k, v)
    product.full_clean(exclude=["image"])
    product.save()
    _apply_children(product, translations, barcodes, conversions)
    _record_price_changes(product, old_prices, ctx.user, source)
    if changes:
        audit.record(
            "product.updated",
            request=request,
            actor=ctx.user,
            organization=org,
            entity=product,
            summary=f"Product {product.sku} updated",
            changes=changes,
        )
    return product


def set_store_settings(ctx, store, product, data, request=None):
    if store.organization_id != ctx.organization.pk or product.organization_id != ctx.organization.pk:
        raise ServiceError("Not found.", status_code=404)
    settings_obj, _ = StoreProductSettings.objects.get_or_create(store=store, product=product)
    old_price = settings_obj.selling_price
    for k, v in data.items():
        setattr(settings_obj, k, v)
    settings_obj.full_clean()
    settings_obj.save()
    if "selling_price" in data and old_price != settings_obj.selling_price:
        ProductPriceHistory.objects.create(
            product=product,
            store=store,
            field="selling_price",
            old_value=old_price,
            new_value=settings_obj.selling_price,
            changed_by=ctx.user,
            source="store_override",
        )
    return settings_obj


# ---------------------------------------------------------------- pricing & lookup


def unit_price(product, *, store=None, unit=None, store_settings=None) -> Decimal:
    """Selling price for one `unit` (default base unit) in `store`."""
    if store_settings is None and store is not None:
        store_settings = StoreProductSettings.objects.filter(store=store, product=product).first()
    base_price = (
        store_settings.selling_price
        if store_settings and store_settings.selling_price is not None
        else product.selling_price
    )
    if unit is None or unit.pk == product.base_unit_id:
        return money(base_price)
    conv = product.conversions.filter(unit=unit).first()
    if conv is None:
        raise ServiceError(f"{product.name} cannot be sold in {unit.code}.", code="invalid_unit")
    return money(conv.selling_price if conv.selling_price is not None else base_price * conv.factor)


VARIANT_LIMIT = 100


def _code_part(value):
    return re.sub(r"[^A-Z0-9]+", "", value.upper())[:8]


@transaction.atomic
def create_variants(ctx, data, sizes, colors, *, translations=None, request=None):
    """One product per size x colour (each with its own code and stock), grouped by design code.
    `data` is a validated product payload whose `sku` is the design's base code."""
    sizes = [s.strip() for s in sizes if s.strip()] or [""]
    colors = [c.strip() for c in colors if c.strip()] or [""]
    if sizes == [""] and colors == [""]:
        raise ServiceError("Enter at least one size or colour.", code="no_variants")
    if len(sizes) * len(colors) > VARIANT_LIMIT:
        raise ServiceError(f"At most {VARIANT_LIMIT} sizes x colours at once.", code="too_many_variants")
    base_sku, base_name = data["sku"], data["name"]
    design = (data.get("design_code") or base_sku)[:40]
    created = []
    for size in dict.fromkeys(sizes):
        for color in dict.fromkeys(colors):
            parts = [p for p in (_code_part(size), _code_part(color)) if p]
            label = " / ".join(p for p in (size, color) if p)
            item = {**data, "sku": "-".join([base_sku, *parts])[:40], "name": f"{base_name} - {label}"[:200],
                    "size": size[:20], "color": color[:30], "design_code": design}
            created.append(create_product(ctx, item, translations=translations, request=None, source="variants"))
    audit.record("product.variants_created", request=request, actor=ctx.user, organization=ctx.organization,
                 summary=f"{len(created)} sizes/colours created for design {design}")
    return created


def lookup(org, code):
    """Resolve a scanned code: barcode first (may imply a pack unit), then SKU."""
    code = code.strip()
    bc = (
        ProductBarcode.objects.select_related("product", "unit")
        .filter(organization=org, barcode=code)
        .first()
    )
    if bc:
        return bc.product, bc.unit
    product = Product.objects.filter(organization=org, sku__iexact=code).first()
    return (product, None) if product else (None, None)


def search(org, term):
    term = term.strip()
    return (
        Product.objects.filter(organization=org)
        .filter(
            Q(name__icontains=term)
            | Q(sku__iexact=term)
            | Q(barcodes__barcode=term)
            | Q(translations__name__icontains=term)
        )
        .distinct()
    )


def category_in_org(org, **kw):
    return Category.objects.filter(organization=org, **kw)


def brand_in_org(org, **kw):
    return Brand.objects.filter(organization=org, **kw)
