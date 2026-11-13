"""SaaS super-admin console API: every business (organization) on the platform.

Only platform administrators (`is_superuser`) reach these endpoints. They read across tenants
by design, so nothing here goes through TenantAPIMixin; every write is audited.
"""

from datetime import datetime, time, timedelta
from decimal import Decimal

from django.db.models import Count, Q, Sum
from django.db.models.functions import TruncDate
from django.utils import timezone
from drf_spectacular.utils import extend_schema
from rest_framework import mixins, serializers, viewsets
from rest_framework.decorators import action
from rest_framework.permissions import BasePermission, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.audit.services import record
from apps.sales.models import Invoice

from .models import BillingCounter, Membership, Organization, Store, Subscription, SubscriptionPlan
from .permissions_registry import OWNER
from .services import trial_days_left


class IsPlatformAdmin(BasePermission):
    message = "Platform administrator access required."

    def has_permission(self, request, view):
        return bool(request.user and request.user.is_authenticated and request.user.is_platform_admin)


def _sales_by(field: str, ids, **filters):
    """{id: (bills, total)} of completed sales grouped by `field`."""
    rows = (
        Invoice.objects.filter(**{f"{field}__in": ids}, status=Invoice.Status.COMPLETED, **filters)
        .values(field)
        .annotate(bills=Count("id"), total=Sum("grand_total"))
    )
    return {row[field]: (row["bills"], row["total"] or Decimal("0")) for row in rows}


def _owners(org_ids):
    owners = {}
    for m in Membership.objects.filter(organization_id__in=org_ids, role__is_system=True, role__code=OWNER).select_related("user"):
        owners.setdefault(m.organization_id, m.user)
    return owners


def _org_row(org, owners, today, lifetime):
    owner = owners.get(org.pk)
    sub = getattr(org, "subscription", None)
    t_bills, t_total = today.get(org.pk, (0, Decimal("0")))
    _, all_total = lifetime.get(org.pk, (0, Decimal("0")))
    return {
        "id": str(org.pk),
        "name": org.name,
        "slug": org.slug,
        "gstin": org.gstin,
        "phone": org.phone,
        "email": org.email,
        "is_active": org.is_active,
        "created_at": org.created_at,
        "owner_name": owner.full_name if owner else "",
        "owner_email": owner.email if owner else "",
        "plan": sub.plan.name if sub else "",
        "subscription_status": sub.status if sub else "",
        "trial_ends_at": sub.trial_ends_at if sub else None,
        "trial_days_left": trial_days_left(sub),
        "stores": org.store_count,
        "counters": org.counter_count,
        "members": org.member_count,
        "today_bills": t_bills,
        "today_sales": str(t_total),
        "total_sales": str(all_total),
    }


class SubscriptionChangeSerializer(serializers.Serializer):
    plan = serializers.SlugField(required=False)
    status = serializers.ChoiceField(choices=Subscription.Status.choices, required=False)
    extend_trial_days = serializers.IntegerField(required=False, min_value=1, max_value=90)
    current_period_end = serializers.DateField(required=False, allow_null=True)


