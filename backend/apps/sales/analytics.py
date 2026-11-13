"""Sales analytics for the owner: one endpoint, every figure computed from the same filtered set of bills."""

from datetime import date, timedelta
from decimal import Decimal

from django.db.models import Count, F, Sum
from django.db.models.functions import Coalesce, ExtractHour, TruncDate
from django.utils import timezone
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.customers.models import Customer, CustomerLedgerEntry
from apps.tenancy.views import ORG_PARAM, TenantAPIMixin

from .models import Invoice, InvoiceItem, Payment

ZERO = Decimal("0")
MAX_DAYS = 366


def _d(v) -> str:
    return str((v or ZERO).quantize(Decimal("0.01")))


def _parse(value, default: date) -> date:
    if not value:
        return default
    try:
        return date.fromisoformat(value)
    except ValueError:
        raise ValidationError({"date": ["Use YYYY-MM-DD."]}) from None


class SalesAnalyticsView(TenantAPIMixin, APIView):
    required_permissions = {"get": "report.view"}

    @extend_schema(
        parameters=[
            ORG_PARAM,
            OpenApiParameter("date_from", str),
            OpenApiParameter("date_to", str),
            OpenApiParameter("store", str),
        ],
        responses={200: dict},
    )
    def get(self, request):
        today = timezone.localdate()
        p = request.query_params
        date_to = _parse(p.get("date_to"), today)
        date_from = _parse(p.get("date_from"), date_to - timedelta(days=29))
        if date_from > date_to:
            raise ValidationError({"date_from": ["Start date is after end date."]})
        if (date_to - date_from).days >= MAX_DAYS:
            raise ValidationError({"date_from": ["Choose at most one year."]})

        stores = self.tenant.accessible_stores()
        if p.get("store"):
            stores = stores.filter(pk=p["store"])
        base = Invoice.objects.filter(organization=self.tenant.organization, store__in=stores)
        bills = base.filter(status=Invoice.Status.COMPLETED, billed_at__date__range=(date_from, date_to))

        totals = bills.aggregate(
            sales=Sum("grand_total"), bills=Count("id"), cost=Sum("cost_total"), taxable=Sum("taxable_total"),
            cgst=Sum("cgst_total"), sgst=Sum("sgst_total"), igst=Sum("igst_total"), cess=Sum("cess_total"),
            discount=Sum("discount_total"), credit=Sum("credit_total"),
        )
        sales = totals["sales"] or ZERO
        count = totals["bills"] or 0
        gst = sum((totals[k] or ZERO for k in ("cgst", "sgst", "igst", "cess")), ZERO)
        taxable = totals["taxable"] or ZERO
        margin = taxable - (totals["cost"] or ZERO)

        # Same-length period just before, for the change arrows
        span = (date_to - date_from).days + 1
        prev = base.filter(status=Invoice.Status.COMPLETED, billed_at__date__range=(
            date_from - timedelta(days=span), date_from - timedelta(days=1))).aggregate(sales=Sum("grand_total"), bills=Count("id"))

        cancelled = base.filter(status=Invoice.Status.CANCELLED, revisions__isnull=True,
                                billed_at__date__range=(date_from, date_to)).aggregate(n=Count("id"), v=Sum("grand_total"))

        tz = timezone.get_current_timezone()
        by_day = {
            r["day"]: r for r in bills.annotate(day=TruncDate("billed_at", tzinfo=tz)).values("day")
            .annotate(sales=Sum("grand_total"), bills=Count("id")).order_by()
        }
        daily = []
        d = date_from
        while d <= date_to:
            r = by_day.get(d)
            daily.append({"date": d.isoformat(), "sales": _d(r["sales"] if r else ZERO), "bills": r["bills"] if r else 0})
            d += timedelta(days=1)

        by_hour = {
            r["hour"]: r for r in bills.annotate(hour=ExtractHour("billed_at", tzinfo=tz)).values("hour")
            .annotate(sales=Sum("grand_total"), bills=Count("id")).order_by()
        }
        hourly = [{"hour": h, "sales": _d(by_hour[h]["sales"] if h in by_hour else ZERO),
                   "bills": by_hour[h]["bills"] if h in by_hour else 0} for h in range(24)]

        weekday = [{"weekday": w, "sales": ZERO, "bills": 0} for w in range(7)]
        for row in daily:
            wd = date.fromisoformat(row["date"]).weekday()
            weekday[wd]["sales"] += Decimal(row["sales"])
            weekday[wd]["bills"] += row["bills"]
        for w in weekday:
            w["sales"] = _d(w["sales"])

        payments = [
            {"method": r["method"], "amount": _d(r["amount"]), "count": r["n"]}
            for r in Payment.objects.filter(invoice__in=bills, kind=Payment.Kind.SALE).exclude(status__in=["failed", "refunded"])
            .values("method").annotate(amount=Sum("amount"), n=Count("id")).order_by("-amount")
        ]
        if totals["credit"]:
            payments.append({"method": "credit", "amount": _d(totals["credit"]),
                             "count": bills.filter(credit_total__gt=0).count()})

        items = InvoiceItem.objects.filter(invoice__in=bills)
        top_products = [
            {"product": str(r["product"]), "name": r["product_name"], "unit": r["product__base_unit__code"],
             "quantity": str(r["qty"].normalize() if r["qty"] else 0), "sales": _d(r["sales"]), "bills": r["n"]}
            for r in items.values("product", "product_name", "product__base_unit__code")
            .annotate(qty=Sum("base_quantity"), sales=Sum("line_total"), n=Count("invoice", distinct=True))
            .order_by("-sales")[:10]
        ]
        categories = [
            {"name": r["name"] or "Uncategorised", "sales": _d(r["sales"])}
            for r in items.annotate(name=F("product__category__name")).values("name")
            .annotate(sales=Sum("line_total")).order_by("-sales")[:10]
        ]
        counters = [
            {"counter": r["counter__name"], "code": r["counter__code"], "store": r["store__name"],
             "sales": _d(r["sales"]), "bills": r["n"]}
            for r in bills.values("counter__name", "counter__code", "store__name")
            .annotate(sales=Sum("grand_total"), n=Count("id")).order_by("-sales")
        ]
        cashiers = [
            {"name": r["cashier__full_name"] or r["cashier__email"], "sales": _d(r["sales"]), "bills": r["n"]}
            for r in bills.values("cashier__full_name", "cashier__email")
            .annotate(sales=Sum("grand_total"), n=Count("id")).order_by("-sales")
        ]
        top_customers = [
            {"id": str(r["customer"]), "name": r["customer__name"], "phone": r["customer__phone"],
             "sales": _d(r["sales"]), "bills": r["n"]}
            for r in bills.filter(customer__isnull=False).values("customer", "customer__name", "customer__phone")
            .annotate(sales=Sum("grand_total"), n=Count("id")).order_by("-sales")[:10]
        ]
        identified = bills.filter(customer__isnull=False)
        org = self.tenant.organization
        outstanding = CustomerLedgerEntry.objects.filter(organization=org).aggregate(s=Coalesce(Sum("amount"), ZERO))["s"]

        return Response({
            "date_from": date_from.isoformat(),
            "date_to": date_to.isoformat(),
            "kpis": {
                "sales": _d(sales),
                "bills": count,
                "avg_bill": _d(sales / count if count else ZERO),
                "gross_margin": _d(margin),
                "margin_pct": str(round(margin / taxable * 100, 1)) if taxable else "0",
                "gst": _d(gst),
                "discount": _d(totals["discount"]),
                "credit_given": _d(totals["credit"]),
                "credit_outstanding": _d(outstanding),
                "cancelled_bills": cancelled["n"] or 0,
                "cancelled_value": _d(cancelled["v"]),
                "customers": identified.values("customer").distinct().count(),
                "new_customers": Customer.objects.filter(
                    organization=org, created_at__date__range=(date_from, date_to)).count(),
                "walk_in_bills": count - identified.count(),
                "prev_sales": _d(prev["sales"]),
                "prev_bills": prev["bills"] or 0,
            },
            "daily": daily,
            "hourly": hourly,
            "weekday": weekday,
            "payments": payments,
            "top_products": top_products,
            "categories": categories,
            "counters": counters,
            "cashiers": cashiers,
            "top_customers": top_customers,
        })


