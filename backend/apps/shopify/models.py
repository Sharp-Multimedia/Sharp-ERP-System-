"""Shopify store connection: abandoned-checkout reminders and orders on WhatsApp, orders into Online orders."""

from django.db import models

from apps.core.models import OrganizationScopedModel, TimeStampedModel
from apps.core.money import MoneyField


class ShopifyStore(TimeStampedModel):
    """One Shopify store per business, connected with a custom app's Admin API token."""

    organization = models.OneToOneField("tenancy.Organization", on_delete=models.CASCADE, related_name="shopify")
    shop_domain = models.CharField(max_length=120, blank=True, help_text="your-store.myshopify.com")
    shop_name = models.CharField(max_length=150, blank=True)
    access_token = models.CharField(max_length=200, blank=True)  # never returned by the API
    api_secret = models.CharField(max_length=200, blank=True, help_text="Client secret / API secret: signs Shopify webhooks")
    # Dev Dashboard apps: Client ID + secret are swapped for a short-lived token (client credentials grant)
    client_id = models.CharField(max_length=100, blank=True)
    token_expires_at = models.DateTimeField(null=True, blank=True)
    store = models.ForeignKey("tenancy.Store", null=True, blank=True, on_delete=models.SET_NULL, related_name="+",
                              help_text="Branch that handles Shopify orders")
    connected_at = models.DateTimeField(null=True, blank=True)
    webhook_ids = models.JSONField(default=list, blank=True)
    last_webhook_at = models.DateTimeField(null=True, blank=True)
    last_error = models.CharField(max_length=300, blank=True)

    # GoKwik checkout: its abandoned carts come to our webhook (GoKwik → Integrations → Abandoned Cart Configure Webhooks)
    gokwik_key = models.CharField(max_length=64, blank=True, db_index=True, help_text="Sent by GoKwik as X-API-KEY")
    gokwik_last_at = models.DateTimeField(null=True, blank=True)
    gokwik_last_payload = models.JSONField(null=True, blank=True, help_text="Last event, to check GoKwik's data format")

    # Automations
    cart_enabled = models.BooleanField(default=True)
    cart_delay_minutes = models.PositiveIntegerField(default=60)
    cart_marketing_only = models.BooleanField(default=True, help_text="Only checkouts that accepted marketing")
    cart_template = models.ForeignKey("messaging.MessageTemplate", null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    order_enabled = models.BooleanField(default=True)
    order_template = models.ForeignKey("messaging.MessageTemplate", null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    shipped_enabled = models.BooleanField(default=True)
    shipped_template = models.ForeignKey("messaging.MessageTemplate", null=True, blank=True, on_delete=models.SET_NULL, related_name="+")

    def __str__(self):
        return self.shop_domain or f"Shopify ({self.organization_id})"

    @property
    def connected(self):
        return bool(self.shop_domain and self.access_token)


class ShopifyCheckout(OrganizationScopedModel):
    """A checkout the customer started (they typed contact details). Reminded once if not completed."""

    checkout_id = models.CharField(max_length=40)
    token = models.CharField(max_length=80, blank=True, db_index=True)
    name = models.CharField(max_length=150, blank=True)
    phone = models.CharField(max_length=20, blank=True)
    email = models.CharField(max_length=200, blank=True)
    accepts_marketing = models.BooleanField(default=False)
    total = MoneyField()
    currency = models.CharField(max_length=3, default="INR")
    items = models.JSONField(default=list, blank=True)
    recovery_url = models.URLField(max_length=600, blank=True)
    shop_updated_at = models.DateTimeField(null=True, blank=True)
    completed_at = models.DateTimeField(null=True, blank=True)
    reminder_sent_at = models.DateTimeField(null=True, blank=True)
    reminder_status = models.CharField(max_length=10, blank=True, help_text="sent / failed / skipped")
    reminder_error = models.CharField(max_length=300, blank=True)

    class Meta:
        ordering = ["-created_at"]
        constraints = [models.UniqueConstraint(fields=["organization", "checkout_id"], name="uniq_shopify_checkout")]

    def __str__(self):
        return f"Checkout {self.checkout_id}"


class ShopifyOrder(OrganizationScopedModel):
    """A Shopify order and the Online order it became."""

    shopify_id = models.CharField(max_length=40)
    name = models.CharField(max_length=40, help_text="#1001")
    online_order = models.ForeignKey("portal.OnlineOrder", null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    customer_name = models.CharField(max_length=150, blank=True)
    phone = models.CharField(max_length=20, blank=True)
    total = MoneyField()
    financial_status = models.CharField(max_length=30, blank=True)
    status_url = models.URLField(max_length=600, blank=True)
    matched_items = models.PositiveIntegerField(default=0)
    unmatched_items = models.JSONField(default=list, blank=True, help_text="[{title, sku, quantity}] not found in the catalogue")
    confirmation_status = models.CharField(max_length=10, blank=True)
    shipped_status = models.CharField(max_length=10, blank=True)
    tracking_url = models.URLField(max_length=600, blank=True)
    error = models.CharField(max_length=300, blank=True)

    class Meta:
        ordering = ["-created_at"]
        constraints = [models.UniqueConstraint(fields=["organization", "shopify_id"], name="uniq_shopify_order")]

    def __str__(self):
        return self.name
