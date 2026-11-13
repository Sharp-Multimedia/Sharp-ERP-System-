"""Business type at signup, size/colour variants, and IMEI / serial tracking end to end."""

import uuid
from decimal import Decimal

import pytest
from rest_framework.test import APIClient

from apps.catalog.models import Product, TaxRate, Unit
from apps.core.exceptions import ServiceError
from apps.inventory import services as inv
from apps.inventory.models import StockAdjustment
from apps.sales import services as sales
from apps.tenancy.models import BillingCounter, Device

pytestmark = pytest.mark.django_db
D = Decimal


def test_signup_saves_business_type_and_session_exposes_it():
    c = APIClient()
    r = c.post("/api/v1/auth/register/", {
        "full_name": "Kiran Shah", "email": "kiran@example.com", "password": "Garments#2026safe",
        "organization_name": "Navratna Garments", "business_type": "clothing",
    }, format="json")
    assert r.status_code == 201
    assert r.json()["memberships"][0]["organization"]["business_type"] == "clothing"


def test_business_type_defaults_to_grocery(make_org):
    assert make_org().org.business_type == "grocery"


def test_create_all_sizes_and_colours(make_org, client_for):
    ns = make_org()
    unit = Unit.objects.get(organization=ns.org, code="PCS")
    tax = TaxRate.objects.get(organization=ns.org, rate=D("5"))
    r = client_for(ns.owner, ns.org).post("/api/v1/products/variants/", {
        "sku": "KURTA01", "name": "Cotton Kurta", "base_unit": str(unit.pk), "tax_rate": str(tax.pk),
        "mrp": "999.00", "selling_price": "899.00", "purchase_price": "600.00",
        "sizes": ["S", "M", "L"], "colors": ["Red", "Navy Blue"],
    }, format="json")
    assert r.status_code == 201, r.json()
    rows = r.json()
    assert len(rows) == 6
    skus = {p["sku"] for p in rows}
    assert "KURTA01-M-NAVYBLUE" in skus
    m_navy = next(p for p in rows if p["sku"] == "KURTA01-M-NAVYBLUE")
    assert (m_navy["name"], m_navy["size"], m_navy["color"], m_navy["design_code"]) == ("Cotton Kurta - M / Navy Blue", "M", "Navy Blue", "KURTA01")


def test_variants_need_a_size_or_colour(make_org, client_for):
    ns = make_org()
    unit = Unit.objects.get(organization=ns.org, code="PCS")
    tax = TaxRate.objects.get(organization=ns.org, rate=D("5"))
    r = client_for(ns.owner, ns.org).post("/api/v1/products/variants/", {
        "sku": "X1", "name": "X", "base_unit": str(unit.pk), "tax_rate": str(tax.pk),
        "mrp": "1", "selling_price": "1", "purchase_price": "1", "sizes": [], "colors": [],
    }, format="json")
    assert r.status_code == 400


def test_serial_tracking_switches_on_batches_via_api(make_org, client_for):
    ns = make_org()
    unit = Unit.objects.get(organization=ns.org, code="PCS")
    tax = TaxRate.objects.get(organization=ns.org, rate=D("18"))
    r = client_for(ns.owner, ns.org).post("/api/v1/products/", {
        "sku": "PHONE1", "name": "Phone X 128GB", "base_unit": str(unit.pk), "tax_rate": str(tax.pk),
        "mrp": "15000", "selling_price": "14000", "purchase_price": "12000", "track_serials": True, "warranty_months": 12,
    }, format="json")
    assert r.status_code == 201, r.json()
    assert r.json()["track_batches"] is True and r.json()["warranty_months"] == 12


