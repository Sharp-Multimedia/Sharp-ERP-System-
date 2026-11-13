from django.db.models import DecimalField, F, Prefetch, Sum, Value
from django.db.models.functions import Coalesce
from drf_spectacular.utils import OpenApiParameter, extend_schema, extend_schema_view
from rest_framework import mixins, status, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.catalog.models import Product
from apps.tenancy.views import ORG_PARAM, STORE_PARAM, TenantAPIMixin

from . import services
from .models import (
    GoodsReceipt,
    GoodsReceiptItem,
    PurchaseOrder,
    PurchaseReturn,
    Supplier,
    SupplierInvoice,
    SupplierPayment,
)
from .serializers import (
    GRNInput,
    GRNSerializer,
    GRNUpdateInput,
    InvoiceInput,
    InvoiceSerializer,
    LedgerEntrySerializer,
    PaymentInput,
    PaymentSerializer,
    POInput,
    POSerializer,
    POUpdateInput,
    ReorderRowSerializer,
    ReturnInput,
    ReturnSerializer,
    SupplierSerializer,
    UninvoicedItemSerializer,
)

PRODUCT_PREFETCH = Product.objects.select_related("base_unit").prefetch_related("translations")
DEC = DecimalField(max_digits=16, decimal_places=2)


def _schema(editable=True, **extra):
    actions = ("retrieve", "create", "partial_update") if editable else ("retrieve", "create")
    base = {a: extend_schema(parameters=[ORG_PARAM]) for a in actions}
    base["list"] = extend_schema(parameters=[ORG_PARAM, STORE_PARAM])
    base.update({k: extend_schema(**{"parameters": [ORG_PARAM], **v}) for k, v in extra.items()})
    return extend_schema_view(**base)


@_schema(ledger={"responses": LedgerEntrySerializer(many=True)})
class SupplierViewSet(
    TenantAPIMixin,
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    mixins.CreateModelMixin,
    mixins.UpdateModelMixin,
    viewsets.GenericViewSet,
):
    queryset = Supplier.objects.none()
    serializer_class = SupplierSerializer
    required_permissions = {"read": "purchase.view", "write": "supplier.manage", "ledger": "purchase.view"}
    http_method_names = ["get", "post", "patch", "head", "options"]
    search_fields = ["name", "code", "phone", "gstin", "contact_person"]
    filterset_fields = ["is_active"]
    ordering_fields = ["name", "balance"]
    ordering = ["name"]

    def get_tenant_queryset(self):
        return Supplier.objects.filter(organization=self.tenant.organization).annotate(
            balance=Coalesce(Sum("ledger__amount"), Value(0, output_field=DEC))
        )

    def perform_create(self, serializer):
        obj = services.create_supplier(self.tenant, dict(serializer.validated_data), request=self.request)
        serializer.instance = self.get_tenant_queryset().get(pk=obj.pk)

    def perform_update(self, serializer):
        obj = services.update_supplier(
            self.tenant, serializer.instance, dict(serializer.validated_data), request=self.request
        )
        serializer.instance = self.get_tenant_queryset().get(pk=obj.pk)

    @action(detail=True, methods=["get"])
    def ledger(self, request, pk=None):
        supplier = self.get_object()
        return Response(LedgerEntrySerializer(supplier.ledger.all(), many=True).data)


def _po_queryset(tenant, stores):
    return (
        PurchaseOrder.objects.filter(organization=tenant.organization, store__in=stores)
        .select_related("store", "supplier", "created_by", "approved_by")
        .prefetch_related(Prefetch("items__product", queryset=PRODUCT_PREFETCH), "items__unit")
    )


