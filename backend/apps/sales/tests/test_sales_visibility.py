"""Who sees which bills: counter users see their own, owners see every counter, platform admins see every business."""

import uuid
from decimal import Decimal

import pytest
from django.contrib.auth import get_user_model
from django.utils import timezone

from apps.sales.models import CashierShift, Invoice
from apps.tenancy.models import BillingCounter, Device

pytestmark = pytest.mark.django_db


def _bill(ns, store, counter, cashier, amount, number):
    device = Device.objects.create(
        organization=ns.org, store=store, identifier=uuid.uuid4(), name=f"POS {number}", code=number[-1]
    )
    shift = CashierShift.objects.create(
        organization=ns.org, store=store, counter=counter, cashier=cashier, status=CashierShift.Status.CLOSED
    )
    return Invoice.objects.create(
        organization=ns.org,
        store=store,
        counter=counter,
        shift=shift,
        device=device,
        cashier=cashier,
        client_uuid=uuid.uuid4(),
        number=number,
        billed_at=timezone.now(),
        grand_total=Decimal(amount),
    )


@pytest.fixture
def shop(make_org, add_member):
    ns = make_org()
    ns.c1 = BillingCounter.objects.create(organization=ns.org, store=ns.store, code="K1", name="Counter 1")
    ns.c2 = BillingCounter.objects.create(organization=ns.org, store=ns.store, code="K2", name="Counter 2")
    ns.cashier1 = add_member(ns, "cashier", stores=[ns.store]).user
    ns.cashier2 = add_member(ns, "cashier", stores=[ns.store]).user
    _bill(ns, ns.store, ns.c1, ns.cashier1, "100.00", "B-1")
    _bill(ns, ns.store, ns.c1, ns.cashier1, "50.00", "B-2")
    _bill(ns, ns.store, ns.c2, ns.cashier2, "300.00", "B-3")
    return ns


def test_owner_sees_counter_wise_totals(shop, client_for):
    data = client_for(shop.owner, shop.org).get("/api/v1/sales/invoices/summary/").json()
    assert data["bills"] == 3
    assert Decimal(data["total"]) == Decimal("450")
    by_code = {row["counter_code"]: row for row in data["by_counter"]}
    assert by_code["K1"]["bills"] == 2 and Decimal(by_code["K1"]["total"]) == Decimal("150")
    assert by_code["K2"]["bills"] == 1 and Decimal(by_code["K2"]["total"]) == Decimal("300")


def test_owner_filters_by_counter(shop, client_for):
    data = client_for(shop.owner, shop.org).get("/api/v1/sales/invoices/", {"counter": str(shop.c2.pk)}).json()
    assert [i["number"] for i in data["results"]] == ["B-3"]


def test_counter_user_sees_only_own_bills(shop, client_for):
    c = client_for(shop.cashier1, shop.org)
    numbers = sorted(i["number"] for i in c.get("/api/v1/sales/invoices/").json()["results"])
    assert numbers == ["B-1", "B-2"]
    summary = c.get("/api/v1/sales/invoices/summary/").json()
    assert Decimal(summary["total"]) == Decimal("150")
    assert [row["counter_code"] for row in summary["by_counter"]] == ["K1"]


def test_member_of_other_store_cannot_see_bills(shop, client_for, add_member):
    from apps.tenancy import services

    other = services.create_store(shop.ctx, {"name": "Branch", "code": "BR"})
    manager = add_member(shop, "store_manager", stores=[other]).user
    data = client_for(manager, shop.org).get("/api/v1/sales/invoices/").json()
    assert data["count"] == 0


@pytest.fixture
def platform_admin(db):
    return get_user_model().objects.create_superuser(email="root@xspert.test", password="Kirana#2026secure")


def test_platform_admin_lists_every_business(shop, make_org, platform_admin, client_for):
    make_org(name="Second Mart")
    c = client_for(platform_admin)
    rows = {r["name"]: r for r in c.get("/api/v1/platform/organizations/").json()["results"]}
    assert set(rows) == {shop.org.name, "Second Mart"}
    mine = rows[shop.org.name]
    assert mine["counters"] == 3 and mine["today_bills"] == 3
    assert Decimal(mine["today_sales"]) == Decimal("450")
    assert mine["owner_email"] == shop.owner.email

    detail = c.get(f"/api/v1/platform/organizations/{shop.org.pk}/").json()
    counters = {x["code"]: x for x in detail["store_list"][0]["counters"]}
    assert Decimal(counters["K2"]["today_sales"]) == Decimal("300")


def test_platform_admin_can_suspend_business(shop, platform_admin, client_for):
    c = client_for(platform_admin)
    assert c.post(f"/api/v1/platform/organizations/{shop.org.pk}/suspend/").json()["is_active"] is False
    # Members are locked out of a suspended business
    assert client_for(shop.owner, shop.org).get("/api/v1/sales/invoices/").status_code == 403
    assert c.post(f"/api/v1/platform/organizations/{shop.org.pk}/activate/").json()["is_active"] is True


def test_store_owner_cannot_use_platform_api(shop, client_for):
    c = client_for(shop.owner, shop.org)
    assert c.get("/api/v1/platform/organizations/").status_code == 403
    assert c.post(f"/api/v1/platform/organizations/{shop.org.pk}/suspend/").status_code == 403


def test_typed_mobile_links_or_creates_customer(shop):
    from apps.customers.models import Customer
    from apps.sales.services import _customer_for_phone

    created = _customer_for_phone(shop.ctx, "Sunita", "98765 43210")
    assert created.name == "Sunita" and created.phone == "+919876543210"
    # Same number again (any format) reuses the customer
    assert _customer_for_phone(shop.ctx, "Someone else", "+91 9876543210").pk == created.pk
    assert Customer.objects.filter(organization=shop.org).count() == 1
    # Junk number: no customer, bill keeps the typed text
    assert _customer_for_phone(shop.ctx, "A", "abc") is None


def test_summary_totals_follow_counter_filter_but_breakdown_lists_all(shop, client_for):
    c = client_for(shop.owner, shop.org)
    s = c.get("/api/v1/sales/invoices/summary/", {"counter": str(shop.c2.pk)}).json()
    assert Decimal(s["total"]) == Decimal("300") and s["bills"] == 1  # only counter K2
    assert {r["counter_code"] for r in s["by_counter"]} == {"K1", "K2"}  # cards still show both
    s = c.get("/api/v1/sales/invoices/summary/", {"cashier": str(shop.cashier1.pk)}).json()
    assert Decimal(s["total"]) == Decimal("150") and len(s["by_cashier"]) == 2
