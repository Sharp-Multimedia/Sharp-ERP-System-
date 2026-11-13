from django.utils import timezone
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiParameter, extend_schema, extend_schema_view
from rest_framework import mixins, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from . import services
from .access import ORG_HEADER, STORE_HEADER, HasTenantPermission, get_tenant_context
from .models import BillingCounter, Device, Membership, Role, Store, StoreMembership
from .serializers import (
    BillingCounterSerializer,
    CounterUserInputSerializer,
    DeviceRegisterSerializer,
    DeviceSerializer,
    MembershipInviteSerializer,
    MembershipSerializer,
    MembershipUpdateSerializer,
    OrganizationSerializer,
    PermissionGroupSerializer,
    RoleSerializer,
    StoreSerializer,
)

ORG_PARAM = OpenApiParameter(
    ORG_HEADER,
    OpenApiTypes.UUID,
    OpenApiParameter.HEADER,
    required=True,
    description="Active organization id.",
)
STORE_PARAM = OpenApiParameter(
    STORE_HEADER, OpenApiTypes.UUID, OpenApiParameter.HEADER, required=False, description="Active store id."
)


class TenantAPIMixin:
    """Base for tenant-scoped endpoints: resolves and authorizes the tenant on the server."""

    permission_classes = [IsAuthenticated, HasTenantPermission]
    required_permissions: dict = {}
    require_store = False

    @property
    def tenant(self):
        return get_tenant_context(self.request, require_store=self.require_store)

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):  # OpenAPI schema generation
            return self.queryset
        return self.get_tenant_queryset()

    def get_tenant_queryset(self):
        raise NotImplementedError

    def get_serializer_context(self):
        ctx = super().get_serializer_context()
        if not getattr(self, "swagger_fake_view", False):
            ctx["tenant"] = self.tenant
        return ctx


class OrganizationView(TenantAPIMixin, APIView):
    required_permissions = {"get": None, "patch": "org.manage"}

    @extend_schema(parameters=[ORG_PARAM], responses=OrganizationSerializer)
    def get(self, request):
        return Response(OrganizationSerializer(self.tenant.organization).data)

    @extend_schema(parameters=[ORG_PARAM], request=OrganizationSerializer, responses=OrganizationSerializer)
    def patch(self, request):
        s = OrganizationSerializer(self.tenant.organization, data=request.data, partial=True)
        s.is_valid(raise_exception=True)
        org = services.update_organization(self.tenant, s.validated_data, request=request)
        return Response(OrganizationSerializer(org).data)


@extend_schema_view(
    list=extend_schema(parameters=[ORG_PARAM]),
    retrieve=extend_schema(parameters=[ORG_PARAM]),
    create=extend_schema(parameters=[ORG_PARAM]),
    partial_update=extend_schema(parameters=[ORG_PARAM]),
)
class StoreViewSet(
    TenantAPIMixin,
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    mixins.CreateModelMixin,
    mixins.UpdateModelMixin,
    viewsets.GenericViewSet,
):
    """Stores are deactivated, never deleted, because sales and stock history reference them."""

    queryset = Store.objects.none()
    serializer_class = StoreSerializer
    required_permissions = {"read": "store.view", "write": "store.manage"}
    search_fields = ["name", "code", "city"]
    ordering_fields = ["name", "code", "created_at"]
    filterset_fields = ["is_active", "store_type"]
    http_method_names = ["get", "post", "patch", "head", "options"]

    def get_tenant_queryset(self):
        return self.tenant.accessible_stores().prefetch_related("counters")

    def perform_create(self, serializer):
        data = dict(serializer.validated_data)
        counters = data.pop("initial_counters", None)
        store = services.create_store(self.tenant, data, counters=counters, request=self.request)
        m = self.tenant.membership
        if not (m.all_stores or m.role.is_owner):
            StoreMembership.objects.get_or_create(membership=m, store=store)
        serializer.instance = store

    def perform_update(self, serializer):
        data = dict(serializer.validated_data)
        data.pop("initial_counters", None)
        serializer.instance = services.update_store(
            self.tenant, serializer.instance, data, request=self.request
        )


