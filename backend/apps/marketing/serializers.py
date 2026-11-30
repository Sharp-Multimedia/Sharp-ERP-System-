import re

from rest_framework import serializers

from .models import Lead


class VisitSerializer(serializers.Serializer):
    visitor_id = serializers.RegexField(r"^[A-Za-z0-9-]{8,40}$")
    path = serializers.CharField(max_length=200, required=False, allow_blank=True, default="/")
    referrer = serializers.CharField(max_length=500, required=False, allow_blank=True, default="")
    utm_source = serializers.CharField(max_length=60, required=False, allow_blank=True, default="")
    utm_medium = serializers.CharField(max_length=60, required=False, allow_blank=True, default="")
    utm_campaign = serializers.CharField(max_length=100, required=False, allow_blank=True, default="")


class IdentifySerializer(serializers.Serializer):
    visitor_id = serializers.RegexField(r"^[A-Za-z0-9-]{8,40}$")


class LeadCreateSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=120)
    phone = serializers.CharField(max_length=20)
    email = serializers.EmailField(required=False, allow_blank=True, default="")
    business_name = serializers.CharField(max_length=150, required=False, allow_blank=True, default="")
    city = serializers.CharField(max_length=80, required=False, allow_blank=True, default="")
    store_type = serializers.ChoiceField(choices=Lead.StoreType.choices, required=False, allow_blank=True, default="")
    message = serializers.CharField(max_length=1000, required=False, allow_blank=True, default="")
    form = serializers.CharField(max_length=40, required=False, allow_blank=True, default="")
    visitor_id = serializers.CharField(max_length=40, required=False, allow_blank=True, default="")
    referrer = serializers.CharField(max_length=500, required=False, allow_blank=True, default="")
    utm_source = serializers.CharField(max_length=60, required=False, allow_blank=True, default="")
    utm_campaign = serializers.CharField(max_length=100, required=False, allow_blank=True, default="")
    # Honeypot: hidden from people, filled in by spam bots.
    website = serializers.CharField(required=False, allow_blank=True, default="")

    def validate_name(self, value):
        if len(value.strip()) < 2:
            raise serializers.ValidationError("Please enter your name.")
        return value

    def validate_phone(self, value):
        digits = re.sub(r"\D", "", value)
        if len(digits) < 10 or len(digits) > 13:
            raise serializers.ValidationError("Enter a valid 10-digit mobile number.")
        return value


class LeadSerializer(serializers.ModelSerializer):
    class Meta:
        model = Lead
        fields = [
            "id",
            "name",
            "phone",
            "email",
            "business_name",
            "city",
            "store_type",
            "message",
            "form",
            "source",
            "utm_campaign",
            "status",
            "notes",
            "contacted_at",
            "created_at",
        ]
        read_only_fields = [f for f in fields if f not in ("status", "notes")]
