from django.contrib import admin

from .models import Lead, SiteVisit


@admin.register(Lead)
class LeadAdmin(admin.ModelAdmin):
    list_display = ["name", "phone", "business_name", "city", "store_type", "source", "status", "created_at"]
    list_filter = ["status", "store_type", "source"]
    search_fields = ["name", "phone", "business_name", "city"]


@admin.register(SiteVisit)
class SiteVisitAdmin(admin.ModelAdmin):
    list_display = ["created_at", "path", "source", "device", "utm_campaign"]
    list_filter = ["source", "device"]
