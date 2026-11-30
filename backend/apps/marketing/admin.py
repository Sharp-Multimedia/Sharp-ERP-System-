from django.contrib import admin

from .models import KnownVisitor, Lead, SiteVisit


@admin.register(Lead)
class LeadAdmin(admin.ModelAdmin):
    list_display = ["name", "phone", "business_name", "city", "store_type", "source", "status", "created_at"]
    list_filter = ["status", "store_type", "source"]
    search_fields = ["name", "phone", "business_name", "city"]


@admin.register(SiteVisit)
class SiteVisitAdmin(admin.ModelAdmin):
    list_display = ["created_at", "path", "source", "device", "utm_campaign"]
    list_filter = ["source", "device"]


@admin.register(KnownVisitor)
class KnownVisitorAdmin(admin.ModelAdmin):
    list_display = ["name", "kind", "phone", "email", "business_name", "updated_at"]
    list_filter = ["kind"]
    search_fields = ["name", "phone", "email", "business_name", "visitor_id"]
