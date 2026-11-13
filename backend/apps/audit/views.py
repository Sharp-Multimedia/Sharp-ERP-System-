from drf_spectacular.utils import extend_schema, extend_schema_view
from rest_framework import mixins, viewsets

from apps.tenancy.views import ORG_PARAM, TenantAPIMixin

from .filters import AuditLogFilter
from .models import AuditLog
from .serializers import AuditLogSerializer


@extend_schema_view(
    list=extend_schema(parameters=[ORG_PARAM]), retrieve=extend_schema(parameters=[ORG_PARAM])
)
class AuditLogViewSet(
    TenantAPIMixin, mixins.ListModelMixin, mixins.RetrieveModelMixin, viewsets.GenericViewSet
):
    """Read-only. There is intentionally no write or delete endpoint."""

    queryset = AuditLog.objects.none()
    serializer_class = AuditLogSerializer
    required_permissions = {"read": "audit.view"}
    filterset_class = AuditLogFilter
    search_fields = ["summary", "action", "actor__email", "actor__full_name"]
    ordering_fields = ["created_at", "action"]

    def get_tenant_queryset(self):
        return AuditLog.objects.filter(organization=self.tenant.organization).select_related("actor", "store")
