import uuid
from datetime import timedelta

from django.db.models import DecimalField, F, OuterRef, Prefetch, Q, Subquery, Sum, Value
from django.db.models.functions import Coalesce
from django.utils import timezone
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiParameter, extend_schema, extend_schema_view
from rest_framework import mixins, status, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.catalog.models import Product, StoreProductSettings
from apps.catalog.serializers import COST_PERMISSIONS
from apps.tenancy.views import ORG_PARAM, STORE_PARAM, TenantAPIMixin

from . import services
from .models import (
    Bucket,
    InventoryBalance,
    InventoryBatch,
    InventoryMovement,
    StockAdjustment,
    StockCount,
    StockTransfer,
)
from .serializers import (
    AdjustmentInput,
    AdjustmentSerializer,
    BatchBalanceSerializer,
    CountInput,
    CountRecordInput,
    CountSerializer,
    DecisionInput,
    MovementSerializer,
    StockRowSerializer,
    TransferInput,
    TransferSerializer,
)

STORE_Q = OpenApiParameter(
    "store", OpenApiTypes.UUID, description="Defaults to X-Store, else all accessible stores."
)
DEC = DecimalField(max_digits=16, decimal_places=3)
ZERO_DEC = Value(0, output_field=DEC)


def annotated_stock(organization, stores):
    """Products annotated with bucket quantities, stock value and effective min/max levels."""
    in_stores = Q(balances__store__in=stores)

    def bucket_sum(bucket):
        return Coalesce(Sum("balances__quantity", filter=in_stores & Q(balances__bucket=bucket)), ZERO_DEC)

    qs = (
        Product.objects.filter(organization=organization)
        .exclude(status="discontinued")
        .select_related("base_unit")
        .prefetch_related("translations")
        .annotate(
            sellable=bucket_sum(Bucket.SELLABLE),
            quarantine=bucket_sum(Bucket.QUARANTINE),
            damaged=bucket_sum(Bucket.DAMAGED),
            stock_value=Coalesce(
                Sum(
                    F("balances__quantity") * F("balances__batch__cost_price"),
                    filter=in_stores & Q(balances__bucket=Bucket.SELLABLE),
                    output_field=DEC,
                ),
                ZERO_DEC,
            ),
        )
    )
    # Single-store views honour the store's min/max overrides.
    if stores.count() == 1:
        override = StoreProductSettings.objects.filter(store=stores.first(), product=OuterRef("pk"))
        return qs.annotate(
            min_override=Subquery(override.values("min_stock")[:1]),
            max_override=Subquery(override.values("max_stock")[:1]),
        ).annotate(
            min_stock_eff=Coalesce("min_override", "min_stock"),
            max_stock_eff=Coalesce("max_override", "max_stock"),
        )
    return qs.annotate(min_stock_eff=F("min_stock"), max_stock_eff=F("max_stock"))


class InventoryMixin(TenantAPIMixin):
    def get_serializer_context(self):
        ctx = super().get_serializer_context()
        if not getattr(self, "swagger_fake_view", False):
            ctx["can_see_cost"] = bool(COST_PERMISSIONS & self.tenant.permissions)
        return ctx


