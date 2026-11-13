import threading
import uuid
from datetime import timedelta
from decimal import Decimal

import pytest
from django.db import connection
from django.utils import timezone

from apps.core.exceptions import ServiceError
from apps.inventory import services as inv
from apps.inventory.models import Bucket, InventoryBalance, InventoryMovement, MovementType, StockAdjustment
from apps.tenancy import services as tenancy

pytestmark = pytest.mark.django_db
D = Decimal


def stock(store, product, bucket=Bucket.SELLABLE):
    return sum(
        (b.quantity for b in InventoryBalance.objects.filter(store=store, product=product, bucket=bucket)),
        D(0),
    )


def opening(ns, product, quantity, store=None, **line):
    return inv.create_adjustment(
        ns.ctx,
        store=store or ns.store,
        kind=StockAdjustment.Kind.OPENING,
        reason="Opening stock",
        lines=[{"product": product, "quantity": D(quantity), **line}],
    )


def test_opening_stock_creates_balance_and_ledger(make_org, make_product):
    a = make_org()
    p = make_product(a)
    adj = opening(a, p, 24)
    assert adj.number.startswith("ADJ-")
    assert stock(a.store, p) == 24
    m = InventoryMovement.objects.get(product=p)
    assert (m.movement_type, m.quantity, m.balance_after, m.actor) == (MovementType.OPENING, 24, 24, a.owner)
    assert m.source_type == "adjustment" and m.source_id == str(adj.pk)


def test_negative_stock_blocked_by_default_and_allowed_when_configured(make_org, make_product):
    a = make_org()
    p = make_product(a)
    opening(a, p, 5)
    with pytest.raises(ServiceError) as e:
        inv.create_adjustment(
            a.ctx, store=a.store, kind="decrease", reason="Broken", lines=[{"product": p, "quantity": D(6)}]
        )
    assert e.value.get_codes() == "insufficient_stock"
    assert stock(a.store, p) == 5  # nothing partially applied
    a.store.allow_negative_stock = True
    a.store.save()
    batch = inv.default_batch(a.store, p)
    inv.post([inv.Posting(batch, D(-7), MovementType.SALE, "test", "1", "k1")])
    assert stock(a.store, p) == -2


def test_posting_same_key_twice_moves_stock_once(make_org, make_product):
    a = make_org()
    p = make_product(a)
    batch = inv.get_batch(a.store, p)
    posting = inv.Posting(batch, D(10), MovementType.PURCHASE, "goods_receipt", "g1", "grn:g1:1")
    inv.post([posting])
    inv.post([posting])
    assert stock(a.store, p) == 10
    assert InventoryMovement.objects.filter(posting_key="grn:g1:1").count() == 1


def test_movements_are_append_only(make_org, make_product):
    a = make_org()
    p = make_product(a)
    opening(a, p, 3)
    m = InventoryMovement.objects.get(product=p)
    with pytest.raises(PermissionError):
        m.save()
    with pytest.raises(PermissionError):
        m.delete()
    with pytest.raises(PermissionError):
        InventoryMovement.objects.filter(product=p).delete()
    with pytest.raises(PermissionError):
        InventoryMovement.objects.filter(product=p).update(quantity=1)


def test_fractional_quantity_rejected_for_discrete_unit(make_org, make_product):
    a = make_org()
    pcs = make_product(a)
    loose = make_product(a, sku="RICE", unit="KG")
    with pytest.raises(ServiceError):
        opening(a, pcs, "1.5")
    opening(a, loose, "12.750")
    assert stock(a.store, loose) == D("12.750")


def test_batch_and_expiry_required_for_tracked_products(make_org, make_product):
    a = make_org()
    p = make_product(a, sku="MILK", track_batches=True, track_expiry=True)
    with pytest.raises(ServiceError) as e:
        opening(a, p, 10)
    assert e.value.get_codes() == "batch_required"
    with pytest.raises(ServiceError) as e:
        opening(a, p, 10, batch_no="B1")
    assert e.value.get_codes() == "expiry_required"
    opening(a, p, 10, batch_no="B1", expiry_date=timezone.localdate() + timedelta(days=5))
    assert stock(a.store, p) == 10


