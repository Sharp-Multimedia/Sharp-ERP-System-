from django.db.models import Count, Prefetch, Q
from django.http import HttpResponse
from django.utils import timezone
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiParameter, extend_schema, extend_schema_view
from rest_framework import mixins, serializers, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import NotFound, ValidationError
from rest_framework.parsers import FormParser, MultiPartParser
from rest_framework.response import Response

from apps.core.exceptions import ServiceError
from apps.tenancy.views import ORG_PARAM, TenantAPIMixin

from . import importer, services
from .models import Brand, Category, Product, ProductBarcode, ProductUnitConversion, TaxRate, Unit
from .serializers import (
    BrandSerializer,
    CategorySerializer,
    ImportResultSerializer,
    PriceHistorySerializer,
    ProductSerializer,
    StoreProductSettingsSerializer,
    TaxRateSerializer,
    UnitSerializer,
)

ALL = ["list", "retrieve", "create", "partial_update", "destroy"]
tenant_schema = extend_schema_view(**{a: extend_schema(parameters=[ORG_PARAM]) for a in ALL})


class _SimpleCatalogViewSet(TenantAPIMixin, viewsets.ModelViewSet):
    """Org-scoped lookup tables. Rows referenced by products cannot be deleted (PROTECT)."""

    required_permissions = {"read": "catalog.view", "write": "catalog.manage"}
    http_method_names = ["get", "post", "patch", "delete", "head", "options"]
    pagination_class = None
    unique_fields: tuple = ()

    def get_tenant_queryset(self):
        return self.queryset.model.objects.filter(organization=self.tenant.organization)

    def _check_unique(self, data, instance=None):
        for field in self.unique_fields:
            if field in data:
                qs = self.get_tenant_queryset().filter(**{f"{field}__iexact": data[field]})
                if field == "name" and "parent" in [f.name for f in self.queryset.model._meta.fields]:
                    parent = data.get("parent", getattr(instance, "parent", None))
                    qs = qs.filter(parent=parent)
                if instance is not None:
                    qs = qs.exclude(pk=instance.pk)
                if qs.exists():
                    raise ValidationError({field: ["This already exists."]})

    def perform_create(self, serializer):
        self._check_unique(serializer.validated_data)
        serializer.save(organization=self.tenant.organization)

    def perform_update(self, serializer):
        self._check_unique(serializer.validated_data, serializer.instance)
        serializer.save()


@tenant_schema
class UnitViewSet(_SimpleCatalogViewSet):
    queryset = Unit.objects.none()
    serializer_class = UnitSerializer
    unique_fields = ("code",)


@tenant_schema
class TaxRateViewSet(_SimpleCatalogViewSet):
    queryset = TaxRate.objects.none()
    serializer_class = TaxRateSerializer
    unique_fields = ("name",)


@tenant_schema
class BrandViewSet(_SimpleCatalogViewSet):
    queryset = Brand.objects.none()
    serializer_class = BrandSerializer
    unique_fields = ("name",)


@tenant_schema
class CategoryViewSet(_SimpleCatalogViewSet):
    queryset = Category.objects.none()
    serializer_class = CategorySerializer
    unique_fields = ("name",)

    def get_tenant_queryset(self):
        return (
            Category.objects.filter(organization=self.tenant.organization)
            .select_related("parent__parent")
            .annotate(product_count=Count("products"))
        )


def _product_queryset(org):
    return (
        Product.objects.filter(organization=org)
        .select_related("category", "brand", "base_unit", "tax_rate")
        .prefetch_related(
            "translations",
            Prefetch("barcodes", queryset=ProductBarcode.objects.select_related("unit")),
            Prefetch("conversions", queryset=ProductUnitConversion.objects.select_related("unit")),
        )
    )


