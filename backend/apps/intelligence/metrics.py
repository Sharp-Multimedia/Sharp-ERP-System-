"""Deterministic business metrics: the only place Sharp Intelligence computes numbers.

Every function takes the caller's TenantContext, checks permission, reads only that organization's rows (and only
stores the caller may see), and returns plain data plus a `source` sentence describing exactly what was counted.
AI never calculates; it can only call these.
"""

from collections import defaultdict
from dataclasses import dataclass, field
from datetime import date, timedelta
from decimal import ROUND_HALF_UP, Decimal

from django.db.models import Count, F, Q, Sum
from django.db.models.functions import Coalesce, TruncMonth
from django.utils import timezone

from apps.customers.models import Customer, CustomerLedgerEntry
from apps.inventory.models import Bucket, InventoryBalance
from apps.purchasing.models import SupplierLedgerEntry
from apps.purchasing.services import reorder_suggestions
from apps.sales.models import Invoice, InvoiceItem, SalesReturn, SalesReturnItem

from .periods import Period

ZERO = Decimal("0")
CENT = Decimal("0.01")


class NotAllowed(Exception):
    """The caller lacks the permission this figure needs."""

    def __init__(self, permission: str):
        super().__init__(permission)
        self.permission = permission


def money(v) -> Decimal:
    return Decimal(v or 0).quantize(CENT, rounding=ROUND_HALF_UP)


def pct(part: Decimal, whole: Decimal) -> Decimal | None:
    return (Decimal(part) / Decimal(whole) * 100).quantize(Decimal("0.1"), rounding=ROUND_HALF_UP) if whole else None


@dataclass
class Scope:
    """Stores and bills the caller may see."""

    stores: object  # queryset of Store
    own_bills_only: bool = False
    notes: list[str] = field(default_factory=list)


def scope(ctx, store_id=None) -> Scope:
    stores = ctx.accessible_stores()
    if store_id:
        stores = stores.filter(pk=store_id)
    return Scope(stores=stores)


def _require(ctx, *codes: str):
    for code in codes:
        if not ctx.has(code):
            raise NotAllowed(code)


def _sales_scope(ctx, sc: Scope) -> Scope:
    """Everyone with reports sees all bills of their stores; a cashier sees only their own bills."""
    if ctx.has("report.view") or ctx.has("shift.view_all"):
        return sc
    if ctx.has("pos.sell"):
        sc.own_bills_only = True
        return sc
    raise NotAllowed("report.view")


def _bills(ctx, sc: Scope, p: Period):
    qs = Invoice.objects.filter(
        organization=ctx.organization, store__in=sc.stores, status=Invoice.Status.COMPLETED,
        billed_at__date__gte=p.start, billed_at__date__lte=p.end,
    )
    return qs.filter(cashier=ctx.user) if sc.own_bills_only else qs


def _returns(ctx, sc: Scope, p: Period):
    qs = SalesReturn.objects.filter(
        organization=ctx.organization, store__in=sc.stores, status=SalesReturn.Status.COMPLETED,
        created_at__date__gte=p.start, created_at__date__lte=p.end,
    )
    return qs.filter(invoice__cashier=ctx.user) if sc.own_bills_only else qs


def _store_note(sc: Scope) -> str:
    names = list(sc.stores.values_list("name", flat=True)[:4])
    base = ", ".join(names) + ("…" if sc.stores.count() > 4 else "") if names else "no stores"
    return base + (" (your own bills only)" if sc.own_bills_only else "")


def _period_note(p: Period) -> str:
    return f"{p.start:%d %b %Y}" if p.start == p.end else f"{p.start:%d %b %Y} – {p.end:%d %b %Y}"


# ---------------------------------------------------------------- sales
def sales_summary(ctx, p: Period, store_id=None) -> dict:
    sc = _sales_scope(ctx, scope(ctx, store_id))

    def totals(period: Period) -> dict:
        b = _bills(ctx, sc, period).aggregate(
            sales=Coalesce(Sum("grand_total"), ZERO), bills=Count("id"), discounts=Coalesce(Sum("discount_total"), ZERO),
        )
        r = _returns(ctx, sc, period).aggregate(returns=Coalesce(Sum("refund_amount"), ZERO), n=Count("id"))
        net = money(b["sales"]) - money(r["returns"])
        return {
            "gross_sales": money(b["sales"]), "bills": b["bills"], "discounts": money(b["discounts"]),
            "returns": money(r["returns"]), "return_count": r["n"], "net_sales": net,
            "avg_bill": money(b["sales"] / b["bills"]) if b["bills"] else ZERO,
        }

    cur = totals(p)
    prev = totals(p.previous())
    change = pct(cur["net_sales"] - prev["net_sales"], prev["net_sales"]) if prev["net_sales"] else None
    by_day = (
        _bills(ctx, sc, p).values("billed_at__date").annotate(v=Sum("grand_total")).order_by("billed_at__date")
        if p.days > 1 else []
    )
    return {
        **cur, "previous_net_sales": prev["net_sales"], "change_pct": change,
        "series": [{"date": r["billed_at__date"], "value": money(r["v"])} for r in by_day],
        "source": f"Completed bills (GST included), {_period_note(p)}, {_store_note(sc)}; completed returns subtracted.",
    }