def test_fefo_allocation_skips_expired_when_policy_blocks(make_org, make_product):
    a = make_org()
    p = make_product(a, sku="CURD", track_batches=True, track_expiry=True)
    today = timezone.localdate()
    opening(a, p, 5, batch_no="LATE", expiry_date=today + timedelta(days=30))
    opening(a, p, 5, batch_no="SOON", expiry_date=today + timedelta(days=2))
    opening(a, p, 5, batch_no="OLD", expiry_date=today - timedelta(days=1))
    allocations, shortage = inv.allocate_fefo(a.store, p, D(7))
    assert [(b.batch_no, q) for b, q in allocations] == [("SOON", 5), ("LATE", 2)]
    assert shortage == 0
    assert inv.available(a.store, p) == 10  # expired batch is not sellable
    a.store.block_expired_sales = False
    a.store.save()
    assert inv.available(a.store, p) == 15
    allocations, _ = inv.allocate_fefo(a.store, p, D(1))
    assert allocations[0][0].batch_no == "OLD"


def test_damage_quarantine_release_and_write_off(make_org, make_product):
    a = make_org()
    p = make_product(a)
    opening(a, p, 20)
    inv.create_adjustment(
        a.ctx, store=a.store, kind="damage", reason="Rat damage", lines=[{"product": p, "quantity": D(3)}]
    )
    inv.create_adjustment(
        a.ctx,
        store=a.store,
        kind="quarantine",
        reason="Recall check",
        lines=[{"product": p, "quantity": D(4)}],
    )
    assert (stock(a.store, p), stock(a.store, p, Bucket.DAMAGED), stock(a.store, p, Bucket.QUARANTINE)) == (
        13,
        3,
        4,
    )
    inv.create_adjustment(
        a.ctx, store=a.store, kind="release", reason="Cleared", lines=[{"product": p, "quantity": D(4)}]
    )
    inv.create_adjustment(
        a.ctx, store=a.store, kind="write_off", reason="Disposed", lines=[{"product": p, "quantity": D(3)}]
    )
    assert (stock(a.store, p), stock(a.store, p, Bucket.DAMAGED), stock(a.store, p, Bucket.QUARANTINE)) == (
        17,
        0,
        0,
    )


def test_expiry_write_off_only_for_expired_batches(make_org, make_product):
    a = make_org()
    p = make_product(a, sku="BREAD", track_batches=True, track_expiry=True)
    today = timezone.localdate()
    opening(a, p, 4, batch_no="FRESH", expiry_date=today + timedelta(days=3))
    opening(a, p, 2, batch_no="STALE", expiry_date=today - timedelta(days=1))
    fresh = p.batches.get(batch_no="FRESH")
    stale = p.batches.get(batch_no="STALE")
    with pytest.raises(ServiceError):
        inv.create_adjustment(
            a.ctx,
            store=a.store,
            kind="expiry",
            reason="x",
            lines=[{"product": p, "quantity": D(1), "batch": fresh}],
        )
    inv.create_adjustment(
        a.ctx,
        store=a.store,
        kind="expiry",
        reason="Expired",
        lines=[{"product": p, "quantity": D(2), "batch": stale}],
    )
    assert stock(a.store, p) == 4


