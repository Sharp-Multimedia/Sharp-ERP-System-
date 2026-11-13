import uuid
from decimal import Decimal

from django.db.models import Count, Q, Sum
from drf_spectacular.utils import OpenApiParameter, extend_schema, extend_schema_view
from rest_framework import mixins, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import NotFound, ValidationError
from rest_framework.response import Response

from apps.tenancy.views import ORG_PARAM, TenantAPIMixin

from . import services
from .models import CashierShift, Invoice, Payment
from .serializers import (
    CashierShiftSerializer,
    CheckoutInputSerializer,
    CloseShiftInputSerializer,
    InvoiceDetailsInputSerializer,
    InvoiceSerializer,
    OpenShiftInputSerializer,
    ReviseInputSerializer,
)


@extend_schema_view(
    list=extend_schema(parameters=[ORG_PARAM]),
    retrieve=extend_schema(parameters=[ORG_PARAM]),
)
class ShiftViewSet(
    TenantAPIMixin,
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    viewsets.GenericViewSet,
):
    queryset = CashierShift.objects.none()
    serializer_class = CashierShiftSerializer
    required_permissions = {
        "read": "shift.manage",
        "current": "pos.sell",
        "my_counters": "pos.sell",
        "open": "shift.manage",
        "close": "shift.manage",
    }

    def get_tenant_queryset(self):
        qs = CashierShift.objects.filter(
            organization=self.tenant.organization
        ).select_related("store", "counter", "cashier")
        store_id = self.request.query_params.get("store")
        if store_id:
            qs = qs.filter(store_id=store_id)
        counter_id = self.request.query_params.get("counter")
        if counter_id:
            qs = qs.filter(counter_id=counter_id)
        return qs

    @extend_schema(
        parameters=[
            ORG_PARAM,
            OpenApiParameter("store", str, required=False),
            OpenApiParameter("counter", str, required=False),
        ],
        responses={200: CashierShiftSerializer},
    )
    @action(detail=False, methods=["get"])
    def current(self, request):
        """Returns the currently active open shift for the current user and/or counter."""
        qs = CashierShift.objects.filter(
            organization=self.tenant.organization,
            status=CashierShift.Status.OPEN,
        ).select_related("store", "counter", "cashier")

        counter_id = request.query_params.get("counter")
        store_id = request.query_params.get("store")

        if counter_id:
            shift = qs.filter(counter_id=counter_id).first()
        elif store_id:
            shift = qs.filter(store_id=store_id, cashier=request.user).first()
        else:
            shift = qs.filter(cashier=request.user).first()

        if shift is None:
            return Response({"shift": None})
        return Response({"shift": CashierShiftSerializer(shift).data})

    @extend_schema(parameters=[ORG_PARAM], responses={200: dict})
    @action(detail=False, methods=["get"], url_path="my-counters")
    def my_counters(self, request):
        """The counters this login bills on, grouped by store. POS needs only this (not the store list,
        which needs store.view), so a cashier role can hide Stores without breaking billing."""
        from apps.tenancy.models import BillingCounter

        rows = (BillingCounter.objects.filter(organization=self.tenant.organization, assigned_user=request.user,
                                              store__in=self.tenant.accessible_stores(), store__is_active=True)
                .select_related("store").order_by("store__name", "code"))
        stores = {}
        for c in rows:
            st = stores.setdefault(c.store_id, {"id": str(c.store_id), "name": c.store.name, "code": c.store.code, "counters": []})
            st["counters"].append({"id": str(c.pk), "code": c.code, "name": c.name, "is_active": c.is_active,
                                   "assigned_user": str(c.assigned_user_id), "store": str(c.store_id)})
        return Response(list(stores.values()))

    @extend_schema(parameters=[ORG_PARAM], request=OpenShiftInputSerializer, responses={201: CashierShiftSerializer})
    @action(detail=False, methods=["post"])
    def open(self, request):
        """Opens a cashier shift for a store counter."""
        serializer = OpenShiftInputSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        store = serializer.validated_data["store"]
        counter = serializer.validated_data["counter"]
        opening_cash = serializer.validated_data["opening_cash"]
        dev_id = serializer.validated_data.get("device_identifier")

        device = None
        if dev_id:
            from apps.tenancy.models import Device

            device = Device.objects.filter(
                organization=self.tenant.organization, identifier=dev_id, status=Device.Status.ACTIVE
            ).first()

        shift = services.open_shift(
            self.tenant,
            store=store,
            counter=counter,
            opening_cash=opening_cash,
            device=device,
            request=request,
        )
        return Response(CashierShiftSerializer(shift).data, status=status.HTTP_201_CREATED)

    @extend_schema(parameters=[ORG_PARAM], request=CloseShiftInputSerializer, responses={200: CashierShiftSerializer})
    @action(detail=True, methods=["post"])
    def close(self, request, pk=None):
        """Closes an open shift with counted cash and totals freeze."""
        shift = self.get_object()
        serializer = CloseShiftInputSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        closed = services.close_shift(
            self.tenant,
            shift,
            counted_cash=serializer.validated_data["counted_cash"],
            note=serializer.validated_data.get("note", ""),
            request=request,
        )
        return Response(CashierShiftSerializer(closed).data)


