"""Website leads (people who asked to be contacted), website visits, and visitors who told us who they are.

Privacy: a SiteVisit holds no personal data: no IP address, no name. `visitor_id` is a random id the
browser generates and keeps in localStorage, only so repeat visits are not counted as new visitors.
A name is attached to a visitor_id only when that person gives it themselves: by sending the demo form
(Lead) or by signing up / logging in (KnownVisitor). Everyone else stays anonymous.
"""

from django.conf import settings
from django.db import models

from apps.core.models import TimeStampedModel


class Lead(TimeStampedModel):
    class Status(models.TextChoices):
        NEW = "new", "New"
        CONTACTED = "contacted", "Contacted"
        DEMO = "demo", "Demo done"
        CONVERTED = "converted", "Converted"
        LOST = "lost", "Lost"

    class StoreType(models.TextChoices):
        KIRANA = "kirana", "Kirana / general store"
        SUPERMARKET = "supermarket", "Supermarket"
        CHAIN = "chain", "Multi-branch chain"
        OTHER = "other", "Other"

    name = models.CharField(max_length=120)
    phone = models.CharField(max_length=20, db_index=True)
    email = models.EmailField(blank=True)
    business_name = models.CharField(max_length=150, blank=True)
    city = models.CharField(max_length=80, blank=True)
    store_type = models.CharField(max_length=20, choices=StoreType.choices, blank=True)
    message = models.TextField(blank=True, max_length=1000)
    # Where it came from (copied from the visit, so traffic sources can be compared with leads)
    form = models.CharField(max_length=40, blank=True, help_text="Which form: demo, callback, enterprise…")
    source = models.CharField(max_length=60, blank=True)
    utm_campaign = models.CharField(max_length=100, blank=True)
    visitor_id = models.CharField(max_length=40, blank=True, db_index=True)
    # Follow-up by the Sharp ERP team
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.NEW, db_index=True)
    notes = models.TextField(blank=True)
    contacted_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self):
        return f"{self.name} ({self.phone})"


class SiteVisit(models.Model):
    """One page view of the public website. Anonymous by design (see module docstring)."""

    class Device(models.TextChoices):
        MOBILE = "mobile", "Mobile"
        TABLET = "tablet", "Tablet"
        DESKTOP = "desktop", "Desktop"

    created_at = models.DateTimeField(auto_now_add=True, db_index=True)
    visitor_id = models.CharField(max_length=40, db_index=True)
    path = models.CharField(max_length=200, default="/")
    source = models.CharField(max_length=60, blank=True, db_index=True)
    referrer_domain = models.CharField(max_length=120, blank=True)
    utm_medium = models.CharField(max_length=60, blank=True)
    utm_campaign = models.CharField(max_length=100, blank=True)
    device = models.CharField(max_length=10, choices=Device.choices, default=Device.DESKTOP)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self):
        return f"{self.created_at:%Y-%m-%d %H:%M} {self.path} ({self.source or 'Direct'})"


class KnownVisitor(TimeStampedModel):
    """A browser whose owner identified themselves, so the super admin sees a name next to its visits."""

    class Kind(models.TextChoices):
        LEAD = "lead", "Demo request"
        ACCOUNT = "account", "Account"

    visitor_id = models.CharField(max_length=40, unique=True)
    kind = models.CharField(max_length=10, choices=Kind.choices)
    name = models.CharField(max_length=150)
    phone = models.CharField(max_length=20, blank=True)
    email = models.EmailField(blank=True)
    business_name = models.CharField(max_length=150, blank=True)
    lead = models.ForeignKey(Lead, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    user = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    organization = models.ForeignKey("tenancy.Organization", null=True, blank=True, on_delete=models.SET_NULL, related_name="+")

    def __str__(self):
        return f"{self.name} ({self.visitor_id})"
