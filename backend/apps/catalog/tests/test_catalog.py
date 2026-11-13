import io
from decimal import Decimal

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from django.db import IntegrityError, transaction
from openpyxl import Workbook, load_workbook

from apps.catalog import services
from apps.catalog.models import Category, Product, ProductBarcode, ProductPriceHistory, TaxRate, Unit
from apps.core.exceptions import ServiceError

pytestmark = pytest.mark.django_db


def unit(org, code):
    return Unit.objects.get(organization=org, code=code)


def gst(org, rate):
    return TaxRate.objects.get(organization=org, rate=Decimal(rate))


def payload(org, **over):
    base = {
        "sku": "ATTA-5",
        "name": "Aashirvaad Atta 5kg",
        "base_unit": str(unit(org, "PCS").pk),
        "tax_rate": str(gst(org, "5").pk),
        "mrp": "320.00",
        "selling_price": "299.00",
        "purchase_price": "270.00",
        "translations": {"mr": "आशीर्वाद आटा ५ किलो", "hi": "आशीर्वाद आटा 5 किलो"},
        "barcodes": [{"barcode": "8901725181222"}],
    }
    base.update(over)
    return base


def test_new_org_gets_default_units_and_gst_slabs(make_org):
    a = make_org()
    assert set(Unit.objects.filter(organization=a.org).values_list("code", flat=True)) == {
        "PCS",
        "PKT",
        "BOX",
        "CTN",
        "KG",
        "G",
        "L",
        "ML",
    }
    assert sorted(TaxRate.objects.filter(organization=a.org).values_list("rate", flat=True)) == [
        Decimal("0"),
        Decimal("5"),
        Decimal("18"),
        Decimal("40"),
    ]
    assert unit(a.org, "KG").allow_fraction and not unit(a.org, "PCS").allow_fraction


def test_create_product_with_translations_barcodes_and_conversion(make_org, client_for):
    a = make_org()
    c = client_for(a.owner, org=a.org)
    r = c.post(
        "/api/v1/products/",
        payload(
            a.org,
            conversions=[{"unit": str(unit(a.org, "BOX").pk), "factor": "12", "selling_price": "3500.00"}],
        ),
        format="json",
    )
    assert r.status_code == 201, r.data
    assert r.data["translations"] == {"mr": "आशीर्वाद आटा ५ किलो", "hi": "आशीर्वाद आटा 5 किलो"}
    assert r.data["barcodes"][0]["barcode"] == "8901725181222"
    assert r.data["conversions"][0]["unit_code"] == "BOX"
    assert ProductPriceHistory.objects.filter(product_id=r.data["id"]).count() == 3


def test_sku_unique_per_org_not_global(make_org, client_for):
    a, b = make_org("A"), make_org("B")
    assert (
        client_for(a.owner, org=a.org).post("/api/v1/products/", payload(a.org), format="json").status_code
        == 201
    )
    assert (
        client_for(b.owner, org=b.org).post("/api/v1/products/", payload(b.org), format="json").status_code
        == 201
    )
    r = client_for(a.owner, org=a.org).post("/api/v1/products/", payload(a.org, barcodes=[]), format="json")
    assert r.status_code == 400 and r.data["error"]["code"] == "duplicate_sku"


def test_barcode_conflicts_are_detected(make_org, client_for):
    a = make_org()
    c = client_for(a.owner, org=a.org)
    assert c.post("/api/v1/products/", payload(a.org), format="json").status_code == 201
    r = c.post("/api/v1/products/", payload(a.org, sku="OTHER"), format="json")
    assert r.status_code == 400 and r.data["error"]["code"] == "duplicate_barcode"
    assert "Aashirvaad" in r.data["error"]["message"]
    # Duplicate inside one request.
    r = c.post(
        "/api/v1/products/",
        payload(a.org, sku="X2", barcodes=[{"barcode": "111"}, {"barcode": "111"}]),
        format="json",
    )
    assert r.status_code == 400
    # A barcode equal to another product's SKU would make scans ambiguous.
    r = c.post("/api/v1/products/", payload(a.org, sku="X3", barcodes=[{"barcode": "ATTA-5"}]), format="json")
    assert r.status_code == 400 and r.data["error"]["code"] == "barcode_sku_conflict"
    with pytest.raises(IntegrityError), transaction.atomic():
        ProductBarcode.objects.create(
            organization=a.org, product=Product.objects.get(sku="ATTA-5"), barcode="8901725181222"
        )


