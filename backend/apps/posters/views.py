from django.db.models import Count, Q
from django.http import FileResponse, HttpResponse
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiParameter, extend_schema, extend_schema_view
from rest_framework import serializers as drf_serializers
from rest_framework import viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import NotFound, PermissionDenied, ValidationError
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.tenancy.models import Organization
from apps.tenancy.platform_views import IsPlatformAdmin
from apps.tenancy.views import ORG_PARAM, TenantAPIMixin

from . import services
from .models import AspectRatio, Festival, FestivalPoster, PosterTemplate, Scope
from .serializers import (
    AutoGenerateSerializer,
    FestivalPosterSerializer,
    FestivalSerializer,
    PosterBrandSettingsSerializer,
    PosterTemplateSerializer,
)

ORG_FILTER_PARAM = OpenApiParameter(
    "organization_id", OpenApiTypes.UUID, OpenApiParameter.QUERY, required=False,
    description="Optional organization id for platform admin preview/generation.",
)


def _validate_image_upload(request, field="image"):
    try:
        upload = drf_serializers.ImageField().run_validation(request.FILES.get(field))
    except drf_serializers.ValidationError as e:
        raise ValidationError({field: e.detail}) from None
    if upload.size > 5 * 1024 * 1024:
        raise ValidationError({field: ["Image must be 5 MB or smaller."]})
    ext = (upload.name.rsplit(".", 1)[-1] if "." in upload.name else "").lower()
    if ext not in ("jpg", "jpeg", "png", "webp"):
        raise ValidationError({field: ["Use a PNG, JPG, or WEBP image."]})
    return upload


def _serve_image_field(field_file, fallback_name="image.png"):
    if not field_file:
        raise NotFound("No image uploaded.")
    name = (field_file.name or fallback_name).lower()
    content_type = "image/png" if name.endswith(".png") else "image/webp" if name.endswith(".webp") else "image/jpeg"
    return FileResponse(field_file.open("rb"), content_type=content_type)


def _resolve_platform_target(request):
    raw_org_id = request.query_params.get("organization_id") or (
        request.data.get("organization_id") if isinstance(request.data, dict) else None
    )
    if not raw_org_id:
        return Scope.PLATFORM, None
    org = Organization.objects.filter(pk=raw_org_id).first()
    if org is None:
        raise NotFound("Business not found.")
    return Scope.ORGANIZATION, org


class _BaseFestivalViewSet(viewsets.ModelViewSet):
    queryset = Festival.objects.none()
    serializer_class = FestivalSerializer
    pagination_class = None
    http_method_names = ["get", "post", "patch", "delete", "head", "options"]

    def _scope_args(self):
        raise NotImplementedError

    def get_scoped_queryset(self):
        services.ensure_catalog_seeded()
        scope, org = self._scope_args()
        tpl_filter = (
            Q(templates__organization__isnull=True, templates__is_published=True) | Q(templates__organization=org)
            if org is not None
            else Q(templates__organization__isnull=True)
        )
        return (
            services.visible_festivals_queryset(scope, organization=org)
            .annotate(template_count=Count("templates", filter=tpl_filter, distinct=True))
            .order_by("festival_date", "name")
        )

    def perform_create(self, serializer):
        _, org = self._scope_args()
        fest = services.create_custom_festival(
            serializer.validated_data,
            organization=org,
            created_by=self.request.user,
        )
        serializer.instance = fest

    def perform_update(self, serializer):
        inst = serializer.instance
        _, org = self._scope_args()
        if inst.is_system and org is not None:
            raise PermissionDenied("System festivals cannot be edited by a business.")
        serializer.save()

    def perform_destroy(self, instance):
        _, org = self._scope_args()
        if instance.is_system:
            raise PermissionDenied("Built-in festivals cannot be deleted.")
        if org is not None and instance.organization_id != org.pk:
            raise PermissionDenied("You cannot delete another business's festival.")
        instance.delete()


