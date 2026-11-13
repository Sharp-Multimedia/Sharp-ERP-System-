from django.db import transaction
from drf_spectacular.utils import extend_schema, extend_schema_view
from rest_framework import mixins, serializers, viewsets
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.audit import services as audit
from apps.tenancy.views import ORG_PARAM, TenantAPIMixin

from .models import LabelTemplate, ScaleConfig, default_label_fields

LABEL_FIELDS = set(default_label_fields())


class LabelTemplateSerializer(serializers.ModelSerializer):
    class Meta:
        model = LabelTemplate
        fields = ["id", "name", "width_mm", "height_mm", "columns", "gap_mm", "margin_mm", "font_size", "symbology",
                  "fields", "is_default", "created_at"]
        read_only_fields = ["id", "created_at"]

    def validate_fields(self, value):
        if not isinstance(value, dict) or not set(value) <= LABEL_FIELDS:
            raise serializers.ValidationError(f"Allowed keys: {', '.join(sorted(LABEL_FIELDS))}.")
        return {**default_label_fields(), **{k: bool(v) for k, v in value.items()}}

    def validate(self, attrs):
        for f, lo, hi in (("width_mm", 15, 210), ("height_mm", 10, 297), ("columns", 1, 6)):
            if f in attrs and not lo <= attrs[f] <= hi:
                raise serializers.ValidationError({f: [f"Must be between {lo} and {hi}."]})
        return attrs


@extend_schema_view(
    list=extend_schema(parameters=[ORG_PARAM]),
    create=extend_schema(parameters=[ORG_PARAM]),
    partial_update=extend_schema(parameters=[ORG_PARAM]),
    destroy=extend_schema(parameters=[ORG_PARAM]),
)
class LabelTemplateViewSet(
    TenantAPIMixin, mixins.ListModelMixin, mixins.CreateModelMixin, mixins.UpdateModelMixin,
    mixins.DestroyModelMixin, viewsets.GenericViewSet,
):
    queryset = LabelTemplate.objects.none()
    serializer_class = LabelTemplateSerializer
    pagination_class = None
    # Its own permission, so counter logins (which need catalog.view for POS) don't get label printing
    required_permissions = {"read": "label.print", "write": "label.print"}
    http_method_names = ["get", "post", "patch", "delete", "head", "options"]

    def get_tenant_queryset(self):
        return LabelTemplate.objects.filter(organization=self.tenant.organization)

    @transaction.atomic
    def perform_create(self, serializer):
        org = self.tenant.organization
        first = not LabelTemplate.objects.filter(organization=org).exists()
        default = serializer.validated_data.get("is_default") or first
        if default:
            LabelTemplate.objects.filter(organization=org).update(is_default=False)
        serializer.save(organization=org, is_default=default)

    @transaction.atomic
    def perform_update(self, serializer):
        if serializer.validated_data.get("is_default"):
            LabelTemplate.objects.filter(organization=self.tenant.organization).update(is_default=False)
        serializer.save()


class ScaleConfigSerializer(serializers.ModelSerializer):
    class Meta:
        model = ScaleConfig
        exclude = ["id", "organization", "created_at", "updated_at"]

    def validate_embedded_prefixes(self, v):
        parts = [p.strip() for p in v.split(",") if p.strip()]
        if not parts or not all(p.isdigit() and 1 <= len(p) <= 3 for p in parts):
            raise serializers.ValidationError("Comma-separated digits, e.g. 21,22,23.")
        return ",".join(parts)

    def validate(self, attrs):
        item = attrs.get("item_code_length", getattr(self.instance, "item_code_length", 5))
        if not 3 <= item <= 7:
            raise serializers.ValidationError({"item_code_length": ["Between 3 and 7 digits."]})
        if attrs.get("baud_rate") and attrs["baud_rate"] not in (1200, 2400, 4800, 9600, 19200, 38400, 57600, 115200):
            raise serializers.ValidationError({"baud_rate": ["Choose a standard baud rate."]})
        return attrs


class ScaleConfigView(TenantAPIMixin, APIView):
    """GET: anyone billing (POS needs it). PATCH: owners/managers."""

    required_permissions = {"get": "pos.sell", "patch": "device.manage"}

    def _config(self):
        cfg, _ = ScaleConfig.objects.get_or_create(organization=self.tenant.organization)
        return cfg

    @extend_schema(parameters=[ORG_PARAM], responses=ScaleConfigSerializer)
    def get(self, request):
        return Response(ScaleConfigSerializer(self._config()).data)

    @extend_schema(parameters=[ORG_PARAM], request=ScaleConfigSerializer, responses=ScaleConfigSerializer)
    def patch(self, request):
        cfg = self._config()
        s = ScaleConfigSerializer(cfg, data=request.data, partial=True)
        s.is_valid(raise_exception=True)
        changes = audit.diff(cfg, s.validated_data)
        s.save()
        if changes:
            audit.record("hardware.scale_config", request=request, organization=self.tenant.organization, entity=cfg,
                         summary="Weighing scale settings changed", changes=changes)
        return Response(s.data)
