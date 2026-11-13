from django.db.models import Count, Max, OuterRef, Q, Subquery, Sum
from django.utils import timezone
from drf_spectacular.utils import extend_schema, extend_schema_view
from rest_framework import mixins, serializers, status, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response

from apps.sales.models import CashierShift, Invoice
from apps.tenancy.models import Store
from apps.tenancy.serializers import TenantRelatedField
from apps.tenancy.views import ORG_PARAM, TenantAPIMixin

from . import services
from .models import Customer, CustomerLedgerEntry, CustomerPayment
from .serializers import CustomerSerializer


class LedgerEntrySerializer(serializers.ModelSerializer):
    class Meta:
        model = CustomerLedgerEntry
        fields = ["id", "kind", "amount", "description", "created_at"]
        read_only_fields = fields


class CollectInputSerializer(serializers.Serializer):
    store = TenantRelatedField(Store)
    amount = serializers.DecimalField(max_digits=12, decimal_places=2)
    method = serializers.ChoiceField(choices=CustomerPayment.Method.choices)
    reference = serializers.CharField(required=False, allow_blank=True, max_length=80, default="")


@extend_schema_view(
    list=extend_schema(parameters=[ORG_PARAM]),
    retrieve=extend_schema(parameters=[ORG_PARAM]),
    create=extend_schema(parameters=[ORG_PARAM]),
    partial_update=extend_schema(parameters=[ORG_PARAM]),
)
class CustomerViewSet(
    TenantAPIMixin,
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    mixins.CreateModelMixin,
    mixins.UpdateModelMixin,
    viewsets.GenericViewSet,
):
    queryset = Customer.objects.none()
    serializer_class = CustomerSerializer
    required_permissions = {
        "read": "customer.view",
        "write": "customer.manage",
        "ledger": "customer.view",
        "collect": "customer.manage",
        "app_login": "customer.view",
        "reset_app_password": "customer.manage",
    }
    search_fields = ["name", "phone", "email", "gstin"]
    ordering_fields = ["name", "created_at", "total_spent", "bills", "last_visit", "loyalty_points"]

    def get_tenant_queryset(self):
        completed = Q(invoices__status=Invoice.Status.COMPLETED)
        balance = (
            CustomerLedgerEntry.objects.filter(customer=OuterRef("pk"))
            .values("customer")
            .annotate(s=Sum("amount"))
            .values("s")
        )
        qs = Customer.objects.filter(organization=self.tenant.organization).annotate(
            bills=Count("invoices", filter=completed),
            total_spent=Sum("invoices__grand_total", filter=completed),
            last_visit=Max("invoices__billed_at", filter=completed),
            balance_due=Subquery(balance),
        )
        p = self.request.query_params
        search = p.get("search")
        if search:
            qs = qs.filter(
                Q(name__icontains=search)
                | Q(phone__icontains=search)
                | Q(email__icontains=search)
                | Q(gstin__icontains=search)
            )
        if p.get("has_balance") == "true":
            qs = qs.filter(balance_due__gt=0)
        if p.get("is_active") in ("true", "false"):
            qs = qs.filter(is_active=p["is_active"] == "true")
        return qs.order_by("name")

    def perform_create(self, serializer):
        customer = services.create_customer(self.tenant, serializer.validated_data, request=self.request)
        serializer.instance = self.get_queryset().get(pk=customer.pk)

    def perform_update(self, serializer):
        customer = services.update_customer(self.tenant, serializer.instance, serializer.validated_data, request=self.request)
        serializer.instance = self.get_queryset().get(pk=customer.pk)

    @extend_schema(parameters=[ORG_PARAM], responses={200: LedgerEntrySerializer(many=True)})
    @action(detail=True, methods=["get"])
    def ledger(self, request, pk=None):
        """Credit account: credit sales, payments received, returns, adjustments (newest first)."""
        customer = self.get_object()
        entries = customer.ledger.order_by("-created_at")[:500]
        return Response(LedgerEntrySerializer(entries, many=True).data)

    @extend_schema(parameters=[ORG_PARAM], request=CollectInputSerializer, responses={201: CustomerSerializer})
    @action(detail=True, methods=["post"])
    def collect(self, request, pk=None):
        """Record money received against the customer's credit balance."""
        customer = self.get_object()
        s = CollectInputSerializer(data=request.data, context=self.get_serializer_context())
        s.is_valid(raise_exception=True)
        d = s.validated_data
        self.tenant.require(d["store"], "customer.manage")
        # Cash collected during an open shift goes into that drawer's totals.
        shift = CashierShift.objects.filter(store=d["store"], cashier=request.user, status="open").first()
        services.collect_payment(self.tenant, customer=customer, store=d["store"], amount=d["amount"],
                                 method=d["method"], reference=d["reference"], shift=shift, request=request)
        return Response(self.get_serializer(self.get_queryset().get(pk=customer.pk)).data,
                        status=status.HTTP_201_CREATED)

    @extend_schema(parameters=[ORG_PARAM], responses={200: dict})
    @action(detail=True, methods=["get"], url_path="app-login")
    def app_login(self, request, pk=None):
        """Customer app sign-in status (never the password itself)."""
        from apps.portal.services import ensure_account

        account = ensure_account(self.get_object())
        return Response({"must_change_password": account.must_change_password, "last_login": account.last_login,
                         "locked": bool(account.locked_until and account.locked_until > timezone.now())})

    @extend_schema(parameters=[ORG_PARAM], request=None, responses={200: dict})
    @action(detail=True, methods=["post"], url_path="reset-app-password")
    def reset_app_password(self, request, pk=None):
        """Back to the shop's starting password; the customer must change it on next sign-in."""
        from apps.portal.services import reset_password

        reset_password(self.tenant, self.get_object(), request=request)
        return self.app_login(request, pk)
