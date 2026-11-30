from django.contrib import admin

from .models import Campaign, MessageLog, MessageTemplate, WhatsAppSettings


@admin.register(WhatsAppSettings)
class WhatsAppSettingsAdmin(admin.ModelAdmin):
    list_display = ["organization", "mode", "auto_send_bills", "phone_number_id", "last_error"]
    exclude = ["access_token"]


@admin.register(Campaign)
class CampaignAdmin(admin.ModelAdmin):
    list_display = ["name", "organization", "audience", "status", "created_at"]


@admin.register(MessageLog)
class MessageLogAdmin(admin.ModelAdmin):
    list_display = ["created_at", "organization", "kind", "method", "status", "phone"]
    list_filter = ["kind", "status", "method"]


@admin.register(MessageTemplate)
class MessageTemplateAdmin(admin.ModelAdmin):
    list_display = ["name", "organization", "template_name", "updated_at"]
