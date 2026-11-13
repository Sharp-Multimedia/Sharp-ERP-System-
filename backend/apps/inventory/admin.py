from django.contrib import admin

from .models import InventoryBalance, InventoryBatch, InventoryMovement


@admin.register(InventoryMovement)
class InventoryMovementAdmin(admin.ModelAdmin):
    list_display = ["created_at", "store", "product", "movement_type", "quantity", "balance_after"]
    list_filter = ["movement_type"]

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False


admin.site.register(InventoryBatch)
admin.site.register(InventoryBalance)