def test_fractional_conversion_rejected_for_discrete_base(make_org, client_for):
    a = make_org()
    c = client_for(a.owner, org=a.org)
    r = c.post(
        "/api/v1/products/",
        payload(a.org, conversions=[{"unit": str(unit(a.org, "BOX").pk), "factor": "12.5"}]),
        format="json",
    )
    assert r.status_code == 400 and r.data["error"]["code"] == "fractional_conversion"
    # Weight base units may convert fractionally (1 G = 0.001 KG).
    r = c.post(
        "/api/v1/products/",
        payload(
            a.org,
            sku="SUGAR",
            barcodes=[],
            base_unit=str(unit(a.org, "KG").pk),
            conversions=[{"unit": str(unit(a.org, "G").pk), "factor": "0.001"}],
        ),
        format="json",
    )
    assert r.status_code == 201, r.data


def test_to_base_quantity_never_rounds_discrete_stock(make_org):
    a = make_org()
    pcs, kg = unit(a.org, "PCS"), unit(a.org, "KG")
    assert services.to_base_quantity(Decimal("2"), Decimal("12"), pcs) == Decimal("24")
    with pytest.raises(ServiceError):
        services.to_base_quantity(Decimal("0.5"), Decimal("1"), pcs)
    assert services.to_base_quantity(Decimal("250"), Decimal("0.001"), kg) == Decimal("0.250")


def test_cannot_reference_other_tenant_catalog_rows(make_org, client_for):
    a, b = make_org("A"), make_org("B")
    cat_b = Category.objects.create(organization=b.org, name="Snacks")
    r = client_for(a.owner, org=a.org).post(
        "/api/v1/products/",
        payload(a.org, category=str(cat_b.pk), tax_rate=str(gst(b.org, "5").pk)),
        format="json",
    )
    assert r.status_code == 400
    assert {"category", "tax_rate"} <= set(r.data["error"]["details"])
    assert client_for(a.owner, org=a.org).get("/api/v1/categories/").data == []


def test_cashier_cannot_see_purchase_price_or_edit(make_org, add_member, client_for):
    a = make_org()
    owner = client_for(a.owner, org=a.org)
    pid = owner.post("/api/v1/products/", payload(a.org), format="json").data["id"]
    cashier = add_member(a, "cashier", stores=[a.store])
    c = client_for(cashier.user, org=a.org)
    r = c.get(f"/api/v1/products/{pid}/")
    assert r.status_code == 200 and r.data["purchase_price"] is None
    assert all(h["field"] != "purchase_price" for h in c.get(f"/api/v1/products/{pid}/price-history/").data)
    assert c.patch(f"/api/v1/products/{pid}/", {"selling_price": "1.00"}, format="json").status_code == 403
    assert owner.get(f"/api/v1/products/{pid}/").data["purchase_price"] == "270.00"


def test_price_change_is_recorded(make_org, client_for):
    a = make_org()
    c = client_for(a.owner, org=a.org)
    pid = c.post("/api/v1/products/", payload(a.org), format="json").data["id"]
    c.patch(f"/api/v1/products/{pid}/", {"selling_price": "289.00"}, format="json")
    h = c.get(f"/api/v1/products/{pid}/price-history/").data
    latest = next(x for x in h if x["field"] == "selling_price")
    assert (latest["old_value"], latest["new_value"]) == ("299.00", "289.00")