def gross_profit(ctx, p: Period, store_id=None) -> dict:
    """Revenue before GST minus cost of goods recorded at billing time, net of returns. An estimate when product costs
    were not up to date."""
    _require(ctx, "report.financial")
    sc = scope(ctx, store_id)
    items = InvoiceItem.objects.filter(invoice__in=_bills(ctx, sc, p))
    agg = items.aggregate(rev=Coalesce(Sum("taxable_amount"), ZERO), cost=Coalesce(Sum("cost_amount"), ZERO))
    ret_rev = ZERO
    ret_cost = ZERO
    for r in SalesReturnItem.objects.filter(sales_return__in=_returns(ctx, sc, p)).values(
        "taxable_amount", "base_quantity", "invoice_item__cost_amount", "invoice_item__base_quantity",
    ):
        ret_rev += r["taxable_amount"] or ZERO
        if r["invoice_item__base_quantity"]:
            ret_cost += (r["invoice_item__cost_amount"] or ZERO) * r["base_quantity"] / r["invoice_item__base_quantity"]
    revenue = money(agg["rev"] - ret_rev)
    cost = money(agg["cost"] - ret_cost)
    gp = revenue - cost
    no_cost_lines = items.filter(cost_amount=0).count()
    return {
        "revenue_ex_gst": revenue, "cost_of_goods": cost, "gross_profit": gp, "margin_pct": pct(gp, revenue),
        "lines_without_cost": no_cost_lines,
        "source": f"Bill lines before GST minus their recorded cost of goods, {_period_note(p)}, {_store_note(sc)}; returns subtracted.",
    }


def net_profit(ctx, p: Period, store_id=None) -> dict:
    """Net profit needs operating expenses, which the system does not record yet. Never estimated."""
    gp = gross_profit(ctx, p, store_id)
    return {"available": False, "gross": gp, "reason": "expenses_not_recorded",
            "source": "Net profit = gross profit − expenses (rent, salaries, bills). Expenses are not recorded in Sharp ERP yet."}


def top_products(ctx, p: Period, by: str = "revenue", limit: int = 10, store_id=None, ascending: bool = False) -> dict:
    if by == "profit":
        _require(ctx, "report.financial")
    sc = _sales_scope(ctx, scope(ctx, store_id))
    rows = (
        InvoiceItem.objects.filter(invoice__in=_bills(ctx, sc, p))
        .values("product_id", "product_name")
        .annotate(qty=Sum("base_quantity"), revenue=Sum("line_total"), profit=Sum(F("taxable_amount") - F("cost_amount")))
    )
    key = {"qty": "qty", "profit": "profit"}.get(by, "revenue")
    rows = rows.order_by(key if ascending else f"-{key}")[: max(1, min(limit, 50))]
    return {
        "by": key,
        "items": [{"product_id": r["product_id"], "name": r["product_name"], "qty": r["qty"], "revenue": money(r["revenue"]),
                   "profit": money(r["profit"]) if ctx.has("report.financial") else None} for r in rows],
        "source": f"Bill lines grouped by product, {_period_note(p)}, {_store_note(sc)}.",
    }


def _stock_rows(ctx, sc: Scope):
    return InventoryBalance.objects.filter(
        organization=ctx.organization, store__in=sc.stores, bucket=Bucket.SELLABLE, quantity__gt=0,
    )


