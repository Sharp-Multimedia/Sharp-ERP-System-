from django.conf import settings
from django.db import models
from django.db.models import Q

from apps.core.models import TimeStampedModel


def _brand_logo_path(instance, filename):
    ext = (filename.rsplit(".", 1)[-1] if "." in filename else "png").lower()[:5]
    folder = f"org_{instance.organization_id}" if instance.organization_id else "platform"
    return f"posters/{folder}/brand_logo_{instance.pk}.{ext}"


def _poster_logo_path(instance, filename):
    ext = (filename.rsplit(".", 1)[-1] if "." in filename else "png").lower()[:5]
    folder = f"org_{instance.organization_id}" if instance.organization_id else "platform"
    return f"posters/{folder}/logos/{instance.pk}.{ext}"


def _poster_render_path(instance, filename):
    ext = (filename.rsplit(".", 1)[-1] if "." in filename else "png").lower()[:5]
    folder = f"org_{instance.organization_id}" if instance.organization_id else "platform"
    return f"posters/{folder}/renders/{instance.pk}.{ext}"


class Scope(models.TextChoices):
    PLATFORM = "platform", "Platform (Super Admin)"
    ORGANIZATION = "organization", "Organization (Business Admin)"


class AspectRatio(models.TextChoices):
    SQUARE = "1:1", "Square (1:1 · Instagram & WhatsApp)"
    PORTRAIT = "9:16", "Portrait Story (9:16 · WhatsApp Status)"
    BANNER = "1.91:1", "Banner (1.91:1 · WhatsApp Campaign Header)"


class StyleVariant(models.TextChoices):
    """The four designer styles. Older ornate styles were retired (migration 0003 moved their posters onto these)."""

    MINIMAL_IVORY = "minimal_ivory", "Minimal · Ivory Serif"
    MINIMAL_NOIR = "minimal_noir", "Minimal · Noir Gold"
    MINIMAL_ARCH = "minimal_arch", "Minimal · Gallery Arch"
    MINIMAL_COLORFIELD = "minimal_colorfield", "Minimal · Colour Field"


class Festival(TimeStampedModel):
    """Indian & retail festival calendar entry. `organization=None` rows are platform-wide."""

    class Category(models.TextChoices):
        CULTURAL = "cultural", "Cultural & Festive"
        NATIONAL = "national", "National Celebration"
        SEASONAL = "seasonal", "Harvest & Seasonal"
        RETAIL = "retail", "Retail Mega Sale"
        CUSTOM = "custom", "Custom Event"

    organization = models.ForeignKey(
        "tenancy.Organization",
        null=True,
        blank=True,
        on_delete=models.CASCADE,
        related_name="custom_festivals",
    )
    slug = models.SlugField(max_length=80)
    name = models.CharField(max_length=120)
    name_hi = models.CharField(max_length=120, blank=True)
    name_mr = models.CharField(max_length=120, blank=True)
    category = models.CharField(max_length=20, choices=Category.choices, default=Category.CULTURAL)
    festival_date = models.DateField(db_index=True)
    lead_days = models.PositiveSmallIntegerField(default=14)
    motif_key = models.CharField(max_length=40, default="diya_mandala")
    default_greeting = models.CharField(max_length=200)
    default_greeting_hi = models.CharField(max_length=200, blank=True)
    default_greeting_mr = models.CharField(max_length=200, blank=True)
    default_offer_headline = models.CharField(max_length=160, blank=True)
    default_offer_badge = models.CharField(max_length=60, blank=True)
    accent_colors = models.JSONField(default=list, blank=True)
    is_system = models.BooleanField(default=False)
    is_active = models.BooleanField(default=True)

    class Meta:
        ordering = ["festival_date", "name"]
        constraints = [
            models.UniqueConstraint(
                fields=["slug"],
                condition=Q(organization__isnull=True),
                name="uniq_global_festival_slug",
            ),
            models.UniqueConstraint(
                fields=["organization", "slug"],
                condition=Q(organization__isnull=False),
                name="uniq_org_festival_slug",
            ),
        ]

    def __str__(self):
        return f"{self.name} ({self.festival_date})"