@pytest.fixture
def phone_shop(make_org, make_product):
    ns = make_org()
    ns.phone = make_product(ns, sku="PHONE1", name="Phone X", gst="18", price="14000.00", cost="12000.00",
                            track_batches=True, track_serials=True, warranty_months=12)
    inv.create_adjustment(ns.ctx, store=ns.store, kind=StockAdjustment.Kind.OPENING, reason="Opening", lines=[
        {"product": ns.phone, "quantity": D(1), "batch_no": imei, "unit_cost": D("12000")}
        for imei in ("356789000000011", "356789000000029", "356789000000037")
    ])
    counter = BillingCounter.objects.get(store=ns.store, code="C1")
    counter.assigned_user = ns.owner
    counter.save(update_fields=["assigned_user"])
    ns.counter = counter
    ns.device = Device.objects.create(organization=ns.org, store=ns.store, identifier=uuid.uuid4(), name="POS", code="D1")
    ns.shift = sales.open_shift(ns.ctx, store=ns.store, counter=counter, opening_cash=D(0), device=ns.device)
    return ns


def _sell(ns, serials, qty=1):
    ns.device.refresh_from_db()  # next bill number comes from the device's saved sequence
    return sales.checkout(ns.ctx, {
        "client_uuid": uuid.uuid4(), "store": ns.store, "counter": ns.counter, "shift": ns.shift,
        "device": ns.device.identifier, "number": sales.next_invoice_number(ns.store, ns.device),
        "items": [{"product": ns.phone, "quantity": D(qty), "serials": serials}],
        "payments": [{"method": "cash", "amount": D("14000.00") * qty}],
    })


def test_serial_cannot_be_received_twice(phone_shop):
    with pytest.raises(ServiceError) as e:
        inv.create_adjustment(phone_shop.ctx, store=phone_shop.store, kind=StockAdjustment.Kind.OPENING, reason="Again",
                              lines=[{"product": phone_shop.phone, "quantity": D(1), "batch_no": "356789000000011"}])
    assert e.value.get_codes() == "serial_in_stock"


def test_serial_line_must_be_one_unit(phone_shop):
    with pytest.raises(ServiceError) as e:
        inv.create_adjustment(phone_shop.ctx, store=phone_shop.store, kind=StockAdjustment.Kind.OPENING, reason="Bulk",
                              lines=[{"product": phone_shop.phone, "quantity": D(2), "batch_no": "999"}])
    assert e.value.get_codes() == "serial_quantity"


def test_sale_requires_the_imei(phone_shop):
    with pytest.raises(ServiceError) as e:
        _sell(phone_shop, [])
    assert e.value.get_codes() == "serial_required"


def test_sale_sells_exactly_the_scanned_imei(phone_shop):
    invoice, _ = _sell(phone_shop, ["356789000000029"])
    item = invoice.items.get()
    assert item.serial_numbers == ["356789000000029"] and item.warranty_months == 12
    assert [a.batch.batch_no for a in item.allocations.all()] == ["356789000000029"]
    # That unit is gone; the other two remain
    assert inv.available(phone_shop.store, phone_shop.phone) == D(2)
    with pytest.raises(ServiceError) as e:
        _sell(phone_shop, ["356789000000029"])
    assert e.value.get_codes() == "serial_not_in_stock"


def test_scanning_an_imei_finds_the_phone(phone_shop, client_for):
    r = client_for(phone_shop.owner, phone_shop.org, phone_shop.store).get("/api/v1/products/lookup/?code=356789000000037")
    assert r.status_code == 200
    assert r.json()["sku"] == "PHONE1" and r.json()["scanned_serial"] == "356789000000037"


def test_imei_search_shows_sold_bill(phone_shop, client_for):
    invoice, _ = _sell(phone_shop, ["356789000000011"])
    rows = client_for(phone_shop.owner, phone_shop.org).get("/api/v1/inventory/serials/?q=0000011").json()["results"]
    assert rows[0]["serial"] == "356789000000011" and rows[0]["status"] == "sold"
    assert rows[0]["invoice_number"] == invoice.number and rows[0]["warranty_months"] == 12


def test_tracking_cannot_change_after_stock_moved(phone_shop):
    from apps.catalog import services as catalog

    with pytest.raises(ServiceError) as e:
        catalog.update_product(phone_shop.ctx, phone_shop.phone, {"track_serials": False, "track_batches": False})
    assert e.value.get_codes() == "tracking_locked"
    assert Product.objects.get(pk=phone_shop.phone.pk).track_serials is True