class _BaseTemplateViewSet(viewsets.ModelViewSet):
    queryset = PosterTemplate.objects.none()
    serializer_class = PosterTemplateSerializer
    pagination_class = None
    http_method_names = ["get", "post", "patch", "delete", "head", "options"]

    def _scope_args(self):
        raise NotImplementedError

    def get_scoped_queryset(self):
        services.ensure_catalog_seeded()
        scope, org = self._scope_args()
        fest_id = self.request.query_params.get("festival")
        qs = services.visible_templates_queryset(scope, organization=org, festival_id=fest_id)
        variant = self.request.query_params.get("style_variant")
        if variant:
            qs = qs.filter(style_variant=variant)
        return qs

    def perform_create(self, serializer):
        _, org = self._scope_args()
        tpl = services.create_custom_template(
            serializer.validated_data,
            organization=org,
            created_by=self.request.user,
        )
        serializer.instance = tpl

    def perform_update(self, serializer):
        inst = serializer.instance
        _, org = self._scope_args()
        if inst.is_system and org is not None:
            raise PermissionDenied("Built-in templates cannot be edited directly. Clone or create a custom template.")
        if org is not None and inst.organization_id != org.pk:
            raise PermissionDenied("You cannot edit this template.")
        serializer.save()

    def perform_destroy(self, instance):
        _, org = self._scope_args()
        if instance.is_system:
            raise PermissionDenied("Built-in templates cannot be deleted.")
        if org is not None and instance.organization_id != org.pk:
            raise PermissionDenied("You cannot delete this template.")
        instance.delete()


class _BasePosterViewSet(viewsets.ModelViewSet):
    queryset = FestivalPoster.objects.none()
    serializer_class = FestivalPosterSerializer
    pagination_class = None
    http_method_names = ["get", "post", "patch", "delete", "head", "options"]

    def _scope_args(self):
        raise NotImplementedError

    def get_scoped_queryset(self):
        scope, org = self._scope_args()
        if self.action == "list":
            services.auto_sync_posters(scope, organization=org, created_by=self.request.user)
        qs = FestivalPoster.objects.filter(scope=scope, organization=org).select_related("festival", "template")
        fest_id = self.request.query_params.get("festival")
        if fest_id:
            qs = qs.filter(festival_id=fest_id)
        return qs.order_by("festival__festival_date", "-updated_at")

    def perform_create(self, serializer):
        scope, org = self._scope_args()
        fest = serializer.validated_data["festival"]
        tpl = serializer.validated_data["template"]
        if fest.organization_id and (org is None or fest.organization_id != org.pk):
            raise ValidationError({"festival": ["Festival is not available for this account."]})
        if tpl.organization_id and (org is None or tpl.organization_id != org.pk):
            raise ValidationError({"template": ["Template is not available for this account."]})
        brand = services.get_or_create_brand_settings(scope, organization=org)
        serializer.save(
            scope=scope,
            organization=org,
            is_auto_created=False,
            is_customized=True,
            status=FestivalPoster.Status.CUSTOMIZED,
            created_by=self.request.user,
            brand_name=serializer.validated_data.get("brand_name") or brand.brand_name,
        )

    def perform_update(self, serializer):
        inst = serializer.instance
        _, org = self._scope_args()
        if org is not None and inst.organization_id != org.pk:
            raise PermissionDenied("You cannot edit this poster.")
        status_val = serializer.validated_data.get("status") or FestivalPoster.Status.CUSTOMIZED
        serializer.save(is_customized=True, status=status_val)

    @extend_schema(request=None, responses=FestivalPosterSerializer)
    @action(detail=True, methods=["get", "post"], parser_classes=[MultiPartParser, FormParser])
    def logo(self, request, pk=None):
        poster = self.get_object()
        if request.method == "GET":
            if poster.logo_image:
                return _serve_image_field(poster.logo_image)
            brand = services.get_or_create_brand_settings(poster.scope, organization=poster.organization)
            return _serve_image_field(brand.logo)
        upload = _validate_image_upload(request, "image")
        if poster.logo_image:
            poster.logo_image.delete(save=False)
        poster.logo_image.save(upload.name, upload, save=False)
        poster.is_customized = True
        poster.status = FestivalPoster.Status.CUSTOMIZED
        poster.save()
        return Response(FestivalPosterSerializer(poster).data)

    @extend_schema(request=None, responses={200: bytes})
    @action(detail=True, methods=["get"])
    def download(self, request, pk=None):
        poster = self.get_object()
        ratio = request.query_params.get("aspect_ratio") or poster.aspect_ratio
        if ratio not in AspectRatio.values:
            ratio = poster.aspect_ratio
        fmt = (request.query_params.get("img_format") or "PNG").upper()
        if fmt not in ("PNG", "JPEG", "JPG"):
            fmt = "PNG"
        data = services.render_poster_image(poster, aspect_ratio=ratio, fmt=fmt)
        ext = "jpg" if fmt in ("JPEG", "JPG") else "png"
        ctype = "image/jpeg" if ext == "jpg" else "image/png"
        resp = HttpResponse(data, content_type=ctype)
        resp["Content-Disposition"] = f'attachment; filename="{poster.festival.slug}-{poster.template.style_variant}.{ext}"'
        return resp

    @extend_schema(request=AutoGenerateSerializer, responses={200: dict})
    @action(detail=False, methods=["post"], url_path="auto-generate")
    def auto_generate(self, request):
        s = AutoGenerateSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        d = s.validated_data
        scope, org = self._scope_args()
        res = services.auto_sync_posters(
            scope,
            organization=org,
            force=d["force"],
            all_templates=d["all_templates"],
            festival_id=d.get("festival"),
            created_by=request.user,
        )
        posters = FestivalPoster.objects.filter(scope=scope, organization=org).select_related("festival", "template").order_by("festival__festival_date", "-updated_at")
        return Response(
            {
                "created": res["created"],
                "updated": res["updated"],
                "total": posters.count(),
                "results": FestivalPosterSerializer(posters, many=True).data,
            }
        )