def stock_valuation(ctx, store_id=None, idle_days: int = 60) -> dict:
    """Stock value at cost, and how much of it has not sold for `idle_days` (money blocked in inventory)."""
    _require(ctx, "inventory.view", "report.financial")
    sc = scope(ctx, store_id)
    value_by_product: dict = defaultdict(lambda: ZERO)
    qty_by_product: dict = defaultdict(lambda: ZERO)
    names: dict = {}
    for r in _stock_rows(ctx, sc).values("product_id", "product__name", "quantity", "batch__cost_price"):
        value_by_product[r["product_id"]] += r["quantity"] * (r["batch__cost_price"] or ZERO)
        qty_by_product[r["product_id"]] += r["quantity"]
        names[r["product_id"]] = r["product__name"]
    since = timezone.localdate() - timedelta(days=idle_days - 1)
    sold = set(
        InvoiceItem.objects.filter(
            invoice__organization=ctx.organization, invoice__store__in=sc.stores, invoice__status=Invoice.Status.COMPLETED,
            invoice__billed_at__date__gte=since,
        ).values_list("product_id", flat=True).distinct()
    )
    idle = sorted(((pid, v) for pid, v in value_by_product.items() if pid not in sold and v > 0), key=lambda x: -x[1])
    total = money(sum(value_by_product.values(), ZERO))
    blocked = money(sum((v for _, v in idle), ZERO))
    return {
        "stock_value": total, "products_in_stock": len(value_by_product), "blocked_value": blocked, "blocked_pct": pct(blocked, total),
        "idle_days": idle_days,
        "idle_items": [{"product_id": pid, "name": names[pid], "qty": qty_by_product[pid], "value": money(v)} for pid, v in idle[:10]],
        "source": f"Sellable stock × batch cost price, {_store_note(sc)}; 'blocked' = items with no sale in the last {idle_days} days.",
    }


def slow_movers(ctx, days: int = 30, limit: int = 10, store_id=None) -> dict:
    """Items in stock that sold little or nothing recently, largest quantities first."""
    _require(ctx, "inventory.view")
    sc = scope(ctx, store_id)
    stock: dict = defaultdict(lambda: ZERO)
    names: dict = {}
    for r in _stock_rows(ctx, sc).values("product_id", "product__name", "quantity"):
        stock[r["product_id"]] += r["quantity"]
        names[r["product_id"]] = r["product__name"]
    since = timezone.localdate() - timedelta(days=days - 1)
    sold = dict(
        InvoiceItem.objects.filter(
            invoice__organization=ctx.organization, invoice__store__in=sc.stores, invoice__status=Invoice.Status.COMPLETED,
            invoice__billed_at__date__gte=since, product_id__in=list(stock),
        ).values_list("product_id").annotate(q=Sum("base_quantity"))
    )
    rows = [(pid, q, sold.get(pid, ZERO)) for pid, q in stock.items()]
    rows = [r for r in rows if r[2] <= r[1] * Decimal("0.1")]  # sold less than 10% of what is on hand
    rows.sort(key=lambda r: (r[2], -r[1]))
    return {
        "days": days,
        "items": [{"product_id": pid, "name": names[pid], "on_hand": q, "sold": s} for pid, q, s in rows[:limit]],
        "count": len(rows),
        "source": f"Items in stock that sold less than 10% of their stock in the last {days} days, {_store_note(sc)}.",
    }


def product_stock(ctx, product_ids: list, store_id=None) -> dict:
    _require(ctx, "inventory.view")
    sc = scope(ctx, store_id)
    rows = (
        InventoryBalance.objects.filter(organization=ctx.organization, store__in=sc.stores, bucket=Bucket.SELLABLE, product_id__in=product_ids)
        .values("product_id", "product__name", "product__base_unit__code", "store__name")
        .annotate(q=Sum("quantity"))
        .order_by("product__name", "store__name")
    )
    items = [{"product_id": r["product_id"], "name": r["product__name"], "store": r["store__name"], "qty": r["q"], "unit": r["product__base_unit__code"]} for r in rows]
    return {"items": items, "source": f"Sellable stock now, {_store_note(sc)}."}


def reorder_list(ctx, store_id=None, limit: int = 15) -> dict:
    if not (ctx.has("inventory.view") or ctx.has("purchase.view")):
        raise NotAllowed("inventory.view")
    sc = scope(ctx, store_id)
    items = []
    for store in sc.stores.filter(is_active=True):
        for r in reorder_suggestions(store):
            items.append({
                "product_id": r["product"].pk, "name": r["product"].name, "store": store.name, "on_hand": r["on_hand"],
                "min_stock": r["min_stock"], "suggested": r["suggested_quantity"],
                "supplier": r["last_supplier"].name if r["last_supplier"] else None,
                "est_cost": money((r["last_unit_cost"] or ZERO) * r["suggested_quantity"]),
            })
    items.sort(key=lambda x: (x["on_hand"] / x["min_stock"]) if x["min_stock"] else 0)
    return {
        "items": items[:limit], "count": len(items), "est_total": money(sum((i["est_cost"] for i in items), ZERO)),
        "source": "Products below their minimum stock; suggested quantity fills up to the maximum (or twice the minimum).",
    }


