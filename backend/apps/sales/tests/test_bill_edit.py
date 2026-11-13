"""Editing old bills: details in place; items via cancel + corrected re-bill. Customer history and dues."""

import uuid
from datetime import timedelta
from decimal import Decimal

import pytest
from django.utils import timezone

from apps.core.exceptions import ServiceError
from apps.customers.models import Customer
from apps.inventory import services as inv
from apps.inventory.models import InventoryBalance, StockAdjustment
from apps.sales import services
from apps.sales.models import Invoice
from apps.tenancy.access import TenantContext
from apps.tenancy.models import BillingCounter, Device

pytestmark = pytest.mark.django_db
D = Decimal


def stock(store, product):
    return sum((b.quantity for b in InventoryBalance.objects.filter(store=store, product=product, bucket="sellable")), D(0))


def ctx_for(membership):
    return TenantContext(membership=membership, permissions=membership.role.effective_permissions())


@pytest.fixture
def shop(make_org, make_product, add_member):
    ns = make_org()
    ns.rice = make_product(ns, sku="RICE", name="Rice", price="50.00")
    ns.oil = make_product(ns, sku="OIL", name="Oil", price="120.00")
    inv.create_adjustment(ns.ctx, store=ns.store, kind=StockAdjustment.Kind.OPENING, reason="Opening",
                          lines=[{"product": ns.rice, "quantity": D(100)}, {"product": ns.oil, "quantity": D(100)}])
    ns.counter = BillingCounter.objects.get(store=ns.store, code="C1")
    ns.device = Device.objects.create(organization=ns.org, store=ns.store, identifier=uuid.uuid4(), name="POS", code="D1")
    ns.cashier_m = add_member(ns, "cashier", stores=[ns.store])
    ns.cashier_ctx = ctx_for(ns.cashier_m)
    BillingCounter.objects.filter(pk=ns.counter.pk).update(assigned_user=ns.cashier_m.user)
    ns.counter.refresh_from_db()
    ns.shift = services.open_shift(ns.cashier_ctx, store=ns.store, counter=ns.counter, opening_cash=D(0), device=ns.device)
    return ns


def bill(ns, lines, phone="", name=""):
    total = sum((D(q) * p.selling_price for p, q in lines), D(0))
    ns.device.refresh_from_db()  # the bill number series advances in the database
    invoice, _ = services.checkout(ns.cashier_ctx, {
        "client_uuid": uuid.uuid4(), "store": ns.store, "counter": ns.counter, "shift": ns.shift,
        "device": ns.device.identifier, "number": services.next_invoice_number(ns.store, ns.device),
        "customer_name": name, "customer_phone": phone,
        "items": [{"product": p, "quantity": D(q)} for p, q in lines],
        "payments": [{"method": "cash", "amount": total}],
    })
    return invoice


def test_revise_cancels_old_and_issues_linked_bill_with_stock_corrected(shop):
    old = bill(shop, [(shop.rice, 2), (shop.oil, 1)], phone="9876543210", name="Asha")  # 220
    assert stock(shop.store, shop.rice) == 98

    new = services.revise_invoice(shop.ctx, old, {
        "items": [{"product": shop.rice, "quantity": D(3)}],
        "payments": [{"method": "upi", "amount": D("150.00")}],
        "reason": "Customer returned oil, took extra rice",
    })
    old.refresh_from_db()
    assert old.status == Invoice.Status.CANCELLED and "Revised as" in old.cancel_reason
    assert new.revised_from_id == old.pk and new.number != old.number
    assert new.grand_total == D("150.00")
    assert new.cashier_id == old.cashier_id and new.counter_id == old.counter_id  # counter sales stay on that counter
    assert new.customer_name == "Asha"
    assert stock(shop.store, shop.rice) == 97 and stock(shop.store, shop.oil) == 100


def test_loyalty_points_not_doubled_by_revision(shop):
    old = bill(shop, [(shop.oil, 5)], phone="9876543210", name="Asha")  # 600 -> 6 points
    cust = Customer.objects.get(phone="+919876543210")
    assert cust.loyalty_points == 6
    services.revise_invoice(shop.ctx, old, {
        "items": [{"product": shop.oil, "quantity": D(4)}], "payments": [{"method": "cash", "amount": D("480.00")}],
    })
    cust.refresh_from_db()
    assert cust.loyalty_points == 4