@extend_schema_view(
    list=extend_schema(
        parameters=[
            ORG_PARAM,
            STORE_PARAM,
            STORE_Q,
            OpenApiParameter("status", str, enum=["low", "out", "ok"]),
            OpenApiParameter("category", OpenApiTypes.UUID),
        ]
    )
)
class StockViewSet(InventoryMixin, mixins.ListModelMixin, viewsets.GenericViewSet):
    """Current stock per product across the selected store(s)."""

    queryset = Product.objects.none()
    serializer_class = StockRowSerializer
    required_permissions = {"read": "inventory.view"}
    search_fields = ["name", "sku", "barcodes__barcode", "translations__name"]
    ordering_fields = ["name", "sku", "sellable", "stock_value"]
    ordering = ["name"]

    def get_tenant_queryset(self):
        qs = annotated_stock(self.tenant.organization, self.tenant.stores_param(self.request))
        product = self.request.query_params.get("product")
        if product:
            try:
                qs = qs.filter(pk=uuid.UUID(product))
            except ValueError:
                qs = qs.none()
        category = self.request.query_params.get("category")
        if category:
            qs = qs.filter(Q(category_id=category) | Q(category__parent_id=category))
        state = self.request.query_params.get("status")
        if state == "out":
            qs = qs.filter(sellable__lte=0)
        elif state == "low":
            qs = qs.filter(sellable__gt=0, min_stock_eff__gt=0, sellable__lt=F("min_stock_eff"))
        elif state == "ok":
            qs = qs.filter(sellable__gt=0).exclude(min_stock_eff__gt=0, sellable__lt=F("min_stock_eff"))
        return qs.distinct() if self.request.query_params.get("search") else qs

    def get_serializer(self, *args, **kwargs):
        # Expose effective min/max under the serializer's field names.
        for obj in args[0] if args and isinstance(args[0], list) else []:
            obj.min_stock, obj.max_stock = obj.min_stock_eff, obj.max_stock_eff
        return super().get_serializer(*args, **kwargs)


@extend_schema_view(
    list=extend_schema(
        parameters=[
            ORG_PARAM,
            STORE_PARAM,
            STORE_Q,
            OpenApiParameter("product", OpenApiTypes.UUID),
            OpenApiParameter("expiring_within", OpenApiTypes.INT, description="Days"),
            OpenApiParameter("expired", OpenApiTypes.BOOL),
        ]
    )
)
class BatchViewSet(InventoryMixin, mixins.ListModelMixin, viewsets.GenericViewSet):
    queryset = InventoryBalance.objects.none()
    serializer_class = BatchBalanceSerializer
    required_permissions = {"read": "inventory.view"}
    filterset_fields = ["bucket"]
    ordering_fields = ["batch__expiry_date", "quantity", "batch__received_at"]
    ordering = ["batch__expiry_date"]

    def get_tenant_queryset(self):
        qs = (
            InventoryBalance.objects.filter(store__in=self.tenant.stores_param(self.request), quantity__gt=0)
            .select_related("batch", "store", "product__base_unit")
            .prefetch_related("product__translations")
        )
        p = self.request.query_params
        if p.get("product"):
            qs = qs.filter(product_id=p["product"])
        today = timezone.localdate()
        if p.get("expired") in ("1", "true"):
            qs = qs.filter(batch__expiry_date__lt=today)
        elif p.get("expiring_within"):
            qs = qs.filter(
                batch__expiry_date__gte=today,
                batch__expiry_date__lte=today + timedelta(days=int(p["expiring_within"])),
            )
        return qs


@extend_schema_view(
    list=extend_schema(
        parameters=[
            ORG_PARAM,
            STORE_PARAM,
            STORE_Q,
            OpenApiParameter("product", OpenApiTypes.UUID),
            OpenApiParameter("date_from", OpenApiTypes.DATE),
            OpenApiParameter("date_to", OpenApiTypes.DATE),
        ]
    )
)
class MovementViewSet(InventoryMixin, mixins.ListModelMixin, viewsets.GenericViewSet):
    """The append-only stock ledger. Read-only by design."""

    queryset = InventoryMovement.objects.none()
    serializer_class = MovementSerializer
    required_permissions = {"read": "inventory.view"}
    filterset_fields = ["movement_type", "bucket", "source_type"]
    ordering = ["-created_at"]

    def get_tenant_queryset(self):
        qs = (
            InventoryMovement.objects.filter(
                organization=self.tenant.organization, store__in=self.tenant.stores_param(self.request)
            )
            .select_related("store", "batch", "actor", "product__base_unit")
            .prefetch_related("product__translations")
        )
        p = self.request.query_params
        if p.get("product"):
            qs = qs.filter(product_id=p["product"])
        if p.get("date_from"):
            qs = qs.filter(created_at__date__gte=p["date_from"])
        if p.get("date_to"):
            qs = qs.filter(created_at__date__lte=p["date_to"])
        return qs


