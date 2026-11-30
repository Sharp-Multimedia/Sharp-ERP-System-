from rest_framework import serializers

from .models import (
    Campaign,
    CampaignRecipient,
    ChatMessage,
    Conversation,
    MessageLog,
    MessageTemplate,
    WhatsAppSettings,
)


class WhatsAppSettingsSerializer(serializers.ModelSerializer):
    access_token = serializers.CharField(write_only=True, required=False, allow_blank=True)
    has_token = serializers.SerializerMethodField()
    api_ready = serializers.BooleanField(read_only=True)
    default_bill_message = serializers.SerializerMethodField()
    embedded_signup = serializers.SerializerMethodField()
    app_secret = serializers.CharField(write_only=True, required=False, allow_blank=True)
    has_app_secret = serializers.SerializerMethodField()
    webhook_url = serializers.SerializerMethodField()

    class Meta:
        model = WhatsAppSettings
        fields = [
            "mode", "bill_message", "default_bill_message", "auto_send_bills", "phone_number_id", "business_account_id",
            "access_token", "has_token", "bill_template", "template_language", "api_ready", "last_error",
            "connected_via", "connected_at", "display_phone_number", "verified_name", "quality_rating", "embedded_signup",
            "app_secret", "has_app_secret", "webhook_url", "webhook_verify_token",
        ]
        read_only_fields = ["last_error", "connected_via", "connected_at", "display_phone_number", "verified_name",
                            "quality_rating", "webhook_verify_token"]

    def get_has_app_secret(self, obj) -> bool:
        return bool(obj.app_secret)

    def get_webhook_url(self, obj) -> str:
        request = self.context.get("request")
        path = "/api/v1/whatsapp/webhook/"
        return request.build_absolute_uri(path) if request else path

    def get_has_token(self, obj) -> bool:
        return bool(obj.access_token)

    def get_embedded_signup(self, obj) -> dict | None:
        from .services import embedded_signup_config

        return embedded_signup_config()

    def get_default_bill_message(self, obj) -> str:
        from .services import default_bill_message

        return default_bill_message(obj.organization)

    def validate(self, attrs):
        # A blank token in the form means "keep the saved one".
        if "app_secret" in attrs:
            attrs["app_secret"] = attrs["app_secret"].strip()
            if not attrs["app_secret"]:
                attrs.pop("app_secret")
        if "access_token" in attrs:
            # Pasted tokens often carry spaces/newlines or a "Bearer " prefix; Meta then answers "Authentication Error".
            token = "".join(attrs["access_token"].split())
            token = token[6:] if token.lower().startswith("bearer") else token
            if token:
                attrs["access_token"] = token
            else:
                attrs.pop("access_token")
        for f in ("phone_number_id", "business_account_id", "bill_template"):
            if f in attrs:
                attrs[f] = attrs[f].strip()
        return attrs


class MessageTemplateSerializer(serializers.ModelSerializer):
    LOCKED = ("message", "template_name", "category", "language", "header_type", "header_text", "footer", "buttons")
    slots = serializers.SerializerMethodField()
    has_header_image = serializers.SerializerMethodField()

    class Meta:
        model = MessageTemplate
        fields = ["id", "name", "message", "template_name", "category", "language", "header_type", "header_text",
                  "has_header_image", "footer",
                  "buttons", "variables", "slots", "meta_id", "meta_status", "meta_reason", "submitted_at",
                  "created_at", "updated_at"]
        read_only_fields = ["id", "meta_id", "meta_status", "meta_reason", "submitted_at", "created_at", "updated_at"]

    def get_has_header_image(self, obj) -> bool:
        return bool(obj.header_image)

    def get_slots(self, obj) -> int:
        from .meta_templates import slot_count

        return slot_count(obj)

    def validate_template_name(self, v):
        from .meta_templates import META_NAME_RE

        v = v.strip()
        if v and not META_NAME_RE.match(v):
            raise serializers.ValidationError("Use only lowercase letters, numbers and _ (e.g. diwali_offer).")
        return v

    def validate_variables(self, v):
        from .meta_templates import VARIABLES

        if not isinstance(v, list) or any(x not in VARIABLES for x in v):
            raise serializers.ValidationError("Each placeholder must be one of: " + ", ".join(VARIABLES) + ".")
        return v

    def validate(self, attrs):
        from .meta_templates import validate_parts

        inst = self.instance
        if inst is not None and inst.meta_status in (MessageTemplate.MetaStatus.PENDING, MessageTemplate.MetaStatus.APPROVED):
            changed = [f for f in self.LOCKED if f in attrs and attrs[f] != getattr(inst, f)]
            if changed:
                raise serializers.ValidationError(
                    {changed[0]: ["This template is with Meta and cannot be changed. Create a new template instead."]})

        def val(f, default=""):
            return attrs.get(f, getattr(inst, f) if inst is not None else default)

        errors = validate_parts(message=val("message"), header_type=val("header_type"), header_text=val("header_text"),
                                footer=val("footer"), buttons=val("buttons", []))
        if errors:
            raise serializers.ValidationError(errors)
        return attrs

    def validate_name(self, v):
        v = v.strip()
        if not v:
            raise serializers.ValidationError("Give the template a name.")
        return v

    def validate_message(self, v):
        if len(v.strip()) < 5:
            raise serializers.ValidationError("Write the message to send.")
        return v


