from django.contrib import admin

from .models import (
    BillingCounter,
    Device,
    Membership,
    Organization,
    Role,
    Store,
    StoreMembership,
    Subscription,
    SubscriptionPlan,
)


@admin.register(SubscriptionPlan)
class SubscriptionPlanAdmin(admin.ModelAdmin):
    list_display = ["name", "code", "monthly_price", "max_stores", "max_users", "max_devices", "is_active"]


class SubscriptionInline(admin.StackedInline):
    model = Subscription
    extra = 0


@admin.register(Organization)
class OrganizationAdmin(admin.ModelAdmin):
    list_display = ["name", "slug", "gstin", "is_active", "created_at"]
    search_fields = ["name", "slug", "gstin", "email"]
    list_filter = ["is_active"]
    inlines = [SubscriptionInline]


@admin.register(Store)
class StoreAdmin(admin.ModelAdmin):
    list_display = ["name", "code", "organization", "store_type", "is_active"]
    search_fields = ["name", "code", "organization__name"]
    list_filter = ["store_type", "is_active"]


@admin.register(Role)
class RoleAdmin(admin.ModelAdmin):
    list_display = ["name", "code", "organization", "is_system"]
    list_filter = ["is_system"]


class StoreMembershipInline(admin.TabularInline):
    model = StoreMembership
    extra = 0


@admin.register(Membership)
class MembershipAdmin(admin.ModelAdmin):
    list_display = ["user", "organization", "role", "all_stores", "is_active"]
    list_filter = ["is_active"]
    search_fields = ["user__email", "organization__name"]
    inlines = [StoreMembershipInline]


admin.site.register(BillingCounter)


@admin.register(Device)
class DeviceAdmin(admin.ModelAdmin):
    list_display = ["name", "organization", "store", "status", "last_seen_at"]
    list_filter = ["status"]
