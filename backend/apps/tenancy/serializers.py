from rest_framework import serializers

from .models import BillingCounter, Device, Membership, Organization, Role, Store, Subscription
from .permissions_registry import PERMISSION_GROUPS


class TenantRelatedField(serializers.PrimaryKeyRelatedField):
    """PK field whose choices are limited to the request's organization, so a client can
    never reference another tenant's rows by guessing IDs."""

    def __init__(self, model, org_field="organization", **kwargs):
        self.model = model
        self.org_field = org_field
        if not kwargs.get("read_only"):
            kwargs["queryset"] = model.objects.none()  # typed for OpenAPI; real set below
        super().__init__(**kwargs)

    def get_queryset(self):
        ctx = self.context.get("tenant")
        if ctx is None:
            return self.model.objects.none()
        return self.model.objects.filter(**{self.org_field: ctx.organization})


class SubscriptionSerializer(serializers.ModelSerializer):
    plan = serializers.SerializerMethodField()

    class Meta:
        model = Subscription
        fields = ["status", "trial_ends_at", "current_period_end", "plan"]

    def get_plan(self, obj) -> dict:
        p = obj.plan
        return {
            "code": p.code,
            "name": p.name,
            "max_stores": p.max_stores,
            "max_users": p.max_users,
            "max_devices": p.max_devices,
        }


class OrganizationSerializer(serializers.ModelSerializer):
    subscription = SubscriptionSerializer(read_only=True)
    usage = serializers.SerializerMethodField()

    class Meta:
        model = Organization
        fields = [
            "id",
            "name",
            "slug",
            "legal_name",
            "gstin",
            "email",
            "phone",
            "address",
            "state_code",
            "default_language",
            "currency",
            "timezone",
            "business_type",
            "created_at",
            "subscription",
            "usage",
        ]
        read_only_fields = ["id", "slug", "currency", "created_at"]

    def get_usage(self, obj) -> dict:
        return {
            "stores": obj.stores.filter(is_active=True).count(),
            "users": obj.memberships.filter(is_active=True).count(),
            "devices": obj.devices.filter(status=Device.Status.ACTIVE).count(),
        }


class CounterUserInputSerializer(serializers.Serializer):
    """Optional login created together with a counter (a cashier limited to that store)."""

    full_name = serializers.CharField(max_length=150)
    email = serializers.EmailField()
    password = serializers.CharField(write_only=True, trim_whitespace=False, min_length=8)


class BillingCounterSerializer(serializers.ModelSerializer):
    store = TenantRelatedField(Store)
    user = CounterUserInputSerializer(write_only=True, required=False)
    assigned_user_name = serializers.CharField(source="assigned_user.full_name", read_only=True, default="")
    assigned_user_email = serializers.CharField(source="assigned_user.email", read_only=True, default="")

    class Meta:
        model = BillingCounter
        fields = [
            "id",
            "store",
            "code",
            "name",
            "is_active",
            "assigned_user",
            "assigned_user_name",
            "assigned_user_email",
            "user",
            "created_at",
        ]
        read_only_fields = ["id", "assigned_user", "created_at"]
        validators = []

    def to_internal_value(self, data):
        return super().to_internal_value(_normalize_code(data))


def _normalize_code(data):
    """Codes are stored uppercase; normalize before model validators run."""
    if hasattr(data, "get") and isinstance(data.get("code"), str):
        data = {**data, "code": data["code"].strip().upper()}
    return data


class CounterInputSerializer(serializers.Serializer):
    code = serializers.CharField(max_length=20)
    name = serializers.CharField(max_length=80)

    def to_internal_value(self, data):
        return super().to_internal_value(_normalize_code(data))


