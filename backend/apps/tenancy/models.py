from django.conf import settings
from django.core.validators import MinValueValidator, RegexValidator
from django.db import models
from django.db.models import Q

from apps.core.models import TimeStampedModel

from .permissions_registry import ALL_PERMISSIONS, OWNER

gstin_validator = RegexValidator(
    r"^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$", "Enter a valid 15-character GSTIN."
)
state_code_validator = RegexValidator(r"^\d{2}$", "GST state code must be two digits.")
pincode_validator = RegexValidator(r"^\d{6}$", "PIN code must be six digits.")
code_validator = RegexValidator(r"^[A-Z0-9][A-Z0-9_-]*$", "Use uppercase letters, digits, - or _.")


class SubscriptionPlan(TimeStampedModel):
    """SaaS plan limits. A null limit means unlimited."""

    code = models.SlugField(max_length=40, unique=True)
    name = models.CharField(max_length=80)
    monthly_price = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    max_stores = models.PositiveIntegerField(null=True, blank=True)
    max_users = models.PositiveIntegerField(null=True, blank=True)
    max_devices = models.PositiveIntegerField(null=True, blank=True)
    features = models.JSONField(default=dict, blank=True)
    is_active = models.BooleanField(default=True)

    class Meta:
        ordering = ["monthly_price"]

    def __str__(self):
        return self.name


class BusinessType(models.TextChoices):
    """What the business sells. Decides which product fields the app shows (sizes, IMEI, batches...)."""

    GROCERY = "grocery", "Grocery / kirana"
    SUPERMARKET = "supermarket", "Supermarket"
    CLOTHING = "clothing", "Clothing & garments"
    FOOTWEAR = "footwear", "Footwear"
    MOBILE = "mobile", "Mobile & electronics"
    HARDWARE = "hardware", "Hardware & paints"
    MEDICAL = "medical", "Medical & pharmacy"
    OTHER = "other", "Other retail"


class Organization(TimeStampedModel):
    """A tenant: one retail business, which may own many stores."""

    name = models.CharField(max_length=150)
    slug = models.SlugField(max_length=80, unique=True)
    legal_name = models.CharField(max_length=200, blank=True)
    gstin = models.CharField(max_length=15, blank=True, validators=[gstin_validator])
    email = models.EmailField(blank=True)
    phone = models.CharField(max_length=20, blank=True)
    address = models.TextField(blank=True)
    state_code = models.CharField(max_length=2, blank=True, validators=[state_code_validator])
    default_language = models.CharField(max_length=5, default="en")
    currency = models.CharField(max_length=3, default="INR")
    timezone = models.CharField(max_length=50, default="Asia/Kolkata")
    business_type = models.CharField(max_length=20, choices=BusinessType.choices, default=BusinessType.GROCERY)
    is_active = models.BooleanField(default=True)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="+"
    )

    class Meta:
        ordering = ["name"]

    def __str__(self):
        return self.name


class Subscription(TimeStampedModel):
    class Status(models.TextChoices):
        TRIALING = "trialing", "Trialing"
        ACTIVE = "active", "Active"
        PAST_DUE = "past_due", "Past due"
        CANCELLED = "cancelled", "Cancelled"

    organization = models.OneToOneField(Organization, on_delete=models.CASCADE, related_name="subscription")
    plan = models.ForeignKey(SubscriptionPlan, on_delete=models.PROTECT, related_name="+")
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.TRIALING)
    trial_ends_at = models.DateTimeField(null=True, blank=True)
    current_period_end = models.DateTimeField(null=True, blank=True)

    @property
    def is_usable(self):
        return self.status in (self.Status.TRIALING, self.Status.ACTIVE)


class Store(TimeStampedModel):
    class StoreType(models.TextChoices):
        KIRANA = "kirana", "Kirana store"
        SUPERMARKET = "supermarket", "Supermarket"
        HYPERMARKET = "hypermarket", "Grocery mall / hypermarket"
        WAREHOUSE = "warehouse", "Warehouse"

    class ReceiptWidth(models.IntegerChoices):
        MM_58 = 58, "58 mm"
        MM_80 = 80, "80 mm"

    organization = models.ForeignKey(Organization, on_delete=models.PROTECT, related_name="stores")
    name = models.CharField(max_length=150)
    code = models.CharField(max_length=20, validators=[code_validator])
    store_type = models.CharField(max_length=20, choices=StoreType.choices, default=StoreType.KIRANA)
    gstin = models.CharField(max_length=15, blank=True, validators=[gstin_validator])
    phone = models.CharField(max_length=20, blank=True)
    email = models.EmailField(blank=True)
    address_line1 = models.CharField(max_length=200, blank=True)
    address_line2 = models.CharField(max_length=200, blank=True)
    city = models.CharField(max_length=100, blank=True)
    state = models.CharField(max_length=100, blank=True)
    state_code = models.CharField(max_length=2, blank=True, validators=[state_code_validator])
    pincode = models.CharField(max_length=6, blank=True, validators=[pincode_validator])
    is_active = models.BooleanField(default=True)
    # Operating policies (consumed by inventory and POS modules).
    allow_negative_stock = models.BooleanField(default=False)
    block_expired_sales = models.BooleanField(default=True)
    near_expiry_days = models.PositiveIntegerField(default=30, validators=[MinValueValidator(1)])
    receipt_width = models.PositiveSmallIntegerField(choices=ReceiptWidth.choices, default=ReceiptWidth.MM_80)
    receipt_footer = models.CharField(max_length=300, blank=True)
    round_invoice_total = models.BooleanField(default=True, help_text="Round bill totals to the nearest rupee.")

    class Meta:
        ordering = ["name"]
        constraints = [
            models.UniqueConstraint(fields=["organization", "code"], name="uniq_store_code_per_org"),
        ]

    def __str__(self):
        return f"{self.name} ({self.code})"


