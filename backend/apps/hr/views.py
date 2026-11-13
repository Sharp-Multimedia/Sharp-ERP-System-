from datetime import date

from django.db.models import Count, Q, Sum
from django.utils import timezone
from drf_spectacular.utils import OpenApiParameter, extend_schema, extend_schema_view
from rest_framework import mixins, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response

from apps.tenancy.views import ORG_PARAM, TenantAPIMixin

from . import services
from .models import AttendancePunch, BiometricDevice, Employee, PayrollRun, Payslip, SalaryAdvance
from .serializers import (
    AdvanceSerializer,
    BiometricDeviceSerializer,
    EmployeeSerializer,
    GenerateInputSerializer,
    ManualPunchInputSerializer,
    OverrideInputSerializer,
    PayrollRunSerializer,
    PayslipSerializer,
    PunchSerializer,
)

TENANT_SCHEMA = {
    name: extend_schema(parameters=[ORG_PARAM])
    for name in ("list", "retrieve", "create", "partial_update", "destroy")
}


def _parse_date(value, name):
    try:
        return date.fromisoformat(value)
    except (TypeError, ValueError):
        raise ValidationError({name: ["Use YYYY-MM-DD."]}) from None


def _day_json(rec):
    return {
        "date": rec.date.isoformat(),
        "status": rec.status,
        "first_in": rec.first_in.isoformat() if rec.first_in else None,
        "last_out": rec.last_out.isoformat() if rec.last_out else None,
        "punches": len(rec.punches),
        "worked_minutes": rec.worked_minutes,
        "late_minutes": rec.late_minutes,
        "overridden": rec.overridden,
        "note": rec.note,
    }


@extend_schema_view(**TENANT_SCHEMA)
class EmployeeViewSet(
    TenantAPIMixin,
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    mixins.CreateModelMixin,
    mixins.UpdateModelMixin,
    viewsets.GenericViewSet,
):
    queryset = Employee.objects.none()
    serializer_class = EmployeeSerializer
    required_permissions = {"read": "hr.view", "write": "hr.manage"}
    http_method_names = ["get", "post", "patch", "head", "options"]
    ordering_fields = ["name", "code", "joined_on"]

    def get_tenant_queryset(self):
        qs = Employee.objects.filter(
            organization=self.tenant.organization, store__in=self.tenant.accessible_stores()
        ).select_related("store", "user")
        p = self.request.query_params
        if p.get("store"):
            qs = qs.filter(store_id=p["store"])
        if p.get("is_active") in ("true", "false"):
            qs = qs.filter(is_active=p["is_active"] == "true")
        if p.get("search"):
            s = p["search"]
            qs = qs.filter(Q(name__icontains=s) | Q(code__icontains=s) | Q(phone__icontains=s)
                           | Q(biometric_id__iexact=s))
        return qs

    def perform_create(self, serializer):
        serializer.instance = services.create_employee(self.tenant, serializer.validated_data, request=self.request)

    def perform_update(self, serializer):
        serializer.instance = services.update_employee(
            self.tenant, serializer.instance, serializer.validated_data, request=self.request
        )


@extend_schema_view(**TENANT_SCHEMA)
class BiometricDeviceViewSet(
    TenantAPIMixin,
    mixins.ListModelMixin,
    mixins.CreateModelMixin,
    mixins.UpdateModelMixin,
    viewsets.GenericViewSet,
):
    queryset = BiometricDevice.objects.none()
    serializer_class = BiometricDeviceSerializer
    required_permissions = {"read": "hr.view", "write": "hr.manage"}
    http_method_names = ["get", "post", "patch", "head", "options"]

    def get_tenant_queryset(self):
        return BiometricDevice.objects.filter(
            organization=self.tenant.organization, store__in=self.tenant.accessible_stores()
        ).select_related("store")

    def perform_create(self, serializer):
        serializer.instance = services.register_device(self.tenant, serializer.validated_data, request=self.request)

    def perform_update(self, serializer):
        data = serializer.validated_data
        data.pop("serial_number", None)  # the machine's identity cannot change
        data.pop("store", None)
        self.tenant.require(serializer.instance.store, "hr.manage")
        serializer.save()