class PosterTemplate(TimeStampedModel):
    """Creative & premium template architecture. Each system festival ships with 10 distinct templates."""

    class Tier(models.TextChoices):
        PREMIUM = "premium", "Premium"
        SIGNATURE = "signature", "Signature Luxe"
        CUSTOM = "custom", "Custom Studio"

    festival = models.ForeignKey(
        Festival,
        null=True,
        blank=True,
        on_delete=models.CASCADE,
        related_name="templates",
        help_text="Blank means a universal template usable across every festival.",
    )
    organization = models.ForeignKey(
        "tenancy.Organization",
        null=True,
        blank=True,
        on_delete=models.CASCADE,
        related_name="custom_poster_templates",
    )
    slug = models.SlugField(max_length=100)
    name = models.CharField(max_length=120)
    subtitle = models.CharField(max_length=160, blank=True)
    style_variant = models.CharField(
        max_length=40, choices=StyleVariant.choices, default=StyleVariant.MINIMAL_IVORY
    )
    tier = models.CharField(max_length=20, choices=Tier.choices, default=Tier.PREMIUM)
    aspect_ratio = models.CharField(max_length=10, choices=AspectRatio.choices, default=AspectRatio.SQUARE)
    design_tokens = models.JSONField(default=dict, blank=True)
    default_headline = models.CharField(max_length=160, blank=True)
    default_subheadline = models.CharField(max_length=240, blank=True)
    default_offer_text = models.CharField(max_length=200, blank=True)
    default_offer_badge = models.CharField(max_length=60, blank=True)
    default_cta_text = models.CharField(max_length=80, blank=True)
    is_system = models.BooleanField(default=False)
    is_published = models.BooleanField(
        default=True,
        help_text="Platform templates marked published are available to every shop on Sharp ERP.",
    )
    sort_order = models.PositiveSmallIntegerField(default=1)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )

    class Meta:
        ordering = ["sort_order", "name"]
        constraints = [
            models.UniqueConstraint(
                fields=["festival", "slug"],
                condition=Q(organization__isnull=True, festival__isnull=False),
                name="uniq_global_festival_template_slug",
            ),
            models.UniqueConstraint(
                fields=["slug"],
                condition=Q(organization__isnull=True, festival__isnull=True),
                name="uniq_global_universal_template_slug",
            ),
        ]

    def __str__(self):
        fest = self.festival.name if self.festival_id else "Universal"
        return f"{fest} · {self.name}"


class PosterBrandSettings(TimeStampedModel):
    """Saved brand details and auto-generation rules for Super Admin or each Organization."""

    scope = models.CharField(max_length=16, choices=Scope.choices, default=Scope.ORGANIZATION)
    organization = models.OneToOneField(
        "tenancy.Organization",
        null=True,
        blank=True,
        on_delete=models.CASCADE,
        related_name="poster_brand_settings",
    )
    brand_name = models.CharField(max_length=150)
    tagline = models.CharField(max_length=200, blank=True)
    phone = models.CharField(max_length=30, blank=True)
    email = models.EmailField(blank=True)
    address = models.CharField(max_length=300, blank=True)
    website = models.CharField(max_length=200, blank=True)
    primary_color = models.CharField(max_length=16, default="#b0161d")
    accent_color = models.CharField(max_length=16, default="#f59e0b")
    logo = models.ImageField(upload_to=_brand_logo_path, blank=True)
    auto_create_enabled = models.BooleanField(default=True)
    auto_days_before = models.PositiveSmallIntegerField(default=15)
    default_aspect_ratio = models.CharField(max_length=10, choices=AspectRatio.choices, default=AspectRatio.SQUARE)

    class Meta:
        verbose_name = "Poster brand settings"
        verbose_name_plural = "Poster brand settings"
        constraints = [
            models.UniqueConstraint(
                fields=["scope"],
                condition=Q(organization__isnull=True),
                name="uniq_platform_poster_brand",
            ),
        ]

    def __str__(self):
        return f"{self.brand_name} ({self.scope})"


class FestivalPoster(TimeStampedModel):
    """Auto-created or customized festival poster ready for preview, download, and WhatsApp."""

    class Status(models.TextChoices):
        READY = "ready", "Auto-created & Ready"
        CUSTOMIZED = "customized", "Customized"
        PUBLISHED = "published", "Shared on WhatsApp"

    scope = models.CharField(max_length=16, choices=Scope.choices, default=Scope.ORGANIZATION)
    organization = models.ForeignKey(
        "tenancy.Organization",
        null=True,
        blank=True,
        on_delete=models.CASCADE,
        related_name="festival_posters",
    )
    festival = models.ForeignKey(Festival, on_delete=models.CASCADE, related_name="posters")
    template = models.ForeignKey(PosterTemplate, on_delete=models.PROTECT, related_name="posters")
    title = models.CharField(max_length=180)
    brand_name = models.CharField(max_length=150)
    tagline = models.CharField(max_length=200, blank=True)
    headline = models.CharField(max_length=160)
    subheadline = models.CharField(max_length=260, blank=True)
    offer_badge = models.CharField(max_length=60, blank=True)
    offer_text = models.CharField(max_length=220, blank=True)
    cta_text = models.CharField(max_length=80, blank=True)
    phone = models.CharField(max_length=30, blank=True)
    address = models.CharField(max_length=300, blank=True)
    website = models.CharField(max_length=200, blank=True)
    aspect_ratio = models.CharField(max_length=10, choices=AspectRatio.choices, default=AspectRatio.SQUARE)
    custom_tokens = models.JSONField(default=dict, blank=True)
    design = models.JSONField(default=dict, blank=True)
    logo_image = models.ImageField(upload_to=_poster_logo_path, blank=True)
    rendered_image = models.ImageField(upload_to=_poster_render_path, blank=True)
    is_auto_created = models.BooleanField(default=True)
    is_customized = models.BooleanField(default=False)
    status = models.CharField(max_length=16, choices=Status.choices, default=Status.READY)
    last_whatsapp_template = models.ForeignKey(
        "messaging.MessageTemplate",
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="+",
    )
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )

    class Meta:
        ordering = ["festival__festival_date", "-updated_at"]

    def __str__(self):
        return f"{self.title} ({self.brand_name})"