def test_lookup_by_pack_barcode_and_sku(make_org, client_for):
    a = make_org()
    c = client_for(a.owner, org=a.org)
    box = unit(a.org, "BOX")
    c.post(
        "/api/v1/products/",
        payload(
            a.org,
            conversions=[{"unit": str(box.pk), "factor": "12"}],
            barcodes=[{"barcode": "8901725181222"}, {"barcode": "18901725181229", "unit": str(box.pk)}],
        ),
        format="json",
    )
    r = c.get("/api/v1/products/lookup/", {"code": "18901725181229"})
    assert r.status_code == 200 and r.data["scanned_unit"] == str(box.pk)
    assert c.get("/api/v1/products/lookup/", {"code": "atta-5"}).data["scanned_unit"] is None
    assert c.get("/api/v1/products/lookup/", {"code": "nope"}).status_code == 404


def test_store_price_override_and_unit_price(make_org, client_for):
    a = make_org()
    c = client_for(a.owner, org=a.org)
    box = unit(a.org, "BOX")
    pid = c.post(
        "/api/v1/products/",
        payload(a.org, conversions=[{"unit": str(box.pk), "factor": "12"}]),
        format="json",
    ).data["id"]
    product = Product.objects.get(pk=pid)
    assert services.unit_price(product, store=a.store) == Decimal("299.00")
    assert services.unit_price(product, store=a.store, unit=box) == Decimal("3588.00")
    r = c.put(
        f"/api/v1/products/{pid}/store-settings/{a.store.pk}/", {"selling_price": "295.00"}, format="json"
    )
    assert r.status_code == 200, r.data
    assert services.unit_price(product, store=a.store) == Decimal("295.00")


def test_search_matches_translations_and_barcodes(make_org, client_for):
    a = make_org()
    c = client_for(a.owner, org=a.org)
    c.post("/api/v1/products/", payload(a.org), format="json")
    for term in ["आटा", "8901725181222", "aashirvaad"]:
        assert c.get("/api/v1/products/", {"search": term}).data["count"] == 1, term


def test_category_cannot_be_its_own_ancestor(make_org, client_for):
    a = make_org()
    c = client_for(a.owner, org=a.org)
    parent = c.post("/api/v1/categories/", {"name": "Grocery"}, format="json").data
    child = c.post("/api/v1/categories/", {"name": "Atta", "parent": parent["id"]}, format="json").data
    assert child["path"] == "Grocery / Atta"
    r = c.patch(f"/api/v1/categories/{parent['id']}/", {"parent": child["id"]}, format="json")
    assert r.status_code == 400
    assert c.post("/api/v1/categories/", {"name": "grocery"}, format="json").status_code == 400


def test_in_use_unit_cannot_be_deleted(make_org, client_for):
    a = make_org()
    c = client_for(a.owner, org=a.org)
    c.post("/api/v1/products/", payload(a.org), format="json")
    r = c.delete(f"/api/v1/units/{unit(a.org, 'PCS').pk}/")
    assert r.status_code == 400 and r.data["error"]["code"] == "in_use"


# ---------------------------------------------------------------- import / export

CSV = (
    "sku,name,name_mr,name_hi,category,subcategory,brand,base_unit,tax_rate,hsn_code,mrp,selling_price,"
    "purchase_price,price_includes_tax,track_batches,track_expiry,min_stock,max_stock,status,barcodes\n"
    "TEA-1,Tata Tea 1kg,टाटा चहा,टाटा चाय,Beverages,Tea,Tata,PCS,5,0902,600,560,500,yes,yes,yes,5,50,active,8901058000016\n"
    "SUG-1,Sugar loose,साखर,चीनी,Grocery,,,KG,5,1701,0,45,40,yes,no,no,10,100,,\n"
)


def upload(text, name="products.csv"):
    return SimpleUploadedFile(name, text.encode("utf-8"), content_type="text/csv")