def expiry_exposure(ctx, days: int = 30, store_id=None, limit: int = 10) -> dict:
    _require(ctx, "inventory.view")
    sc = scope(ctx, store_id)
    today = timezone.localdate()
    rows = (
        _stock_rows(ctx, sc).filter(batch__expiry_date__isnull=False, batch__expiry_date__lte=today + timedelta(days=days))
        .values("product__name", "store__name", "batch__batch_no", "batch__expiry_date", "quantity", "batch__cost_price")
        .order_by("batch__expiry_date")
    )
    items = []
    total = ZERO
    for r in rows:
        v = r["quantity"] * (r["batch__cost_price"] or ZERO)
        total += v
        items.append({"name": r["product__name"], "store": r["store__name"], "batch": r["batch__batch_no"], "expiry": r["batch__expiry_date"],
                      "qty": r["quantity"], "value": money(v), "expired": r["batch__expiry_date"] < today})
    show_value = ctx.has("report.financial")
    return {
        "days": days, "count": len(items), "value": money(total) if show_value else None,
        "items": [{**i, "value": i["value"] if show_value else None} for i in items[:limit]],
        "source": f"Sellable batches expiring within {days} days (or already expired), at cost, {_store_note(sc)}.",
    }


def receivables(ctx, limit: int = 10) -> dict:
    _require(ctx, "customer.view")
    rows = (
        CustomerLedgerEntry.objects.filter(organization=ctx.organization)
        .values("customer_id", "customer__name", "customer__phone")
        .annotate(due=Sum("amount"))
        .filter(due__gt=0)
        .order_by("-due")
    )
    show_names = ctx.has("customer.view_pii") or ctx.has("customer.manage")
    total = money(sum((r["due"] for r in rows), ZERO))
    items = [{"customer_id": r["customer_id"], "name": r["customer__name"] if show_names else f"Customer #{i + 1}",
              "due": money(r["due"])} for i, r in enumerate(rows[:limit])]
    return {"total": total, "count": len(rows), "items": items, "names_hidden": not show_names,
            "source": "Customer ledger (credit sales minus payments, returns and adjustments), all stores."}


def find_customers(ctx, terms: list[str], whole_text: str = "") -> list:
    """Customers named in a question. A customer matches when every word of their name appears in the question, or
    (for one-word questions) the word starts their name. Best matches first."""
    _require(ctx, "customer.view")
    if not terms:
        return []
    cond = Q()
    for t in terms:
        cond |= Q(name__icontains=t)
    text = f" {whole_text.lower()} "
    out = []
    for c in Customer.objects.filter(organization=ctx.organization).filter(cond)[:50]:
        words = [w for w in c.name.lower().split() if len(w) > 1]
        hits = sum(1 for w in words if w in text)
        if words and hits == len(words):
            out.append((2 + hits, c))
        elif hits >= 2 or (hits == 1 and len(terms) == 1 and c.name.lower().startswith(terms[0])):
            out.append((hits, c))
    out.sort(key=lambda x: -x[0])
    return [c for _, c in out[:5]]


def customer_profile(ctx, customer) -> dict:
    """One customer's account: dues, purchases and favourite items. Phone only for roles that may see it."""
    _require(ctx, "customer.view")
    due = CustomerLedgerEntry.objects.filter(organization=ctx.organization, customer=customer).aggregate(d=Coalesce(Sum("amount"), ZERO))["d"]
    bills = Invoice.objects.filter(organization=ctx.organization, customer=customer, status=Invoice.Status.COMPLETED)
    agg = bills.aggregate(total=Coalesce(Sum("grand_total"), ZERO), n=Count("id"))
    last = bills.order_by("-billed_at").values_list("billed_at", flat=True).first()
    top = (
        InvoiceItem.objects.filter(invoice__in=bills).values("product_name")
        .annotate(q=Sum("base_quantity"), v=Sum("line_total")).order_by("-v")[:5]
    )
    show_contact = ctx.has("customer.view_pii") or ctx.has("customer.manage")
    return {
        "id": customer.pk, "name": customer.name, "phone": customer.phone if show_contact else None,
        "due": money(due), "credit_allowed": customer.credit_allowed, "credit_limit": money(customer.credit_limit),
        "bills": agg["n"], "total_spent": money(agg["total"]), "avg_bill": money(agg["total"] / agg["n"]) if agg["n"] else ZERO,
        "last_visit": timezone.localtime(last).date() if last else None, "loyalty_points": customer.loyalty_points,
        "whatsapp_consent": customer.consent_whatsapp, "is_active": customer.is_active,
        "top_items": [{"name": r["product_name"], "qty": r["q"], "value": money(r["v"])} for r in top],
        "source": "This customer's completed bills (all stores) and their credit ledger.",
    }


