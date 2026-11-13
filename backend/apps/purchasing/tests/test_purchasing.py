from datetime import timedelta
from decimal import Decimal

import pytest
from django.utils import timezone

from apps.catalog.models import Unit
from apps.core.exceptions import ServiceError
from apps.inventory.models import Bucket, InventoryBalance, InventoryMovement
from apps.purchasing import services as pur
from apps.purchasing.models import PurchaseOrder, SupplierPriceHistory

pytestmark = pytest.mark.django_db
D = Decimal


def stock(store, product, bucket=Bucket.SELLABLE):
    return sum(
        (b.quantity for b in InventoryBalance.objects.filter(store=store, product=product, bucket=bucket)),
        D(0),
    )


@pytest.fixture
def setup(make_org, make_product):
    a = make_org()
    box = Unit.objects.get(organization=a.org, code="BOX")
    soap = make_product(
        a,
        sku="SOAP",
        name="Lux soap",
        cost="30.00",
        price="40.00",
        conversions=[{"unit": box, "factor": D(12)}],
    )
    supplier = pur.create_supplier(
        a.ctx, {"name": "Patil Distributors", "payment_terms_days": 15, "opening_balance": D("1000.00")}
    )
    return a, soap, box, supplier


def approved_po(a, soap, box, supplier, boxes=2, cost="336.00"):
    po = pur.create_po(
        a.ctx,
        store=a.store,
        supplier=supplier,
        items=[{"product": soap, "unit": box, "quantity": D(boxes), "unit_cost": D(cost)}],
    )
    pur.submit_po(a.ctx, po)
    return pur.approve_po(a.ctx, po)


def test_po_totals_and_approval_flow(setup, add_member, client_for):
    a, soap, box, supplier = setup
    po = pur.create_po(
        a.ctx,
        store=a.store,
        supplier=supplier,
        items=[{"product": soap, "unit": box, "quantity": D(2), "unit_cost": D("336.00")}],
    )
    assert po.number.startswith("PO-") and po.status == PurchaseOrder.Status.DRAFT
    item = po.items.get()
    assert item.ordered_base_quantity == 24
    assert (po.subtotal, po.tax_total, po.total) == (D("672.00"), D("33.60"), D("705.60"))
    with pytest.raises(ServiceError):
        pur.approve_po(a.ctx, po)  # must be submitted first
    pur.submit_po(a.ctx, po)
    buyer = add_member(a, "inventory_manager", stores=[a.store])  # can view purchases, cannot approve
    r = client_for(buyer.user, org=a.org, store=a.store).post(f"/api/v1/purchase-orders/{po.pk}/approve/")
    assert r.status_code == 403
    r = client_for(a.owner, org=a.org, store=a.store).post(f"/api/v1/purchase-orders/{po.pk}/approve/")
    assert r.data["status"] == "approved" and r.data["approved_by_name"]


def test_partial_then_full_receipt_against_po(setup):
    a, soap, box, supplier = setup
    po = approved_po(a, soap, box, supplier)
    pi = po.items.get()
    g1 = pur.create_grn(
        a.ctx,
        store=a.store,
        supplier=supplier,
        purchase_order=po,
        items=[{"po_item": pi, "product": soap, "unit": box, "quantity": D(1), "unit_cost": D("336.00")}],
    )
    assert stock(a.store, soap) == 0  # draft receipt moves nothing
    pur.post_grn(a.ctx, g1)
    po.refresh_from_db()
    pi.refresh_from_db()
    assert (stock(a.store, soap), po.status, pi.received_base_quantity) == (12, "partially_received", 12)
    g2 = pur.create_grn(
        a.ctx,
        store=a.store,
        supplier=supplier,
        purchase_order=po,
        items=[{"po_item": pi, "product": soap, "unit": box, "quantity": D(1), "unit_cost": D("336.00")}],
    )
    pur.post_grn(a.ctx, g2)
    po.refresh_from_db()
    assert stock(a.store, soap) == 24 and po.status == "received"