def _docs_schema(input_serializer, output):
    return extend_schema_view(
        list=extend_schema(parameters=[ORG_PARAM, STORE_PARAM, STORE_Q]),
        retrieve=extend_schema(parameters=[ORG_PARAM]),
        create=extend_schema(parameters=[ORG_PARAM], request=input_serializer, responses={201: output}),
    )


@_docs_schema(AdjustmentInput, AdjustmentSerializer)
class AdjustmentViewSet(
    InventoryMixin, mixins.ListModelMixin, mixins.RetrieveModelMixin, viewsets.GenericViewSet
):
    queryset = StockAdjustment.objects.none()
    serializer_class = AdjustmentSerializer
    required_permissions = {"read": "inventory.view", "create": "inventory.adjust"}
    filterset_fields = ["kind"]
    search_fields = ["number", "reason"]

    def get_tenant_queryset(self):
        return (
            StockAdjustment.objects.filter(
                organization=self.tenant.organization, store__in=self.tenant.stores_param(self.request)
            )
            .select_related("store", "created_by")
            .prefetch_related(
                Prefetch(
                    "lines__product",
                    queryset=Product.objects.select_related("base_unit").prefetch_related("translations"),
                ),
                "lines__batch",
            )
        )

    def create(self, request):
        s = AdjustmentInput(data=request.data, context=self.get_serializer_context())
        s.is_valid(raise_exception=True)
        d = s.validated_data
        self.tenant.require(d["store"], "inventory.adjust")
        adj = services.create_adjustment(
            self.tenant,
            store=d["store"],
            kind=d["kind"],
            reason=d["reason"],
            lines=d["lines"],
            request=request,
        )
        return Response(
            self.get_serializer(self.get_tenant_queryset().get(pk=adj.pk)).data,
            status=status.HTTP_201_CREATED,
        )


@extend_schema_view(
    list=extend_schema(parameters=[ORG_PARAM, STORE_PARAM, STORE_Q]),
    retrieve=extend_schema(parameters=[ORG_PARAM]),
    create=extend_schema(parameters=[ORG_PARAM], request=CountInput, responses={201: CountSerializer}),
    record=extend_schema(parameters=[ORG_PARAM], request=CountRecordInput, responses=CountSerializer),
    submit=extend_schema(parameters=[ORG_PARAM], request=None, responses=CountSerializer),
    approve=extend_schema(parameters=[ORG_PARAM], request=DecisionInput, responses=CountSerializer),
    reject=extend_schema(parameters=[ORG_PARAM], request=DecisionInput, responses=CountSerializer),
)
class CountViewSet(InventoryMixin, mixins.ListModelMixin, mixins.RetrieveModelMixin, viewsets.GenericViewSet):
    queryset = StockCount.objects.none()
    serializer_class = CountSerializer
    required_permissions = {
        "read": "inventory.view",
        "create": "inventory.adjust",
        "record": "inventory.adjust",
        "submit": "inventory.adjust",
        "approve": "inventory.approve",
        "reject": "inventory.approve",
    }
    filterset_fields = ["status"]

    def get_tenant_queryset(self):
        return (
            StockCount.objects.filter(
                organization=self.tenant.organization, store__in=self.tenant.stores_param(self.request)
            )
            .select_related("store", "created_by", "submitted_by", "decided_by")
            .prefetch_related(
                Prefetch(
                    "lines__product",
                    queryset=Product.objects.select_related("base_unit").prefetch_related("translations"),
                ),
                "lines__batch",
            )
        )

    def _respond(self, count, code=status.HTTP_200_OK):
        return Response(self.get_serializer(self.get_tenant_queryset().get(pk=count.pk)).data, status=code)

    def create(self, request):
        s = CountInput(data=request.data, context=self.get_serializer_context())
        s.is_valid(raise_exception=True)
        d = s.validated_data
        self.tenant.require(d["store"], "inventory.adjust")
        count = services.start_count(
            self.tenant,
            store=d["store"],
            products=d.get("products") or None,
            note=d.get("note", ""),
            request=request,
        )
        return self._respond(count, status.HTTP_201_CREATED)

    @action(detail=True, methods=["post"])
    def record(self, request, pk=None):
        count = self.get_object()
        self.tenant.require(count.store, "inventory.adjust")
        s = CountRecordInput(data=request.data)
        s.is_valid(raise_exception=True)
        services.record_counts(self.tenant, count, s.validated_data["entries"])
        return self._respond(count)

    @action(detail=True, methods=["post"])
    def submit(self, request, pk=None):
        count = self.get_object()
        self.tenant.require(count.store, "inventory.adjust")
        return self._respond(services.submit_count(self.tenant, count, request=request))

    def _decide(self, request, approve):
        count = self.get_object()
        self.tenant.require(count.store, "inventory.approve")
        s = DecisionInput(data=request.data)
        s.is_valid(raise_exception=True)
        return self._respond(
            services.decide_count(
                self.tenant, count, approve=approve, note=s.validated_data["note"], request=request
            )
        )

    @action(detail=True, methods=["post"])
    def approve(self, request, pk=None):
        return self._decide(request, True)

    @action(detail=True, methods=["post"])
    def reject(self, request, pk=None):
        return self._decide(request, False)


