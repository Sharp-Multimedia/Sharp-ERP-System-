"""Campaign audience from an uploaded contact list (CSV / Excel), like Interakt's 'Upload CSV'.

The file is read and checked first (preview); the campaign is then created from the cleaned list.
New numbers become customers with WhatsApp consent (the owner confirms they agreed); anyone who opted out
(replied STOP, or was unticked) is skipped.
"""

import csv
import io
import re

from django.utils import timezone
from openpyxl import load_workbook

from apps.core.exceptions import ServiceError

MAX_BYTES = 5 * 1024 * 1024
MAX_CONTACTS = 5000
PHONE_COLUMNS = ("phone", "mobile", "mobile number", "phone number", "whatsapp", "whatsapp number", "number",
                 "contact", "contact number", "mobile no", "phone no", "mob")
NAME_COLUMNS = ("name", "customer name", "full name", "customer", "contact name", "first name")


def _cell(v) -> str:
    if v is None:
        return ""
    if isinstance(v, float) and v.is_integer():  # Excel stores 9876543210 as 9876543210.0
        v = int(v)
    return str(v).strip()


def _rows(upload) -> list[dict]:
    if upload is None:
        raise ServiceError("Choose a .csv or .xlsx file.", code="file_missing")
    if upload.size > MAX_BYTES:
        raise ServiceError("File is larger than 5 MB.", code="file_too_large")
    name = (upload.name or "").lower()
    if name.endswith(".csv"):
        raw = upload.read()
        try:
            text = raw.decode("utf-8-sig")
        except UnicodeDecodeError:
            text = raw.decode("latin-1")
        return [{(k or "").strip().lower(): _cell(v) for k, v in r.items()} for r in csv.DictReader(io.StringIO(text))]
    if name.endswith(".xlsx"):
        ws = load_workbook(upload, read_only=True, data_only=True).active
        it = ws.iter_rows(values_only=True)
        header = [_cell(h).lower() for h in next(it, [])]
        return [{header[i]: _cell(v) for i, v in enumerate(r) if i < len(header)} for r in it if any(v not in (None, "") for v in r)]
    raise ServiceError("Upload a .csv or .xlsx file (Excel: File → Save as → .xlsx).", code="unsupported_file")


def normalize(value: str) -> str | None:
    """+91XXXXXXXXXX for Indian mobiles (10 digits, or 91 / 0 prefixed); +<8-15 digits> for others written with +."""
    raw = (value or "").strip()
    digits = re.sub(r"\D", "", raw)
    if len(digits) == 11 and digits.startswith("0"):
        digits = digits[1:]
    if len(digits) == 10 and digits[0] in "6789":
        return f"+91{digits}"
    if len(digits) == 12 and digits.startswith("91") and digits[2] in "6789":
        return f"+{digits}"
    if raw.startswith("+") and 8 <= len(digits) <= 15:
        return f"+{digits}"
    return None


def parse(upload) -> dict:
    rows = _rows(upload)
    if not rows:
        raise ServiceError("The file has no rows.", code="empty_file")
    cols = list(rows[0].keys())
    phone_col = next((c for c in PHONE_COLUMNS if c in cols), None)
    if phone_col is None:
        raise ServiceError("Could not find a phone column. Name it 'Phone' or 'Mobile'.", code="no_phone_column",
                           details={"columns": cols})
    name_col = next((c for c in NAME_COLUMNS if c in cols), None)
    seen, contacts, invalid, duplicates = set(), [], [], 0
    for i, r in enumerate(rows, start=2):  # row 1 is the header
        phone = normalize(r.get(phone_col, ""))
        if phone is None:
            if r.get(phone_col, "") or (name_col and r.get(name_col)):
                invalid.append({"row": i, "value": r.get(phone_col, "")[:30], "name": (r.get(name_col) or "")[:60] if name_col else ""})
            continue
        if phone in seen:
            duplicates += 1
            continue
        seen.add(phone)
        contacts.append({"name": ((r.get(name_col) or "") if name_col else "")[:150], "phone": phone})
    if len(contacts) > MAX_CONTACTS:
        raise ServiceError(f"At most {MAX_CONTACTS} contacts per campaign.", code="too_many_contacts")
    return {"contacts": contacts, "invalid": invalid[:50], "invalid_count": len(invalid), "duplicates": duplicates,
            "total_rows": len(rows), "phone_column": phone_col, "name_column": name_col or ""}


def customers_for(ctx, contacts: list[dict]) -> tuple[list, int]:
    """Customers for the imported numbers (created when new). Returns (customers, skipped_opted_out)."""
    from apps.customers.models import Customer

    org, now = ctx.organization, timezone.now()
    clean = {}
    for c in contacts[:MAX_CONTACTS]:
        phone = normalize(str(c.get("phone", "")))
        if phone and phone not in clean:
            clean[phone] = str(c.get("name", "")).strip()[:150]
    existing = {c.phone: c for c in Customer.objects.filter(organization=org, phone__in=list(clean))}
    skipped, give_consent, result = 0, [], []
    for c in existing.values():
        if not c.is_active or (not c.consent_whatsapp and c.consent_updated_at):  # opted out (STOP / unticked)
            skipped += 1
            continue
        if not c.consent_whatsapp:
            give_consent.append(c.pk)
        result.append(c)
    if give_consent:
        Customer.objects.filter(pk__in=give_consent).update(consent_whatsapp=True, consent_updated_at=now)
    new = [Customer(organization=org, name=name or phone, phone=phone, consent_whatsapp=True, consent_updated_at=now)
           for phone, name in clean.items() if phone not in existing]
    if new:
        Customer.objects.bulk_create(new, batch_size=500)
        result += list(Customer.objects.filter(organization=org, phone__in=[c.phone for c in new]))
    return result, skipped