def payables(ctx, limit: int = 10) -> dict:
    _require(ctx, "purchase.view")
    rows = (
        SupplierLedgerEntry.objects.filter(organization=ctx.organization)
        .values("supplier_id", "supplier__name").annotate(due=Sum("amount")).filter(due__gt=0).order_by("-due")
    )
    items = [{"name": r["supplier__name"], "due": money(r["due"])} for r in rows[:limit]]
    return {"total": money(sum((r["due"] for r in rows), ZERO)), "count": len(rows), "items": items,
            "source": "Supplier ledger (supplier invoices minus payments and purchase returns)."}


def branch_comparison(ctx, p: Period) -> dict:
    sc = _sales_scope(ctx, scope(ctx))
    if sc.own_bills_only:
        raise NotAllowed("report.view")
    show_profit = ctx.has("report.financial")
    rows = []
    for store in sc.stores.order_by("name"):
        one = Scope(stores=sc.stores.filter(pk=store.pk))
        b = _bills(ctx, one, p).aggregate(sales=Coalesce(Sum("grand_total"), ZERO), bills=Count("id"))
        row = {"store": store.name, "sales": money(b["sales"]), "bills": b["bills"]}
        if show_profit:
            gp = gross_profit(ctx, p, store.pk)
            row.update(gross_profit=gp["gross_profit"], margin_pct=gp["margin_pct"])
        rows.append(row)
    rows.sort(key=lambda r: -r["sales"])
    return {"rows": rows, "source": f"Completed bills per store, {_period_note(p)}."}


def monthly_performance(ctx, months: int = 6, store_id=None) -> dict:
    sc = _sales_scope(ctx, scope(ctx, store_id))
    today = timezone.localdate()
    first = date(today.year, today.month, 1)
    for _ in range(months - 1):
        first = (first - timedelta(days=1)).replace(day=1)
    p = Period("months", first, today)
    sales = {
        r["m"].date() if hasattr(r["m"], "date") else r["m"]: money(r["v"])
        for r in _bills(ctx, sc, p).annotate(m=TruncMonth("billed_at")).values("m").annotate(v=Sum("grand_total"))
    }
    profit = {}
    show_profit = ctx.has("report.financial") and not sc.own_bills_only
    if show_profit:
        for r in (InvoiceItem.objects.filter(invoice__in=_bills(ctx, sc, p)).annotate(m=TruncMonth("invoice__billed_at"))
                  .values("m").annotate(v=Sum(F("taxable_amount") - F("cost_amount")))):
            profit[r["m"].date() if hasattr(r["m"], "date") else r["m"]] = money(r["v"])
    out = []
    m = first
    while m <= today:
        out.append({"month": m, "sales": sales.get(m, ZERO), "gross_profit": profit.get(m, ZERO) if show_profit else None})
        m = (m.replace(day=28) + timedelta(days=4)).replace(day=1)
    return {"months": out, "source": f"Completed bills per month since {first:%b %Y}, {_store_note(sc)} (returns not subtracted per month)."}


def business_snapshot(ctx, store_id=None) -> dict:
    """A short overview made only of the figures this user may see."""
    today = timezone.localdate()
    out: dict = {}
    for name, fn in (
        ("sales", lambda: sales_summary(ctx, Period("today", today, today), store_id)),
        ("receivables", lambda: receivables(ctx, limit=3)),
        ("reorder", lambda: reorder_list(ctx, store_id, limit=3)),
        ("expiry", lambda: expiry_exposure(ctx, 30, store_id, limit=3)),
    ):
        try:
            out[name] = fn()
        except NotAllowed:
            continue
    return out


__all__ = [
    "NotAllowed", "sales_summary", "gross_profit", "net_profit", "top_products", "stock_valuation", "slow_movers", "product_stock",
    "reorder_list", "expiry_exposure", "receivables", "payables", "branch_comparison", "monthly_performance", "business_snapshot",
    "money", "pct", "Q",
]
