"""WhatsApp bill messages and marketing campaigns.

Two ways to send, chosen per business:
* manual    - "tap to send": the app builds the message and a wa.me link; staff tap Send in WhatsApp.
              Free, no setup. Nothing leaves the shop's phone without a person pressing Send.
* cloud_api - the business's own Meta WhatsApp Business Cloud API account sends automatically.
              Meta requires pre-approved templates for messages a customer did not start; Meta bills
              the business per message.
Marketing only ever goes to customers with consent_whatsapp = True.
"""

import secrets

from django.conf import settings
from django.db import models

from apps.core.models import OrganizationScopedModel, TimeStampedModel


def _new_verify_token():
    return secrets.token_urlsafe(24)


class PlatformWhatsAppConfig(TimeStampedModel):
    """Our own Meta app (one row for the whole platform), set by the platform admin in the web app.
    Blank values fall back to the META_* environment settings."""

    app_id = models.CharField(max_length=40, blank=True)
    app_secret = models.CharField(max_length=64, blank=True)
    config_id = models.CharField(max_length=40, blank=True, help_text="Facebook Login for Business configuration (Embedded Signup)")
    graph_version = models.CharField(max_length=10, blank=True)
    webhook_verify_token = models.CharField(max_length=40, default=_new_verify_token)
    webhook_verified_at = models.DateTimeField(null=True, blank=True)
    last_webhook_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        verbose_name = "Platform WhatsApp config"

    def __str__(self):
        return f"Meta app {self.app_id or '(env)'}"


class WhatsAppSettings(TimeStampedModel):
    class Mode(models.TextChoices):
        MANUAL = "manual", "Tap to send (free)"
        CLOUD_API = "cloud_api", "WhatsApp Business API (automatic)"

    organization = models.OneToOneField("tenancy.Organization", on_delete=models.CASCADE, related_name="whatsapp")
    mode = models.CharField(max_length=12, choices=Mode.choices, default=Mode.MANUAL)
    bill_message = models.TextField(blank=True, help_text="Tap-to-send bill text. Placeholders: {name} {shop} {bill_no} {amount} {date} {link}")
    auto_send_bills = models.BooleanField(default=True, help_text="API mode: send the bill after every sale with a mobile number.")
    # Meta Cloud API (only used in cloud_api mode). The token is never returned by the API.
    phone_number_id = models.CharField(max_length=40, blank=True)
    business_account_id = models.CharField(max_length=40, blank=True)
    access_token = models.TextField(blank=True)
    bill_template = models.CharField(max_length=100, blank=True, help_text="Approved template: {{1}} name, {{2}} bill no, {{3}} amount, {{4}} link")
    template_language = models.CharField(max_length=10, default="en")
    last_error = models.CharField(max_length=300, blank=True)
    # Filled by one-click connect (Meta Embedded Signup); shown so the owner sees which number is linked.
    connected_via = models.CharField(max_length=12, blank=True, help_text="'embedded' (one-click) or 'manual'")
    connected_at = models.DateTimeField(null=True, blank=True)
    display_phone_number = models.CharField(max_length=30, blank=True)
    verified_name = models.CharField(max_length=150, blank=True)
    quality_rating = models.CharField(max_length=20, blank=True)
    registration_pin = models.CharField(max_length=6, blank=True, help_text="Two-step verification PIN set when registering the number")
    # Manual connection only: the business's own Meta app sends webhooks, signed with its app secret.
    app_secret = models.CharField(max_length=64, blank=True)
    webhook_verify_token = models.CharField(max_length=40, blank=True, default=_new_verify_token)
    payment_confirmed = models.BooleanField(default=False, help_text="Owner confirmed a payment method is added in Meta")

    def __str__(self):
        return f"WhatsApp for {self.organization_id} ({self.mode})"

    @property
    def api_ready(self):
        return self.mode == self.Mode.CLOUD_API and bool(self.phone_number_id and self.access_token)


def _header_image_path(instance, filename):
    ext = (filename.rsplit(".", 1)[-1] if "." in filename else "jpg").lower()[:5]
    return f"whatsapp/{instance.organization_id}/headers/{instance.pk}.{ext}"