class BillingCounter(TimeStampedModel):
    organization = models.ForeignKey(Organization, on_delete=models.PROTECT, related_name="+")
    store = models.ForeignKey(Store, on_delete=models.PROTECT, related_name="counters")
    code = models.CharField(max_length=20, validators=[code_validator])
    name = models.CharField(max_length=80)
    is_active = models.BooleanField(default=True)
    assigned_user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="assigned_counters",
        help_text="Counter login: POS opens on this counter when this user signs in.",
    )

    class Meta:
        ordering = ["code"]
        constraints = [
            models.UniqueConstraint(fields=["store", "code"], name="uniq_counter_code_per_store"),
        ]

    def __str__(self):
        return f"{self.store.code}/{self.code}"


class Role(TimeStampedModel):
    """Per-organization role. System roles are seeded at registration and stay editable,
    except the owner role, which always holds every permission."""

    organization = models.ForeignKey(Organization, on_delete=models.CASCADE, related_name="roles")
    code = models.SlugField(max_length=40)
    name = models.CharField(max_length=80)
    description = models.CharField(max_length=300, blank=True)
    permissions = models.JSONField(default=list, blank=True)
    is_system = models.BooleanField(default=False)

    class Meta:
        ordering = ["name"]
        constraints = [
            models.UniqueConstraint(fields=["organization", "code"], name="uniq_role_code_per_org"),
        ]

    def __str__(self):
        return self.name

    @property
    def is_owner(self):
        return self.is_system and self.code == OWNER

    def effective_permissions(self) -> frozenset[str]:
        if self.is_owner:
            return ALL_PERMISSIONS
        return frozenset(self.permissions) & ALL_PERMISSIONS


class Membership(TimeStampedModel):
    """A user's membership of an organization with an organization-wide role."""

    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="memberships")
    organization = models.ForeignKey(Organization, on_delete=models.CASCADE, related_name="memberships")
    role = models.ForeignKey(Role, on_delete=models.PROTECT, related_name="memberships")
    all_stores = models.BooleanField(
        default=False, help_text="Access every current and future store in the organization."
    )
    is_active = models.BooleanField(default=True)
    invited_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )

    class Meta:
        ordering = ["created_at"]
        constraints = [
            models.UniqueConstraint(fields=["user", "organization"], name="uniq_membership"),
        ]

    def __str__(self):
        return f"{self.user} @ {self.organization}"


class StoreMembership(TimeStampedModel):
    """Grants a member access to one store, optionally with a store-specific role."""

    membership = models.ForeignKey(Membership, on_delete=models.CASCADE, related_name="store_access")
    store = models.ForeignKey(Store, on_delete=models.CASCADE, related_name="member_access")
    role = models.ForeignKey(
        Role,
        null=True,
        blank=True,
        on_delete=models.PROTECT,
        related_name="store_memberships",
        help_text="Overrides the organization role inside this store when set.",
    )

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["membership", "store"], name="uniq_store_membership"),
        ]


class Device(TimeStampedModel):
    """A registered POS terminal or browser. Offline sync is accepted only from active devices."""

    class Status(models.TextChoices):
        ACTIVE = "active", "Active"
        REVOKED = "revoked", "Revoked"

    organization = models.ForeignKey(Organization, on_delete=models.PROTECT, related_name="devices")
    store = models.ForeignKey(Store, on_delete=models.PROTECT, related_name="devices")
    counter = models.ForeignKey(
        BillingCounter, null=True, blank=True, on_delete=models.SET_NULL, related_name="devices"
    )
    identifier = models.UUIDField(help_text="Generated once by the client and kept locally.")
    code = models.CharField(max_length=8, default="", help_text="Short code used in this device's invoice series, e.g. D1.")
    last_invoice_seq = models.PositiveIntegerField(default=0, help_text="Highest invoice sequence synced from this device.")
    name = models.CharField(max_length=100)
    user_agent = models.CharField(max_length=300, blank=True)
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.ACTIVE)
    registered_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="+"
    )
    last_seen_at = models.DateTimeField(null=True, blank=True)
    revoked_at = models.DateTimeField(null=True, blank=True)
    revoked_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )

    class Meta:
        ordering = ["-created_at"]
        constraints = [
            models.UniqueConstraint(
                fields=["organization", "identifier"], name="uniq_device_identifier_per_org"
            ),
            models.UniqueConstraint(fields=["store", "code"], name="uniq_device_code_per_store"),
            models.CheckConstraint(
                condition=Q(status="active", revoked_at__isnull=True)
                | Q(status="revoked", revoked_at__isnull=False),
                name="device_revocation_consistent",
            ),
        ]

    def __str__(self):
        return self.name
