"""Scale check: the screens a shop with 40,000+ products uses all day must stay fast.

Not part of the normal run (it builds 40k products). Run:  pytest apps/core/test_scale.py -m scale -s
"""

import time
from decimal import Decimal

import pytest
from django.db import connection
from django.test.utils import CaptureQueriesContext

from apps.catalog.models import Category, Product, ProductBarcode, TaxRate, Unit
from apps.inventory.models import Bucket, InventoryBalance, InventoryBatch

pytestmark = [pytest.mark.django_db, pytest.mark.scale]
N = 40_000


@pytest.fixture
def big_shop(make_org):
    ns = make_org()
    org = ns.org
    unit = Unit.objects.get(organization=org, code="PCS")
    tax = TaxRate.objects.get(organization=org, rate=Decimal("18"))
    cats = [Category.objects.create(organization=org, name=f"Category {i}") for i in range(40)]
    Product.objects.bulk_create(
        [
            Product(organization=org, sku=f"SKU{i:06d}", name=f"Product {i:06d} {'sugar' if i % 97 == 0 else 'item'}",
                    base_unit=unit, tax_rate=tax, category=cats[i % 40], selling_price=Decimal("50"), mrp=Decimal("55"),
                    purchase_price=Decimal("40"), min_stock=Decimal("5"), max_stock=Decimal("50"))
            for i in range(N)
        ],
        batch_size=2000,
    )
    ids = list(Product.objects.filter(organization=org).order_by("sku").values_list("pk", flat=True))
    ProductBarcode.objects.bulk_create(
        [ProductBarcode(organization=org, product_id=pid, barcode=f"89{i:011d}") for i, pid in enumerate(ids)], batch_size=2000)
    InventoryBatch.objects.bulk_create(
        [InventoryBatch(organization=org, store=ns.store, product_id=pid, cost_price=Decimal("40"), mrp=Decimal("55")) for pid in ids],
        batch_size=2000)
    # Every 60th product is out of stock, the next few low: a realistic reorder list (~3k rows)
    InventoryBalance.objects.bulk_create(
        [InventoryBalance(organization=org, store=ns.store, product_id=b.product_id, batch=b, bucket=Bucket.SELLABLE,
                          quantity=Decimal(i % 60)) for i, b in enumerate(InventoryBatch.objects.filter(store=ns.store))],
        batch_size=2000)
    return ns


URLS = [
    ("products page", "/api/v1/products/?page=1&page_size=25", 1.0),
    ("products search", "/api/v1/products/?search=sugar&page_size=25", 1.5),
    ("POS product load", "/api/v1/products/?page_size=250&status=active", 2.0),
    ("barcode lookup", "/api/v1/products/lookup/?code=8900000012345", 0.5),
    ("stock page", "/api/v1/inventory/stock/?page=1&page_size=25", 2.0),
    ("stock search", "/api/v1/inventory/stock/?search=sugar&page_size=25", 2.0),
    ("dashboard", "/api/v1/dashboard/", 3.0),
    ("reorder", "/api/v1/purchasing/reorder-suggestions/", 5.0),
]


@pytest.mark.parametrize("label,url,limit_s", URLS, ids=[u[0] for u in URLS])
def test_screens_fast_with_40k_products(big_shop, client_for, label, url, limit_s):
    c = client_for(big_shop.owner, big_shop.org, big_shop.store)
    with CaptureQueriesContext(connection) as q:
        t = time.perf_counter()
        r = c.get(url)
        dt = time.perf_counter() - t
    print(f"\n{label}: HTTP {r.status_code} in {dt:.2f}s, {len(q.captured_queries)} queries")
    assert r.status_code == 200, r.content[:300]
    assert len(q.captured_queries) < 60, f"{len(q.captured_queries)} queries: something runs once per product"
    assert dt < limit_s, f"{dt:.2f}s"
