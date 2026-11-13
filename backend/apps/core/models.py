import uuid

from django.db import models


class UUIDModel(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)

    class Meta:
        abstract = True


class TimeStampedModel(UUIDModel):
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        abstract = True


class OrganizationScopedModel(TimeStampedModel):
    """Base for every tenant-owned row. The organization reference is explicit and required."""

    organization = models.ForeignKey(
        "tenancy.Organization", on_delete=models.PROTECT, related_name="+", db_index=True
    )

    class Meta:
        abstract = True


class DocumentSequence(models.Model):
    """Gap-free counters per organization, document type, store and Indian financial year."""

    organization = models.ForeignKey("tenancy.Organization", on_delete=models.CASCADE, related_name="+")
    store = models.ForeignKey(
        "tenancy.Store", null=True, blank=True, on_delete=models.CASCADE, related_name="+"
    )
    doc_type = models.CharField(max_length=20)
    fiscal_year = models.CharField(max_length=4, help_text="e.g. 2627 for April 2026 - March 2027")
    last_number = models.PositiveIntegerField(default=0)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["organization", "store", "doc_type", "fiscal_year"], name="uniq_doc_sequence"
            ),
            models.UniqueConstraint(
                fields=["organization", "doc_type", "fiscal_year"],
                condition=models.Q(store__isnull=True),
                name="uniq_doc_sequence_orgwide",
            ),
        ]

    def __str__(self):
        return f"{self.doc_type}-{self.fiscal_year}:{self.last_number}"
