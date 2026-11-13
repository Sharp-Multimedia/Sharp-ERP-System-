from django.contrib.auth import get_user_model, password_validation
from rest_framework import serializers

from apps.tenancy.access import TenantContext
from apps.tenancy.models import BillingCounter, BusinessType
from apps.tenancy.services import subscription_summary

from .models import UserSession

User = get_user_model()


class UserSerializer(serializers.ModelSerializer):
    is_platform_admin = serializers.BooleanField(read_only=True)

    class Meta:
        model = User
        fields = ["id", "email", "full_name", "phone", "preferred_language", "is_platform_admin"]
        read_only_fields = ["id", "email", "is_platform_admin"]


class LoginSerializer(serializers.Serializer):
    email = serializers.EmailField()
    password = serializers.CharField(trim_whitespace=False, write_only=True)


class RegisterSerializer(serializers.Serializer):
    full_name = serializers.CharField(max_length=150)
    email = serializers.EmailField()
    phone = serializers.CharField(max_length=20, required=False, allow_blank=True)
    password = serializers.CharField(trim_whitespace=False, write_only=True)
    organization_name = serializers.CharField(max_length=150)
    business_type = serializers.ChoiceField(choices=BusinessType.choices, default=BusinessType.GROCERY)
    preferred_language = serializers.ChoiceField(choices=User.Language.choices, default="en")

    def validate(self, attrs):
        candidate = User(email=attrs["email"], full_name=attrs["full_name"])
        password_validation.validate_password(attrs["password"], candidate)
        return attrs


class PasswordChangeSerializer(serializers.Serializer):
    current_password = serializers.CharField(trim_whitespace=False, write_only=True)
    new_password = serializers.CharField(trim_whitespace=False, write_only=True)

    def validate_current_password(self, value):
        if not self.context["request"].user.check_password(value):
            raise serializers.ValidationError("Current password is incorrect.")
        return value

    def validate_new_password(self, value):
        password_validation.validate_password(value, self.context["request"].user)
        return value


class PasswordResetRequestSerializer(serializers.Serializer):
    email = serializers.EmailField()


class PasswordResetConfirmSerializer(serializers.Serializer):
    uid = serializers.CharField()
    token = serializers.CharField()
    new_password = serializers.CharField(trim_whitespace=False, write_only=True)


class UserSessionSerializer(serializers.ModelSerializer):
    is_current = serializers.SerializerMethodField()

    class Meta:
        model = UserSession
        fields = ["id", "ip_address", "user_agent", "created_at", "last_seen_at", "is_current"]

    def get_is_current(self, obj) -> bool:
        return obj.session_key == self.context["request"].session.session_key


def membership_payload(membership):
    """What the client needs to build its permission-aware UI. Authorization is still
    enforced server-side on every request."""
    ctx = TenantContext(membership=membership, permissions=membership.role.effective_permissions())
    stores = [
        {"id": str(s.pk), "name": s.name, "code": s.code, "permissions": sorted(ctx.permissions_for_store(s))}
        for s in ctx.accessible_stores().filter(is_active=True).order_by("name")
    ]
    org = membership.organization
    return {
        "id": str(membership.pk),
        "organization": {"id": str(org.pk), "name": org.name, "slug": org.slug, "business_type": org.business_type,
                         "subscription": subscription_summary(org)},
        "role": {"id": str(membership.role.pk), "code": membership.role.code, "name": membership.role.name},
        "all_stores": membership.all_stores or membership.role.is_owner,
        "permissions": sorted(ctx.permissions),
        "stores": stores,
        # Counters this user bills on (counter login). Only these users get the POS screen.
        "counters": [
            {"id": str(c.pk), "code": c.code, "name": c.name, "store": str(c.store_id)}
            for c in BillingCounter.objects.filter(
                organization=org, assigned_user=membership.user, is_active=True, store__is_active=True
            ).order_by("code")
        ],
    }


class MembershipSummarySerializer(serializers.Serializer):
    """Schema-only description of membership_payload()."""

    id = serializers.UUIDField()
    organization = serializers.DictField()
    role = serializers.DictField()
    all_stores = serializers.BooleanField()
    permissions = serializers.ListField(child=serializers.CharField())
    stores = serializers.ListField(child=serializers.DictField())
    counters = serializers.ListField(child=serializers.DictField())


class MeSerializer(serializers.Serializer):
    user = UserSerializer()
    memberships = MembershipSummarySerializer(many=True)
