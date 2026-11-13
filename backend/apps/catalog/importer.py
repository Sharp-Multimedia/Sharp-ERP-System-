"""Validated CSV/XLSX product import (upsert by SKU) and export.

Import is two-phase: a dry run validates every row and reports errors; a commit applies all
rows in one transaction, or none if any row fails.
"""

import csv
import io
from decimal import Decimal, InvalidOperation

from django.db import transaction
from openpyxl import Workbook, load_workbook

from apps.audit import services as audit
from apps.core.exceptions import ServiceError

from . import services
from .models import Brand, Category, Product, TaxRate, Unit

MAX_ROWS = 10_000
MAX_BYTES = 5 * 1024 * 1024

COLUMNS = [
    "sku",
    "name",
    "name_mr",
    "name_hi",
    "category",
    "subcategory",
    "brand",
    "base_unit",
    "tax_rate",
    "hsn_code",
    "mrp",
    "selling_price",
    "purchase_price",
    "price_includes_tax",
    "track_batches",
    "track_expiry",
    "min_stock",
    "max_stock",
    "status",
    "barcodes",
]
REQUIRED = ["sku", "name", "base_unit", "tax_rate", "selling_price"]
TRUE = {"1", "true", "yes", "y"}
FALSE = {"0", "false", "no", "n", ""}


class RowError(Exception):
    def __init__(self, field, message):
        super().__init__(message)
        self.field = field
        self.message = message


class RowErrors(Exception):
    def __init__(self, errors: list[RowError]):
        super().__init__("; ".join(e.message for e in errors))
        self.errors = errors


class _Collector:
    """Evaluates each field independently so a row reports all of its problems at once."""

    def __init__(self):
        self.errors: list[RowError] = []

    def __call__(self, fn, *args, default=None):
        try:
            return fn(*args)
        except RowError as e:
            self.errors.append(e)
            return default


def read_rows(upload) -> list[dict]:
    if upload.size > MAX_BYTES:
        raise ServiceError("File is larger than 5 MB.", code="file_too_large")
    name = upload.name.lower()
    if name.endswith(".csv"):
        text = upload.read().decode("utf-8-sig")
        rows = list(csv.DictReader(io.StringIO(text)))
    elif name.endswith(".xlsx"):
        wb = load_workbook(upload, read_only=True, data_only=True)
        ws = wb.active
        it = ws.iter_rows(values_only=True)
        header = [str(h).strip().lower() if h is not None else "" for h in next(it, [])]
        rows = [
            {header[i]: ("" if v is None else str(v)) for i, v in enumerate(r) if i < len(header)}
            for r in it
            if any(v not in (None, "") for v in r)
        ]
    else:
        raise ServiceError("Upload a .csv or .xlsx file.", code="unsupported_file")
    if len(rows) > MAX_ROWS:
        raise ServiceError(f"At most {MAX_ROWS} rows per import.", code="too_many_rows")
    rows = [{(k or "").strip().lower(): (v or "").strip() for k, v in r.items()} for r in rows]
    if rows:
        missing = [c for c in REQUIRED if c not in rows[0]]
        if missing:
            raise ServiceError(
                f"Missing columns: {', '.join(missing)}.",
                code="missing_columns",
                details={"columns": missing},
            )
    return rows


def _bool(row, field, default):
    v = row.get(field, "").lower()
    if v == "" and field in row:
        return default
    if v in TRUE:
        return True
    if v in FALSE:
        return False
    raise RowError(field, "Use yes or no.")


def _dec(row, field, default=None):
    v = row.get(field, "").replace(",", "")
    if v == "":
        if default is None:
            raise RowError(field, "Required.")
        return default
    try:
        d = Decimal(v)
    except InvalidOperation:
        raise RowError(field, "Must be a number.") from None
    if d < 0:
        raise RowError(field, "Cannot be negative.")
    return d


