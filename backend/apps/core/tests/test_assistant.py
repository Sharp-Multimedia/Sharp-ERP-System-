"""Tests for the natural-language & voice ERP AI assistant endpoint."""

import uuid
from decimal import Decimal

import pytest

from apps.customers import services as customers
from apps.hr import services as hr
from apps.inventory import services as inv
from apps.inventory.models import StockAdjustment
from apps.purchasing.models import Supplier
from apps.sales import services as sales
from apps.tenancy.models import BillingCounter, Device

pytestmark = pytest.mark.django_db
D = Decimal


@pytest.fixture
def erp_world(make_org, make_product, add_member):
    ns = make_org("Patil Mart")
    ns.rice = make_product(ns, sku="RICE", name="Basmati Rice", price="120.00")
    ns.oil = make_product(ns, sku="OIL", name="Groundnut Oil", price="200.00")
    ns.rice.min_stock = D("5")
    ns.rice.save(update_fields=["min_stock"])
    ns.oil.min_stock = D("20")
    ns.oil.save(update_fields=["min_stock"])

    inv.create_adjustment(
        ns.ctx,
        store=ns.store,
        kind=StockAdjustment.Kind.OPENING,
        reason="Opening",
        lines=[
            {"product": ns.rice, "quantity": D("50")},
            {"product": ns.oil, "quantity": D("4")},  # below min_stock 20 -> low stock
        ],
    )
    ns.customer = customers.create_customer(ns.ctx, {"name": "Asha Sharma", "phone": "9876543210", "credit_allowed": True, "credit_limit": "5000"})
    counter = BillingCounter.objects.get(store=ns.store, code="C1")
    counter.assigned_user = ns.owner
    counter.save(update_fields=["assigned_user"])
    device = Device.objects.create(organization=ns.org, store=ns.store, identifier=uuid.uuid4(), name="POS", code="D1")
    shift = sales.open_shift(ns.ctx, store=ns.store, counter=counter, opening_cash=D(0), device=device)
    sales.checkout(
        ns.ctx,
        {
            "client_uuid": uuid.uuid4(),
            "store": ns.store,
            "counter": counter,
            "shift": shift,
            "device": device.identifier,
            "number": sales.next_invoice_number(ns.store, device),
            "customer_phone": "9876543210",
            "customer_name": "Asha Sharma",
            "items": [{"product": ns.rice, "quantity": D("2")}],
            "payments": [{"method": "cash", "amount": D("100.00")}],
            "credit_amount": D("140.00"),
        },
    )
    hr.create_employee(ns.ctx, {"store": ns.store, "code": "E1", "name": "Ravi", "biometric_id": "1"})
    Supplier.objects.create(organization=ns.org, name="Apex Traders")
    ns.cashier = add_member(ns, "cashier", stores=[ns.store]).user
    return ns


def test_today_sale_top_items_stock_and_dues(erp_world, client_for):
    c = client_for(erp_world.owner, erp_world.org, erp_world.store)

    r_sale = c.post("/api/v1/assistant/ask/", {"message": "what is today sale?"}, format="json")
    assert r_sale.status_code == 200
    body = r_sale.json()
    assert body["intent"] == "sales"
    assert "240.00" in body["answer"]
    assert "1 completed bills" in body["answer"]
    assert any("Today Sales" in m["label"] and "240.00" in m["value"] for m in body["metrics"])

    r_top = c.post("/api/v1/assistant/ask/", {"message": "top selling products today"}, format="json")
    assert r_top.status_code == 200
    assert r_top.json()["intent"] == "top_products"
    assert r_top.json()["items"][0]["title"] == "Basmati Rice"

    r_low = c.post("/api/v1/assistant/ask/", {"message": "which items are low on stock?"}, format="json")
    assert r_low.status_code == 200
    assert r_low.json()["intent"] == "low_stock"
    assert r_low.json()["items"][0]["title"] == "Groundnut Oil"

    r_item = c.post("/api/v1/assistant/ask/", {"message": "stock of basmati"}, format="json")
    assert r_item.status_code == 200
    assert r_item.json()["intent"] == "product_stock"
    assert "48" in r_item.json()["items"][0]["value"]  # 50 - 2 sold

    r_due = c.post("/api/v1/assistant/ask/", {"message": "who owes money?"}, format="json")
    assert r_due.status_code == 200
    assert r_due.json()["intent"] == "customer_dues"
    assert "140.00" in r_due.json()["answer"]
    assert r_due.json()["items"][0]["title"] == "Asha Sharma"


def test_multilingual_hindi_marathi_and_permissions_and_isolation(erp_world, make_org, client_for):
    # Hindi query auto-detected and answered in Devanagari
    c_owner = client_for(erp_world.owner, erp_world.org, erp_world.store)
    hi_res = c_owner.post("/api/v1/assistant/ask/", {"message": "आज की बिक्री कितनी है?"}, format="json")
    assert hi_res.status_code == 200
    assert hi_res.json()["language"] == "hi"
    assert "240.00" in hi_res.json()["answer"]

    # Marathi query auto-detected and answered cleanly
    mr_res = c_owner.post("/api/v1/assistant/ask/", {"message": "आजची विक्री किती झाली?"}, format="json")
    assert mr_res.status_code == 200
    assert mr_res.json()["language"] == "mr"
    assert "240.00" in mr_res.json()["answer"]

    # Cashier lacks report.view & purchase.view -> blocked politely without leaking numbers
    c_cashier = client_for(erp_world.cashier, erp_world.org, erp_world.store)
    prof = c_cashier.post("/api/v1/assistant/ask/", {"message": "what is profit this week?"}, format="json")
    assert prof.status_code == 200
    assert "permission" in prof.json()["answer"].lower()
    sup = c_cashier.post("/api/v1/assistant/ask/", {"message": "supplier dues"}, format="json")
    assert sup.status_code == 200
    assert "permission" in sup.json()["answer"].lower()

    # Cross-tenant isolation: another org cannot see Patil Mart's sales or debtors
    other = make_org("Other Shop")
    c_other = client_for(other.owner, other.org, other.store)
    iso_sale = c_other.post("/api/v1/assistant/ask/", {"message": "what is today sale?"}, format="json")
    assert iso_sale.status_code == 200
    assert "240.00" not in iso_sale.json()["answer"]

    # GET endpoint & navigation command work
    sugg = c_owner.get("/api/v1/assistant/ask/?language=en")
    assert sugg.status_code == 200
    assert len(sugg.json()["suggestions"]) >= 4

    nav = c_owner.post("/api/v1/assistant/ask/", {"message": "open posters"}, format="json")
    assert nav.status_code == 200
    assert nav.json()["actions"][0]["to"] == "/posters"