def test_over_receipt_rejected(setup):
    a, soap, box, supplier = setup
    po = approved_po(a, soap, box, supplier, boxes=1)
    pi = po.items.get()
    g = pur.create_grn(
        a.ctx,
        store=a.store,
        supplier=supplier,
        purchase_order=po,
        items=[{"po_item": pi, "product": soap, "unit": box, "quantity": D(2), "unit_cost": D("336.00")}],
    )
    with pytest.raises(ServiceError) as e:
        pur.post_grn(a.ctx, g)
    assert e.value.get_codes() == "over_receipt"
    assert stock(a.store, soap) == 0


def test_grn_posting_is_idempotent_over_the_api(setup, client_for):
    a, soap, box, supplier = setup
    c = client_for(a.owner, org=a.org, store=a.store)
    r = c.post(
        "/api/v1/goods-receipts/",
        {
            "store": str(a.store.pk),
            "supplier": str(supplier.pk),
            "supplier_reference": "CH-881",
            "items": [
                {
                    "product": str(soap.pk),
                    "unit": str(box.pk),
                    "quantity": "3",
                    "free_quantity": "1",
                    "unit_cost": "330.00",
                }
            ],
        },
        format="json",
    )
    assert r.status_code == 201, r.data
    gid = r.data["id"]
    for _ in range(3):  # retried requests, double clicks
        assert c.post(f"/api/v1/goods-receipts/{gid}/post/").status_code == 200
    assert stock(a.store, soap) == 48  # (3 paid + 1 free) boxes x 12
    assert InventoryMovement.objects.filter(source_id=gid).count() == 1
    assert c.patch(f"/api/v1/goods-receipts/{gid}/", {"notes": "x"}, format="json").status_code == 400


def test_receipt_updates_costs_and_supplier_price_history(setup):
    a, soap, box, supplier = setup
    g = pur.create_grn(
        a.ctx,
        store=a.store,
        supplier=supplier,
        items=[
            {"product": soap, "unit": box, "quantity": D(2), "free_quantity": D(1), "unit_cost": D("324.00")}
        ],
    )
    pur.post_grn(a.ctx, g)
    soap.refresh_from_db()
    assert soap.purchase_price == D("27.00")  # 324 / 12
    assert SupplierPriceHistory.objects.get(product=soap).unit_cost == D("27.00")
    batch = soap.batches.get()
    assert batch.cost_price == D("18.00")  # 648 paid over 36 units incl. free goods
    assert soap.price_history.filter(field="purchase_price", source="goods_receipt").exists()


def test_batch_tracked_receipt_requires_batch_and_expiry(setup, make_product):
    a, _, _, supplier = setup
    milk = make_product(a, sku="MILK", track_batches=True, track_expiry=True)
    pcs = milk.base_unit
    with pytest.raises(ServiceError):
        pur.create_grn(
            a.ctx,
            store=a.store,
            supplier=supplier,
            items=[{"product": milk, "unit": pcs, "quantity": D(10), "unit_cost": D("25"), "batch_no": "B1"}],
        )
    exp = timezone.localdate() + timedelta(days=4)
    g = pur.create_grn(
        a.ctx,
        store=a.store,
        supplier=supplier,
        items=[
            {
                "product": milk,
                "unit": pcs,
                "quantity": D(10),
                "unit_cost": D("25"),
                "batch_no": "B1",
                "expiry_date": exp,
            }
        ],
    )
    pur.post_grn(a.ctx, g)
    assert milk.batches.get().expiry_date == exp


