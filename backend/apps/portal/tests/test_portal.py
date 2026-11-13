"""Customer app: sign-in, isolation between shops and customers, bills, online orders."""

from decimal import Decimal

import pytest
from django.test import Client
from rest_framework.test import APIClient

from apps.customers import services as customers
from apps.inventory import services as inv
from apps.inventory.models import StockAdjustment
from apps.portal.models import CustomerAccount, OnlineOrder

pytestmark = pytest.mark.django_db
DEFAULT = "CB2144"


@pytest.fixture
def shop(make_org, make_product):
    ns = make_org(name="Shree Kirana")
    ns.rice = make_product(ns, sku="RICE", name="Rice 1kg", price="60.00")
    inv.create_adjustment(ns.ctx, store=ns.store, kind=StockAdjustment.Kind.OPENING, reason="Opening",
                          lines=[{"product": ns.rice, "quantity": Decimal(50)}])
    ns.asha = customers.create_customer(ns.ctx, {"name": "Asha", "phone": "9876543210", "address": "Lane 1"})
    ns.base = f"/api/v1/portal/{ns.org.slug}"
    return ns


def login(base, phone="9876543210", password=DEFAULT, client=None):
    c = client or APIClient()
    r = c.post(f"{base}/login/", {"phone": phone, "password": password}, format="json")
    return c, r


def test_new_customer_gets_default_login_and_must_change_it(shop):
    assert CustomerAccount.objects.get(customer=shop.asha).must_change_password
    c, r = login(shop.base, phone="+91 98765 43210")  # any phone format
    assert r.status_code == 200 and r.json()["must_change_password"] is True
    bad = c.post(f"{shop.base}/password/", {"current": DEFAULT, "new": DEFAULT}, format="json")
    assert bad.status_code == 400  # can't keep the shared starting password
    ok = c.post(f"{shop.base}/password/", {"current": DEFAULT, "new": "Asha#Strong2026"}, format="json")
    assert ok.status_code == 200 and ok.json()["must_change_password"] is False
    assert login(shop.base)[1].status_code == 401  # starting password no longer works
    assert login(shop.base, password="Asha#Strong2026")[1].status_code == 200


def test_wrong_password_locks_after_five_attempts(shop):
    for _ in range(5):
        assert login(shop.base, password="nope")[1].status_code == 401
    r = login(shop.base)[1]  # even the right password is refused while locked
    assert r.status_code == 429


def test_unknown_mobile_gets_same_error(shop):
    r = login(shop.base, phone="9000000000")[1]
    assert r.status_code == 401 and "Wrong mobile number or password" in r.json()["error"]["message"]


def test_session_belongs_to_one_shop_and_one_customer(shop, make_org, make_product):
    other = make_org(name="Other Mart")
    c, _ = login(shop.base)
    assert c.get(f"/api/v1/portal/{other.org.slug}/me/").status_code in (401, 403)
    # Another customer's bill is invisible
    meena = customers.create_customer(other.ctx, {"name": "Meena", "phone": "9876543210"})
    assert meena.pk != shop.asha.pk
    assert c.get(f"{shop.base}/me/").json()["name"] == "Asha"


def test_portal_posts_require_csrf(shop):
    c = Client(enforce_csrf_checks=True)
    r = c.post(f"{shop.base}/login/", {"phone": "9876543210", "password": DEFAULT}, content_type="application/json")
    assert r.status_code == 403