# ---------------------------------------------------------------- the paths not covered above


def _supplier(ns):
    from apps.purchasing import services as pur

    return pur.create_supplier(ns.ctx, {"name": f"Mobile Distributor {uuid.uuid4().hex[:4]}"})


def test_goods_received_with_imeis(phone_shop):
    from apps.purchasing import services as pur

    pcs = Unit.objects.get(organization=phone_shop.org, code="PCS")
    sup = _supplier(phone_shop)
    new = ["356789000000102", "356789000000110"]
    grn = pur.create_grn(phone_shop.ctx, store=phone_shop.store, supplier=sup, items=[
        {"product": phone_shop.phone, "unit": pcs, "quantity": D(1), "unit_cost": D("12000"), "batch_no": sn} for sn in new
    ])
    assert inv.available(phone_shop.store, phone_shop.phone) == D(3)  # draft moves nothing
    pur.post_grn(phone_shop.ctx, grn)
    assert inv.available(phone_shop.store, phone_shop.phone) == D(5)
    invoice, _ = _sell(phone_shop, [new[1]])
    assert invoice.items.get().serial_numbers == [new[1]]


def test_goods_received_rejects_bad_imei_lines(phone_shop):
    from apps.purchasing import services as pur

    pcs = Unit.objects.get(organization=phone_shop.org, code="PCS")
    sup = _supplier(phone_shop)
    cases = [
        ([{"quantity": D(2), "batch_no": "111"}], "serial_quantity"),          # two phones on one IMEI line
        ([{"quantity": D(1), "batch_no": ""}], "batch_required"),             # IMEI missing
        ([{"quantity": D(1), "batch_no": "222"}, {"quantity": D(1), "batch_no": "222"}], "serial_duplicate"),
        ([{"quantity": D(1), "batch_no": "356789000000011"}], "serial_in_stock"),  # already in stock
    ]
    for lines, code in cases:
        with pytest.raises(ServiceError) as e:
            pur.create_grn(phone_shop.ctx, store=phone_shop.store, supplier=sup, items=[
                {"product": phone_shop.phone, "unit": pcs, "unit_cost": D("12000"), **ln} for ln in lines
            ])
        assert e.value.get_codes() == code, (lines, e.value.get_codes())


def test_editing_a_bill_keeps_the_same_imei(phone_shop):
    invoice, _ = _sell(phone_shop, ["356789000000029"])
    revised = sales.revise_invoice(phone_shop.ctx, invoice, {
        "items": [{"product": phone_shop.phone, "quantity": D(1), "unit_price": D("13500.00")}],
        "payments": [{"method": "cash", "amount": D("13500.00")}], "reason": "Price corrected",
    })
    assert revised.items.get().serial_numbers == ["356789000000029"]
    assert inv.available(phone_shop.store, phone_shop.phone) == D(2)


def test_returned_phone_goes_back_into_stock_and_can_be_resold(phone_shop):
    invoice, _ = _sell(phone_shop, ["356789000000037"])
    item = invoice.items.get()
    sales.create_return(phone_shop.ctx, invoice, items=[{"invoice_item": item, "base_quantity": D(1)}],
                        reason="Customer changed mind", refund_method="cash")
    assert inv.available(phone_shop.store, phone_shop.phone) == D(3)
    resold, _ = _sell(phone_shop, ["356789000000037"])
    assert resold.items.get().serial_numbers == ["356789000000037"]