def test_supplier_invoice_payment_and_ledger(setup):
    a, soap, box, supplier = setup
    g = pur.create_grn(
        a.ctx,
        store=a.store,
        supplier=supplier,
        items=[{"product": soap, "unit": box, "quantity": D(2), "unit_cost": D("336.00")}],
    )
    pur.post_grn(a.ctx, g)
    item = g.items.get()
    with pytest.raises(ServiceError) as e:
        pur.create_supplier_invoice(
            a.ctx,
            supplier=supplier,
            store=a.store,
            invoice_number="INV-1",
            invoice_date=timezone.localdate(),
            items=[{"receipt_item": item, "base_quantity": D(25)}],
        )
    assert e.value.get_codes() == "over_invoice"
    inv = pur.create_supplier_invoice(
        a.ctx,
        supplier=supplier,
        store=a.store,
        invoice_number="INV-1",
        invoice_date=timezone.localdate(),
        items=[{"receipt_item": item}],
        round_off=D("0.40"),
    )
    assert (inv.subtotal, inv.tax_total, inv.total) == (D("672.00"), D("33.60"), D("706.00"))
    assert inv.due_date == inv.invoice_date + timedelta(days=15)
    item.refresh_from_db()
    assert item.invoiced_base_quantity == 24
    assert pur.supplier_balance(supplier) == D("1706.00")  # opening 1000 + invoice
    with pytest.raises(ServiceError):
        pur.create_supplier_invoice(
            a.ctx,
            supplier=supplier,
            store=a.store,
            invoice_number="INV-1",
            invoice_date=timezone.localdate(),
            items=[{"receipt_item": item}],
        )
    with pytest.raises(ServiceError) as e:
        pur.record_supplier_payment(a.ctx, supplier=supplier, amount=D("800"), method="upi", invoice=inv)
    assert e.value.get_codes() == "overpayment"
    pur.record_supplier_payment(
        a.ctx, supplier=supplier, amount=D("706.00"), method="bank_transfer", invoice=inv, reference="UTR123"
    )
    inv.refresh_from_db()
    assert inv.status == "paid" and pur.supplier_balance(supplier) == D("1000.00")


def test_purchase_return_reduces_stock_and_payable(setup):
    a, soap, box, supplier = setup
    g = pur.create_grn(
        a.ctx,
        store=a.store,
        supplier=supplier,
        items=[{"product": soap, "unit": box, "quantity": D(1), "unit_cost": D("360.00")}],
    )
    pur.post_grn(a.ctx, g)
    batch = soap.batches.get()
    ret = pur.create_purchase_return(
        a.ctx,
        store=a.store,
        supplier=supplier,
        reason="Damaged in transit",
        items=[{"batch": batch, "base_quantity": D(2)}],
    )
    assert ret.total == D("63.00")  # 2 x 30 + 5% GST
    assert stock(a.store, soap) == 10
    assert pur.supplier_balance(supplier) == D("937.00")
    with pytest.raises(ServiceError):
        pur.create_purchase_return(
            a.ctx,
            store=a.store,
            supplier=supplier,
            reason="x",
            items=[{"batch": batch, "base_quantity": D(11)}],
        )


def test_reorder_suggestions(setup, make_product, client_for):
    a, soap, box, supplier = setup
    soap.min_stock, soap.max_stock = D(20), D(60)
    soap.save()
    make_product(a, sku="NOMIN")
    g = pur.create_grn(
        a.ctx,
        store=a.store,
        supplier=supplier,
        items=[{"product": soap, "unit": box, "quantity": D(1), "unit_cost": D("324.00")}],
    )
    pur.post_grn(a.ctx, g)
    r = client_for(a.owner, org=a.org, store=a.store).get("/api/v1/purchasing/reorder-suggestions/")
    assert r.status_code == 200
    assert len(r.data) == 1
    row = r.data[0]
    assert row["product"]["sku"] == "SOAP" and row["suggested_quantity"] == "48.000"
    assert row["last_supplier"]["name"] == "Patil Distributors" and row["last_unit_cost"] == "27.00"


def test_supplier_api_balance_and_cross_tenant(setup, make_org, client_for):
    a, soap, box, supplier = setup
    b = make_org("Other")
    c = client_for(a.owner, org=a.org)
    rows = c.get("/api/v1/suppliers/").data["results"]
    assert rows[0]["balance"] == "1000.00"
    assert c.get(f"/api/v1/suppliers/{supplier.pk}/ledger/").data[0]["kind"] == "opening"
    other = client_for(b.owner, org=b.org)
    assert other.get(f"/api/v1/suppliers/{supplier.pk}/").status_code == 404
    r = other.post(
        "/api/v1/purchase-orders/",
        {
            "store": str(b.store.pk),
            "supplier": str(supplier.pk),
            "items": [{"product": str(soap.pk), "unit": str(box.pk), "quantity": "1", "unit_cost": "1"}],
        },
        format="json",
    )
    assert r.status_code == 400
