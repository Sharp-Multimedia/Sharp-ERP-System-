"""Document numbers: PREFIX-FY-00001, unique and gap-free within a transaction."""

from datetime import date

from django.db import transaction
from django.utils import timezone

from .models import DocumentSequence


def fiscal_year(d: date | None = None) -> str:
    """Indian financial year code: April 2026 - March 2027 -> '2627'."""
    d = d or timezone.localdate()
    start = d.year if d.month >= 4 else d.year - 1
    return f"{start % 100:02d}{(start + 1) % 100:02d}"


def next_number(organization, doc_type: str, *, store=None, prefix: str | None = None, width: int = 5) -> str:
    fy = fiscal_year()
    with transaction.atomic():
        seq, _ = DocumentSequence.objects.select_for_update().get_or_create(
            organization=organization, store=store, doc_type=doc_type, fiscal_year=fy
        )
        seq.last_number += 1
        seq.save(update_fields=["last_number"])
    head = prefix or doc_type
    if store is not None:
        head = f"{store.code}-{head}"
    return f"{head}-{fy}-{seq.last_number:0{width}d}"