def test_stock_count_posts_variance_only_after_approval(make_org, make_product, add_member, client_for):
    a = make_org()
    p1, p2 = make_product(a, sku="A"), make_product(a, sku="B")
    opening(a, p1, 10)
    opening(a, p2, 5)
    inv_mgr = add_member(a, "inventory_manager", stores=[a.store])
    c = client_for(inv_mgr.user, org=a.org, store=a.store)
    count = c.post("/api/v1/inventory/counts/", {"store": str(a.store.pk)}, format="json").data
    lines = {ln["product"]["sku"]: ln["id"] for ln in count["lines"]}
    assert c.post(f"/api/v1/inventory/counts/{count['id']}/submit/").status_code == 400  # not all counted
    c.post(
        f"/api/v1/inventory/counts/{count['id']}/record/",
        {
            "entries": [
                {"line_id": lines["A"], "counted_quantity": "8"},
                {"line_id": lines["B"], "counted_quantity": "5"},
            ]
        },
        format="json",
    )
    assert c.post(f"/api/v1/inventory/counts/{count['id']}/submit/").data["status"] == "submitted"
    assert stock(a.store, p1) == 10
    # Inventory managers cannot approve their own discrepancies.
    assert c.post(f"/api/v1/inventory/counts/{count['id']}/approve/").status_code == 403
    owner = client_for(a.owner, org=a.org, store=a.store)
    r = owner.post(
        f"/api/v1/inventory/counts/{count['id']}/approve/", {"note": "Checked shelf"}, format="json"
    )
    assert r.data["status"] == "approved"
    assert stock(a.store, p1) == 8 and stock(a.store, p2) == 5
    assert InventoryMovement.objects.filter(movement_type=MovementType.COUNT).count() == 1
    assert owner.post(f"/api/v1/inventory/counts/{count['id']}/approve/").status_code == 400  # not twice


def test_rejected_count_changes_nothing(make_org, make_product):
    a = make_org()
    p = make_product(a)
    opening(a, p, 10)
    count = inv.start_count(a.ctx, store=a.store)
    inv.record_counts(a.ctx, count, [{"line_id": count.lines.get().pk, "counted_quantity": D(1)}])
    inv.submit_count(a.ctx, count)
    inv.decide_count(a.ctx, count, approve=False, note="Recount")
    assert stock(a.store, p) == 10


def test_transfer_moves_stock_with_batch_details(make_org, make_product):
    a = make_org()
    branch = tenancy.create_store(a.ctx, {"name": "Branch", "code": "BR"})
    p = make_product(a, sku="OIL", track_batches=True, track_expiry=True)
    exp = timezone.localdate() + timedelta(days=90)
    opening(a, p, 12, batch_no="L7", expiry_date=exp, unit_cost=D("150"))
    t = inv.create_transfer(
        a.ctx, from_store=a.store, to_store=branch, lines=[{"product": p, "quantity": D(5)}]
    )
    assert stock(a.store, p) == 12  # draft moves nothing
    inv.dispatch_transfer(a.ctx, t)
    assert stock(a.store, p) == 7 and stock(branch, p) == 0  # in transit
    inv.receive_transfer(a.ctx, t)
    assert stock(branch, p) == 5
    dest = p.batches.get(store=branch)
    assert (dest.batch_no, dest.expiry_date, dest.cost_price) == ("L7", exp, D("150.00"))
    with pytest.raises(ServiceError):
        inv.receive_transfer(a.ctx, t)


def test_transfer_cannot_dispatch_more_than_available(make_org, make_product):
    a = make_org()
    branch = tenancy.create_store(a.ctx, {"name": "Branch", "code": "BR"})
    p = make_product(a)
    opening(a, p, 2)
    t = inv.create_transfer(
        a.ctx, from_store=a.store, to_store=branch, lines=[{"product": p, "quantity": D(3)}]
    )
    with pytest.raises(ServiceError):
        inv.dispatch_transfer(a.ctx, t)
    assert stock(a.store, p) == 2


def test_stock_api_status_and_cost_visibility(make_org, make_product, add_member, client_for):
    a = make_org()
    low = make_product(a, sku="LOW", min_stock=D(10), max_stock=D(50))
    ok = make_product(a, sku="OK", min_stock=D(1))
    make_product(a, sku="OUT")
    opening(a, low, 3, unit_cost=D("20"))
    opening(a, ok, 5)
    owner = client_for(a.owner, org=a.org, store=a.store)
    rows = {r["product"]["sku"]: r for r in owner.get("/api/v1/inventory/stock/").data["results"]}
    assert (rows["LOW"]["status"], rows["OK"]["status"], rows["OUT"]["status"]) == ("low", "ok", "out")
    assert rows["LOW"]["stock_value"] == "60.00"
    assert {
        r["product"]["sku"] for r in owner.get("/api/v1/inventory/stock/", {"status": "low"}).data["results"]
    } == {"LOW"}
    cashier = add_member(a, "cashier", stores=[a.store])
    c = client_for(cashier.user, org=a.org, store=a.store)
    assert c.get("/api/v1/inventory/stock/").status_code == 403  # cashiers lack inventory.view
    alerts = owner.get("/api/v1/inventory/alerts/").data
    assert alerts["low_stock_count"] == 1