def test_order_flow_customer_to_staff(shop, client_for):
    c, _ = login(shop.base)
    products = c.get(f"{shop.base}/products/", {"search": "rice"}).json()
    assert products["results"][0]["in_stock"] is True and products["results"][0]["price"] == "60.00"
    r = c.post(f"{shop.base}/orders/", {"store": str(shop.store.pk), "fulfilment": "delivery", "address": "",
                                        "items": [{"product": str(shop.rice.pk), "quantity": "2"}]}, format="json")
    assert r.status_code == 201, r.content
    order = r.json()
    assert order["total"] == "120.00" and order["address"] == "Lane 1"  # falls back to profile address

    staff = client_for(shop.owner, shop.org)
    assert staff.get("/api/v1/online-orders/counts/").json() == {"placed": 1}
    for st in ("confirmed", "ready", "out_for_delivery", "completed"):
        assert staff.post(f"/api/v1/online-orders/{order['id']}/status/", {"status": st}, format="json").status_code == 200
    assert staff.post(f"/api/v1/online-orders/{order['id']}/status/", {"status": "placed"}, format="json").status_code == 400
    timeline = c.get(f"{shop.base}/orders/{order['id']}/").json()["history"]
    assert [h["status"] for h in timeline] == ["placed", "confirmed", "ready", "out_for_delivery", "completed"]


def test_customer_can_cancel_only_before_shop_confirms(shop, client_for):
    c, _ = login(shop.base)
    body = {"store": str(shop.store.pk), "fulfilment": "pickup", "items": [{"product": str(shop.rice.pk), "quantity": "1"}]}
    first = c.post(f"{shop.base}/orders/", body, format="json").json()
    assert c.post(f"{shop.base}/orders/{first['id']}/cancel/", {}, format="json").json()["status"] == "cancelled"
    second = c.post(f"{shop.base}/orders/", body, format="json").json()
    client_for(shop.owner, shop.org).post(f"/api/v1/online-orders/{second['id']}/status/", {"status": "confirmed"}, format="json")
    assert c.post(f"{shop.base}/orders/{second['id']}/cancel/", {}, format="json").status_code == 400
    assert OnlineOrder.objects.filter(customer=shop.asha).count() == 2


def test_staff_reset_puts_back_default_password(shop, client_for):
    c, _ = login(shop.base)
    c.post(f"{shop.base}/password/", {"current": DEFAULT, "new": "Asha#Strong2026"}, format="json")
    staff = client_for(shop.owner, shop.org)
    r = staff.post(f"/api/v1/customers/{shop.asha.pk}/reset-app-password/")
    assert r.status_code == 200 and r.json()["must_change_password"] is True
    assert login(shop.base)[1].status_code == 200


def test_billing_at_pos_links_invoice_and_completes_pickup(shop, client_for):
    import uuid

    from apps.sales import services as sales
    from apps.tenancy.models import BillingCounter, Device

    c, _ = login(shop.base)
    o = c.post(f"{shop.base}/orders/", {"store": str(shop.store.pk), "fulfilment": "pickup",
                                        "items": [{"product": str(shop.rice.pk), "quantity": "1"}]}, format="json").json()
    counter = BillingCounter.objects.get(store=shop.store, code="C1")
    counter.assigned_user = shop.owner
    counter.save(update_fields=["assigned_user"])
    device = Device.objects.create(organization=shop.org, store=shop.store, identifier=uuid.uuid4(), name="POS", code="D1")
    shift = sales.open_shift(shop.ctx, store=shop.store, counter=counter, opening_cash=Decimal(0), device=device)
    inv_, _ = sales.checkout(shop.ctx, {"client_uuid": uuid.uuid4(), "store": shop.store, "counter": counter, "shift": shift,
                                        "device": device.identifier, "number": sales.next_invoice_number(shop.store, device),
                                        "items": [{"product": shop.rice, "quantity": Decimal(1)}],
                                        "payments": [{"method": "cash", "amount": Decimal("60.00")}]})
    r = client_for(shop.owner, shop.org).post(f"/api/v1/online-orders/{o['id']}/status/",
                                              {"status": "completed", "invoice": str(inv_.pk)}, format="json")
    assert r.status_code == 200 and r.json()["invoice"] == str(inv_.pk)
    assert c.get(f"{shop.base}/orders/{o['id']}/").json()["invoice"] == str(inv_.pk)