class PlatformOrganizationViewSet(mixins.ListModelMixin, mixins.RetrieveModelMixin, viewsets.GenericViewSet):
    permission_classes = [IsAuthenticated, IsPlatformAdmin]
    queryset = Organization.objects.none()

    def get_queryset(self):
        qs = Organization.objects.select_related("subscription__plan").annotate(
            store_count=Count("stores", distinct=True),
            counter_count=Count("stores__counters", distinct=True),
            member_count=Count("memberships", filter=Q(memberships__is_active=True), distinct=True),
        )
        search = self.request.query_params.get("search")
        if search:
            qs = qs.filter(Q(name__icontains=search) | Q(gstin__icontains=search) | Q(phone__icontains=search))
        active = self.request.query_params.get("is_active")
        if active in ("true", "false"):
            qs = qs.filter(is_active=active == "true")
        return qs.order_by("name")

    def _rows(self, orgs):
        ids = [o.pk for o in orgs]
        today = _sales_by("organization", ids, billed_at__date=timezone.localdate())
        lifetime = _sales_by("organization", ids)
        owners = _owners(ids)
        return [_org_row(o, owners, today, lifetime) for o in orgs]

    @extend_schema(responses={200: dict})
    def list(self, request, *args, **kwargs):
        page = self.paginate_queryset(self.get_queryset())
        return self.get_paginated_response(self._rows(page))

    @extend_schema(responses={200: dict})
    def retrieve(self, request, *args, **kwargs):
        org = self.get_object()
        data = self._rows([org])[0]
        stores = list(Store.objects.filter(organization=org).order_by("name"))
        counters = list(BillingCounter.objects.filter(store__in=stores).order_by("code"))
        today = timezone.localdate()
        store_today = _sales_by("store", [s.pk for s in stores], billed_at__date=today)
        counter_today = _sales_by("counter", [c.pk for c in counters], billed_at__date=today)
        data.update(_org_extras(org, stores, counters))
        data["store_list"] = [
            {
                "id": str(s.pk),
                "name": s.name,
                "code": s.code,
                "is_active": s.is_active,
                "today_bills": store_today.get(s.pk, (0, 0))[0],
                "today_sales": str(store_today.get(s.pk, (0, Decimal("0")))[1]),
                "counters": [
                    {
                        "id": str(c.pk),
                        "code": c.code,
                        "name": c.name,
                        "is_active": c.is_active,
                        "today_bills": counter_today.get(c.pk, (0, 0))[0],
                        "today_sales": str(counter_today.get(c.pk, (0, Decimal("0")))[1]),
                    }
                    for c in counters
                    if c.store_id == s.pk
                ],
            }
            for s in stores
        ]
        return Response(data)

    def _set_active(self, request, value: bool):
        org = self.get_object()
        if org.is_active != value:
            org.is_active = value
            org.save(update_fields=["is_active", "updated_at"])
            record(
                "platform.organization." + ("activated" if value else "suspended"),
                request=request,
                organization=org,
                entity=org,
                summary=f"{'Activated' if value else 'Suspended'} business {org.name}",
                changes={"is_active": [not value, value]},
            )
        return self.retrieve(request, pk=org.pk)

    @extend_schema(request=None, responses={200: dict})
    @action(detail=True, methods=["post"])
    def activate(self, request, pk=None):
        """Re-enables a suspended business; its members can sign in to it again."""
        return self._set_active(request, True)

    @extend_schema(request=None, responses={200: dict})
    @action(detail=True, methods=["post"])
    def suspend(self, request, pk=None):
        """Blocks every member of the business from its data (data is kept)."""
        return self._set_active(request, False)

    @extend_schema(request=SubscriptionChangeSerializer, responses={200: dict})
    @action(detail=True, methods=["post"])
    def subscription(self, request, pk=None):
        """Change plan, extend the trial, or mark the business as paying / due / cancelled."""
        org = self.get_object()
        s = SubscriptionChangeSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        data = s.validated_data
        sub = getattr(org, "subscription", None)
        if sub is None:
            raise serializers.ValidationError({"detail": "This business has no subscription."})
        before = {"plan": sub.plan.code, "status": sub.status, "trial_ends_at": str(sub.trial_ends_at), "current_period_end": str(sub.current_period_end)}
        if "plan" in data:
            plan = SubscriptionPlan.objects.filter(code=data["plan"], is_active=True).first()
            if plan is None:
                raise serializers.ValidationError({"plan": "Unknown plan."})
            sub.plan = plan
        if "extend_trial_days" in data:
            base = max(sub.trial_ends_at or timezone.now(), timezone.now())
            sub.trial_ends_at = base + timedelta(days=data["extend_trial_days"])
            sub.status = Subscription.Status.TRIALING
        if "status" in data:
            sub.status = data["status"]
        if "current_period_end" in data:
            d = data["current_period_end"]
            sub.current_period_end = timezone.make_aware(datetime.combine(d, time(23, 59))) if d else None
        sub.save()
        after = {"plan": sub.plan.code, "status": sub.status, "trial_ends_at": str(sub.trial_ends_at), "current_period_end": str(sub.current_period_end)}
        record(
            "platform.subscription.changed",
            request=request,
            organization=org,
            entity=sub,
            summary=f"Subscription of {org.name}: {sub.plan.name}, {sub.status}",
            changes={k: [before[k], after[k]] for k in after if before[k] != after[k]},
        )
        return self.retrieve(request, pk=org.pk)


def _org_extras(org, stores, counters):
    """Detail-only facts: activity and how far the business got with setting up."""
    from apps.catalog.models import Product

    bills = Invoice.objects.filter(organization=org, status=Invoice.Status.COMPLETED)
    last_bill = bills.order_by("-billed_at").values_list("billed_at", flat=True).first()
    owner = _owners([org.pk]).get(org.pk)
    products = Product.objects.filter(organization=org).count()
    members = Membership.objects.filter(organization=org, is_active=True).count()
    bills_total = bills.count()
    sub = getattr(org, "subscription", None)
    return {
        "products": products,
        "bills_total": bills_total,
        "last_bill_at": last_bill,
        "owner_last_login": owner.last_login if owner else None,
        "plan_code": sub.plan.code if sub else "",
        "current_period_end": sub.current_period_end if sub else None,
        "plans_available": list(SubscriptionPlan.objects.filter(is_active=True).values("code", "name", "monthly_price")),
        "setup": {
            "store": len(stores) > 0,
            "products": products > 0,
            "counter_login": any(c.assigned_user_id for c in counters),
            "staff": members > 1,
            "first_bill": bills_total > 0,
        },
    }