class MessageTemplate(OrganizationScopedModel):
    """A reusable WhatsApp message. In API mode it is submitted to Meta and can only be sent once approved.

    The body is written with friendly placeholders ({name} {shop} {due} {phone}); when submitting, each one becomes
    {{1}}, {{2}}... in order and `variables` remembers what fills each slot.
    """

    class Category(models.TextChoices):
        MARKETING = "MARKETING", "Marketing"
        UTILITY = "UTILITY", "Utility"

    class MetaStatus(models.TextChoices):
        DRAFT = "DRAFT", "Not submitted"
        PENDING = "PENDING", "In review"
        APPROVED = "APPROVED", "Approved"
        REJECTED = "REJECTED", "Rejected"
        PAUSED = "PAUSED", "Paused"
        DISABLED = "DISABLED", "Disabled"

    class HeaderType(models.TextChoices):
        NONE = "", "None"
        TEXT = "TEXT", "Text"
        IMAGE = "IMAGE", "Image banner"

    name = models.CharField(max_length=120)
    message = models.TextField(help_text="Body. Placeholders: {name} {shop} {due} {phone}")
    template_name = models.CharField(max_length=100, blank=True, help_text="Meta template name (lowercase_with_underscores)")
    category = models.CharField(max_length=12, choices=Category.choices, default=Category.MARKETING)
    language = models.CharField(max_length=10, default="en")
    header_type = models.CharField(max_length=10, choices=HeaderType.choices, blank=True, default="")
    header_text = models.CharField(max_length=60, blank=True)
    header_image = models.ImageField(upload_to=_header_image_path, blank=True, help_text="Banner for IMAGE headers (JPG/PNG, max 5 MB)")
    header_handle = models.TextField(blank=True, help_text="Meta upload handle of the sample banner (needed to submit)")
    media_id = models.CharField(max_length=120, blank=True, help_text="'<phone_number_id>:<media id>' of the banner on WhatsApp")
    media_id_at = models.DateTimeField(null=True, blank=True)
    footer = models.CharField(max_length=60, blank=True)
    buttons = models.JSONField(default=list, blank=True,
                               help_text='[{"type": "QUICK_REPLY"|"URL"|"PHONE_NUMBER", "text": "...", "url"|"phone_number": "..."}]')
    variables = models.JSONField(default=list, blank=True, help_text="What fills {{1}}, {{2}}...: name, shop, due, phone")
    meta_id = models.CharField(max_length=40, blank=True, db_index=True)
    meta_status = models.CharField(max_length=10, choices=MetaStatus.choices, default=MetaStatus.DRAFT)
    meta_reason = models.CharField(max_length=300, blank=True)
    submitted_at = models.DateTimeField(null=True, blank=True)
    purpose = models.CharField(max_length=10, blank=True, help_text="'bill': becomes the bill template once approved")

    class Meta:
        ordering = ["name"]
        constraints = [models.UniqueConstraint(fields=["organization", "name"], name="uniq_whatsapp_template_name")]

    def __str__(self):
        return self.name


class Campaign(OrganizationScopedModel):
    class Audience(models.TextChoices):
        ALL = "all", "All customers who agreed to WhatsApp"
        DUE = "due", "Customers with money due"
        INACTIVE = "inactive", "Not visited in N days"
        RECENT = "recent", "Visited in the last N days"
        UPLOAD = "upload", "Imported contact list"

    class Status(models.TextChoices):
        DRAFT = "draft", "Draft"
        SENDING = "sending", "Sending"
        DONE = "done", "Done"

    name = models.CharField(max_length=120)
    audience = models.CharField(max_length=10, choices=Audience.choices, default=Audience.ALL)
    audience_days = models.PositiveSmallIntegerField(default=30)
    message = models.TextField(help_text="Placeholders: {name} {shop} {due}")
    template_name = models.CharField(max_length=100, blank=True, help_text="API mode: approved marketing template, {{1}} = name")
    template = models.ForeignKey(MessageTemplate, null=True, blank=True, on_delete=models.SET_NULL, related_name="campaigns",
                                 help_text="The saved template this campaign started from (its text is copied in).")
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.DRAFT)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="+")

    class Meta:
        ordering = ["-created_at"]

    def __str__(self):
        return self.name