@extend_schema_view(
    list=extend_schema(parameters=[ORG_PARAM, STORE_PARAM, STORE_Q]),
    retrieve=extend_schema(parameters=[ORG_PARAM]),
    create=extend_schema(parameters=[ORG_PARAM], request=TransferInput, responses={201: TransferSerializer}),
    dispatch_transfer=extend_schema(parameters=[ORG_PARAM], request=None, responses=TransferSerializer),
    receive=extend_schema(parameters=[ORG_PARAM], request=None, responses=TransferSerializer),
    cancel=extend_schema(parameters=[ORG_PARAM], request=None, responses=TransferSerializer),
)
class TransferViewSet(
    InventoryMixin, mixins.ListModelMixin, mixins.RetrieveModelMixin, viewsets.GenericViewSet
):
    queryset = StockTransfer.objects.none()
    serializer_class = TransferSerializer
    required_permissions = {
        "read": "inventory.view",
        "create": "inventory.transfer",
        "dispatch_transfer": "inventory.transfer",
        "receive": "inventory.transfer",
        "cancel": "inventory.transfer",
    }
    filterset_fields = ["status"]

    def get_tenant_queryset(self):
        stores = self.tenant.stores_param(self.request)
        return (
            StockTransfer.objects.filter(organization=self.tenant.organization)
            .filter(Q(from_store__in=stores) | Q(to_store__in=stores))
            .select_related("from_store", "to_store", "created_by")
            .prefetch_related(
                Prefetch(
                    "lines__product",
                    queryset=Product.objects.select_related("base_unit").prefetch_related("translations"),
                ),
                "lines__batch",
            )
        )

    def _respond(self, t, code=status.HTTP_200_OK):
        return Response(self.get_serializer(self.get_tenant_queryset().get(pk=t.pk)).data, status=code)

    def create(self, request):
        s = TransferInput(data=request.data, context=self.get_serializer_context())
        s.is_valid(raise_exception=True)
        d = s.validated_data
        self.tenant.require(d["from_store"], "inventory.transfer")
        t = services.create_transfer(
            self.tenant,
            from_store=d["from_store"],
            to_store=d["to_store"],
            lines=d["lines"],
            note=d["note"],
            request=request,
        )
        return self._respond(t, status.HTTP_201_CREATED)

    @action(detail=True, methods=["post"], url_path="dispatch")
    def dispatch_transfer(self, request, pk=None):
        t = self.get_object()
        self.tenant.require(t.from_store, "inventory.transfer")
        return self._respond(services.dispatch_transfer(self.tenant, t, request=request))

    @action(detail=True, methods=["post"])
    def receive(self, request, pk=None):
        t = self.get_object()
        self.tenant.require(t.to_store, "inventory.transfer")
        return self._respond(services.receive_transfer(self.tenant, t, request=request))

    @action(detail=True, methods=["post"])
    def cancel(self, request, pk=None):
        t = self.get_object()
        self.tenant.require(t.from_store, "inventory.transfer")
        return self._respond(services.cancel_transfer(self.tenant, t, request=request))