@extend_schema_view(
    list=extend_schema(parameters=[ORG_PARAM]),
    retrieve=extend_schema(parameters=[ORG_PARAM]),
)
class InvoiceViewSet(
    TenantAPIMixin,
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    viewsets.GenericViewSet,
):
    queryset = Invoice.objects.none()
    serializer_class = InvoiceSerializer
    ordering_fields = ["billed_at", "grand_total", "number"]
    required_permissions = {
        "read": "pos.sell",
        "summary": "pos.sell",
        "details": "pos.sell",  # who may edit which bill is decided in the service
        "revise": "pos.sell",
        "checkout": "pos.sell",
        "next_number": "pos.sell",
        "cancel": "pos.cancel",
    }

    def get_tenant_queryset(self, skip=()):
        """`skip`: filter names to ignore (the summary's counter/cashier breakdowns show every counter)."""
        tenant = self.tenant
        p = {k: v for k, v in self.request.query_params.items() if k not in skip}
        qs = Invoice.objects.filter(
            organization=tenant.organization, store__in=tenant.accessible_stores()
        ).select_related("store", "counter", "cashier", "customer", "revised_from").prefetch_related(
            "items", "payments", "revisions")
        # Owners/managers (shift.view_all) see every counter; a counter user sees only their own bills.
        if not tenant.has("shift.view_all"):
            qs = qs.filter(cashier=tenant.user)
        store_id = p.get("store")
        if store_id:
            qs = qs.filter(store_id=store_id)
        counter_id = p.get("counter")
        if counter_id:
            qs = qs.filter(counter_id=counter_id)
        customer_id = p.get("customer")
        if customer_id:
            qs = qs.filter(customer_id=customer_id)
        cashier_id = p.get("cashier")
        if cashier_id:
            qs = qs.filter(cashier_id=cashier_id)
        payment = p.get("payment")
        if payment == "credit":
            qs = qs.filter(credit_total__gt=0)
        elif payment:
            methods = ["upi", "card"] if payment == "online" else [payment]
            # Subquery, not a join: keeps aggregates in `summary` from double-counting split payments
            qs = qs.filter(pk__in=Payment.objects.filter(kind=Payment.Kind.SALE, method__in=methods)
                           .exclude(status__in=["failed", "refunded"]).values("invoice"))
        shift_id = p.get("shift")
        if shift_id:
            qs = qs.filter(shift_id=shift_id)
        search = p.get("search")
        if search:
            qs = qs.filter(
                Q(number__icontains=search)
                | Q(customer_name__icontains=search)
                | Q(customer_phone__icontains=search)
            )
        status_ = p.get("status")
        if status_:
            qs = qs.filter(status=status_)
        date_from = p.get("date_from")
        if date_from:
            qs = qs.filter(billed_at__date__gte=date_from)
        date_to = p.get("date_to")
        if date_to:
            qs = qs.filter(billed_at__date__lte=date_to)
        return qs

    @extend_schema(
        parameters=[
            ORG_PARAM,
            OpenApiParameter("store", str, required=False),
            OpenApiParameter("counter", str, required=False),
            OpenApiParameter("date_from", str, required=False),
            OpenApiParameter("date_to", str, required=False),
        ],
        responses={200: dict},
    )
    @action(detail=False, methods=["get"])
    def summary(self, request):
        """Bill count and sales total for the same filters as the list (cancelled bills excluded from the total)."""
        qs = self.filter_queryset(self.get_queryset())
        done = qs.filter(status=Invoice.Status.COMPLETED)
        completed = done.aggregate(count=Count("id"), total=Sum("grand_total"), due=Sum("credit_total"))
        paid = {
            r["method"]: r["s"] for r in Payment.objects.filter(invoice__in=done, kind=Payment.Kind.SALE)
            .exclude(status__in=["failed", "refunded"]).values("method").annotate(s=Sum("amount")).order_by()
        }
        # Totals follow every filter; the counter/cashier breakdowns ignore the counter/cashier pick so all stay visible
        base_done = self.get_tenant_queryset(skip=("counter", "cashier")).filter(status=Invoice.Status.COMPLETED)
        by_cashier = (
            base_done.order_by().values("cashier", "cashier__full_name", "cashier__email")
            .annotate(bills=Count("id"), total=Sum("grand_total")).order_by("-total")
        )
        by_counter = (
            base_done.order_by()
            .values("counter", "counter__code", "counter__name", "store__name")
            .annotate(bills=Count("id"), total=Sum("grand_total"))
            .order_by("store__name", "counter__code")
        )
        return Response(
            {
                "bills": completed["count"],
                "total": str(completed["total"] or Decimal("0")),
                "cancelled": qs.filter(status=Invoice.Status.CANCELLED).count(),
                "cash": str(paid.get("cash") or Decimal("0")),
                "online": str((paid.get("upi") or Decimal("0")) + (paid.get("card") or Decimal("0"))),
                "due": str(completed["due"] or Decimal("0")),
                "by_cashier": [
                    {"cashier": str(r["cashier"]), "name": r["cashier__full_name"] or r["cashier__email"],
                     "bills": r["bills"], "total": str(r["total"] or Decimal("0"))}
                    for r in by_cashier
                ],
                "by_counter": [
                    {
                        "counter": str(row["counter"]),
                        "counter_code": row["counter__code"],
                        "counter_name": row["counter__name"],
                        "store_name": row["store__name"],
                        "bills": row["bills"],
                        "total": str(row["total"] or Decimal("0")),
                    }
                    for row in by_counter
                ],
            }
        )

    @extend_schema(
        parameters=[
            ORG_PARAM,
            OpenApiParameter("store", str, required=True),
            OpenApiParameter("device", str, required=True),
        ],
        responses={200: dict},
    )
    @action(detail=False, methods=["get"], url_path="next-number")
    def next_number(self, request):
        """Computes the next sequential invoice number for a given store and registered device."""
        from apps.tenancy.models import Store

        store_id = request.query_params.get("store")
        device_id = request.query_params.get("device")
        if not store_id or not device_id:
            raise ValidationError({"error": "store and device query parameters are required."})

        store = Store.objects.filter(organization=self.tenant.organization, pk=store_id).first()
        if not store:
            raise NotFound("Store not found.")
        device = services._resolve_device(self.tenant, store, device_id)
        number = services.next_invoice_number(store, device)
        return Response({"number": number})

    @extend_schema(parameters=[ORG_PARAM], request=CheckoutInputSerializer, responses={201: InvoiceSerializer})
    @action(detail=False, methods=["post"])
    def checkout(self, request):
        """Performs atomic POS checkout: validates prices, allocates inventory batches, records payment, and creates Invoice."""
        serializer = CheckoutInputSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = dict(serializer.validated_data)

        if not data.get("client_uuid"):
            data["client_uuid"] = uuid.uuid4()

        store = data["store"]
        device = services._resolve_device(self.tenant, store, data["device"])

        if not data.get("number"):
            data["number"] = services.next_invoice_number(store, device)

        invoice, created = services.checkout(self.tenant, data, request=request)
        return Response(
            InvoiceSerializer(invoice).data,
            status=status.HTTP_201_CREATED if created else status.HTTP_200_OK,
        )

    @extend_schema(parameters=[ORG_PARAM], request=InvoiceDetailsInputSerializer, responses={200: InvoiceSerializer})
    @action(detail=True, methods=["patch"])
    def details(self, request, pk=None):
        """Edit customer, notes or payment method of a bill (nothing that changes what was sold)."""
        s = InvoiceDetailsInputSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        invoice = services.update_invoice_details(self.tenant, self.get_object(), s.validated_data, request=request)
        return Response(InvoiceSerializer(self.get_queryset().get(pk=invoice.pk)).data)

    @extend_schema(parameters=[ORG_PARAM], request=ReviseInputSerializer, responses={201: InvoiceSerializer})
    @action(detail=True, methods=["post"])
    def revise(self, request, pk=None):
        """Edit items/qty/price: cancels this bill and returns the corrected replacement bill."""
        s = ReviseInputSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        revised = services.revise_invoice(self.tenant, self.get_object(), s.validated_data, request=request)
        return Response(InvoiceSerializer(self.get_queryset().get(pk=revised.pk)).data, status=status.HTTP_201_CREATED)

    @extend_schema(parameters=[ORG_PARAM], responses={200: InvoiceSerializer})
    @action(detail=True, methods=["post"])
    def cancel(self, request, pk=None):
        """Cancels an existing invoice and reverts stock / ledger."""
        invoice = self.get_object()
        reason = request.data.get("reason", "Cancelled by cashier")
        cancelled = services.cancel_invoice(self.tenant, invoice, reason=reason, request=request)
        return Response(InvoiceSerializer(cancelled).data)
