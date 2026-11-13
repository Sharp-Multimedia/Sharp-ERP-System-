from rest_framework import serializers

from apps.core.money import money

from . import services
from .models import Customer


class CustomerSerializer(serializers.ModelSerializer):
    balance = serializers.SerializerMethodField()
    # Purchase stats (annotated by CustomerViewSet; completed bills only)
    bills = serializers.IntegerField(read_only=True, default=0)
    total_spent = serializers.DecimalField(max_digits=14, decimal_places=2, read_only=True, default=0)
    last_visit = serializers.DateTimeField(read_only=True, default=None)

    class Meta:
        model = Customer
        fields = [
            "id",
            "name",
            "phone",
            "email",
            "address",
            "gstin",
            "state_code",
            "preferred_language",
            "credit_allowed",
            "credit_limit",
            "loyalty_points",
            "consent_whatsapp",
            "balance",
            "bills",
            "total_spent",
            "last_visit",
            "is_active",
            "created_at",
        ]
        read_only_fields = ["id", "loyalty_points", "created_at"]

    def get_balance(self, obj):
        annotated = getattr(obj, "balance_due", None)
        return str(money(annotated if annotated is not None else services.balance(obj)))