class AttendanceViewSet(TenantAPIMixin, viewsets.GenericViewSet):
    """Computed attendance (from punches + overrides) and the actions that change it."""

    queryset = Employee.objects.none()
    required_permissions = {
        "daily": "hr.view",
        "employee": "hr.view",
        "punches": "hr.view",
        "override": "hr.manage",
        "add_punch": "hr.manage",
        "delete_punch": "hr.manage",
    }

    def _employees(self):
        return Employee.objects.filter(
            organization=self.tenant.organization, store__in=self.tenant.accessible_stores()
        ).select_related("organization", "store")

    @extend_schema(parameters=[ORG_PARAM, OpenApiParameter("date", str), OpenApiParameter("store", str)],
                   responses={200: dict})
    @action(detail=False, methods=["get"])
    def daily(self, request):
        """One row per active employee for a day: in/out, worked time, late, status."""
        day = _parse_date(request.query_params.get("date") or timezone.localdate().isoformat(), "date")
        emps = self._employees().filter(is_active=True)
        if request.query_params.get("store"):
            emps = emps.filter(store_id=request.query_params["store"])
        emps = list(emps)
        att = services.attendance(emps, day, day)
        rows = [
            {"employee": str(e.pk), "code": e.code, "name": e.name, "designation": e.designation,
             "store_name": e.store.name, "biometric_id": e.biometric_id, **_day_json(att[e.pk][0])}
            for e in emps
        ]
        counts = {}
        for r in rows:
            counts[r["status"]] = counts.get(r["status"], 0) + 1
        unmatched = AttendancePunch.objects.filter(
            organization=self.tenant.organization, employee__isnull=True,
            punched_at__date=day,
        ).values_list("biometric_id", flat=True).distinct()
        return Response({"date": day.isoformat(), "rows": rows, "counts": counts, "unmatched_ids": sorted(set(unmatched))})

    @extend_schema(parameters=[ORG_PARAM, OpenApiParameter("employee", str), OpenApiParameter("month", str)],
                   responses={200: dict})
    @action(detail=False, methods=["get"])
    def employee(self, request):
        """Month calendar for one employee, with totals and estimated pay."""
        emp = self._employees().filter(pk=request.query_params.get("employee")).first()
        if emp is None:
            raise ValidationError({"employee": ["Employee not found."]})
        start, end = services.month_bounds(_parse_date(request.query_params.get("month") or
                                                       timezone.localdate().isoformat(), "month"))
        days = services.attendance([emp], start, end)[emp.pk]
        totals = services.summarize(emp, days)
        rate, gross = services.gross_pay(emp, totals["payable_days"], (end - start).days + 1)
        return Response({
            "employee": EmployeeSerializer(emp, context=self.get_serializer_context()).data,
            "month": start.isoformat(),
            "days": [_day_json(d) for d in days],
            "totals": {k: str(v) for k, v in totals.items()},
            "rate": str(rate),
            "estimated_gross": str(gross),
        })

    @extend_schema(parameters=[ORG_PARAM, OpenApiParameter("employee", str), OpenApiParameter("date", str)],
                   responses={200: PunchSerializer(many=True)})
    @action(detail=False, methods=["get"])
    def punches(self, request):
        emp = self._employees().filter(pk=request.query_params.get("employee")).first()
        if emp is None:
            raise ValidationError({"employee": ["Employee not found."]})
        day = _parse_date(request.query_params.get("date"), "date")
        qs = emp.punches.filter(punched_at__date=day).select_related("device", "employee")
        return Response(PunchSerializer(qs, many=True).data)

    @extend_schema(parameters=[ORG_PARAM], request=OverrideInputSerializer, responses={200: dict})
    @action(detail=False, methods=["post"])
    def override(self, request):
        """Set a day's status (present, half_day, absent, paid_leave, unpaid_leave, holiday, weekly_off) or "" to clear."""
        s = OverrideInputSerializer(data=request.data, context=self.get_serializer_context())
        s.is_valid(raise_exception=True)
        d = s.validated_data
        services.set_override(self.tenant, d["employee"], d["date"], d["status"], d["note"], request=request)
        rec = services.attendance([d["employee"]], d["date"], d["date"])[d["employee"].pk][0]
        return Response(_day_json(rec))

    @extend_schema(parameters=[ORG_PARAM], request=ManualPunchInputSerializer, responses={201: PunchSerializer})
    @action(detail=False, methods=["post"], url_path="punches/add")
    def add_punch(self, request):
        s = ManualPunchInputSerializer(data=request.data, context=self.get_serializer_context())
        s.is_valid(raise_exception=True)
        d = s.validated_data
        punch = services.add_manual_punch(self.tenant, d["employee"], d["punched_at"], d["note"], request=request)
        return Response(PunchSerializer(punch).data, status=status.HTTP_201_CREATED)

    @extend_schema(parameters=[ORG_PARAM], request=None, responses={204: None})
    @action(detail=False, methods=["post"], url_path=r"punches/(?P<punch_id>[0-9a-f-]+)/delete")
    def delete_punch(self, request, punch_id=None):
        punch = AttendancePunch.objects.filter(
            organization=self.tenant.organization, pk=punch_id, employee__store__in=self.tenant.accessible_stores()
        ).select_related("employee__store").first()
        if punch is None:
            raise ValidationError({"punch": ["Punch not found."]})
        services.delete_manual_punch(self.tenant, punch, request=request)
        return Response(status=status.HTTP_204_NO_CONTENT)