def test_import_dry_run_then_commit(make_org, client_for):
    a = make_org()
    c = client_for(a.owner, org=a.org)
    r = c.post("/api/v1/products/import/", {"file": upload(CSV)}, format="multipart")
    assert r.status_code == 200, r.data
    assert r.data == {"rows": 2, "created": 2, "updated": 0, "errors": [], "applied": False}
    assert Product.objects.filter(organization=a.org).count() == 0
    assert Category.objects.filter(organization=a.org).count() == 0  # dry run creates nothing

    r = c.post("/api/v1/products/import/?commit=true", {"file": upload(CSV)}, format="multipart")
    assert r.data["applied"] and r.data["created"] == 2
    tea = Product.objects.get(organization=a.org, sku="TEA-1")
    assert tea.category.name == "Tea" and tea.category.parent.name == "Beverages"
    assert tea.translations.get(language="mr").name == "टाटा चहा"
    assert tea.track_expiry and tea.barcodes.get().barcode == "8901058000016"

    # Re-import updates by SKU instead of duplicating.
    r = c.post(
        "/api/v1/products/import/?commit=true",
        {"file": upload(CSV.replace(",560,", ",549,"))},
        format="multipart",
    )
    assert r.data["updated"] == 2 and r.data["created"] == 0
    assert Product.objects.get(organization=a.org, sku="TEA-1").selling_price == Decimal("549")


def test_import_is_all_or_nothing_with_row_errors(make_org, client_for):
    a = make_org()
    c = client_for(a.owner, org=a.org)
    bad = (
        CSV
        + "BAD-1,Bad row,,,,,,LITRE,5,,0,abc,0,maybe,no,yes,0,0,active,\nTEA-1,Dup,,,,,,PCS,5,,0,1,0,,,,,,,\n"
    )
    r = c.post("/api/v1/products/import/?commit=true", {"file": upload(bad)}, format="multipart")
    assert r.status_code == 200 and not r.data["applied"]
    rows = {(e["row"], e["field"]) for e in r.data["errors"]}
    assert (4, "base_unit") in rows and (5, "sku") in rows
    assert Product.objects.filter(organization=a.org).count() == 0


def test_import_xlsx_and_export_roundtrip(make_org, client_for):
    a = make_org()
    c = client_for(a.owner, org=a.org)
    wb = Workbook()
    ws = wb.active
    for line in CSV.strip().split("\n"):
        ws.append(line.split(","))
    buf = io.BytesIO()
    wb.save(buf)
    f = SimpleUploadedFile("p.xlsx", buf.getvalue())
    r = c.post("/api/v1/products/import/?commit=true", {"file": f}, format="multipart")
    assert r.data["applied"], r.data

    r = c.get("/api/v1/products/export/", {"format": "xlsx"})
    assert r.status_code == 200
    sheet = load_workbook(io.BytesIO(r.content)).active
    rows = list(sheet.iter_rows(values_only=True))
    assert rows[0][0] == "sku" and {row[0] for row in rows[1:]} == {"TEA-1", "SUG-1"}

    r = c.get("/api/v1/products/export/", {"format": "csv"})
    text = r.content.decode("utf-8-sig")
    assert "टाटा चहा" in text and "Beverages,Tea" in text


def test_import_requires_permission(make_org, add_member, client_for):
    a = make_org()
    cashier = add_member(a, "cashier", stores=[a.store])
    r = client_for(cashier.user, org=a.org).post(
        "/api/v1/products/import/", {"file": upload(CSV)}, format="multipart"
    )
    assert r.status_code == 403


def test_import_rejects_unknown_format(make_org, client_for):
    a = make_org()
    r = client_for(a.owner, org=a.org).post(
        "/api/v1/products/import/", {"file": SimpleUploadedFile("x.txt", b"hi")}, format="multipart"
    )
    assert r.status_code == 400 and r.data["error"]["code"] == "unsupported_file"
