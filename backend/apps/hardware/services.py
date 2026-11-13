"""Decoding the barcodes a label-printing weighing scale puts on its stickers.

EAN-13 layout (13 digits):  PP IIIII VVVVV C
  PP     prefix (21-29 are reserved for in-store use)
  IIIII  item code (PLU) set on the scale, matched to a product barcode or SKU
  VVVVV  weight (e.g. 01250 = 1.250 kg) or price (e.g. 04500 = Rs 45.00)
  C      check digit
"""

from dataclasses import dataclass
from decimal import ROUND_HALF_UP, Decimal

from apps.catalog.models import Product, ProductBarcode

from .models import ScaleConfig


@dataclass
class ScaleBarcode:
    product: Product
    quantity: Decimal  # in the product's base unit
    price: Decimal | None  # set when the sticker carried a price
    item_code: str


def ean13_valid(code: str) -> bool:
    if len(code) != 13 or not code.isdigit():
        return False
    digits = [int(c) for c in code]
    check = (10 - (sum(digits[0:12:2]) + 3 * sum(digits[1:12:2])) % 10) % 10
    return check == digits[12]


def _product_for_item_code(org, item_code: str):
    candidates = {item_code, item_code.lstrip("0") or "0"}
    bc = ProductBarcode.objects.filter(organization=org, barcode__in=candidates).select_related("product").first()
    if bc:
        return bc.product
    return Product.objects.filter(organization=org, sku__in=candidates).first()


def parse_scale_barcode(org, code: str, *, config: ScaleConfig | None = None) -> ScaleBarcode | None:
    """Returns the product and quantity encoded in a scale sticker, or None if `code` is not one."""
    config = config or ScaleConfig.objects.filter(organization=org).first()
    code = (code or "").strip()
    if config is None or not config.embedded_enabled or not ean13_valid(code):
        return None
    prefixes = [p.strip() for p in config.embedded_prefixes.split(",") if p.strip()]
    prefix = next((p for p in prefixes if code.startswith(p)), None)
    if prefix is None:
        return None
    start = len(prefix)
    item_code = code[start:start + config.item_code_length]
    raw_value = code[start + config.item_code_length:12]
    if not raw_value:
        return None
    value = Decimal(int(raw_value)) / (Decimal(10) ** config.value_decimals)
    product = _product_for_item_code(org, item_code)
    if product is None:
        return None

    unit = product.base_unit.code.upper()
    if config.embedded_value == ScaleConfig.Embedded.PRICE:
        unit_price = product.selling_price or product.mrp or Decimal("0")
        if not unit_price:
            return None
        qty = (value / unit_price).quantize(Decimal("0.001"), rounding=ROUND_HALF_UP)
        return ScaleBarcode(product=product, quantity=qty, price=value, item_code=item_code)
    # Weight on the sticker is in kg; convert for products sold in grams
    qty = value * 1000 if unit in ("G", "ML") else value
    return ScaleBarcode(product=product, quantity=qty.quantize(Decimal("0.001")), price=None, item_code=item_code)