# ---------------------------------------------------------------------------
# Business / Tenant Admin Endpoints (/api/v1/posters/...)
# ---------------------------------------------------------------------------


@extend_schema_view(
    list=extend_schema(parameters=[ORG_PARAM]),
    retrieve=extend_schema(parameters=[ORG_PARAM]),
    create=extend_schema(parameters=[ORG_PARAM]),
    partial_update=extend_schema(parameters=[ORG_PARAM]),
    destroy=extend_schema(parameters=[ORG_PARAM]),
)
class TenantFestivalViewSet(TenantAPIMixin, _BaseFestivalViewSet):
    required_permissions = {"read": "whatsapp.manage", "write": "whatsapp.manage"}

    def _scope_args(self):
        return Scope.ORGANIZATION, self.tenant.organization

    def get_tenant_queryset(self):
        return self.get_scoped_queryset()


@extend_schema_view(
    list=extend_schema(parameters=[ORG_PARAM]),
    retrieve=extend_schema(parameters=[ORG_PARAM]),
    create=extend_schema(parameters=[ORG_PARAM]),
    partial_update=extend_schema(parameters=[ORG_PARAM]),
    destroy=extend_schema(parameters=[ORG_PARAM]),
)
class TenantPosterTemplateViewSet(TenantAPIMixin, _BaseTemplateViewSet):
    required_permissions = {"read": "whatsapp.manage", "write": "whatsapp.manage"}

    def _scope_args(self):
        return Scope.ORGANIZATION, self.tenant.organization

    def get_tenant_queryset(self):
        return self.get_scoped_queryset()


@extend_schema_view(
    list=extend_schema(parameters=[ORG_PARAM]),
    retrieve=extend_schema(parameters=[ORG_PARAM]),
    create=extend_schema(parameters=[ORG_PARAM]),
    partial_update=extend_schema(parameters=[ORG_PARAM]),
    destroy=extend_schema(parameters=[ORG_PARAM]),
)
class TenantFestivalPosterViewSet(TenantAPIMixin, _BasePosterViewSet):
    required_permissions = {"read": "whatsapp.manage", "write": "whatsapp.manage"}

    def _scope_args(self):
        return Scope.ORGANIZATION, self.tenant.organization

    def get_tenant_queryset(self):
        return self.get_scoped_queryset()

    @extend_schema(parameters=[ORG_PARAM], request=None, responses={200: dict})
    @action(
        detail=True,
        methods=["post"],
        url_path="whatsapp-template",
        parser_classes=[MultiPartParser, FormParser, JSONParser],
    )
    def whatsapp_template(self, request, pk=None):
        poster = self.get_object()
        upload = None
        if "image" in request.FILES:
            upload = _validate_image_upload(request, "image")
        tpl = services.attach_poster_to_whatsapp(
            self.tenant,
            poster,
            template_name=str(request.data.get("template_name") or ""),
            message=str(request.data.get("message") or ""),
            image_file=upload,
            request=request,
        )
        from apps.messaging.serializers import MessageTemplateSerializer

        return Response(
            {
                "poster": FestivalPosterSerializer(poster).data,
                "whatsapp_template": MessageTemplateSerializer(tpl).data,
            }
        )