class CampaignRecipient(models.Model):
    class Status(models.TextChoices):
        PENDING = "pending", "Pending"
        SENT = "sent", "Sent"
        FAILED = "failed", "Failed"
        SKIPPED = "skipped", "Skipped"

    campaign = models.ForeignKey(Campaign, on_delete=models.CASCADE, related_name="recipients")
    customer = models.ForeignKey("customers.Customer", on_delete=models.CASCADE, related_name="+")
    name = models.CharField(max_length=150)
    phone = models.CharField(max_length=16)
    message = models.TextField()
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.PENDING, db_index=True)
    error = models.CharField(max_length=300, blank=True)
    sent_at = models.DateTimeField(null=True, blank=True)
    # From Meta's webhook (API mode)
    provider_id = models.CharField(max_length=120, blank=True, db_index=True)
    delivered_at = models.DateTimeField(null=True, blank=True)
    read_at = models.DateTimeField(null=True, blank=True)
    replied_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["name"]
        constraints = [models.UniqueConstraint(fields=["campaign", "customer"], name="uniq_campaign_customer")]

    def __str__(self):
        return f"{self.name} ({self.status})"


class MessageLog(OrganizationScopedModel):
    """Every WhatsApp message the app sent or prepared, for support and audit."""

    class Kind(models.TextChoices):
        BILL = "bill", "Bill"
        CAMPAIGN = "campaign", "Campaign"
        TEST = "test", "Test"
        AUTOMATION = "auto", "Automation"

    class Status(models.TextChoices):
        OPENED = "opened", "Opened in WhatsApp"  # tap-to-send: WhatsApp was opened with the message
        SENT = "sent", "Sent"
        DELIVERED = "delivered", "Delivered"
        READ = "read", "Read"
        FAILED = "failed", "Failed"

    kind = models.CharField(max_length=10, choices=Kind.choices)
    method = models.CharField(max_length=12, choices=WhatsAppSettings.Mode.choices)
    status = models.CharField(max_length=10, choices=Status.choices)
    phone = models.CharField(max_length=16)
    body = models.TextField(blank=True)
    invoice = models.ForeignKey("sales.Invoice", null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    provider_id = models.CharField(max_length=120, blank=True, db_index=True)
    error = models.CharField(max_length=300, blank=True)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")

    class Meta:
        ordering = ["-created_at"]

    def __str__(self):
        return f"{self.kind} to {self.phone}: {self.status}"


class Conversation(OrganizationScopedModel):
    """One WhatsApp chat with one customer number (the shared inbox lists these)."""

    class Status(models.TextChoices):
        OPEN = "open", "Open"
        RESOLVED = "resolved", "Resolved"

    phone = models.CharField(max_length=16, help_text="+91XXXXXXXXXX")
    name = models.CharField(max_length=150, blank=True)
    customer = models.ForeignKey("customers.Customer", null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.OPEN, db_index=True)
    assigned_to = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    last_message_at = models.DateTimeField(null=True, blank=True, db_index=True)
    last_message_preview = models.CharField(max_length=200, blank=True)
    last_inbound_at = models.DateTimeField(null=True, blank=True, help_text="Free replies allowed for 24h after this")
    unread_count = models.PositiveIntegerField(default=0)

    class Meta:
        ordering = ["-last_message_at"]
        constraints = [models.UniqueConstraint(fields=["organization", "phone"], name="uniq_conversation_phone")]

    def __str__(self):
        return f"{self.name or self.phone}"


class ChatMessage(models.Model):
    class Direction(models.TextChoices):
        IN = "in", "From customer"
        OUT = "out", "From business"

    class Status(models.TextChoices):
        RECEIVED = "received", "Received"
        SENT = "sent", "Sent"
        DELIVERED = "delivered", "Delivered"
        READ = "read", "Read"
        FAILED = "failed", "Failed"

    conversation = models.ForeignKey(Conversation, on_delete=models.CASCADE, related_name="messages")
    direction = models.CharField(max_length=3, choices=Direction.choices)
    kind = models.CharField(max_length=20, default="text", help_text="text, template, image, button, ...")
    body = models.TextField(blank=True)
    provider_id = models.CharField(max_length=120, blank=True, db_index=True)
    status = models.CharField(max_length=10, choices=Status.choices)
    error = models.CharField(max_length=300, blank=True)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ["created_at"]

    def __str__(self):
        return f"{self.direction}: {self.body[:40]}"