class _Resolver:
    """Caches lookups and creates missing categories/brands during commit only."""

    def __init__(self, org, commit):
        self.org, self.commit = org, commit
        self.units = {u.code.upper(): u for u in Unit.objects.filter(organization=org, is_active=True)}
        self.taxes = {t.rate.normalize(): t for t in TaxRate.objects.filter(organization=org, is_active=True)}
        self.cats, self.brands = {}, {}

    def unit(self, code):
        u = self.units.get(code.upper())
        if not u:
            raise RowError("base_unit", f"Unknown unit {code}. Use one of: {', '.join(sorted(self.units))}.")
        return u

    def tax(self, value):
        try:
            rate = Decimal(value.rstrip("%")).normalize()
        except InvalidOperation:
            raise RowError("tax_rate", "Use a GST percentage such as 5 or 18.") from None
        t = self.taxes.get(rate)
        if not t:
            raise RowError("tax_rate", f"No active tax rate of {value}%.")
        return t

    def category(self, name, parent=None):
        if not name:
            return None
        key = (name.lower(), parent.pk if parent else None)
        if key not in self.cats:
            found = Category.objects.filter(organization=self.org, name__iexact=name, parent=parent).first()
            if not found and self.commit:
                found = Category.objects.create(organization=self.org, name=name, parent=parent)
            self.cats[key] = found
        return self.cats[key]

    def brand(self, name):
        if not name:
            return None
        if name.lower() not in self.brands:
            found = Brand.objects.filter(organization=self.org, name__iexact=name).first()
            if not found and self.commit:
                found = Brand.objects.create(organization=self.org, name=name)
            self.brands[name.lower()] = found
        return self.brands[name.lower()]


def _row_to_kwargs(row, r: _Resolver):
    get = _Collector()
    for f in REQUIRED:
        if not row.get(f):
            get.errors.append(RowError(f, "Required."))

    def _category():
        category = r.category(row.get("category", ""))
        sub = row.get("subcategory", "")
        if sub:
            if not row.get("category"):
                raise RowError("subcategory", "Needs a category.")
            category = r.category(sub, parent=category) if category else None
        return category

    def _status():
        status = row.get("status", "").lower() or "active"
        if status not in Product.Status.values:
            raise RowError("status", "Use active, inactive or discontinued.")
        return status

    track_batches = get(_bool, row, "track_batches", False, default=False)
    track_expiry = get(_bool, row, "track_expiry", False, default=False)
    if track_expiry and not track_batches:
        get.errors.append(RowError("track_expiry", "Expiry tracking needs batch tracking."))
    data = {
        "sku": row.get("sku", ""),
        "name": row.get("name", ""),
        "category": get(_category),
        "brand": r.brand(row.get("brand", "")),
        "base_unit": get(r.unit, row.get("base_unit", "")) if row.get("base_unit") else None,
        "tax_rate": get(r.tax, row.get("tax_rate", "")) if row.get("tax_rate") else None,
        "hsn_code": row.get("hsn_code", ""),
        "mrp": get(_dec, row, "mrp", Decimal("0")),
        "selling_price": get(_dec, row, "selling_price") if row.get("selling_price") else None,
        "purchase_price": get(_dec, row, "purchase_price", Decimal("0")),
        "price_includes_tax": get(_bool, row, "price_includes_tax", True),
        "track_batches": track_batches,
        "track_expiry": track_expiry,
        "min_stock": get(_dec, row, "min_stock", Decimal("0")),
        "max_stock": get(_dec, row, "max_stock", Decimal("0")),
        "status": get(_status),
    }
    if get.errors:
        raise RowErrors(get.errors)
    translations = {"mr": row.get("name_mr", ""), "hi": row.get("name_hi", "")}
    barcodes = [{"barcode": b.strip()} for b in row.get("barcodes", "").split("|") if b.strip()]
    return data, translations, barcodes