@_schema(
    create={"request": POInput, "responses": {201: POSerializer}},
    partial_update={"request": POUpdateInput, "responses": POSerializer},
    submit={"request": None, "responses": POSerializer},
    approve={"request": None, "responses": POSerializer},
    cancel={"request": None, "responses": POSerializer},
    close={"request": None, "responses": POSerializer},
)
class PurchaseOrderViewSet(
    TenantAPIMixin, mixins.ListModelMixin, mixins.RetrieveModelMixin, viewsets.GenericViewSet
):
    queryset = PurchaseOrder.objects.none()
    serializer_class = POSerializer
    required_permissions = {
        "read": "purchase.view",
        "create": "purchase.manage",
        "partial_update": "purchase.manage",
        "submit": "purchase.manage",
        "approve": "purchase.approve",
        "cancel": "purchase.manage",
        "close": "purchase.manage",
    }
    filterset_fields = ["status", "supplier"]
    search_fields = ["number", "supplier__name", "notes"]
    ordering_fields = ["created_at", "order_date", "total"]

    def get_tenant_queryset(self):
        return _po_queryset(self.tenant, self.tenant.stores_param(self.request))

    def _respond(self, obj, code=status.HTTP_200_OK):
        return Response(
            POSerializer(_po_queryset(self.tenant, self.tenant.accessible_stores()).get(pk=obj.pk)).data,
            status=code,
        )

    def create(self, request):
        s = POInput(data=request.data, context=self.get_serializer_context())
        s.is_valid(raise_exception=True)
        d = dict(s.validated_data)
        self.tenant.require(d["store"], "purchase.manage")
        return self._respond(services.create_po(self.tenant, **d, request=request), status.HTTP_201_CREATED)

    def partial_update(self, request, pk=None):
        order = self.get_object()
        self.tenant.require(order.store, "purchase.manage")
        s = POUpdateInput(data=request.data, context=self.get_serializer_context())
        s.is_valid(raise_exception=True)
        d = dict(s.validated_data)
        items = d.pop("items", None)
        return self._respond(services.update_po(self.tenant, order, d, items=items, request=request))

    def _do(self, request, fn, perm="purchase.manage"):
        order = self.get_object()
        self.tenant.require(order.store, perm)
        return self._respond(fn(self.tenant, order, request=request))

    @action(detail=True, methods=["post"])
    def submit(self, request, pk=None):
        return self._do(request, services.submit_po)

    @action(detail=True, methods=["post"])
    def approve(self, request, pk=None):
        return self._do(request, services.approve_po, "purchase.approve")

    @action(detail=True, methods=["post"])
    def cancel(self, request, pk=None):
        return self._do(request, services.cancel_po)

    @action(detail=True, methods=["post"])
    def close(self, request, pk=None):
        return self._do(request, services.close_po)


def _grn_queryset(tenant, stores):
    return (
        GoodsReceipt.objects.filter(organization=tenant.organization, store__in=stores)
        .select_related("store", "supplier", "purchase_order", "created_by", "posted_by")
        .prefetch_related(Prefetch("items__product", queryset=PRODUCT_PREFETCH), "items__unit")
    )


@_schema(
    create={"request": GRNInput, "responses": {201: GRNSerializer}},
    partial_update={"request": GRNUpdateInput, "responses": GRNSerializer},
    post_receipt={"request": None, "responses": GRNSerializer},
    uninvoiced={
        "parameters": [ORG_PARAM, OpenApiParameter("supplier", str, required=True)],
        "responses": UninvoicedItemSerializer(many=True),
    },
)
class GoodsReceiptViewSet(
    TenantAPIMixin, mixins.ListModelMixin, mixins.RetrieveModelMixin, viewsets.GenericViewSet
):
    queryset = GoodsReceipt.objects.none()
    serializer_class = GRNSerializer
    required_permissions = {
        "read": "purchase.view",
        "create": "purchase.manage",
        "partial_update": "purchase.manage",
        "post_receipt": "purchase.manage",
        "uninvoiced": "purchase.view",
    }
    filterset_fields = ["status", "supplier", "purchase_order"]
    search_fields = ["number", "supplier__name", "supplier_reference"]

    def get_tenant_queryset(self):
        return _grn_queryset(self.tenant, self.tenant.stores_param(self.request))

    def _respond(self, obj, code=status.HTTP_200_OK):
        return Response(
            GRNSerializer(_grn_queryset(self.tenant, self.tenant.accessible_stores()).get(pk=obj.pk)).data,
            status=code,
        )

    def create(self, request):
        s = GRNInput(data=request.data, context=self.get_serializer_context())
        s.is_valid(raise_exception=True)
        d = dict(s.validated_data)
        post_now = d.pop("post")
        self.tenant.require(d["store"], "purchase.manage")
        grn = services.create_grn(self.tenant, **d, request=request)
        if post_now:
            grn = services.post_grn(self.tenant, grn, request=request)
        return self._respond(grn, status.HTTP_201_CREATED)

    def partial_update(self, request, pk=None):
        grn = self.get_object()
        self.tenant.require(grn.store, "purchase.manage")
        s = GRNUpdateInput(data=request.data, context=self.get_serializer_context())
        s.is_valid(raise_exception=True)
        d = dict(s.validated_data)
        items = d.pop("items", None)
        return self._respond(services.update_grn(self.tenant, grn, d, items=items, request=request))

    @action(detail=True, methods=["post"], url_path="post")
    def post_receipt(self, request, pk=None):
        grn = self.get_object()
        self.tenant.require(grn.store, "purchase.manage")
        return self._respond(services.post_grn(self.tenant, grn, request=request))

    @action(detail=False, methods=["get"], url_path="uninvoiced-items")
    def uninvoiced(self, request):
        items = (
            GoodsReceiptItem.objects.filter(
                receipt__organization=self.tenant.organization,
                receipt__store__in=self.tenant.accessible_stores(),
                receipt__supplier_id=request.query_params.get("supplier"),
                receipt__status=GoodsReceipt.Status.POSTED,
            )
            .filter(invoiced_base_quantity__lt=F("quantity") * F("factor"))
            .select_related("receipt")
            .prefetch_related(Prefetch("product", queryset=PRODUCT_PREFETCH))
            .order_by("receipt__received_date")
        )
        return Response(UninvoicedItemSerializer(items, many=True).data)