@extend_schema_view(
    list=extend_schema(
        parameters=[
            ORG_PARAM,
            OpenApiParameter("category", OpenApiTypes.UUID, description="Includes subcategories."),
            OpenApiParameter("low_stock", OpenApiTypes.BOOL),
        ]
    ),
    retrieve=extend_schema(parameters=[ORG_PARAM]),
    create=extend_schema(parameters=[ORG_PARAM]),
    partial_update=extend_schema(parameters=[ORG_PARAM]),
)
class ProductViewSet(
    TenantAPIMixin,
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    mixins.CreateModelMixin,
    mixins.UpdateModelMixin,
    viewsets.GenericViewSet,
):
    """Products are discontinued, never deleted: invoices and stock history reference them."""

    queryset = Product.objects.none()
    serializer_class = ProductSerializer
    required_permissions = {
        "read": "catalog.view",
        "write": "catalog.manage",
        "lookup": "catalog.view",
        "price_history": "catalog.view",
        "import_products": "catalog.import",
        "export": "catalog.view",
        "store_settings": "catalog.view",
        "image": "catalog.manage",
        "variants": "catalog.manage",
        "import_template": "catalog.import",
    }
    http_method_names = ["get", "post", "patch", "put", "head", "options"]
    search_fields = ["name", "sku", "design_code", "barcodes__barcode", "translations__name"]
    ordering_fields = ["name", "sku", "selling_price", "updated_at", "created_at"]
    filterset_fields = ["status", "brand", "tax_rate", "track_batches"]

    def get_tenant_queryset(self):
        qs = _product_queryset(self.tenant.organization)
        category = self.request.query_params.get("category")
        if category:
            qs = qs.filter(
                Q(category_id=category)
                | Q(category__parent_id=category)
                | Q(category__parent__parent_id=category)
            )
        return qs.distinct() if self.request.query_params.get("search") else qs

    def _split(self, data):
        data = dict(data)
        translations = data.pop("translations", None)
        barcodes = data.pop("barcodes", None)
        conversions = data.pop("conversions", None)
        return data, translations, barcodes, conversions

    def perform_create(self, serializer):
        data, tr, bc, conv = self._split(serializer.validated_data)
        product = services.create_product(
            self.tenant, data, translations=tr, barcodes=bc, conversions=conv, request=self.request
        )
        serializer.instance = _product_queryset(self.tenant.organization).get(pk=product.pk)

    def perform_update(self, serializer):
        data, tr, bc, conv = self._split(serializer.validated_data)
        product = services.update_product(
            self.tenant,
            serializer.instance,
            data,
            translations=tr,
            barcodes=bc,
            conversions=conv,
            request=self.request,
        )
        serializer.instance = _product_queryset(self.tenant.organization).get(pk=product.pk)

    @extend_schema(parameters=[ORG_PARAM], request=ProductSerializer, responses=ProductSerializer(many=True))
    @action(detail=False, methods=["post"])
    def variants(self, request):
        """Create every size x colour of one design in one go: body = product fields + sizes[] + colors[]."""
        s = self.get_serializer(data=request.data)
        s.is_valid(raise_exception=True)
        data, tr, _bc, _conv = self._split(s.validated_data)
        sizes = request.data.get("sizes") or []
        colors = request.data.get("colors") or []
        if not isinstance(sizes, list) or not isinstance(colors, list):
            raise ValidationError({"sizes": "Send sizes and colours as lists."})
        products = services.create_variants(self.tenant, data, [str(x) for x in sizes], [str(x) for x in colors],
                                            translations=tr, request=request)
        qs = _product_queryset(self.tenant.organization).filter(pk__in=[p.pk for p in products]).order_by("sku")
        return Response(self.get_serializer(qs, many=True).data, status=201)

    @extend_schema(
        parameters=[ORG_PARAM, OpenApiParameter("code", str, required=True)], responses=ProductSerializer
    )
    @action(detail=False, methods=["get"])
    def lookup(self, request):
        """Resolve a scanned barcode or typed SKU. Returns the unit implied by a pack barcode."""
        from apps.hardware.services import parse_scale_barcode

        code = request.query_params.get("code", "")
        org = self.tenant.organization
        product, unit = services.lookup(org, code)
        weighed = None
        serial = None
        if product is None:
            # A scanned IMEI / serial number: sell that exact unit.
            from apps.inventory.services import find_serial

            hit = find_serial(org, code, store=self.tenant.store)
            if hit is not None:
                product, serial = hit.product, hit.batch_no
        if product is None:
            # A sticker from a label-printing scale carries the item code + weight/price inside the barcode
            weighed = parse_scale_barcode(org, code)
            if weighed is None:
                raise NotFound("No product matches this code.")
            product = weighed.product
        data = self.get_serializer(_product_queryset(org).get(pk=product.pk)).data
        data["scanned_unit"] = str(unit.pk) if unit else None
        data["scanned_quantity"] = str(weighed.quantity) if weighed else None
        data["scanned_price"] = str(weighed.price) if weighed and weighed.price is not None else None
        data["scanned_serial"] = serial
        return Response(data)

    @extend_schema(parameters=[ORG_PARAM], responses=PriceHistorySerializer(many=True))
    @action(detail=True, methods=["get"], url_path="price-history")
    def price_history(self, request, pk=None):
        product = self.get_object()
        rows = product.price_history.select_related("changed_by", "store")[:200]
        data = PriceHistorySerializer(rows, many=True).data
        if not ({"catalog.manage", "purchase.view", "report.financial"} & self.tenant.permissions):
            data = [r for r in data if r["field"] != "purchase_price"]
        return Response(data)

    @extend_schema(
        parameters=[ORG_PARAM],
        request=StoreProductSettingsSerializer,
        responses=StoreProductSettingsSerializer(many=True),
    )
    @action(detail=True, methods=["get", "put"], url_path=r"store-settings(?:/(?P<store_id>[0-9a-f-]{36}))?")
    def store_settings(self, request, pk=None, store_id=None):
        product = self.get_object()
        if request.method == "GET":
            qs = product.store_settings.filter(store__in=self.tenant.accessible_stores())
            return Response(StoreProductSettingsSerializer(qs, many=True).data)
        store = self.tenant.accessible_stores().filter(pk=store_id).first()
        if store is None:
            raise NotFound("Store not found.")
        if "catalog.manage" not in self.tenant.permissions_for_store(store):
            raise ServiceError(
                "You cannot change prices in this store.", code="permission_denied", status_code=403
            )
        s = StoreProductSettingsSerializer(data=request.data, partial=True)
        s.is_valid(raise_exception=True)
        obj = services.set_store_settings(self.tenant, store, product, s.validated_data, request=request)
        return Response(StoreProductSettingsSerializer(obj).data)

    @extend_schema(
        parameters=[ORG_PARAM],
        request={
            "multipart/form-data": {
                "type": "object",
                "properties": {"image": {"type": "string", "format": "binary"}},
            }
        },
        responses=ProductSerializer,
    )
    @action(detail=True, methods=["post"], parser_classes=[MultiPartParser, FormParser])
    def image(self, request, pk=None):
        product = self.get_object()
        field = serializers.ImageField()
        try:
            upload = field.run_validation(request.FILES.get("image"))
        except serializers.ValidationError as e:
            raise ValidationError({"image": e.detail}) from None
        if upload.size > 2 * 1024 * 1024:
            raise ValidationError({"image": ["Image must be 2 MB or smaller."]})
        product.image.save(upload.name, upload, save=True)
        return Response(self.get_serializer(product).data)

    @extend_schema(
        parameters=[
            ORG_PARAM,
            OpenApiParameter("commit", OpenApiTypes.BOOL, description="false = validate only (default)"),
        ],
        request={
            "multipart/form-data": {
                "type": "object",
                "properties": {"file": {"type": "string", "format": "binary"}},
            }
        },
        responses=ImportResultSerializer,
    )
    @action(detail=False, methods=["post"], url_path="import", parser_classes=[MultiPartParser, FormParser])
    def import_products(self, request):
        upload = request.FILES.get("file")
        if upload is None:
            raise ValidationError({"file": ["Choose a CSV or XLSX file."]})
        commit = str(request.query_params.get("commit", "false")).lower() in ("1", "true", "yes")
        result = importer.run_import(self.tenant, upload, commit=commit, request=request)
        return Response(result, status=status.HTTP_200_OK)

    @extend_schema(
        parameters=[ORG_PARAM, OpenApiParameter("format", str, enum=["csv", "xlsx"])],
        responses={(200, "text/csv"): OpenApiTypes.BINARY},
    )
    @action(detail=False, methods=["get"])
    def export(self, request):
        fmt = request.query_params.get("format", "csv")
        if fmt not in ("csv", "xlsx"):
            raise ValidationError({"format": ["Use csv or xlsx."]})
        products = self.filter_queryset(self.get_queryset()).select_related("category__parent")
        body, content_type = importer.export_file(products, fmt)
        resp = HttpResponse(body, content_type=content_type)
        stamp = timezone.localtime().strftime("%Y%m%d-%H%M")
        resp["Content-Disposition"] = f'attachment; filename="products-{stamp}.{fmt}"'
        return resp

    @extend_schema(parameters=[ORG_PARAM], responses={(200, "text/csv"): OpenApiTypes.BINARY})
    @action(detail=False, methods=["get"], url_path="import-template")
    def import_template(self, request):
        body, content_type = importer.export_file([], "csv")
        resp = HttpResponse(body, content_type=content_type)
        resp["Content-Disposition"] = 'attachment; filename="product-import-template.csv"'
        return resp