@extend_schema_view(
    list=extend_schema(parameters=[ORG_PARAM]),
    retrieve=extend_schema(parameters=[ORG_PARAM]),
    create=extend_schema(parameters=[ORG_PARAM]),
    partial_update=extend_schema(parameters=[ORG_PARAM]),
)
class BillingCounterViewSet(
    TenantAPIMixin,
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    mixins.CreateModelMixin,
    mixins.UpdateModelMixin,
    viewsets.GenericViewSet,
):
    queryset = BillingCounter.objects.none()
    serializer_class = BillingCounterSerializer
    required_permissions = {"read": "store.view", "write": "counter.manage"}
    filterset_fields = ["store", "is_active"]
    http_method_names = ["get", "post", "patch", "head", "options"]

    def get_tenant_queryset(self):
        return BillingCounter.objects.filter(store__in=self.tenant.accessible_stores()).select_related(
            "store"
        )

    def _check_store(self, store):
        # Authorize against the target store itself, not whichever store the header names.
        if "counter.manage" not in self.tenant.permissions_for_store(store):
            raise PermissionDenied("You do not have permission to manage counters here.")

    def perform_create(self, serializer):
        data = dict(serializer.validated_data)
        store = data.pop("store")
        user = data.pop("user", None)
        self._check_store(store)
        if user is not None and not self.tenant.has("member.manage"):
            raise PermissionDenied("You do not have permission to create users.")
        serializer.instance = services.create_counter(self.tenant, store, data, user=user, request=self.request)

    def perform_update(self, serializer):
        if "store" in serializer.validated_data:
            serializer.validated_data.pop("store")
        serializer.validated_data.pop("user", None)
        serializer.save()

    @extend_schema(parameters=[ORG_PARAM], request=CounterUserInputSerializer, responses=BillingCounterSerializer)
    @action(detail=True, methods=["post"], url_path="login")
    def create_login(self, request, pk=None):
        """Create the cashier login for a counter that has none."""
        counter = self.get_object()
        self._check_store(counter.store)
        if not self.tenant.has("member.manage"):
            raise PermissionDenied("You do not have permission to create users.")
        s = CounterUserInputSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        counter = services.add_counter_login(self.tenant, counter, s.validated_data, request=request)
        return Response(BillingCounterSerializer(counter, context=self.get_serializer_context()).data)


@extend_schema_view(
    list=extend_schema(parameters=[ORG_PARAM]),
    retrieve=extend_schema(parameters=[ORG_PARAM]),
    create=extend_schema(parameters=[ORG_PARAM]),
    partial_update=extend_schema(parameters=[ORG_PARAM]),
    destroy=extend_schema(parameters=[ORG_PARAM]),
)
class RoleViewSet(TenantAPIMixin, viewsets.ModelViewSet):
    queryset = Role.objects.none()
    serializer_class = RoleSerializer
    required_permissions = {"read": "member.view", "write": "role.manage"}
    pagination_class = None
    http_method_names = ["get", "post", "patch", "delete", "head", "options"]

    def get_tenant_queryset(self):
        return Role.objects.filter(organization=self.tenant.organization)

    def perform_create(self, serializer):
        serializer.instance = services.create_role(
            self.tenant, **serializer.validated_data, request=self.request
        )

    def perform_update(self, serializer):
        data = dict(serializer.validated_data)
        data.pop("code", None)  # codes are immutable identifiers
        serializer.instance = services.update_role(
            self.tenant, serializer.instance, data, request=self.request
        )

    def perform_destroy(self, instance):
        services.delete_role(self.tenant, instance, request=self.request)


class PermissionRegistryView(TenantAPIMixin, APIView):
    required_permissions = {"get": None}

    @extend_schema(parameters=[ORG_PARAM], responses=PermissionGroupSerializer(many=True))
    def get(self, request):
        return Response(PermissionGroupSerializer.registry())