@_schema(editable=False, create={"request": InvoiceInput, "responses": {201: InvoiceSerializer}})
class SupplierInvoiceViewSet(
    TenantAPIMixin, mixins.ListModelMixin, mixins.RetrieveModelMixin, viewsets.GenericViewSet
):
    queryset = SupplierInvoice.objects.none()
    serializer_class = InvoiceSerializer
    required_permissions = {"read": "purchase.view", "create": "purchase.manage"}
    filterset_fields = ["status", "supplier"]
    search_fields = ["invoice_number", "supplier__name"]
    ordering_fields = ["invoice_date", "due_date", "total"]

    def get_tenant_queryset(self):
        return (
            SupplierInvoice.objects.filter(
                organization=self.tenant.organization, store__in=self.tenant.stores_param(self.request)
            )
            .select_related("supplier", "store")
            .prefetch_related(
                "items__receipt_item__receipt",
                Prefetch("items__receipt_item__product", queryset=PRODUCT_PREFETCH),
            )
        )

    def create(self, request):
        s = InvoiceInput(data=request.data, context=self.get_serializer_context())
        s.is_valid(raise_exception=True)
        d = dict(s.validated_data)
        self.tenant.require(d["store"], "purchase.manage")
        inv = services.create_supplier_invoice(self.tenant, **d, request=request)
        return Response(
            InvoiceSerializer(self.get_tenant_queryset().get(pk=inv.pk)).data, status=status.HTTP_201_CREATED
        )


@extend_schema_view(
    list=extend_schema(parameters=[ORG_PARAM]),
    create=extend_schema(parameters=[ORG_PARAM], request=PaymentInput, responses={201: PaymentSerializer}),
)
class SupplierPaymentViewSet(TenantAPIMixin, mixins.ListModelMixin, viewsets.GenericViewSet):
    queryset = SupplierPayment.objects.none()
    serializer_class = PaymentSerializer
    required_permissions = {"read": "purchase.view", "create": "payment.manage"}
    filterset_fields = ["supplier", "method", "invoice"]
    ordering = ["-paid_on", "-created_at"]

    def get_tenant_queryset(self):
        return SupplierPayment.objects.filter(organization=self.tenant.organization).select_related(
            "supplier", "invoice"
        )

    def create(self, request):
        s = PaymentInput(data=request.data, context=self.get_serializer_context())
        s.is_valid(raise_exception=True)
        p = services.record_supplier_payment(self.tenant, **s.validated_data, request=request)
        return Response(PaymentSerializer(p).data, status=status.HTTP_201_CREATED)


@_schema(editable=False, create={"request": ReturnInput, "responses": {201: ReturnSerializer}})
class PurchaseReturnViewSet(
    TenantAPIMixin, mixins.ListModelMixin, mixins.RetrieveModelMixin, viewsets.GenericViewSet
):
    queryset = PurchaseReturn.objects.none()
    serializer_class = ReturnSerializer
    required_permissions = {"read": "purchase.view", "create": "purchase.manage"}
    filterset_fields = ["supplier"]
    search_fields = ["number", "supplier__name", "reason"]

    def get_tenant_queryset(self):
        return (
            PurchaseReturn.objects.filter(
                organization=self.tenant.organization, store__in=self.tenant.stores_param(self.request)
            )
            .select_related("supplier", "store")
            .prefetch_related(Prefetch("items__product", queryset=PRODUCT_PREFETCH), "items__batch")
        )

    def create(self, request):
        s = ReturnInput(data=request.data, context=self.get_serializer_context())
        s.is_valid(raise_exception=True)
        d = dict(s.validated_data)
        self.tenant.require(d["store"], "purchase.manage")
        r = services.create_purchase_return(self.tenant, **d, request=request)
        return Response(
            ReturnSerializer(self.get_tenant_queryset().get(pk=r.pk)).data, status=status.HTTP_201_CREATED
        )


class ReorderSuggestionsView(TenantAPIMixin, APIView):
    required_permissions = {"get": "inventory.view"}

    @extend_schema(
        parameters=[ORG_PARAM, OpenApiParameter("store", str, required=True)],
        responses=ReorderRowSerializer(many=True),
    )
    def get(self, request):
        store = self.tenant.store_or_404(
            request.query_params.get("store") or (self.tenant.store and self.tenant.store.pk)
        )
        return Response(ReorderRowSerializer(services.reorder_suggestions(store), many=True).data)