class PlatformSummaryView(APIView):
    """Everything the super-admin dashboard shows: business health, trials, signups, revenue and sales."""

    permission_classes = [IsAuthenticated, IsPlatformAdmin]

    @extend_schema(responses={200: dict})
    def get(self, request):
        now = timezone.now()
        today = timezone.localdate()
        completed = Invoice.objects.filter(status=Invoice.Status.COMPLETED)
        today_agg = completed.filter(billed_at__date=today).aggregate(bills=Count("id"), total=Sum("grand_total"))
        month_agg = completed.filter(billed_at__date__gte=today.replace(day=1)).aggregate(bills=Count("id"), total=Sum("grand_total"))

        # Subscriptions by status, and paying revenue (sum of plan prices of active subscriptions).
        subs = Subscription.objects.select_related("plan", "organization")
        by_status = dict(subs.values_list("status").annotate(n=Count("id")))
        mrr = subs.filter(status=Subscription.Status.ACTIVE).aggregate(v=Sum("plan__monthly_price"))["v"] or Decimal("0")
        plans = [
            {"plan": row["plan__name"], "count": row["n"]}
            for row in subs.values("plan__name").annotate(n=Count("id")).order_by("-n", "plan__name")
        ]

        # Trials ending within 7 days (or already ended but not converted): the sales follow-up list.
        ending = list(
            subs.filter(status=Subscription.Status.TRIALING, trial_ends_at__lte=now + timedelta(days=7))
            .order_by("trial_ends_at")[:10]
        )
        owners = _owners([sub.organization_id for sub in ending])
        trials_ending = []
        for sub in ending:
            owner = owners.get(sub.organization_id)
            trials_ending.append(
                {
                    "id": str(sub.organization_id),
                    "name": sub.organization.name,
                    "owner_name": owner.full_name if owner else "",
                    "phone": sub.organization.phone or (owner.phone if owner else ""),
                    "email": owner.email if owner else sub.organization.email,
                    "trial_ends_at": sub.trial_ends_at,
                    "days_left": trial_days_left(sub, now),
                }
            )

        # Daily signups (30 days) and platform sales (14 days), zero-filled so charts have every day.
        start30 = today - timedelta(days=29)
        signup_rows = dict(
            Organization.objects.filter(created_at__date__gte=start30)
            .annotate(d=TruncDate("created_at"))
            .values_list("d")
            .annotate(n=Count("id"))
        )
        signups = [{"date": (start30 + timedelta(days=i)).isoformat(), "count": signup_rows.get(start30 + timedelta(days=i), 0)} for i in range(30)]
        start14 = today - timedelta(days=13)
        sales_rows = {
            r["d"]: r
            for r in completed.filter(billed_at__date__gte=start14)
            .annotate(d=TruncDate("billed_at"))
            .values("d")
            .annotate(bills=Count("id"), total=Sum("grand_total"))
        }
        sales_trend = []
        for i in range(14):
            d = start14 + timedelta(days=i)
            r = sales_rows.get(d)
            sales_trend.append({"date": d.isoformat(), "bills": r["bills"] if r else 0, "total": str((r["total"] if r else None) or Decimal("0"))})

        # Top businesses by sales over the last 30 days.
        top = (
            completed.filter(billed_at__date__gte=start30)
            .values("organization", "organization__name")
            .annotate(bills=Count("id"), total=Sum("grand_total"))
            .order_by("-total")[:5]
        )
        recent = Organization.objects.select_related("subscription__plan").order_by("-created_at")[:5]

        month_start = today.replace(day=1)
        prev_month_start = (month_start - timedelta(days=1)).replace(day=1)
        return Response(
            {
                "businesses": Organization.objects.count(),
                "active_businesses": Organization.objects.filter(is_active=True).count(),
                "suspended_businesses": Organization.objects.filter(is_active=False).count(),
                "stores": Store.objects.count(),
                "counters": BillingCounter.objects.count(),
                "users": Membership.objects.filter(is_active=True).values("user").distinct().count(),
                "today_bills": today_agg["bills"],
                "today_sales": str(today_agg["total"] or Decimal("0")),
                "month_bills": month_agg["bills"],
                "month_sales": str(month_agg["total"] or Decimal("0")),
                "trialing": by_status.get(Subscription.Status.TRIALING, 0),
                "paying": by_status.get(Subscription.Status.ACTIVE, 0),
                "past_due": by_status.get(Subscription.Status.PAST_DUE, 0),
                "cancelled": by_status.get(Subscription.Status.CANCELLED, 0),
                "mrr": str(mrr),
                "signups_this_month": Organization.objects.filter(created_at__date__gte=month_start).count(),
                "signups_last_month": Organization.objects.filter(
                    created_at__date__gte=prev_month_start, created_at__date__lt=month_start
                ).count(),
                "plans": plans,
                "trials_ending": trials_ending,
                "signups": signups,
                "sales_trend": sales_trend,
                "top_businesses": [
                    {"id": str(r["organization"]), "name": r["organization__name"], "bills": r["bills"], "total": str(r["total"] or Decimal("0"))}
                    for r in top
                ],
                "recent_signups": [
                    {
                        "id": str(o.pk),
                        "name": o.name,
                        "created_at": o.created_at,
                        "plan": o.subscription.plan.name if hasattr(o, "subscription") else "",
                        "status": o.subscription.status if hasattr(o, "subscription") else "",
                    }
                    for o in recent
                ],
            }
        )