def test_cashier_can_edit_own_bill_same_day_only(shop):
    b = bill(shop, [(shop.rice, 1)])
    services.update_invoice_details(shop.cashier_ctx, b, {"customer_name": "Ravi", "customer_phone": "9000000001"})
    b.refresh_from_db()
    assert b.customer_name == "Ravi" and b.customer_id is not None

    Invoice.objects.filter(pk=b.pk).update(billed_at=timezone.now() - timedelta(days=1))
    with pytest.raises(ServiceError, match="own bills from today"):
        services.update_invoice_details(shop.cashier_ctx, b, {"notes": "late"})
    # Owner can still edit it
    services.update_invoice_details(shop.ctx, b, {"notes": "checked"})


def test_cashier_cannot_set_arbitrary_price_on_revision(shop):
    b = bill(shop, [(shop.rice, 1)])
    with pytest.raises(ServiceError, match="original or current price"):
        services.revise_invoice(shop.cashier_ctx, b, {
            "items": [{"product": shop.rice, "quantity": D(1), "unit_price": D("10.00")}],
            "payments": [{"method": "cash", "amount": D("10.00")}],
        })
    b.refresh_from_db()
    assert b.status == Invoice.Status.COMPLETED  # nothing half-done


def test_payment_method_change_and_revised_bill_cannot_be_edited_again(shop):
    b = bill(shop, [(shop.rice, 1)])
    services.update_invoice_details(shop.ctx, b, {"payment_method": "upi"})
    assert b.payments.get(kind="sale").method == "upi"
    services.revise_invoice(shop.ctx, b, {"items": [{"product": shop.rice, "quantity": D(2)}],
                                          "payments": [{"method": "cash", "amount": D("100.00")}]})
    with pytest.raises(ServiceError, match="already cancelled"):
        services.revise_invoice(shop.ctx, b, {"items": [{"product": shop.rice, "quantity": D(1)}],
                                              "payments": [{"method": "cash", "amount": D("50.00")}]})


def test_api_revise_and_customer_history(shop, client_for):
    b = bill(shop, [(shop.rice, 2)], phone="9876543210", name="Asha")
    c = client_for(shop.owner, shop.org)
    r = c.post(f"/api/v1/sales/invoices/{b.pk}/revise/", {
        "items": [{"product": str(shop.rice.pk), "quantity": "1"}],
        "payments": [{"method": "cash", "amount": "50.00"}],
    }, format="json")
    assert r.status_code == 201, r.content
    assert r.json()["revised_from_number"] == b.number
    old = c.get(f"/api/v1/sales/invoices/{b.pk}/").json()
    assert old["revised_to"]["number"] == r.json()["number"]

    cust = c.get("/api/v1/customers/", {"search": "Asha"}).json()["results"][0]
    assert cust["bills"] == 1 and D(cust["total_spent"]) == D("50.00")
    history = c.get("/api/v1/sales/invoices/", {"customer": cust["id"]}).json()["results"]
    assert {h["number"] for h in history} == {b.number, r.json()["number"]}


def test_revise_without_amounts_charges_recalculated_total_in_original_method(shop):
    b = bill(shop, [(shop.rice, 1)])
    new = services.revise_invoice(shop.ctx, b, {"items": [{"product": shop.oil, "quantity": D(2)}]})
    pay = new.payments.get(kind="sale")
    assert new.grand_total == D("240.00") and pay.amount == D("240.00") and pay.method == "cash"


def test_partial_payment_puts_balance_on_customer_account(shop, client_for):
    c = client_for(shop.owner, shop.org)
    shop_shift = services.open_shift(shop.ctx, store=shop.store,
                                     counter=BillingCounter.objects.create(organization=shop.org, store=shop.store,
                                                                           code="C9", name="Owner", assigned_user=shop.owner),
                                     opening_cash=D(0), device=None)
    r = c.post("/api/v1/sales/invoices/checkout/", {
        "store": str(shop.store.pk), "counter": str(shop_shift.counter_id), "shift": str(shop_shift.pk),
        "device": str(shop.device.identifier), "customer_name": "Meena", "customer_phone": "9822001122",
        "items": [{"product": str(shop.oil.pk), "quantity": "5"}],  # 600
        "payments": [{"method": "cash", "amount": "250.00"}], "credit_amount": "350.00", "cash_tendered": "250",
    }, format="json")
    assert r.status_code == 201, r.content
    inv = r.json()
    assert inv["payment_status"] == "credit" and inv["credit_total"] == "350.00" and inv["paid_total"] == "250.00"
    cust = Customer.objects.get(phone="+919822001122")
    assert cust.credit_allowed
    assert c.get(f"/api/v1/customers/{cust.pk}/").json()["balance"] == "350.00"