class StoreSerializer(serializers.ModelSerializer):
    counters = BillingCounterSerializer(many=True, read_only=True)
    initial_counters = CounterInputSerializer(many=True, write_only=True, required=False)

    class Meta:
        model = Store
        fields = [
            "id",
            "name",
            "code",
            "store_type",
            "gstin",
            "phone",
            "email",
            "address_line1",
            "address_line2",
            "city",
            "state",
            "state_code",
            "pincode",
            "is_active",
            "allow_negative_stock",
            "block_expired_sales",
            "near_expiry_days",
            "receipt_width",
            "receipt_footer",
            "round_invoice_total",
            "counters",
            "initial_counters",
            "created_at",
        ]
        read_only_fields = ["id", "created_at"]
        # Uniqueness is enforced per organization in the service layer and the database.
        validators = []

    def to_internal_value(self, data):
        return super().to_internal_value(_normalize_code(data))


class RoleSerializer(serializers.ModelSerializer):
    member_count = serializers.SerializerMethodField()
    permissions = serializers.ListField(child=serializers.CharField(), required=False)

    class Meta:
        model = Role
        fields = ["id", "code", "name", "description", "permissions", "is_system", "member_count"]
        read_only_fields = ["id", "is_system"]
        validators = []

    def get_member_count(self, obj) -> int:
        return obj.memberships.filter(is_active=True).count()

    def to_representation(self, obj):
        data = super().to_representation(obj)
        data["permissions"] = sorted(obj.effective_permissions())
        data["is_owner"] = obj.is_owner
        return data


class PermissionGroupSerializer(serializers.Serializer):
    group = serializers.CharField()
    permissions = serializers.ListField(child=serializers.CharField())

    @staticmethod
    def registry():
        return [{"group": g, "permissions": p} for g, p in PERMISSION_GROUPS.items()]


class StoreAccessSerializer(serializers.Serializer):
    store = TenantRelatedField(Store)
    role = TenantRelatedField(Role, required=False, allow_null=True)


class MembershipSerializer(serializers.ModelSerializer):
    email = serializers.EmailField(source="user.email", read_only=True)
    full_name = serializers.CharField(source="user.full_name", read_only=True)
    phone = serializers.CharField(source="user.phone", read_only=True)
    role = TenantRelatedField(Role)
    role_name = serializers.CharField(source="role.name", read_only=True)
    store_access = serializers.SerializerMethodField()

    class Meta:
        model = Membership
        fields = [
            "id",
            "email",
            "full_name",
            "phone",
            "role",
            "role_name",
            "all_stores",
            "is_active",
            "store_access",
            "created_at",
        ]
        read_only_fields = ["id", "created_at"]

    def get_store_access(self, obj) -> list[dict]:
        return [
            {
                "store": str(a.store_id),
                "store_name": a.store.name,
                "role": str(a.role_id) if a.role_id else None,
            }
            for a in obj.store_access.select_related("store").all()
        ]


class MembershipInviteSerializer(serializers.Serializer):
    email = serializers.EmailField()
    full_name = serializers.CharField(max_length=150)
    role = TenantRelatedField(Role)
    all_stores = serializers.BooleanField(default=False)
    store_access = StoreAccessSerializer(many=True, required=False, default=list)


class MembershipUpdateSerializer(serializers.Serializer):
    role = TenantRelatedField(Role, required=False)
    all_stores = serializers.BooleanField(required=False)
    is_active = serializers.BooleanField(required=False)
    store_access = StoreAccessSerializer(many=True, required=False)


class DeviceSerializer(serializers.ModelSerializer):
    store_name = serializers.CharField(source="store.name", read_only=True)
    counter_code = serializers.CharField(source="counter.code", read_only=True, default=None)
    registered_by_name = serializers.CharField(source="registered_by.full_name", read_only=True, default=None)

    class Meta:
        model = Device
        fields = [
            "id",
            "identifier",
            "code",
            "last_invoice_seq",
            "name",
            "store",
            "store_name",
            "counter",
            "counter_code",
            "status",
            "user_agent",
            "registered_by_name",
            "last_seen_at",
            "revoked_at",
            "created_at",
        ]
        read_only_fields = fields


class DeviceRegisterSerializer(serializers.Serializer):
    identifier = serializers.UUIDField()
    name = serializers.CharField(max_length=100)
    store = TenantRelatedField(Store)
    counter = TenantRelatedField(BillingCounter, required=False, allow_null=True)