class CampaignSerializer(serializers.ModelSerializer):
    total = serializers.IntegerField(read_only=True)
    sent = serializers.IntegerField(read_only=True)
    failed = serializers.IntegerField(read_only=True)
    skipped = serializers.IntegerField(read_only=True)
    delivered = serializers.IntegerField(read_only=True)
    read = serializers.IntegerField(read_only=True)
    replied = serializers.IntegerField(read_only=True)
    template = serializers.PrimaryKeyRelatedField(queryset=MessageTemplate.objects.none(), required=False, allow_null=True)
    template_title = serializers.CharField(source="template.name", read_only=True, default="")
    # Imported audience (audience = "upload"): the cleaned list from the import preview.
    contacts = serializers.ListField(child=serializers.DictField(), write_only=True, required=False, max_length=5000)
    consent_confirmed = serializers.BooleanField(write_only=True, required=False, default=False)

    class Meta:
        model = Campaign
        fields = ["id", "name", "audience", "audience_days", "message", "template_name", "template", "template_title",
                  "status", "total", "sent", "delivered", "read", "replied", "failed", "skipped", "created_at", "contacts",
                  "consent_confirmed"]
        read_only_fields = ["id", "status", "created_at"]

    def get_fields(self):
        fields = super().get_fields()
        tenant = self.context.get("tenant")
        if tenant is not None:  # only this business's templates can be picked
            fields["template"].queryset = MessageTemplate.objects.filter(organization=tenant.organization)
        return fields

    def validate_message(self, v):
        if len(v.strip()) < 5:
            raise serializers.ValidationError("Write the message to send.")
        return v

    def validate(self, attrs):
        if attrs.get("audience") == Campaign.Audience.UPLOAD:
            if not attrs.get("contacts"):
                raise serializers.ValidationError({"contacts": ["Upload a contact list first."]})
            if not attrs.get("consent_confirmed"):
                raise serializers.ValidationError(
                    {"consent_confirmed": ["Confirm that these contacts agreed to get WhatsApp messages from you."]})
        return attrs


class RecipientSerializer(serializers.ModelSerializer):
    url = serializers.SerializerMethodField()

    class Meta:
        model = CampaignRecipient
        fields = ["id", "name", "phone", "message", "status", "error", "sent_at", "delivered_at", "read_at", "replied_at", "url"]

    def get_url(self, obj) -> str:
        from .services import wa_link

        return wa_link(obj.phone, obj.message)


class MessageLogSerializer(serializers.ModelSerializer):
    invoice_number = serializers.CharField(source="invoice.number", read_only=True, default="")

    class Meta:
        model = MessageLog
        fields = ["id", "kind", "method", "status", "phone", "body", "invoice", "invoice_number", "error", "created_at"]


class ConversationSerializer(serializers.ModelSerializer):
    customer_name = serializers.CharField(source="customer.name", read_only=True, default="")
    assigned_name = serializers.CharField(source="assigned_to.full_name", read_only=True, default="")
    window_open = serializers.SerializerMethodField()
    window_ends_at = serializers.SerializerMethodField()
    # The newest message (annotated in the inbox list) so the list can show ticks / a template icon.
    last_direction = serializers.CharField(read_only=True, default="")
    last_status = serializers.CharField(read_only=True, default="")
    last_kind = serializers.CharField(read_only=True, default="")

    class Meta:
        model = Conversation
        fields = ["id", "phone", "name", "customer", "customer_name", "status", "assigned_to", "assigned_name",
                  "last_message_at", "last_message_preview", "last_inbound_at", "unread_count", "window_open",
                  "window_ends_at", "last_direction", "last_status", "last_kind"]
        read_only_fields = fields

    def get_window_open(self, obj) -> bool:
        from .inbox import window_open

        return window_open(obj)

    def get_window_ends_at(self, obj):
        from .inbox import WINDOW

        return obj.last_inbound_at + WINDOW if obj.last_inbound_at else None


class ChatMessageSerializer(serializers.ModelSerializer):
    sent_by = serializers.CharField(source="created_by.full_name", read_only=True, default="")

    class Meta:
        model = ChatMessage
        fields = ["id", "direction", "kind", "body", "status", "error", "sent_by", "created_at"]
        read_only_fields = fields
