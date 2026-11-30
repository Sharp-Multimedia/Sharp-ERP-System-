from django.contrib import admin

from .models import ShopifyCheckout, ShopifyOrder, ShopifyStore


@admin.register(ShopifyStore)
class ShopifyStoreAdmin(admin.ModelAdmin):
    list_display = ["organization", "shop_domain", "connected_at", "last_webhook_at"]
    exclude = ["access_token", "api_secret"]


@admin.register(ShopifyCheckout)
class ShopifyCheckoutAdmin(admin.ModelAdmin):
    list_display = ["checkout_id", "organization", "name", "phone", "total", "completed_at", "reminder_status"]


@admin.register(ShopifyOrder)
class ShopifyOrderAdmin(admin.ModelAdmin):
    list_display = ["name", "organization", "customer_name", "total", "confirmation_status", "shipped_status"]
