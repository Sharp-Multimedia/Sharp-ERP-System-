"""Public website endpoints (visit beacon, lead form) and the super-admin views over them."""

from datetime import timedelta

from django.db.models import Count, Q
from django.db.models.functions import TruncDate
from django.utils import timezone
from drf_spectacular.utils import extend_schema
from rest_framework import mixins, status, viewsets
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from apps.audit.services import record
from apps.tenancy.models import Organization
from apps.tenancy.platform_views import IsPlatformAdmin

from . import services
from .models import Lead, SiteVisit
from .serializers import LeadCreateSerializer, LeadSerializer, VisitSerializer


def _own_host(request):
    return request.get_host().split(":")[0]


class VisitView(APIView):
    """Anonymous page-view beacon from the public website. No auth, no cookies, no personal data."""

    permission_classes = [AllowAny]
    authentication_classes = []
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "visit"

    @extend_schema(request=VisitSerializer, responses={204: None})
    def post(self, request):
        s = VisitSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        services.record_visit(**s.validated_data, user_agent=request.META.get("HTTP_USER_AGENT", ""), own_host=_own_host(request))
        return Response(status=status.HTTP_204_NO_CONTENT)


class LeadCreateView(APIView):
    """'Request a demo / callback' form on the website."""

    permission_classes = [AllowAny]
    authentication_classes = []
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "lead"

    @extend_schema(request=LeadCreateSerializer, responses={201: dict})
    def post(self, request):
        s = LeadCreateSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        data = s.validated_data
        if data.get("website"):  # honeypot filled: a bot. Pretend success, store nothing.
            return Response({"ok": True}, status=status.HTTP_201_CREATED)
        services.create_lead(data, referrer=data.get("referrer", ""), utm_source=data.get("utm_source", ""), own_host=_own_host(request))
        return Response({"ok": True}, status=status.HTTP_201_CREATED)


class PlatformLeadViewSet(mixins.ListModelMixin, mixins.RetrieveModelMixin, mixins.UpdateModelMixin, viewsets.GenericViewSet):
    permission_classes = [IsAuthenticated, IsPlatformAdmin]
    serializer_class = LeadSerializer
    queryset = Lead.objects.none()
    http_method_names = ["get", "patch", "head", "options"]

    def get_queryset(self):
        qs = Lead.objects.all()
        st = self.request.query_params.get("status")
        if st in Lead.Status.values:
            qs = qs.filter(status=st)
        search = self.request.query_params.get("search")
        if search:
            qs = qs.filter(
                Q(name__icontains=search) | Q(phone__icontains=search) | Q(business_name__icontains=search) | Q(city__icontains=search)
            )
        return qs.order_by("-created_at")

    def perform_update(self, serializer):
        lead = serializer.instance
        before = lead.status
        services.update_lead(lead, status=serializer.validated_data.get("status"), notes=serializer.validated_data.get("notes"))
        if lead.status != before:
            record(
                "platform.lead.status",
                request=self.request,
                entity=lead,
                summary=f"Lead {lead.name}: {before} → {lead.status}",
                changes={"status": [before, lead.status]},
            )


class PlatformTrafficView(APIView):
    """Website traffic, leads and signups for the super-admin dashboard."""

    permission_classes = [IsAuthenticated, IsPlatformAdmin]

    @extend_schema(responses={200: dict})
    def get(self, request):
        today = timezone.localdate()
        start30 = today - timedelta(days=29)
        start7 = today - timedelta(days=6)
        visits30 = SiteVisit.objects.filter(created_at__date__gte=start30)

        per_day = {
            r["d"]: r
            for r in visits30.annotate(d=TruncDate("created_at")).values("d").annotate(views=Count("id"), visitors=Count("visitor_id", distinct=True))
        }
        leads_per_day = dict(
            Lead.objects.filter(created_at__date__gte=start30).annotate(d=TruncDate("created_at")).values_list("d").annotate(n=Count("id"))
        )
        daily = []
        for i in range(30):
            d = start30 + timedelta(days=i)
            r = per_day.get(d)
            daily.append({"date": d.isoformat(), "views": r["views"] if r else 0, "visitors": r["visitors"] if r else 0, "leads": leads_per_day.get(d, 0)})

        def top(field, limit=8):
            return [
                {"name": row[field] or "—", "visitors": row["visitors"], "views": row["views"]}
                for row in visits30.values(field).annotate(visitors=Count("visitor_id", distinct=True), views=Count("id")).order_by("-visitors")[:limit]
            ]

        leads30 = Lead.objects.filter(created_at__date__gte=start30)
        visitors30 = visits30.values("visitor_id").distinct().count()
        return Response(
            {
                "views_today": SiteVisit.objects.filter(created_at__date=today).count(),
                "visitors_today": SiteVisit.objects.filter(created_at__date=today).values("visitor_id").distinct().count(),
                "visitors_7d": SiteVisit.objects.filter(created_at__date__gte=start7).values("visitor_id").distinct().count(),
                "visitors_30d": visitors30,
                "views_30d": visits30.count(),
                "leads_30d": leads30.count(),
                "signups_30d": Organization.objects.filter(created_at__date__gte=start30).count(),
                "leads_new": Lead.objects.filter(status=Lead.Status.NEW).count(),
                "leads_by_status": dict(Lead.objects.values_list("status").annotate(n=Count("id"))),
                "lead_sources": [
                    {"name": r["source"] or "—", "count": r["n"]}
                    for r in leads30.values("source").annotate(n=Count("id")).order_by("-n")[:8]
                ],
                "daily": daily,
                "sources": top("source"),
                "devices": top("device", 3),
                "pages": top("path", 6),
                "campaigns": [c for c in top("utm_campaign", 6) if c["name"] != "—"],
            }
        )
