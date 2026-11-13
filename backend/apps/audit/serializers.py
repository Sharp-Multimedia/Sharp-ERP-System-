from rest_framework import serializers

from .models import AuditLog


class AuditLogSerializer(serializers.ModelSerializer):
    actor_name = serializers.CharField(source="actor.full_name", read_only=True, default=None)
    actor_email = serializers.CharField(source="actor.email", read_only=True, default=None)
    store_name = serializers.CharField(source="store.name", read_only=True, default=None)

    class Meta:
        model = AuditLog
        fields = [
            "id",
            "created_at",
            "action",
            "entity_type",
            "entity_id",
            "summary",
            "changes",
            "actor",
            "actor_name",
            "actor_email",
            "store",
            "store_name",
            "ip_address",
            "request_id",
        ]
        read_only_fields = fields
