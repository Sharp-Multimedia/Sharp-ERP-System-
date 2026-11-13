import re
from decimal import Decimal

from django.conf import settings
from django.core.validators import MinValueValidator, RegexValidator
from django.db import models
from django.db.models import Q

from apps.core.models import OrganizationScopedModel
from apps.core.money import MoneyField
from apps.tenancy.models import gstin_validator, state_code_validator

phone_validator = RegexValidator(r"^\+?[0-9]{10,15}$", "Enter a 10-digit mobile number (country code optional).")


def normalize_phone(value: str) -> str:
    """Store Indian mobiles as +91XXXXXXXXXX so WhatsApp/SMS integrations can use them directly."""
    digits = re.sub(r"\D", "", value or "")
    if not digits:
        return ""
    if len(digits) == 10:
        return f"+91{digits}"
    if len(digits) == 12 and digits.startswith("91"):
        return f"+{digits}"
    return f"+{digits}" if value.strip().startswith("+") else digits


class Customer(OrganizationScopedModel):
    name = models.CharField(max_length=150)
    phone = models.CharField(max_length=16, blank=True, validators=[phone_validator])
    email = models.EmailField(blank=True)
    address = models.TextField(blank=True)
    gstin = models.CharField(max_length=15, blank=True, validators=[gstin_validator])
    state_code = models.CharField(max_length=2, blank=True, validators=[state_code_validator])
    preferred_language = models.CharField(max_length=5, default="en")
    credit_allowed = models.BooleanField(default=False)
    credit_limit = MoneyField(validators=[MinValueValidator(0)])
    loyalty_points = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal("0"))
    # Consent (DPDP-friendly): explicit opt-ins, timestamped.
    consent_whatsapp = models.BooleanField(default=False)
    consent_sms = models.BooleanField(default=False)
    consent_email = models.BooleanField(default=False)
    consent_updated_at = models.DateTimeField(null=True, blank=True)
    notes = models.TextField(blank=True)
    is_active = models.BooleanField(default=True)

    class Meta:
        ordering = ["name"]
        constraints = [
            models.UniqueConstraint(fields=["organization", "phone"], condition=~Q(phone=""), name="uniq_customer_phone"),
        ]

    def __str__(self):
        return self.name

    def save(self, *args, **kwargs):
        self.phone = normalize_phone(self.phone)
        super().save(*args, **kwargs)


class CustomerLedgerEntry(models.Model):
    """Append-only receivables ledger. Positive = customer owes more."""

    class Kind(models.TextChoices):
        OPENING = "opening", "Opening balance"
        CREDIT_SALE = "credit_sale", "Credit sale"
        PAYMENT = "payment", "Payment received"
        RETURN = "return_credit", "Return credit"
        CANCEL = "sale_cancel", "Bill cancelled"
        ADJUSTMENT = "adjustment", "Adjustment"

    organization = models.ForeignKey("tenancy.Organization", on_delete=models.PROTECT, related_name="+")
    customer = models.ForeignKey(Customer, on_delete=models.PROTECT, related_name="ledger")
    kind = models.CharField(max_length=15, choices=Kind.choices)
    amount = MoneyField()
    source_id = models.CharField(max_length=64)
    description = models.CharField(max_length=200)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ["created_at"]
        constraints = [
            models.UniqueConstraint(fields=["customer", "kind", "source_id"], name="uniq_customer_ledger_source"),
        ]

    def __str__(self):
        return f"{self.kind} {self.amount}"

    def save(self, *args, **kwargs):
        if not self._state.adding:
            raise PermissionError("Ledger entries are append-only.")
        super().save(*args, **kwargs)


class CustomerPayment(OrganizationScopedModel):
    """Money collected against a customer's outstanding balance."""

    class Method(models.TextChoices):
        CASH = "cash", "Cash"
        UPI = "upi", "UPI"
        CARD = "card", "Card"
        BANK = "bank_transfer", "Bank transfer"
        CHEQUE = "cheque", "Cheque"

    store = models.ForeignKey("tenancy.Store", on_delete=models.PROTECT, related_name="+")
    customer = models.ForeignKey(Customer, on_delete=models.PROTECT, related_name="payments")
    shift = models.ForeignKey("sales.CashierShift", null=True, blank=True, on_delete=models.PROTECT, related_name="collections")
    amount = MoneyField(validators=[MinValueValidator(Decimal("0.01"))])
    method = models.CharField(max_length=15, choices=Method.choices)
    reference = models.CharField(max_length=80, blank=True)
    received_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="+")

    class Meta:
        ordering = ["-created_at"]