class TenantPosterSettingsView(TenantAPIMixin, APIView):
    required_permissions = {"get": "whatsapp.manage", "patch": "whatsapp.manage"}

    @extend_schema(parameters=[ORG_PARAM], responses=PosterBrandSettingsSerializer)
    def get(self, request):
        obj = services.get_or_create_brand_settings(Scope.ORGANIZATION, organization=self.tenant.organization)
        return Response(PosterBrandSettingsSerializer(obj).data)

    @extend_schema(parameters=[ORG_PARAM], request=PosterBrandSettingsSerializer, responses=PosterBrandSettingsSerializer)
    def patch(self, request):
        obj = services.get_or_create_brand_settings(Scope.ORGANIZATION, organization=self.tenant.organization)
        s = PosterBrandSettingsSerializer(obj, data=request.data, partial=True)
        s.is_valid(raise_exception=True)
        obj = s.save()
        return Response(PosterBrandSettingsSerializer(obj).data)


class TenantPosterSettingsLogoView(TenantAPIMixin, APIView):
    required_permissions = {"get": "whatsapp.manage", "post": "whatsapp.manage"}
    parser_classes = [MultiPartParser, FormParser]

    @extend_schema(parameters=[ORG_PARAM], responses={200: bytes})
    def get(self, request):
        obj = services.get_or_create_brand_settings(Scope.ORGANIZATION, organization=self.tenant.organization)
        return _serve_image_field(obj.logo)

    @extend_schema(parameters=[ORG_PARAM], request=None, responses=PosterBrandSettingsSerializer)
    def post(self, request):
        obj = services.get_or_create_brand_settings(Scope.ORGANIZATION, organization=self.tenant.organization)
        upload = _validate_image_upload(request, "image")
        if obj.logo:
            obj.logo.delete(save=False)
        obj.logo.save(upload.name, upload, save=True)
        return Response(PosterBrandSettingsSerializer(obj).data)


# ---------------------------------------------------------------------------
# Platform / Super Admin Endpoints (/api/v1/platform/posters/...)
# ---------------------------------------------------------------------------


@extend_schema_view(
    list=extend_schema(parameters=[ORG_FILTER_PARAM]),
)
class PlatformFestivalViewSet(_BaseFestivalViewSet):
    permission_classes = [IsAuthenticated, IsPlatformAdmin]

    def _scope_args(self):
        return _resolve_platform_target(self.request)

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return self.queryset
        return self.get_scoped_queryset()


class PlatformPosterTemplateViewSet(_BaseTemplateViewSet):
    permission_classes = [IsAuthenticated, IsPlatformAdmin]

    def _scope_args(self):
        return _resolve_platform_target(self.request)

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return self.queryset
        return self.get_scoped_queryset()


@extend_schema_view(
    list=extend_schema(parameters=[ORG_FILTER_PARAM]),
)
class PlatformFestivalPosterViewSet(_BasePosterViewSet):
    permission_classes = [IsAuthenticated, IsPlatformAdmin]

    def _scope_args(self):
        return _resolve_platform_target(self.request)

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return self.queryset
        return self.get_scoped_queryset()


class PlatformPosterSettingsView(APIView):
    permission_classes = [IsAuthenticated, IsPlatformAdmin]

    @extend_schema(parameters=[ORG_FILTER_PARAM], responses=PosterBrandSettingsSerializer)
    def get(self, request):
        scope, org = _resolve_platform_target(request)
        obj = services.get_or_create_brand_settings(scope, organization=org)
        return Response(PosterBrandSettingsSerializer(obj).data)

    @extend_schema(parameters=[ORG_FILTER_PARAM], request=PosterBrandSettingsSerializer, responses=PosterBrandSettingsSerializer)
    def patch(self, request):
        scope, org = _resolve_platform_target(request)
        obj = services.get_or_create_brand_settings(scope, organization=org)
        s = PosterBrandSettingsSerializer(obj, data=request.data, partial=True)
        s.is_valid(raise_exception=True)
        obj = s.save()
        return Response(PosterBrandSettingsSerializer(obj).data)


class PlatformPosterSettingsLogoView(APIView):
    permission_classes = [IsAuthenticated, IsPlatformAdmin]
    parser_classes = [MultiPartParser, FormParser]

    @extend_schema(parameters=[ORG_FILTER_PARAM], responses={200: bytes})
    def get(self, request):
        scope, org = _resolve_platform_target(request)
        obj = services.get_or_create_brand_settings(scope, organization=org)
        return _serve_image_field(obj.logo)

    @extend_schema(parameters=[ORG_FILTER_PARAM], request=None, responses=PosterBrandSettingsSerializer)
    def post(self, request):
        scope, org = _resolve_platform_target(request)
        obj = services.get_or_create_brand_settings(scope, organization=org)
        upload = _validate_image_upload(request, "image")
        if obj.logo:
            obj.logo.delete(save=False)
        obj.logo.save(upload.name, upload, save=True)
        return Response(PosterBrandSettingsSerializer(obj).data)
