from rest_framework import serializers

from .models import Campaign, CampaignRecipient, MessageLog, WhatsAppSettings


class WhatsAppSettingsSerializer(serializers.ModelSerializer):
    access_token = serializers.CharField(write_only=True, required=False, allow_blank=True)
    has_token = serializers.SerializerMethodField()
    api_ready = serializers.BooleanField(read_only=True)
    default_bill_message = serializers.SerializerMethodField()

    class Meta:
        model = WhatsAppSettings
        fields = [
            "mode", "bill_message", "default_bill_message", "auto_send_bills", "phone_number_id", "business_account_id",
            "access_token", "has_token", "bill_template", "template_language", "api_ready", "last_error",
        ]
        read_only_fields = ["last_error"]

    def get_has_token(self, obj) -> bool:
        return bool(obj.access_token)

    def get_default_bill_message(self, obj) -> str:
        from .services import default_bill_message

        return default_bill_message(obj.organization)

    def validate(self, attrs):
        # A blank token in the form means "keep the saved one".
        if "access_token" in attrs and not attrs["access_token"].strip():
            attrs.pop("access_token")
        return attrs


class CampaignSerializer(serializers.ModelSerializer):
    total = serializers.IntegerField(read_only=True)
    sent = serializers.IntegerField(read_only=True)
    failed = serializers.IntegerField(read_only=True)
    skipped = serializers.IntegerField(read_only=True)

    class Meta:
        model = Campaign
        fields = ["id", "name", "audience", "audience_days", "message", "template_name", "status", "total", "sent",
                  "failed", "skipped", "created_at"]
        read_only_fields = ["id", "status", "created_at"]

    def validate_message(self, v):
        if len(v.strip()) < 5:
            raise serializers.ValidationError("Write the message to send.")
        return v


class RecipientSerializer(serializers.ModelSerializer):
    url = serializers.SerializerMethodField()

    class Meta:
        model = CampaignRecipient
        fields = ["id", "name", "phone", "message", "status", "error", "sent_at", "url"]

    def get_url(self, obj) -> str:
        from .services import wa_link

        return wa_link(obj.phone, obj.message)


class MessageLogSerializer(serializers.ModelSerializer):
    invoice_number = serializers.CharField(source="invoice.number", read_only=True, default="")

    class Meta:
        model = MessageLog
        fields = ["id", "kind", "method", "status", "phone", "body", "invoice", "invoice_number", "error", "created_at"]