def test_moving_a_phone_to_another_store(phone_shop):
    from apps.inventory.models import InventoryBatch
    from apps.tenancy import services as tenancy

    other = tenancy.create_store(phone_shop.ctx, {"name": "Station Road", "code": "STN"})
    batch = InventoryBatch.objects.get(store=phone_shop.store, product=phone_shop.phone, batch_no="356789000000011")
    t = inv.create_transfer(phone_shop.ctx, from_store=phone_shop.store, to_store=other,
                            lines=[{"product": phone_shop.phone, "batch": batch, "quantity": D(1)}])
    inv.dispatch_transfer(phone_shop.ctx, t)
    inv.receive_transfer(phone_shop.ctx, t)
    assert inv.available(phone_shop.store, phone_shop.phone) == D(2)
    assert inv.available(other, phone_shop.phone) == D(1)
    hit = inv.find_serial(phone_shop.org, "356789000000011", store=other)
    assert hit is not None and hit.store_id == other.pk
    with pytest.raises(ServiceError):  # no longer at the first store
        inv.allocate_serials(phone_shop.store, phone_shop.phone, ["356789000000011"])


def test_offline_bill_without_imei_is_flagged_not_lost(phone_shop):
    invoice, _ = sales.checkout(phone_shop.ctx, {
        "client_uuid": uuid.uuid4(), "store": phone_shop.store, "counter": phone_shop.counter, "shift": phone_shop.shift,
        "device": phone_shop.device.identifier, "number": sales.next_invoice_number(phone_shop.store, phone_shop.device),
        "items": [{"product": phone_shop.phone, "quantity": D(1)}],
        "payments": [{"method": "cash", "amount": D("14000.00")}], "offline": True,
    })
    assert invoice.needs_review is True
    assert any(r["code"] == "serial_required" for r in invoice.review_notes)
    assert inv.available(phone_shop.store, phone_shop.phone) == D(2)


def test_change_business_type_via_api(make_org, client_for):
    ns = make_org()
    c = client_for(ns.owner, ns.org)
    assert c.patch("/api/v1/organization/", {"business_type": "footwear"}, format="json").status_code == 200
    assert c.get("/api/v1/auth/me/").json()["memberships"][0]["organization"]["business_type"] == "footwear"
    assert c.patch("/api/v1/organization/", {"business_type": "spaceship"}, format="json").status_code == 400


def test_edit_size_and_colour_of_existing_product(make_org, make_product, client_for):
    ns = make_org()
    p = make_product(ns, sku="SHOE1", name="Sports Shoe")
    r = client_for(ns.owner, ns.org).patch(f"/api/v1/products/{p.pk}/", {"size": "9", "color": "Black", "design_code": "SPRT"}, format="json")
    assert r.status_code == 200 and (r.json()["size"], r.json()["color"], r.json()["design_code"]) == ("9", "Black", "SPRT")


def test_turning_on_imei_for_a_product_without_stock(make_org, make_product, client_for):
    ns = make_org()
    p = make_product(ns, sku="PH2", name="Phone 2")
    r = client_for(ns.owner, ns.org).patch(f"/api/v1/products/{p.pk}/", {"track_serials": True, "warranty_months": 6}, format="json")
    assert r.status_code == 200 and r.json()["track_serials"] and r.json()["track_batches"]


def test_imei_needs_whole_units(make_org, make_product, client_for):
    ns = make_org()
    p = make_product(ns, sku="LOOSE", name="Loose rice", unit="KG")
    r = client_for(ns.owner, ns.org).patch(f"/api/v1/products/{p.pk}/", {"track_serials": True}, format="json")
    assert r.status_code == 400


def test_bill_edit_returns_the_exact_phone_given_back(phone_shop):
    invoice, _ = _sell(phone_shop, ["356789000000011", "356789000000029"], qty=2)
    revised = sales.revise_invoice(phone_shop.ctx, invoice, {
        "items": [{"product": phone_shop.phone, "quantity": D(1), "unit_price": D("14000.00"), "serials": ["356789000000029"]}],
        "payments": [{"method": "cash", "amount": D("14000.00")}], "reason": "Customer returned one phone",
    })
    assert revised.items.get().serial_numbers == ["356789000000029"]
    back = sorted(b.batch.batch_no for b in inv.sellable_balances(phone_shop.store, phone_shop.phone, include_expired=True))
    assert back == ["356789000000011", "356789000000037"]  # the returned one, plus the never-sold one
