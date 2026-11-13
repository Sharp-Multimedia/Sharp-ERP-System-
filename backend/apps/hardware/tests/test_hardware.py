"""Scale sticker barcodes, scale settings and label templates."""

from decimal import Decimal

import pytest

from apps.catalog import services as catalog
from apps.hardware.models import ScaleConfig
from apps.hardware.services import ean13_valid, parse_scale_barcode

pytestmark = pytest.mark.django_db


def with_check(code12: str) -> str:
    d = [int(c) for c in code12]
    return code12 + str((10 - (sum(d[0::2]) + 3 * sum(d[1::2])) % 10) % 10)


@pytest.fixture
def shop(make_org, make_product):
    ns = make_org()
    ns.sugar = make_product(ns, sku="SUGAR", name="Sugar loose", unit="KG", price="48.00")
    catalog.update_product(ns.ctx, ns.sugar, {}, barcodes=[{"barcode": "00123"}])
    ns.cfg = ScaleConfig.objects.create(organization=ns.org, embedded_enabled=True)
    return ns


def test_ean13_check_digit():
    assert ean13_valid("8901157045116")
    assert not ean13_valid("8901157045117")


def test_weight_sticker_gives_product_and_kg(shop):
    code = with_check("210012301250")  # PLU 00123, 1.250 kg
    hit = parse_scale_barcode(shop.org, code)
    assert hit.product == shop.sugar and hit.quantity == Decimal("1.250") and hit.price is None


def test_price_sticker_converts_to_quantity(shop):
    shop.cfg.embedded_value, shop.cfg.value_decimals = "price", 2
    shop.cfg.save()
    hit = parse_scale_barcode(shop.org, with_check("210012309600"))  # Rs 96.00 of sugar @48/kg
    assert hit.quantity == Decimal("2.000") and hit.price == Decimal("96.00")


def test_non_scale_codes_ignored(shop):
    assert parse_scale_barcode(shop.org, "8901157045116") is None  # normal EAN, prefix 89
    assert parse_scale_barcode(shop.org, with_check("219999901250")) is None  # unknown PLU
    shop.cfg.embedded_enabled = False
    shop.cfg.save()
    assert parse_scale_barcode(shop.org, with_check("210012301250")) is None


def test_lookup_endpoint_returns_weighed_quantity(shop, client_for):
    r = client_for(shop.owner, shop.org).get("/api/v1/products/lookup/", {"code": with_check("210012300500")})
    assert r.status_code == 200
    assert r.json()["id"] == str(shop.sugar.pk) and r.json()["scanned_quantity"] == "0.500"


def test_scale_settings_permissions(shop, add_member, client_for):
    cashier = client_for(add_member(shop, "cashier", stores=[shop.store]).user, shop.org)
    assert cashier.get("/api/v1/hardware/scale/").status_code == 200  # POS needs to read it
    assert cashier.patch("/api/v1/hardware/scale/", {"baud_rate": 4800}, format="json").status_code == 403
    owner = client_for(shop.owner, shop.org)
    r = owner.patch("/api/v1/hardware/scale/", {"baud_rate": 4800, "embedded_prefixes": " 21, 22 "}, format="json")
    assert r.status_code == 200 and r.json()["embedded_prefixes"] == "21,22"
    assert owner.patch("/api/v1/hardware/scale/", {"baud_rate": 1234}, format="json").status_code == 400


def test_only_one_default_label_template(shop, client_for):
    c = client_for(shop.owner, shop.org)
    a = c.post("/api/v1/hardware/label-templates/", {"name": "50x25"}, format="json").json()
    assert a["is_default"] is True  # first one becomes default
    b = c.post("/api/v1/hardware/label-templates/", {"name": "38x25", "width_mm": "38", "is_default": True}, format="json").json()
    rows = {t["name"]: t["is_default"] for t in c.get("/api/v1/hardware/label-templates/").json()}
    assert rows == {"50x25": False, "38x25": True} and b["fields"]["barcode"] is True
    assert c.post("/api/v1/hardware/label-templates/", {"name": "x", "fields": {"hack": True}}, format="json").status_code == 400


def test_label_printing_is_its_own_permission(shop, add_member, client_for):
    cashier = client_for(add_member(shop, "cashier", stores=[shop.store]).user, shop.org)
    assert cashier.get("/api/v1/hardware/label-templates/").status_code == 403
    manager = client_for(add_member(shop, "store_manager", stores=[shop.store]).user, shop.org)
    assert manager.get("/api/v1/hardware/label-templates/").status_code == 200
    groups = client_for(shop.owner, shop.org).get("/api/v1/permissions/").json()
    assert "label.print" in str(groups)  # shows up as a checkbox in Roles