class AlertsView(InventoryMixin, APIView):
    """Counts and the most urgent items for low stock, near expiry and expired stock."""

    required_permissions = {"get": "inventory.view"}

    @extend_schema(parameters=[ORG_PARAM, STORE_PARAM, STORE_Q], responses={200: dict})
    def get(self, request):
        stores = self.tenant.stores_param(request)
        today = timezone.localdate()
        near = services.near_expiry_batches(stores)
        expired = [b for b in near if b.batch.expiry_date < today]
        expiring = [b for b in near if b.batch.expiry_date >= today]
        low_qs = annotated_stock(self.tenant.organization, stores).filter(
            min_stock_eff__gt=0, sellable__lt=F("min_stock_eff")
        )
        ctx = {"can_see_cost": bool(COST_PERMISSIONS & self.tenant.permissions)}
        return Response(
            {
                "low_stock_count": low_qs.count(),
                "near_expiry_count": len(expiring),
                "expired_count": len(expired),
                "low_stock": StockRowSerializer(
                    _with_eff(low_qs.order_by("sellable")[:10]), many=True, context=ctx
                ).data,
                "near_expiry": BatchBalanceSerializer(expiring[:10], many=True, context=ctx).data,
                "expired": BatchBalanceSerializer(expired[:10], many=True, context=ctx).data,
            }
        )


def _with_eff(rows):
    rows = list(rows)
    for r in rows:
        r.min_stock, r.max_stock = r.min_stock_eff, r.max_stock_eff
    return rows


class SerialLookupView(InventoryMixin, APIView):
    """IMEI / serial search: where a unit is now, and the bill that sold it (for warranty and theft checks)."""

    required_permissions = {"get": "inventory.view"}

    @extend_schema(parameters=[ORG_PARAM], responses={200: dict})
    def get(self, request):
        from apps.sales.models import InvoiceItemAllocation

        from .services import clean_serials

        raw = request.query_params.get("q", "")
        q = clean_serials([raw])[0] if raw.strip() else ""
        if len(q) < 4:
            return Response({"results": []})
        batches = (
            InventoryBatch.objects.filter(organization=self.tenant.organization, product__track_serials=True,
                                          batch_no__icontains=q)
            .select_related("product", "store").order_by("batch_no")[:25]
        )
        results = []
        for b in batches:
            bal = InventoryBalance.objects.filter(batch=b, quantity__gt=0).first()
            sale = (InvoiceItemAllocation.objects.filter(batch=b, item__invoice__status="completed")
                    .select_related("item__invoice").order_by("-item__invoice__billed_at").first())
            inv_ = sale.item.invoice if sale else None
            results.append({
                "serial": b.batch_no,
                "product": str(b.product_id),
                "product_name": b.product.name,
                "sku": b.product.sku,
                "store": b.store.name,
                "status": bal.bucket if bal else ("sold" if inv_ else "out"),
                "received_at": b.received_at,
                "invoice_id": str(inv_.pk) if inv_ else None,
                "invoice_number": inv_.number if inv_ else None,
                "sold_at": inv_.billed_at if inv_ else None,
                "customer": (inv_.customer_name or inv_.customer_phone) if inv_ else None,
                "warranty_months": sale.item.warranty_months if sale else b.product.warranty_months,
            })
        return Response({"results": results})