def test_stock_api_product_filter_and_set_stock_from_product_page(make_org, make_product, client_for):
    """The product page reads one product's stock and sets it with Increase / Decrease adjustments."""
    a = make_org()
    p = make_product(a, sku="ONE")
    make_product(a, sku="TWO")
    owner = client_for(a.owner, org=a.org, store=a.store)
    url = "/api/v1/inventory/stock/"

    def current():
        rows = owner.get(url, {"product": str(p.pk), "store": str(a.store.pk)}).data["results"]
        assert [r["product"]["sku"] for r in rows] == ["ONE"]
        return D(rows[0]["sellable"])

    assert owner.get(url, {"product": "not-a-uuid"}).data["results"] == []
    assert current() == 0
    for kind, diff in (("increase", "12"), ("decrease", "5")):
        r = owner.post("/api/v1/inventory/adjustments/", {
            "store": str(a.store.pk), "kind": kind, "reason": "Set from product page",
            "lines": [{"product": str(p.pk), "quantity": diff, "batch": None}],
        }, format="json")
        assert r.status_code == 201, r.data
    assert current() == 7


def test_cannot_adjust_in_store_without_permission(make_org, make_product, add_member, client_for):
    a = make_org()
    branch = tenancy.create_store(a.ctx, {"name": "Branch", "code": "BR"})
    p = make_product(a)
    m = tenancy.invite_member(
        a.ctx,
        email="x@example.com",
        full_name="X",
        role=a.role("cashier"),
        store_access=[
            {"store": a.store, "role": a.role("inventory_manager")},
            {"store": branch, "role": None},
        ],
    )
    c = client_for(m.user, org=a.org, store=a.store)
    body = {
        "store": str(branch.pk),
        "kind": "opening",
        "reason": "x",
        "lines": [{"product": str(p.pk), "quantity": "5"}],
    }
    # Header names the store they manage; payload targets the store where they are a cashier.
    assert c.post("/api/v1/inventory/adjustments/", body, format="json").status_code == 403
    body["store"] = str(a.store.pk)
    assert c.post("/api/v1/inventory/adjustments/", body, format="json").status_code == 201


def test_cross_tenant_batches_and_products_rejected(make_org, make_product, client_for):
    a, b = make_org("A"), make_org("B")
    pb = make_product(b, sku="BX")
    opening(b, pb, 5)
    c = client_for(a.owner, org=a.org, store=a.store)
    r = c.post(
        "/api/v1/inventory/adjustments/",
        {
            "store": str(a.store.pk),
            "kind": "decrease",
            "reason": "x",
            "lines": [{"product": str(pb.pk), "quantity": "1"}],
        },
        format="json",
    )
    assert r.status_code == 400
    assert c.get("/api/v1/inventory/movements/").data["count"] == 0
    assert c.get("/api/v1/inventory/batches/", {"store": str(b.store.pk)}).status_code == 404


@pytest.mark.postgres
@pytest.mark.django_db(transaction=True)
def test_concurrent_deductions_never_oversell(make_org, make_product):
    """Two threads each try to take 7 of 10 units. Exactly one must succeed."""
    if connection.vendor != "postgresql":
        pytest.skip("Row locking needs PostgreSQL (set TEST_DATABASE_URL).")
    a = make_org()
    p = make_product(a)
    opening(a, p, 10)
    batch = inv.default_batch(a.store, p)
    results = []

    def worker():
        from django.db import connections

        try:
            inv.post([inv.Posting(batch, D(-7), MovementType.SALE, "test", "x", f"sale:{uuid.uuid4()}")])
            results.append("ok")
        except ServiceError:
            results.append("refused")
        finally:
            connections.close_all()

    threads = [threading.Thread(target=worker) for _ in range(2)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert sorted(results) == ["ok", "refused"]
    assert stock(a.store, p) == 3