class DashboardView(TenantAPIMixin, APIView):
    """Home-screen snapshot. Every block is included only if the member may see it."""

    required_permissions = {"get": None}

    @extend_schema(parameters=[ORG_PARAM], responses={200: dict})
    def get(self, request):
        from apps.hr import services as hr
        from apps.hr.models import Employee
        from apps.purchasing.services import reorder_suggestions

        from .models import CashierShift

        ctx = self.tenant
        org = ctx.organization
        today = timezone.localdate()
        stores = ctx.accessible_stores()
        out = {}

        if ctx.has("pos.sell"):
            bills = Invoice.objects.filter(organization=org, store__in=stores, status=Invoice.Status.COMPLETED)
            if not ctx.has("shift.view_all"):
                bills = bills.filter(cashier=ctx.user)  # a counter user sees only their own sales
            week_start = today - timedelta(days=6)
            by_day = {
                r["day"]: r for r in bills.filter(billed_at__date__gte=week_start - timedelta(days=7))
                .annotate(day=TruncDate("billed_at", tzinfo=timezone.get_current_timezone())).values("day")
                .annotate(sales=Sum("grand_total"), n=Count("id")).order_by()
            }
            day = lambda d: by_day.get(d, {"sales": ZERO, "n": 0})  # noqa: E731
            this_week = sum((day(week_start + timedelta(days=i))["sales"] or ZERO for i in range(7)), ZERO)
            last_week = sum((day(week_start - timedelta(days=7 - i))["sales"] or ZERO for i in range(7)), ZERO)
            t, y = day(today), day(today - timedelta(days=1))
            out["sales"] = {
                "today": _d(t["sales"]), "today_bills": t["n"],
                "yesterday": _d(y["sales"]), "yesterday_bills": y["n"],
                "avg_bill": _d((t["sales"] or ZERO) / t["n"] if t["n"] else ZERO),
                "week": _d(this_week), "prev_week": _d(last_week),
                "last7": [{"date": (week_start + timedelta(days=i)).isoformat(),
                           "sales": _d(day(week_start + timedelta(days=i))["sales"]),
                           "bills": day(week_start + timedelta(days=i))["n"]} for i in range(7)],
                "recent": [
                    {"id": str(i.pk), "number": i.number, "customer": i.customer_name, "total": _d(i.grand_total),
                     "due": _d(i.credit_total), "billed_at": i.billed_at, "counter": i.counter.code}
                    for i in bills.select_related("counter").order_by("-billed_at")[:6]
                ],
                "top_today": [
                    {"name": r["product_name"], "sales": _d(r["s"]), "qty": str(r["q"].normalize())}
                    for r in InvoiceItem.objects.filter(invoice__in=bills.filter(billed_at__date=today))
                    .values("product_name").annotate(s=Sum("line_total"), q=Sum("base_quantity")).order_by("-s")[:5]
                ],
                "open_shifts": CashierShift.objects.filter(organization=org, store__in=stores, status="open").count(),
            }

        # Counter logins: their own counter and live shift (cash in drawer, payment split)
        from apps.tenancy.models import BillingCounter

        from .services import shift_totals

        mine = list(BillingCounter.objects.filter(organization=org, assigned_user=ctx.user, is_active=True).select_related("store"))
        if mine:
            shift = (CashierShift.objects.filter(organization=org, cashier=ctx.user, status="open")
                     .select_related("counter", "store").first())
            out["counter"] = {
                "counters": [{"id": str(c.pk), "code": c.code, "name": c.name, "store": c.store.name} for c in mine],
                "shift": None if shift is None else {
                    "id": str(shift.pk), "counter_code": shift.counter.code, "counter_name": shift.counter.name,
                    "store_name": shift.store.name, "opened_at": shift.opened_at, "opening_cash": _d(shift.opening_cash),
                    "totals": shift_totals(shift),
                },
            }

        if ctx.has("inventory.view"):
            low = []
            for store in stores.filter(is_active=True):
                for row in reorder_suggestions(store):
                    low.append({"product": row["product"].name, "store": store.name, "on_hand": str(row["on_hand"].normalize()),
                                "min_stock": str(row["min_stock"].normalize()), "unit": row["product"].base_unit.code})
            low.sort(key=lambda r: Decimal(r["on_hand"]))
            out["stock"] = {"low_count": len(low), "low": low[:6]}

        if ctx.has("customer.view"):
            balances = (
                CustomerLedgerEntry.objects.filter(organization=org).values("customer", "customer__name", "customer__phone")
                .annotate(due=Sum("amount")).filter(due__gt=0).order_by("-due")
            )
            out["customers"] = {
                "total": Customer.objects.filter(organization=org, is_active=True).count(),
                "new_this_week": Customer.objects.filter(organization=org, created_at__date__gte=today - timedelta(days=6)).count(),
                "due_total": _d(sum((b["due"] for b in balances), ZERO)),
                "debtors": balances.count(),
                "top_debtors": [{"id": str(b["customer"]), "name": b["customer__name"], "phone": b["customer__phone"],
                                 "due": _d(b["due"])} for b in balances[:5]],
            }

        if ctx.has("hr.view"):
            emps = list(Employee.objects.filter(organization=org, store__in=stores, is_active=True).select_related("organization"))
            counts = {}
            for days in hr.attendance(emps, today, today).values():
                counts[days[0].status] = counts.get(days[0].status, 0) + 1
            out["staff"] = {"employees": len(emps), "present": counts.get("present", 0) + counts.get("missed_punch", 0),
                            "half_day": counts.get("half_day", 0), "absent": counts.get("absent", 0),
                            "off": counts.get("weekly_off", 0) + counts.get("paid_leave", 0) + counts.get("holiday", 0)}
        return Response(out)