def run_import(ctx, upload, *, commit: bool, request=None) -> dict:
    rows = read_rows(upload)
    errors, created, updated = [], 0, 0
    seen_skus, seen_barcodes = {}, {}

    try:
        with transaction.atomic():
            resolver = _Resolver(ctx.organization, commit)
            for i, row in enumerate(rows, start=2):  # row 1 is the header
                try:
                    data, translations, barcodes = _row_to_kwargs(row, resolver)
                    sku = data["sku"]
                    if sku in seen_skus:
                        raise RowError("sku", f"Duplicate SKU in file (also row {seen_skus[sku]}).")
                    seen_skus[sku] = i
                    for b in barcodes:
                        if b["barcode"] in seen_barcodes:
                            raise RowError(
                                "barcodes",
                                f"Barcode {b['barcode']} repeats row {seen_barcodes[b['barcode']]}.",
                            )
                        seen_barcodes[b["barcode"]] = i
                    existing = Product.objects.filter(organization=ctx.organization, sku=sku).first()
                    with transaction.atomic():  # savepoint so one bad row doesn't poison the rest
                        if existing:
                            # Keep pack barcodes and units already set up in the app.
                            keep = [
                                {"barcode": x.barcode, "unit": x.unit}
                                for x in existing.barcodes.exclude(
                                    barcode__in=[b["barcode"] for b in barcodes]
                                )
                            ]
                            services.update_product(
                                ctx,
                                existing,
                                data,
                                translations=translations,
                                barcodes=keep + barcodes if barcodes else None,
                                source="import",
                            )
                            updated += 1
                        else:
                            services.create_product(
                                ctx, data, translations=translations, barcodes=barcodes, source="import"
                            )
                            created += 1
                except RowErrors as e:
                    errors.extend({"row": i, "field": x.field, "message": x.message} for x in e.errors)
                except RowError as e:
                    errors.append({"row": i, "field": e.field, "message": e.message})
                except ServiceError as e:
                    field = next(iter(e.details), "") if isinstance(e.details, dict) else ""
                    errors.append({"row": i, "field": field, "message": str(e.detail)})
                except Exception as e:  # noqa: BLE001 - report model validation per row
                    msgs = getattr(e, "message_dict", None)
                    if msgs:
                        field, m = next(iter(msgs.items()))
                        errors.append({"row": i, "field": field, "message": m[0]})
                    else:
                        raise
            if errors or not commit:
                raise _Rollback()
    except _Rollback:
        pass

    applied = commit and not errors
    if applied:
        audit.record(
            "product.imported",
            request=request,
            actor=ctx.user,
            organization=ctx.organization,
            summary=f"Imported products: {created} created, {updated} updated",
            changes={"file": upload.name, "created": created, "updated": updated},
        )
    return {"rows": len(rows), "created": created, "updated": updated, "errors": errors, "applied": applied}


class _Rollback(Exception):
    pass


def export_rows(products):
    for p in products:
        tr = {t.language: t.name for t in p.translations.all()}
        cat = p.category
        yield [
            p.sku,
            p.name,
            tr.get("mr", ""),
            tr.get("hi", ""),
            (cat.parent.name if cat and cat.parent else (cat.name if cat else "")),
            (cat.name if cat and cat.parent else ""),
            p.brand.name if p.brand else "",
            p.base_unit.code,
            f"{p.tax_rate.rate.normalize()}",
            p.hsn_code,
            f"{p.mrp}",
            f"{p.selling_price}",
            f"{p.purchase_price}",
            "yes" if p.price_includes_tax else "no",
            "yes" if p.track_batches else "no",
            "yes" if p.track_expiry else "no",
            f"{p.min_stock.normalize()}",
            f"{p.max_stock.normalize()}",
            p.status,
            "|".join(b.barcode for b in p.barcodes.all()),
        ]


def export_file(products, fmt: str) -> tuple[bytes, str]:
    rows = export_rows(products)
    if fmt == "xlsx":
        wb = Workbook(write_only=True)
        ws = wb.create_sheet("Products")
        ws.append(COLUMNS)
        for r in rows:
            ws.append(r)
        buf = io.BytesIO()
        wb.save(buf)
        return buf.getvalue(), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(COLUMNS)
    w.writerows(rows)
    return ("﻿" + buf.getvalue()).encode("utf-8"), "text/csv; charset=utf-8"