@extend_schema_view(
    list=extend_schema(parameters=[ORG_PARAM]),
    retrieve=extend_schema(parameters=[ORG_PARAM]),
)
class MembershipViewSet(
    TenantAPIMixin, mixins.ListModelMixin, mixins.RetrieveModelMixin, viewsets.GenericViewSet
):
    """Members are deactivated rather than deleted to keep the audit trail intact."""

    queryset = Membership.objects.none()
    serializer_class = MembershipSerializer
    required_permissions = {"read": "member.view", "write": "member.manage"}
    search_fields = ["user__email", "user__full_name", "user__phone"]
    filterset_fields = ["is_active", "role"]

    def get_tenant_queryset(self):
        return (
            Membership.objects.filter(organization=self.tenant.organization)
            .select_related("user", "role")
            .prefetch_related("store_access")
        )

    @extend_schema(
        parameters=[ORG_PARAM], request=MembershipInviteSerializer, responses={201: MembershipSerializer}
    )
    def create(self, request):
        s = MembershipInviteSerializer(data=request.data, context=self.get_serializer_context())
        s.is_valid(raise_exception=True)
        m = services.invite_member(self.tenant, **s.validated_data, request=request)
        return Response(self.get_serializer(m).data, status=status.HTTP_201_CREATED)

    @extend_schema(parameters=[ORG_PARAM], request=MembershipUpdateSerializer, responses=MembershipSerializer)
    def partial_update(self, request, pk=None):
        membership = self.get_object()
        s = MembershipUpdateSerializer(data=request.data, context=self.get_serializer_context())
        s.is_valid(raise_exception=True)
        m = services.update_member(self.tenant, membership, dict(s.validated_data), request=request)
        return Response(self.get_serializer(m).data)


@extend_schema_view(
    list=extend_schema(parameters=[ORG_PARAM]),
    retrieve=extend_schema(parameters=[ORG_PARAM]),
)
class DeviceViewSet(
    TenantAPIMixin, mixins.ListModelMixin, mixins.RetrieveModelMixin, viewsets.GenericViewSet
):
    queryset = Device.objects.none()
    serializer_class = DeviceSerializer
    required_permissions = {
        "read": "device.manage",
        "revoke": "device.manage",
        "register": None,
        "heartbeat": None,
    }
    filterset_fields = ["store", "status"]
    search_fields = ["name"]

    def get_tenant_queryset(self):
        return Device.objects.filter(
            organization=self.tenant.organization, store__in=self.tenant.accessible_stores()
        ).select_related("store", "counter", "registered_by")

    @extend_schema(
        parameters=[ORG_PARAM],
        request=DeviceRegisterSerializer,
        responses={200: DeviceSerializer, 201: DeviceSerializer},
    )
    @action(detail=False, methods=["post"])
    def register(self, request):
        """Registers this browser/terminal. Cashiers may register their own POS device."""
        s = DeviceRegisterSerializer(data=request.data, context=self.get_serializer_context())
        s.is_valid(raise_exception=True)
        store_perms = self.tenant.permissions_for_store(s.validated_data["store"])
        if not ({"pos.sell", "device.manage"} & store_perms):
            raise PermissionDenied("You do not have permission to register devices here.")
        device, created = services.register_device(self.tenant, **s.validated_data, request=request)
        return Response(
            DeviceSerializer(device).data, status=status.HTTP_201_CREATED if created else status.HTTP_200_OK
        )

    @extend_schema(parameters=[ORG_PARAM], request=None, responses=DeviceSerializer)
    @action(detail=False, methods=["post"], url_path=r"heartbeat/(?P<identifier>[0-9a-f-]{36})")
    def heartbeat(self, request, identifier=None):
        """Lets a device confirm it is still active (e.g. not revoked)."""
        device = Device.objects.filter(organization=self.tenant.organization, identifier=identifier).first()
        if device is None or device.status != Device.Status.ACTIVE:
            raise PermissionDenied("This device is not registered or has been revoked.")
        Device.objects.filter(pk=device.pk).update(last_seen_at=timezone.now())
        return Response(DeviceSerializer(device).data)

    @extend_schema(parameters=[ORG_PARAM], request=None, responses=DeviceSerializer)
    @action(detail=True, methods=["post"])
    def revoke(self, request, pk=None):
        device = services.revoke_device(self.tenant, self.get_object(), request=request)
        return Response(DeviceSerializer(device).data)