@extend_schema_view(**TENANT_SCHEMA)
class AdvanceViewSet(TenantAPIMixin, mixins.ListModelMixin, mixins.CreateModelMixin, viewsets.GenericViewSet):
    queryset = SalaryAdvance.objects.none()
    serializer_class = AdvanceSerializer
    required_permissions = {"read": "payroll.manage", "write": "payroll.manage"}

    def get_tenant_queryset(self):
        qs = SalaryAdvance.objects.filter(
            organization=self.tenant.organization, employee__store__in=self.tenant.accessible_stores()
        ).select_related("employee").order_by("-date", "-created_at")
        if self.request.query_params.get("employee"):
            qs = qs.filter(employee_id=self.request.query_params["employee"])
        return qs

    def perform_create(self, serializer):
        d = serializer.validated_data
        serializer.instance = services.add_advance(self.tenant, d["employee"], d["date"], d["amount"],
                                                   d.get("note", ""), request=self.request)


@extend_schema_view(**TENANT_SCHEMA)
class PayrollRunViewSet(TenantAPIMixin, mixins.ListModelMixin, mixins.RetrieveModelMixin, viewsets.GenericViewSet):
    queryset = PayrollRun.objects.none()
    serializer_class = PayrollRunSerializer
    required_permissions = {"read": "payroll.manage", "generate": "payroll.manage", "finalize": "payroll.manage",
                            "destroy": "payroll.manage"}

    def get_tenant_queryset(self):
        stores = self.tenant.accessible_stores()
        return (
            PayrollRun.objects.filter(organization=self.tenant.organization)
            .filter(Q(store__isnull=True) | Q(store__in=stores))
            .select_related("store")
            .annotate(staff=Count("payslips"), total_net=Sum("payslips__net"))
            .order_by("-month", "-created_at")
        )

    def retrieve(self, request, *args, **kwargs):
        run = self.get_object()
        slips = run.payslips.filter(employee__store__in=self.tenant.accessible_stores()).select_related(
            "employee__store"
        )
        return Response({**PayrollRunSerializer(run).data, "payslips": PayslipSerializer(slips, many=True).data})

    @extend_schema(parameters=[ORG_PARAM], request=GenerateInputSerializer, responses={200: dict})
    @action(detail=False, methods=["post"])
    def generate(self, request):
        """Calculate (or recalculate) the draft payroll for a month."""
        s = GenerateInputSerializer(data=request.data, context=self.get_serializer_context())
        s.is_valid(raise_exception=True)
        run = services.generate_payroll(self.tenant, s.validated_data["month"], s.validated_data.get("store"),
                                        request=request)
        self.kwargs = {"pk": str(run.pk)}
        return self.retrieve(request)

    @extend_schema(parameters=[ORG_PARAM], request=None, responses={200: dict})
    @action(detail=True, methods=["post"])
    def finalize(self, request, pk=None):
        run = services.finalize_payroll(self.tenant, self.get_object(), request=request)
        self.kwargs = {"pk": str(run.pk)}
        return self.retrieve(request)

    def destroy(self, request, *args, **kwargs):
        run = self.get_object()
        if run.status != PayrollRun.Status.DRAFT:
            raise ValidationError({"status": ["A finalized payroll cannot be deleted."]})
        run.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


@extend_schema_view(partial_update=extend_schema(parameters=[ORG_PARAM]))
class PayslipViewSet(TenantAPIMixin, mixins.UpdateModelMixin, viewsets.GenericViewSet):
    queryset = Payslip.objects.none()
    serializer_class = PayslipSerializer
    required_permissions = {"write": "payroll.manage"}
    http_method_names = ["patch", "options"]

    def get_tenant_queryset(self):
        return Payslip.objects.filter(
            organization=self.tenant.organization, employee__store__in=self.tenant.accessible_stores()
        ).select_related("run", "employee__store", "employee__organization")

    def perform_update(self, serializer):
        serializer.instance = services.update_payslip(
            self.tenant, serializer.instance, serializer.validated_data, request=self.request
        )