def test_cashier_without_credit_permission_cannot_leave_balance(shop):
    with pytest.raises(ServiceError, match="not allowed to make credit sales"):
        services.checkout(shop.cashier_ctx, {
            "client_uuid": uuid.uuid4(), "store": shop.store, "counter": shop.counter, "shift": shop.shift,
            "device": shop.device.identifier, "number": services.next_invoice_number(shop.store, shop.device),
            "customer_name": "X", "customer_phone": "9822001133",
            "items": [{"product": shop.rice, "quantity": D(2)}],
            "payments": [{"method": "cash", "amount": D("50.00")}], "credit_amount": D("50.00"),
        })


def test_analytics_figures_add_up(shop, client_for, add_member):
    bill(shop, [(shop.rice, 2)], phone="9811111111", name="A")   # 100
    b2 = bill(shop, [(shop.oil, 1)])                             # 120, walk-in
    services.cancel_invoice(shop.ctx, bill(shop, [(shop.rice, 1)]), reason="test")  # 50, excluded
    data = client_for(shop.owner, shop.org).get("/api/v1/sales/analytics/").json()
    k = data["kpis"]
    assert D(k["sales"]) == D("220.00") and k["bills"] == 2 and k["walk_in_bills"] == 1 and k["cancelled_bills"] == 1
    assert D(data["daily"][-1]["sales"]) == D("220.00") and len(data["daily"]) == 30
    assert sum(D(p["amount"]) for p in data["payments"]) == D("220.00")
    assert {p["name"] for p in data["top_products"]} == {"Rice", "Oil"}
    assert data["counters"][0]["bills"] == 2
    assert b2.customer_id is None
    # Cashiers don't see analytics
    assert client_for(shop.cashier_m.user, shop.org).get("/api/v1/sales/analytics/").status_code == 403


def test_sales_filters_by_payment_and_cashier(shop, client_for):
    cash_bill = bill(shop, [(shop.rice, 1)])
    shop.device.refresh_from_db()
    upi_bill, _ = services.checkout(shop.cashier_ctx, {
        "client_uuid": uuid.uuid4(), "store": shop.store, "counter": shop.counter, "shift": shop.shift,
        "device": shop.device.identifier, "number": services.next_invoice_number(shop.store, shop.device),
        "items": [{"product": shop.oil, "quantity": D(1)}], "payments": [{"method": "upi", "amount": D("120.00")}],
    })
    c = client_for(shop.owner, shop.org)
    nums = lambda q: {i["number"] for i in c.get("/api/v1/sales/invoices/", q).json()["results"]}  # noqa: E731
    assert nums({"payment": "cash"}) == {cash_bill.number}
    assert nums({"payment": "online"}) == {upi_bill.number}
    assert nums({"cashier": str(shop.cashier_m.user.pk)}) == {cash_bill.number, upi_bill.number}
    s = c.get("/api/v1/sales/invoices/summary/").json()
    assert D(s["cash"]) == D("50.00") and D(s["online"]) == D("120.00")
    assert s["by_cashier"][0]["name"] == shop.cashier_m.user.full_name
    assert c.get(f"/api/v1/sales/invoices/{cash_bill.pk}/").json()["cashier_name"] == shop.cashier_m.user.full_name


def test_dashboard_blocks_follow_permissions(shop, client_for):
    bill(shop, [(shop.rice, 2)], phone="9811111111", name="A")
    owner = client_for(shop.owner, shop.org).get("/api/v1/dashboard/").json()
    assert D(owner["sales"]["today"]) == D("100.00") and owner["sales"]["today_bills"] == 1
    assert {"stock", "customers", "staff"} <= owner.keys()
    cashier = client_for(shop.cashier_m.user, shop.org).get("/api/v1/dashboard/").json()
    assert "stock" not in cashier and "staff" not in cashier
    assert cashier["sales"]["today_bills"] == 1  # their own bill


def test_counter_dashboard_shows_live_shift(shop, client_for):
    bill(shop, [(shop.rice, 2)])  # 100 cash on the cashier's shift
    d = client_for(shop.cashier_m.user, shop.org).get("/api/v1/dashboard/").json()
    assert d["counter"]["counters"][0]["code"] == "C1"
    t = d["counter"]["shift"]["totals"]
    assert t["invoice_count"] == 1 and D(t["expected_cash"]) == D("100.00")
    assert "counter" not in client_for(shop.owner, shop.org).get("/api/v1/dashboard/").json()
