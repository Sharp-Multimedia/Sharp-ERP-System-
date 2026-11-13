"""Walks every API endpoint (list + detail) as each role and fails on any server error.

A cheap net under the whole app: new endpoints are picked up automatically from the URL config.
"""

import re
import uuid
from decimal import Decimal

import pytest
from django.urls import URLPattern, URLResolver, get_resolver

from apps.customers import services as customers
from apps.hr import services as hr
from apps.inventory import services as inv
from apps.inventory.models import StockAdjustment
from apps.sales import services as sales
from apps.tenancy.models import BillingCounter, Device

pytestmark = pytest.mark.django_db
D = Decimal


def _routes(resolver=None, prefix=""):
    resolver = resolver or get_resolver()
    for p in resolver.url_patterns:
        pat = prefix + str(p.pattern)
        if isinstance(p, URLResolver):
            yield from _routes(p, pat)
        elif isinstance(p, URLPattern):
            yield pat


def _api_paths():
    out = set()
    for raw in _routes():
        if not raw.startswith("api/v1/") or "schema" in raw or "docs" in raw:
            continue
        path = raw.replace("^", "").replace("$", "").replace("\\.(?P<format>[a-z0-9]+)/?", "")
        if "(?P<format>" in path:
            continue
        out.add("/" + path)
    return sorted(out)


@pytest.fixture
def world(make_org, make_product, add_member):
    ns = make_org()
    ns.rice = make_product(ns, sku="RICE", name="Rice", price="50.00")
    inv.create_adjustment(ns.ctx, store=ns.store, kind=StockAdjustment.Kind.OPENING, reason="Opening",
                          lines=[{"product": ns.rice, "quantity": D(100)}])
    ns.customer = customers.create_customer(ns.ctx, {"name": "Asha", "phone": "9876543210"})
    counter = BillingCounter.objects.get(store=ns.store, code="C1")
    counter.assigned_user = ns.owner
    counter.save(update_fields=["assigned_user"])
    device = Device.objects.create(organization=ns.org, store=ns.store, identifier=uuid.uuid4(), name="POS", code="D1")
    shift = sales.open_shift(ns.ctx, store=ns.store, counter=counter, opening_cash=D(0), device=device)
    ns.invoice, _ = sales.checkout(ns.ctx, {
        "client_uuid": uuid.uuid4(), "store": ns.store, "counter": counter, "shift": shift, "device": device.identifier,
        "number": sales.next_invoice_number(ns.store, device), "customer_phone": "9876543210", "customer_name": "Asha",
        "items": [{"product": ns.rice, "quantity": D(2)}], "payments": [{"method": "cash", "amount": D("100.00")}],
    })
    ns.employee = hr.create_employee(ns.ctx, {"store": ns.store, "code": "E1", "name": "Ravi", "biometric_id": "1"})
    ns.users = {
        "owner": ns.owner,
        "manager": add_member(ns, "store_manager", stores=[ns.store]).user,
        "cashier": add_member(ns, "cashier", stores=[ns.store]).user,
        "accountant": add_member(ns, "accountant", all_stores=True).user,
    }
    return ns


def _fill(path, ns):
    """Concrete URL for a pattern: real ids for detail routes, skip ones we can't fill."""
    ids = {"pk": None, "slug": ns.org.slug, "bill_id": str(ns.invoice.pk), "order_id": None, "punch_id": None}
    if "<" not in path and "(?P<" not in path:
        return path
    path = re.sub(r"\(\?P<(\w+)>[^)]+\)", r"<\1>", path)
    names = re.findall(r"<(?:\w+:)?(\w+)>", path)
    if names == ["pk"]:
        base = path.split("<")[0]
        known = {
            "/api/v1/products/": ns.rice.pk, "/api/v1/customers/": ns.customer.pk, "/api/v1/sales/invoices/": ns.invoice.pk,
            "/api/v1/stores/": ns.store.pk, "/api/v1/hr/employees/": ns.employee.pk,
        }
        val = known.get(base)
        return None if val is None else re.sub(r"<(?:\w+:)?pk>", str(val), path)
    for n in names:
        if ids.get(n) is None:
            return None
        path = re.sub(rf"<(?:\w+:)?{n}>", ids[n], path)
    return path


@pytest.mark.parametrize("role", ["owner", "manager", "cashier", "accountant"])
def test_no_endpoint_crashes_for_any_role(world, client_for, role):
    c = client_for(world.users[role], world.org, world.store)
    checked, failures = 0, []
    for pattern in _api_paths():
        url = _fill(pattern, world)
        if url is None or any(x in url for x in ("/auth/logout", "/iclock")):
            continue
        r = c.get(url)
        checked += 1
        if r.status_code >= 500:
            failures.append(f"{url} -> {r.status_code}")
    assert checked > 60, f"only {checked} endpoints checked; route discovery broke"
    assert not failures, "\n".join(failures)
