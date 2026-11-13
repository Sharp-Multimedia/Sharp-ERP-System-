"""WhatsApp bill messages and marketing campaigns.

Two ways to send, chosen per business:
* manual    - "tap to send": the app builds the message and a wa.me link; staff tap Send in WhatsApp.
              Free, no setup. Nothing leaves the shop's phone without a person pressing Send.
* cloud_api - the business's own Meta WhatsApp Business Cloud API account sends automatically.
              Meta requires pre-approved templates for messages a customer did not start; Meta bills
              the business per message.
Marketing only ever goes to customers with consent_whatsapp = True.
"""

from django.conf import settings
from django.db import models

from apps.core.models import OrganizationScopedModel, TimeStampedModel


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

    def __str__(self):
        return f"WhatsApp for {self.organization_id} ({self.mode})"

    @property
    def api_ready(self):
        return self.mode == self.Mode.CLOUD_API and bool(self.phone_number_id and self.access_token)


class Campaign(OrganizationScopedModel):
    class Audience(models.TextChoices):
        ALL = "all", "All customers who agreed to WhatsApp"
        DUE = "due", "Customers with money due"
        INACTIVE = "inactive", "Not visited in N days"
        RECENT = "recent", "Visited in the last N days"

    class Status(models.TextChoices):
        DRAFT = "draft", "Draft"
        SENDING = "sending", "Sending"
        DONE = "done", "Done"

    name = models.CharField(max_length=120)
    audience = models.CharField(max_length=10, choices=Audience.choices, default=Audience.ALL)
    audience_days = models.PositiveSmallIntegerField(default=30)
    message = models.TextField(help_text="Placeholders: {name} {shop} {due}")
    template_name = models.CharField(max_length=100, blank=True, help_text="API mode: approved marketing template, {{1}} = name")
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

    class Status(models.TextChoices):
        OPENED = "opened", "Opened in WhatsApp"  # tap-to-send: WhatsApp was opened with the message
        SENT = "sent", "Sent"
        FAILED = "failed", "Failed"

    kind = models.CharField(max_length=10, choices=Kind.choices)
    method = models.CharField(max_length=12, choices=WhatsAppSettings.Mode.choices)
    status = models.CharField(max_length=10, choices=Status.choices)
    phone = models.CharField(max_length=16)
    body = models.TextField(blank=True)
    invoice = models.ForeignKey("sales.Invoice", null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    provider_id = models.CharField(max_length=120, blank=True)
    error = models.CharField(max_length=300, blank=True)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")

    class Meta:
        ordering = ["-created_at"]

    def __str__(self):
        return f"{self.kind} to {self.phone}: {self.status}"
