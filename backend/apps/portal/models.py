"""Customer app: a shopper's own login (mobile + password) and the orders they place online.

Customer logins are deliberately separate from staff users: a shopper never gets a Django user,
membership or any staff permission. Their session only names one customer of one business.
"""

from django.conf import settings
from django.db import models

from apps.core.models import OrganizationScopedModel, TimeStampedModel, UUIDModel
from apps.core.money import MoneyField, QuantityField


class CustomerAccount(TimeStampedModel):
    customer = models.OneToOneField("customers.Customer", on_delete=models.CASCADE, related_name="portal_account")
    password = models.CharField(max_length=128, help_text="Hashed. Starts as the shop's default password.")
    must_change_password = models.BooleanField(default=True)
    failed_attempts = models.PositiveSmallIntegerField(default=0)
    locked_until = models.DateTimeField(null=True, blank=True)
    last_login = models.DateTimeField(null=True, blank=True)


class OnlineOrder(OrganizationScopedModel):
    class Status(models.TextChoices):
        PLACED = "placed", "Placed"
        CONFIRMED = "confirmed", "Confirmed"
        READY = "ready", "Packed / ready"
        OUT_FOR_DELIVERY = "out_for_delivery", "Out for delivery"
        COMPLETED = "completed", "Delivered / picked up"
        CANCELLED = "cancelled", "Cancelled"

    class Fulfilment(models.TextChoices):
        PICKUP = "pickup", "Pick up at store"
        DELIVERY = "delivery", "Home delivery"

    store = models.ForeignKey("tenancy.Store", on_delete=models.PROTECT, related_name="+")
    customer = models.ForeignKey("customers.Customer", on_delete=models.PROTECT, related_name="online_orders")
    number = models.CharField(max_length=40)
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.PLACED)
    fulfilment = models.CharField(max_length=10, choices=Fulfilment.choices, default=Fulfilment.PICKUP)
    address = models.TextField(blank=True)
    note = models.CharField(max_length=300, blank=True)
    items_total = MoneyField(help_text="Estimate at order time; the final bill is made at the counter.")
    history = models.JSONField(default=list, blank=True, help_text="[{status, at, by}] for the customer's timeline.")
    invoice = models.ForeignKey("sales.Invoice", null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    cancel_reason = models.CharField(max_length=200, blank=True)
    handled_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")

    class Meta:
        ordering = ["-created_at"]
        constraints = [models.UniqueConstraint(fields=["organization", "number"], name="uniq_online_order_number")]


class OnlineOrderItem(UUIDModel):
    order = models.ForeignKey(OnlineOrder, on_delete=models.CASCADE, related_name="items")
    product = models.ForeignKey("catalog.Product", on_delete=models.PROTECT, related_name="+")
    product_name = models.CharField(max_length=200)
    unit_code = models.CharField(max_length=10)
    quantity = QuantityField()
    unit_price = MoneyField()
    line_total = MoneyField()

    class Meta:
        ordering = ["product_name"]
