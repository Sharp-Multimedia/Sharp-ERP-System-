"""Natural-language & voice ERP assistant (`POST /api/v1/assistant/ask/`).

Answers plain-English, Hinglish, Hindi, and Marathi business questions strictly from
the authenticated organization's database rows, respecting every tenant store filter
and role permission check (`self.tenant.has(...)`).

When `GEMINI_API_KEY` or `OPENAI_API_KEY` is configured in the environment, an optional
summarization helper can phrase complex freeform responses using ONLY the permission-checked
facts already gathered below — otherwise responses are generated locally at zero cost.
"""

import json
import os
import re
import urllib.error
import urllib.request
from datetime import date, timedelta
from decimal import Decimal

from django.db.models import Count, Q, Sum
from django.db.models.functions import Coalesce
from django.utils import timezone

from apps.catalog.models import Product
from apps.customers.models import Customer, CustomerLedgerEntry
from apps.hr import services as hr_services
from apps.hr.models import Employee
from apps.inventory.models import Bucket, InventoryBalance, InventoryBatch
from apps.posters.models import Festival
from apps.posters.services import ensure_catalog_seeded
from apps.purchasing.models import PurchaseOrder, Supplier, SupplierLedgerEntry
from apps.purchasing.services import reorder_suggestions
from apps.sales.models import CashierShift, Invoice, InvoiceItem, Payment

ZERO = Decimal("0")
DEVANAGARI_RE = re.compile(r"[\u0900-\u097f]")

MARATHI_MARKERS = ("आजची", "विक्री", "किती", "ग्राहक", "थकबाकी", "माल", "स्टॉक", "उद्या", "कर्मचारी", "नफा")
HINDI_MARKERS = ("आज", "बिक्री", "कितना", "कितनी", "उधार", "मुनाफा", "स्टॉक", "कम", "ग्राहक", "कर्मचारी", "सण")


def _money(value: Decimal | int | float | None) -> str:
    val = Decimal(value or 0).quantize(Decimal("0.01"))
    # Standard Indian comma formatting: 12,34,567.00
    neg = "-" if val < 0 else ""
    s = f"{abs(val):.2f}"
    whole, dec = s.split(".")
    if len(whole) > 3:
        last3 = whole[-3:]
        rest = whole[:-3]
        groups = []
        while len(rest) > 2:
            groups.append(rest[-2:])
            rest = rest[:-2]
        if rest:
            groups.append(rest)
        whole = ",".join(reversed(groups)) + "," + last3
    return f"{neg}₹{whole}.{dec}"


def _qty(value: Decimal | None) -> str:
    if not value:
        return "0"
    norm = value.normalize()
    s = format(norm, "f")
    return s.rstrip("0").rstrip(".") if "." in s else s


def detect_language(text: str, preferred: str | None = None) -> str:
    if DEVANAGARI_RE.search(text):
        if any(w in text for w in MARATHI_MARKERS) or preferred == "mr":
            return "mr"
        return "hi"
    if preferred in ("en", "hi", "mr"):
        return preferred
    return "en"


def _t(lang: str, en: str, hi: str, mr: str) -> str:
    return mr if lang == "mr" else hi if lang == "hi" else en


def _parse_period(q: str, today: date) -> tuple[str, date, date]:
    low = q.lower()
    if any(k in low for k in ("yesterday", "kal ", "कल", "काल")) and "tomorrow" not in low:
        y = today - timedelta(days=1)
        return "yesterday", y, y
    if any(k in low for k in ("this week", "7 day", "week", "hafte", "सप्ताह", "आठवडा")):
        return "week", today - timedelta(days=6), today
    if any(k in low for k in ("this month", "month", "mahine", "महीने", "महिना")):
        return "month", today.replace(day=1), today
    return "today", today, today


def _period_label(kind: str, lang: str) -> str:
    return {
        "today": _t(lang, "Today", "आज", "आज"),
        "yesterday": _t(lang, "Yesterday", "कल", "काल"),
        "week": _t(lang, "Last 7 days", "पिछले 7 दिन", "मागील ७ दिवस"),
        "month": _t(lang, "This month", "इस महीने", "या महिन्यात"),
    }.get(kind, kind)


def _stores_scope(ctx, store_id: str | None = None):
    stores = ctx.accessible_stores()
    if store_id:
        stores = stores.filter(pk=store_id)
    return stores


def _sales_queryset(ctx, stores):
    qs = Invoice.objects.filter(
        organization=ctx.organization,
        store__in=stores,
        status=Invoice.Status.COMPLETED,
    )
    if not ctx.has("shift.view_all"):
        qs = qs.filter(cashier=ctx.user)
    return qs


def _reply(
    answer: str,
    *,
    intent: str,
    lang: str,
    spoken: str | None = None,
    metrics: list[dict] | None = None,
    items: list[dict] | None = None,
    actions: list[dict] | None = None,
    suggestions: list[str] | None = None,
) -> dict:
    clean_spoken = (spoken or answer).replace("₹", "rupees ").replace("*", "")
    return {
        "intent": intent,
        "language": lang,
        "answer": answer,
        "spoken": clean_spoken,
        "metrics": metrics or [],
        "items": items or [],
        "actions": actions or [],
        "suggestions": suggestions or default_suggestions(lang),
    }


def _denied(lang: str, perm_label: str, intent: str) -> dict:
    msg = _t(
        lang,
        f"You don't have permission to view {perm_label}. Ask your business owner or manager for access.",
        f"आपके पास {perm_label} देखने की अनुमति नहीं है।",
        f"तुम्हाला {perm_label} पाहण्याची परवानगी नाही.",
    )
    return _reply(msg, intent=intent, lang=lang)


def default_suggestions(lang: str = "en") -> list[str]:
    if lang == "hi":
        return [
            "आज की बिक्री कितनी है?",
            "इस सप्ताह की बिक्री और मुनाफा",
            "कौन से आइटम कम स्टॉक में हैं?",
            "सबसे ज्यादा बिकने वाले आइटम",
            "किस ग्राहक का कितना उधार बाकी है?",
            "आज कितने कर्मचारी उपस्थित हैं?",
        ]
    if lang == "mr":
        return [
            "आजची विक्री किती झाली?",
            "या आठवड्याची विक्री व नफा",
            "कोणत्या वस्तूंचा स्टॉक कमी आहे?",
            "सर्वाधिक विकले जाणारे उत्पादने",
            "ग्राहकांची बाकी थकबाकी किती?",
            "आज किती कर्मचारी हजर आहेत?",
        ]
    return [
        "What is today's sale?",
        "Sales & profit this week",
        "Which items are low on stock?",
        "Top selling products today",
        "Who owes money (customer dues)?",
        "How many staff are present today?",
    ]


# ---------------------------------------------------------------------------
# Intent handlers
# ---------------------------------------------------------------------------


def _handle_sales(ctx, q: str, lang: str, store_id: str | None) -> dict:
    if not ctx.has("pos.sell"):
        return _denied(lang, _t(lang, "sales records", "बिक्री डेटा", "विक्री माहिती"), "sales")

    today = timezone.localdate()
    kind, d_from, d_to = _parse_period(q, today)
    stores = _stores_scope(ctx, store_id)
    base = _sales_queryset(ctx, stores)
    bills = base.filter(billed_at__date__range=(d_from, d_to))

    agg = bills.aggregate(
        total=Coalesce(Sum("grand_total"), ZERO),
        n=Count("id"),
        taxable=Coalesce(Sum("taxable_total"), ZERO),
        cost=Coalesce(Sum("cost_total"), ZERO),
        cgst=Coalesce(Sum("cgst_total"), ZERO),
        sgst=Coalesce(Sum("sgst_total"), ZERO),
        igst=Coalesce(Sum("igst_total"), ZERO),
        cess=Coalesce(Sum("cess_total"), ZERO),
        credit=Coalesce(Sum("credit_total"), ZERO),
        discount=Coalesce(Sum("discount_total"), ZERO),
    )
    sales = agg["total"]
    count = agg["n"] or 0
    avg = (sales / count) if count else ZERO
    gst = agg["cgst"] + agg["sgst"] + agg["igst"] + agg["cess"]

    # Payment split
    pay_rows = (
        Payment.objects.filter(invoice__in=bills, kind=Payment.Kind.SALE)
        .exclude(status__in=["failed", "refunded"])
        .values("method")
        .annotate(amt=Coalesce(Sum("amount"), ZERO))
        .order_by("-amt")
    )
    by_method = {r["method"]: r["amt"] for r in pay_rows}
    split_parts = [f"{m.upper()}: {_money(a)}" for m, a in by_method.items() if a]
    if agg["credit"]:
        split_parts.append(f"Credit: {_money(agg['credit'])}")

    label = _period_label(kind, lang)
    metrics = [
        {"label": f"{label} Sales", "value": _money(sales)},
        {"label": _t(lang, "Bills", "बिल", "बिले"), "value": str(count)},
        {"label": _t(lang, "Avg Bill", "औसत बिल", "सरासरी बिल"), "value": _money(avg)},
    ]

    low = q.lower()
    wants_profit = any(w in low for w in ("profit", "margin", "gst", "tax", "munafa", "मुनाफा", "नफा", "जीएसटी"))
    if ctx.has("report.view") and (wants_profit or sales > 0):
        margin = agg["taxable"] - agg["cost"]
        if wants_profit:
            metrics.extend(
                [
                    {"label": _t(lang, "Est. Profit", "अनुमानित मुनाफा", "अंदाजे नफा"), "value": _money(margin)},
                    {"label": "GST", "value": _money(gst)},
                ]
            )
    elif wants_profit and not ctx.has("report.view"):
        return _denied(lang, _t(lang, "profit and tax reports", "मुनाफा व टैक्स रिपोर्ट", "नफा व कर अहवाल"), "profit")

    # Yesterday / previous day comparison for today query
    compare_note = ""
    if kind == "today":
        yest = base.filter(billed_at__date=today - timedelta(days=1)).aggregate(s=Coalesce(Sum("grand_total"), ZERO))["s"]
        metrics.append({"label": _t(lang, "Yesterday", "कल की बिक्री", "कालची विक्री"), "value": _money(yest)})
        if yest > 0:
            pct = round(((sales - yest) / yest) * 100, 1)
            sign = "+" if pct >= 0 else ""
            compare_note = f" ({sign}{pct}% vs yesterday)"

    if by_method:
        metrics.extend([{"label": m.upper(), "value": _money(a)} for m, a in list(by_method.items())[:3]])

    if count == 0:
        ans = _t(
            lang,
            f"No completed bills recorded for {label.lower()} yet.",
            f"{label} में अभी तक कोई बिल दर्ज नहीं हुआ है।",
            f"{label} अद्याप कोणतीही विक्री नोंद झालेली नाही.",
        )
    elif wants_profit and ctx.has("report.view"):
        margin = agg["taxable"] - agg["cost"]
        ans = _t(
            lang,
            f"{label} sales are {_money(sales)} across {count} bills, with an estimated gross margin of {_money(margin)} and GST of {_money(gst)}.",
            f"{label} की कुल बिक्री {count} बिलों में {_money(sales)} रही। अनुमानित मुनाफा {_money(margin)} और GST {_money(gst)} है।",
            f"{label}ची एकूण विक्री {count} बिलांमध्ये {_money(sales)} झाली. अंदाजे नफा {_money(margin)} आणि GST {_money(gst)} आहे.",
        )
    else:
        split_str = f" Payment split — {', '.join(split_parts)}." if split_parts else ""
        ans = _t(
            lang,
            f"{label}'s sales are {_money(sales)} from {count} completed bills (avg {_money(avg)}){compare_note}.{split_str}",
            f"{label} की कुल बिक्री {count} बिलों में {_money(sales)} है (औसत बिल {_money(avg)})।{' ' + ', '.join(split_parts) if split_parts else ''}",
            f"{label}ची एकूण विक्री {count} बिलांमध्ये {_money(sales)} झाली आहे (सरासरी {_money(avg)}).{' ' + ', '.join(split_parts) if split_parts else ''}",
        )

    actions = [{"label": _t(lang, "View Sales", "बिक्री देखें", "विक्री पहा"), "to": "/sales"}]
    if ctx.has("report.view"):
        actions.append({"label": _t(lang, "Open Analytics", "एनालिटिक्स खोलें", "विश्लेषण पहा"), "to": "/analytics"})

    return _reply(ans, intent="sales", lang=lang, metrics=metrics, actions=actions)


def _handle_top_products(ctx, q: str, lang: str, store_id: str | None) -> dict:
    if not ctx.has("pos.sell"):
        return _denied(lang, _t(lang, "top products", "शीर्ष उत्पाद", "टॉप उत्पादने"), "top_products")

    today = timezone.localdate()
    kind, d_from, d_to = _parse_period(q, today)
    stores = _stores_scope(ctx, store_id)
    bills = _sales_queryset(ctx, stores).filter(billed_at__date__range=(d_from, d_to))

    rows = list(
        InvoiceItem.objects.filter(invoice__in=bills)
        .values("product_name", "product__base_unit__code")
        .annotate(qty=Coalesce(Sum("base_quantity"), ZERO), sales=Coalesce(Sum("line_total"), ZERO), n=Count("invoice", distinct=True))
        .order_by("-sales")[:6]
    )
    label = _period_label(kind, lang)
    if not rows:
        return _reply(
            _t(lang, f"No item sales found for {label.lower()}.", f"{label} में कोई उत्पाद बिक्री नहीं मिली।", f"{label} कोणतीही उत्पादन विक्री आढळली नाही."),
            intent="top_products",
            lang=lang,
            actions=[{"label": _t(lang, "Open POS", "POS खोलें", "POS उघडा"), "to": "/pos"}],
        )

    top = rows[0]
    items = [
        {
            "title": r["product_name"],
            "detail": f"{_qty(r['qty'])} {r['product__base_unit__code'] or ''} · {r['n']} bills",
            "value": _money(r["sales"]),
        }
        for r in rows
    ]
    ans = _t(
        lang,
        f"Top seller {label.lower()} is {top['product_name']} with {_money(top['sales'])} ({_qty(top['qty'])} {top['product__base_unit__code'] or 'units'}).",
        f"{label} का सबसे ज्यादा बिकने वाला आइटम {top['product_name']} है ({_money(top['sales'])} · {_qty(top['qty'])} यूनिट)।",
        f"{label} सर्वाधिक विकलेले उत्पादन {top['product_name']} आहे ({_money(top['sales'])} · {_qty(top['qty'])} युनिट).",
    )
    return _reply(
        ans,
        intent="top_products",
        lang=lang,
        items=items,
        metrics=[{"label": _t(lang, "Top Item", "शीर्ष आइटम", "टॉप आयटम"), "value": top["product_name"]}, {"label": _t(lang, "Revenue", "बिक्री", "विक्री"), "value": _money(top["sales"])}],
        actions=[{"label": _t(lang, "View Analytics", "एनालिटिक्स देखें", "विश्लेषण पहा"), "to": "/analytics"}],
    )


def _handle_inventory(ctx, q: str, lang: str, store_id: str | None) -> dict:
    if not ctx.has("inventory.view") and not ctx.has("catalog.view"):
        return _denied(lang, _t(lang, "inventory and stock", "स्टॉक जानकारी", "स्टॉक माहिती"), "inventory")

    stores = list(_stores_scope(ctx, store_id).filter(is_active=True))
    low_q = q.lower()
    today = timezone.localdate()

    # Check if user asked for a specific product ("stock of rice", "price of sugar", "rice kitna hai")
    m = re.search(r"(?:stock|price|rate|qty|quantity|check|available|kitna|bhav|kimat|स्टॉक|भाव)\s+(?:of|for|is|on|ka|ki|ke|चे|चा|ची)?\s*([a-zA-Z0-9ऀ-ॿ\s-]{2,40})", q, re.I)
    if m and not any(w in low_q for w in ("low stock", "out of stock", "expir", "reorder", "kam stock", "कमी स्टॉक")):
        term = re.sub(r"\b(in stock|price|rate|today|please|hai|kitna|available)\b", "", m.group(1), flags=re.I).strip()
        if len(term) >= 2:
            matches = list(Product.objects.filter(organization=ctx.organization, status=Product.Status.ACTIVE, name__icontains=term).select_related("base_unit")[:5])
            if matches:
                items = []
                for p in matches:
                    on_hand = (
                        InventoryBalance.objects.filter(organization=ctx.organization, store__in=stores, product=p, bucket=Bucket.SELLABLE)
                        .aggregate(q=Coalesce(Sum("quantity"), ZERO))["q"]
                    )
                    items.append(
                        {
                            "title": p.name,
                            "detail": f"SKU {p.sku} · Price {_money(p.selling_price)}",
                            "value": f"{_qty(on_hand)} {p.base_unit.code}",
                        }
                    )
                first = items[0]
                ans = _t(
                    lang,
                    f"{first['title']}: {first['value']} in sellable stock (selling price {_money(matches[0].selling_price)}).",
                    f"{first['title']} का उपलब्ध स्टॉक {first['value']} है (बिक्री मूल्य {_money(matches[0].selling_price)})।",
                    f"{first['title']} चा उपलब्ध स्टॉक {first['value']} आहे (विक्री दर {_money(matches[0].selling_price)}).",
                )
                return _reply(
                    ans,
                    intent="product_stock",
                    lang=lang,
                    items=items,
                    actions=[{"label": _t(lang, "Open Inventory", "इन्वेंटरी खोलें", "इन्व्हेंटरी उघडा"), "to": "/inventory"}],
                )

    if any(w in low_q for w in ("expir", "expired", "expiry", "एक्सपायर", "मुदत")):
        if not ctx.has("inventory.view"):
            return _denied(lang, "batch expiry", "inventory")
        soon = today + timedelta(days=30)
        batches = (
            InventoryBatch.objects.filter(
                organization=ctx.organization,
                store__in=stores,
                expiry_date__isnull=False,
                expiry_date__lte=soon,
                balances__bucket=Bucket.SELLABLE,
                balances__quantity__gt=0,
            )
            .select_related("product", "store", "product__base_unit")
            .distinct()
            .order_by("expiry_date")[:6]
        )
        items = [
            {
                "title": b.product.name,
                "detail": f"{b.store.name} · Batch {b.batch_no or 'default'}",
                "value": f"Exp {b.expiry_date.isoformat()}",
            }
            for b in batches
        ]
        if not items:
            return _reply(
                _t(lang, "No sellable batches are expiring in the next 30 days.", "अगले 30 दिनों में कोई बैच एक्सपायर नहीं हो रहा है।", "पुढील ३० दिवसांत कोणतीही बॅच एक्स्पायर होत नाही."),
                intent="expiry",
                lang=lang,
                actions=[{"label": _t(lang, "Open Inventory", "इन्वेंटरी खोलें", "इन्व्हेंटरी उघडा"), "to": "/inventory"}],
            )
        return _reply(
            _t(lang, f"{len(items)} batch(es) are expired or expiring within 30 days.", f"{len(items)} बैच एक्सपायर हो चुके हैं या अगले 30 दिनों में होंगे।", f"{len(items)} बॅच एक्स्पायर झाल्या आहेत किंवा ३० दिवसांत होणार आहेत."),
            intent="expiry",
            lang=lang,
            items=items,
            actions=[{"label": _t(lang, "Open Inventory", "इन्वेंटरी खोलें", "इन्व्हेंटरी उघडा"), "to": "/inventory"}],
        )

    # Default: Low stock / reorder alerts
    low_rows = []
    for st in stores:
        for row in reorder_suggestions(st):
            low_rows.append(
                {
                    "title": row["product"].name,
                    "detail": f"{st.name} · Min {_qty(row['min_stock'])} {row['product'].base_unit.code}",
                    "value": f"{_qty(row['on_hand'])} {row['product'].base_unit.code}",
                    "_sort": row["on_hand"],
                }
            )
    low_rows.sort(key=lambda r: r["_sort"])
    clean_items = [{k: v for k, v in r.items() if k != "_sort"} for r in low_rows[:8]]
    total_products = Product.objects.filter(organization=ctx.organization, status=Product.Status.ACTIVE).count()

    if not clean_items:
        return _reply(
            _t(lang, f"All {total_products} active products are stocked above their minimum reorder levels.", f"सभी {total_products} सक्रिय उत्पाद न्यूनतम स्टॉक से ऊपर हैं।", f"सर्व {total_products} सक्रिय उत्पादने किमान पातळीपेक्षा जास्त स्टॉकमध्ये आहेत."),
            intent="low_stock",
            lang=lang,
            metrics=[{"label": _t(lang, "Active Products", "सक्रिय उत्पाद", "सक्रिय उत्पादने"), "value": str(total_products)}, {"label": _t(lang, "Low Stock", "कम स्टॉक", "कमी स्टॉक"), "value": "0"}],
            actions=[{"label": _t(lang, "Open Inventory", "इन्वेंटरी खोलें", "इन्व्हेंटरी उघडा"), "to": "/inventory"}],
        )

    return _reply(
        _t(lang, f"{len(low_rows)} item(s) are low on stock. Lowest: {clean_items[0]['title']} ({clean_items[0]['value']}).", f"{len(low_rows)} आइटम कम स्टॉक में हैं। सबसे कम: {clean_items[0]['title']} ({clean_items[0]['value']})।", f"{len(low_rows)} उत्पादनांचा स्टॉक कमी आहे. सर्वात कमी: {clean_items[0]['title']} ({clean_items[0]['value']})."),
        intent="low_stock",
        lang=lang,
        metrics=[{"label": _t(lang, "Low Stock Items", "कम स्टॉक आइटम", "कमी स्टॉक"), "value": str(len(low_rows))}, {"label": _t(lang, "Active SKUs", "कुल उत्पाद", "एकूण उत्पादने"), "value": str(total_products)}],
        items=clean_items,
        actions=[{"label": _t(lang, "Reorder Stock", "रीऑर्डर देखें", "रीऑर्डर पहा"), "to": "/reorder"}],
    )


def _handle_customers(ctx, q: str, lang: str) -> dict:
    if not ctx.has("customer.view"):
        return _denied(lang, _t(lang, "customer balances and udhar", "ग्राहक उधार विवरण", "ग्राहक थकबाकी"), "customers")

    org = ctx.organization
    balances = list(
        CustomerLedgerEntry.objects.filter(organization=org)
        .values("customer", "customer__name", "customer__phone")
        .annotate(due=Coalesce(Sum("amount"), ZERO))
        .filter(due__gt=0)
        .order_by("-due")
    )
    total_due = sum((b["due"] for b in balances), ZERO)
    total_cust = Customer.objects.filter(organization=org, is_active=True).count()

    # Specific customer lookup
    m = re.search(r"(?:balance|due|udhar|owes|hisab|बाकी|उधार|थकबाकी)\s+(?:of|for|by|ka|ki|के|चा|ची)?\s*([a-zA-Z0-9ऀ-ॿ\s]{2,40})", q, re.I)
    if m:
        name = re.sub(r"\b(customer|money|today|total|please|kitna|hai)\b", "", m.group(1), flags=re.I).strip()
        if len(name) >= 2:
            matched = [b for b in balances if name.lower() in b["customer__name"].lower()]
            if matched:
                top = matched[0]
                return _reply(
                    _t(lang, f"{top['customer__name']} owes {_money(top['due'])}.", f"{top['customer__name']} पर {_money(top['due'])} बकाया है।", f"{top['customer__name']} कडे {_money(top['due'])} थकबाकी आहे."),
                    intent="customer_due",
                    lang=lang,
                    items=[{"title": b["customer__name"], "detail": b["customer__phone"], "value": _money(b["due"])} for b in matched[:5]],
                    actions=[{"label": _t(lang, "Open Customers", "ग्राहक देखें", "ग्राहक पहा"), "to": "/customers"}],
                )

    if not balances:
        return _reply(
            _t(lang, f"Great news! Zero pending customer dues across {total_cust} customers.", f"सभी {total_cust} ग्राहकों का कोई उधार बकाया नहीं है।", f"सर्व {total_cust} ग्राहकांची कोणतीही थकबाकी बाकी नाही."),
            intent="customer_dues",
            lang=lang,
            metrics=[{"label": _t(lang, "Customers", "कुल ग्राहक", "एकूण ग्राहक"), "value": str(total_cust)}, {"label": _t(lang, "Total Due", "कुल उधार", "एकूण थकबाकी"), "value": _money(0)}],
            actions=[{"label": _t(lang, "Open Customers", "ग्राहक देखें", "ग्राहक पहा"), "to": "/customers"}],
        )

    items = [{"title": b["customer__name"], "detail": b["customer__phone"] or "-", "value": _money(b["due"])} for b in balances[:6]]
    return _reply(
        _t(lang, f"Total customer receivables: {_money(total_due)} from {len(balances)} customer(s). Highest: {balances[0]['customer__name']} ({_money(balances[0]['due'])}).", f"कुल {_money(total_due)} ({len(balances)} ग्राहकों से) बकाया है। सबसे अधिक: {balances[0]['customer__name']} ({_money(balances[0]['due'])})।", f"एकूण थकबाकी {_money(total_due)} ({len(balances)} ग्राहक). सर्वाधिक: {balances[0]['customer__name']} ({_money(balances[0]['due'])})."),
        intent="customer_dues",
        lang=lang,
        metrics=[{"label": _t(lang, "Total Receivable", "कुल बकाया", "एकूण येणे"), "value": _money(total_due)}, {"label": _t(lang, "Debtors", "ग्राहक संख्या", "थकबाकीदार"), "value": str(len(balances))}],
        items=items,
        actions=[{"label": _t(lang, "Open Customers", "ग्राहक देखें", "ग्राहक पहा"), "to": "/customers"}],
    )


def _handle_purchasing(ctx, lang: str) -> dict:
    if not ctx.has("purchase.view"):
        return _denied(lang, _t(lang, "supplier dues and purchase orders", "सप्लायर बकाया व PO", "पुरवठादार देणी व PO"), "purchasing")

    org = ctx.organization
    open_pos = PurchaseOrder.objects.filter(
        organization=org, status__in=[PurchaseOrder.Status.PENDING, PurchaseOrder.Status.APPROVED, PurchaseOrder.Status.PARTIAL]
    ).count()
    sup_balances = list(
        SupplierLedgerEntry.objects.filter(organization=org)
        .values("supplier__name")
        .annotate(due=Coalesce(Sum("amount"), ZERO))
        .filter(due__gt=0)
        .order_by("-due")[:5]
    )
    total_payable = SupplierLedgerEntry.objects.filter(organization=org).aggregate(s=Coalesce(Sum("amount"), ZERO))["s"]
    sup_count = Supplier.objects.filter(organization=org, is_active=True).count()
    items = [{"title": r["supplier__name"], "detail": _t(lang, "Payable", "देय", "देणे"), "value": _money(r["due"])} for r in sup_balances]

    ans = _t(
        lang,
        f"Total supplier balance payable is {_money(max(ZERO, total_payable))}, with {open_pos} open purchase order(s) across {sup_count} suppliers.",
        f"सप्लायर्स को कुल देय राशि {_money(max(ZERO, total_payable))} है और {open_pos} खुले परचेज ऑर्डर हैं।",
        f"पुरवठादारांना एकूण देणे {_money(max(ZERO, total_payable))} आहे आणि {open_pos} प्रलंबित परचेस ऑर्डर्स आहेत.",
    )
    return _reply(
        ans,
        intent="purchasing",
        lang=lang,
        metrics=[{"label": _t(lang, "Payable", "कुल देय", "एकूण देणे"), "value": _money(max(ZERO, total_payable))}, {"label": _t(lang, "Open POs", "खुले PO", "प्रलंबित PO"), "value": str(open_pos)}],
        items=items,
        actions=[{"label": _t(lang, "Purchase Orders", "परचेज ऑर्डर", "परचेस ऑर्डर"), "to": "/purchase-orders"}],
    )


def _handle_staff(ctx, lang: str, store_id: str | None) -> dict:
    if not ctx.has("hr.view"):
        return _denied(lang, _t(lang, "staff attendance", "कर्मचारी उपस्थिति", "कर्मचारी हजेरी"), "staff")

    today = timezone.localdate()
    stores = _stores_scope(ctx, store_id)
    emps = list(Employee.objects.filter(organization=ctx.organization, store__in=stores, is_active=True).select_related("organization"))
    if not emps:
        return _reply(
            _t(lang, "No active employees configured yet.", "अभी कोई सक्रिय कर्मचारी नहीं जुड़ा है।", "अद्याप कोणतेही सक्रिय कर्मचारी नाहीत."),
            intent="staff",
            lang=lang,
            actions=[{"label": _t(lang, "Open HR", "स्टाफ खोलें", "कर्मचारी उघडा"), "to": "/employees"}],
        )
    counts = {}
    for days in hr_services.attendance(emps, today, today).values():
        counts[days[0].status] = counts.get(days[0].status, 0) + 1
    present = counts.get("present", 0) + counts.get("missed_punch", 0)
    absent = counts.get("absent", 0)
    half_day = counts.get("half_day", 0)
    return _reply(
        _t(lang, f"{present} of {len(emps)} employees are present today ({half_day} half-day, {absent} absent).", f"आज {len(emps)} में से {present} कर्मचारी उपस्थित हैं ({half_day} आधा दिन, {absent} अनुपस्थित)।", f"आज {len(emps)} पैकी {present} कर्मचारी हजर आहेत ({half_day} अर्धा दिवस, {absent} गैरहजर)."),
        intent="staff",
        lang=lang,
        metrics=[{"label": _t(lang, "Present", "उपस्थित", "हजर"), "value": f"{present}/{len(emps)}"}, {"label": _t(lang, "Absent", "अनुपस्थित", "गैरहजर"), "value": str(absent)}],
        actions=[{"label": _t(lang, "View Attendance", "उपस्थिति देखें", "हजेरी पहा"), "to": "/attendance"}],
    )


def _handle_shifts(ctx, lang: str, store_id: str | None) -> dict:
    if not ctx.has("pos.sell"):
        return _denied(lang, "counter shifts", "shifts")
    stores = _stores_scope(ctx, store_id)
    qs = CashierShift.objects.filter(organization=ctx.organization, store__in=stores, status="open").select_related("counter", "cashier")
    if not ctx.has("shift.view_all"):
        qs = qs.filter(cashier=ctx.user)
    shifts = list(qs)
    if not shifts:
        return _reply(
            _t(lang, "No billing counter shifts are currently open.", "अभी कोई कैशियर शिफ्ट खुली नहीं है।", "सध्या कोणतीही कॅशियर शिफ्ट सुरू नाही."),
            intent="shifts",
            lang=lang,
            actions=[{"label": _t(lang, "Open POS", "POS खोलें", "POS उघडा"), "to": "/pos"}],
        )
    items = [{"title": f"{s.counter.code} · {s.counter.name}", "detail": s.cashier.full_name or s.cashier.email, "value": f"Open {_money(s.opening_cash)}"} for s in shifts[:5]]
    return _reply(
        _t(lang, f"{len(shifts)} counter shift(s) currently open.", f"अभी {len(shifts)} काउंटर शिफ्ट खुली हैं।", f"सध्या {len(shifts)} काउंटर शिफ्ट सुरू आहेत."),
        intent="shifts",
        lang=lang,
        items=items,
        actions=[{"label": _t(lang, "Open POS", "POS खोलें", "POS उघडा"), "to": "/pos"}],
    )


def _handle_festivals(ctx, lang: str) -> dict:
    if not ctx.has("whatsapp.manage"):
        return _denied(lang, _t(lang, "festival posters and campaigns", "त्योहार पोस्टर", "सण पोस्टर्स"), "posters")

    ensure_catalog_seeded()
    today = timezone.localdate()
    fests = list(Festival.objects.filter(is_active=True, festival_date__gte=today).filter(Q(organization__isnull=True) | Q(organization=ctx.organization)).order_by("festival_date")[:4])
    if not fests:
        return _reply(
            _t(lang, "Your Festival Posters & Offer Templates are ready to customize anytime.", "आपके त्योहार पोस्टर और ऑफर टेम्पलेट्स तैयार हैं।", "तुमची सण पोस्टर्स आणि ऑफर टेम्पलेट्स तयार आहेत."),
            intent="posters",
            lang=lang,
            actions=[{"label": _t(lang, "Open Posters", "पोस्टर खोलें", "पोस्टर्स उघडा"), "to": "/posters"}],
        )
    nxt = fests[0]
    days = (nxt.festival_date - today).days
    items = [{"title": f.name, "detail": f.festival_date.isoformat(), "value": f"In {(f.festival_date - today).days}d"} for f in fests]
    return _reply(
        _t(lang, f"Next upcoming festival is {nxt.name} on {nxt.festival_date.isoformat()} (in {days} days). Your branded posters and offer templates are ready.", f"अगला त्योहार {nxt.name_hi or nxt.name} ({nxt.festival_date.isoformat()}, {days} दिन में) है। इसके पोस्टर और ऑफर टेम्पलेट तैयार हैं।", f"पुढील सण {nxt.name_mr or nxt.name} ({nxt.festival_date.isoformat()}, {days} दिवसांत) आहे. पोस्टर्स व ऑफर टेम्पलेट्स तयार आहेत."),
        intent="posters",
        lang=lang,
        items=items,
        actions=[{"label": _t(lang, "Open Festival Posters", "पोस्टर स्टूडियो खोलें", "पोस्टर स्टुडिओ उघडा"), "to": "/posters"}],
    )


def _handle_navigation(ctx, q: str, lang: str) -> dict | None:
    low = q.lower()
    if "?" in q or any(x in low for x in ("what ", "how ", "which ", "who ", "kitna", "कितना", "कितनी", "किती")):
        return None
    if not any(v in low for v in ("open ", "go to ", "navigate ", "take me to ", "खोलो", "खोलें", "उघडा")):
        return None
    routes = [
        (("pos", "billing", "counter", "बिलिंग"), "POS Billing", "/pos", "pos.sell"),
        (("poster", "canva", "offer template", "पोस्टर"), "Festival Posters", "/posters", "whatsapp.manage"),
        (("whatsapp", "campaign", "व्हाट्सएप"), "WhatsApp Marketing", "/whatsapp", "whatsapp.manage"),
        (("analytic", "report", "profit", "एनालिटिक्स", "रिपोर्ट"), "Analytics", "/analytics", "report.view"),
        (("inventory", "stock", "स्टॉक", "इन्वेंटरी"), "Inventory", "/inventory", "inventory.view"),
        (("customer", "udhar", "ग्राहक"), "Customers", "/customers", "customer.view"),
        (("sale", "invoice", "bill", "बिक्री"), "Sales & Bills", "/sales", "pos.sell"),
        (("product", "item", "उत्पाद"), "Products", "/products", "catalog.view"),
        (("purchase", "supplier", "खरीद"), "Purchase Orders", "/purchase-orders", "purchase.view"),
        (("staff", "employee", "attendance", "कर्मचारी"), "Attendance", "/attendance", "hr.view"),
    ]
    for kws, label, path, perm in routes:
        if any(re.search(rf"\b{re.escape(k)}\b", low) if k.isascii() else k in low for k in kws):
            if perm and not ctx.has(perm):
                return _denied(lang, label, "navigate")
            return _reply(
                _t(lang, f"Here is the quick link to {label}.", f"यहाँ {label} खोलने का लिंक है।", f"येथे {label} उघडण्याची लिंक आहे."),
                intent="navigate",
                lang=lang,
                actions=[{"label": _t(lang, f"Open {label}", f"{label} खोलें", f"{label} उघडा"), "to": path}],
            )
    return None


def _optional_llm_phrase(facts: dict, question: str, lang: str) -> str | None:
    """Optionally polish a natural reply using configured Gemini or OpenAI key, grounded strictly on `facts`."""
    gemini_key = os.environ.get("GEMINI_API_KEY") or os.environ.get("GOOGLE_API_KEY")
    openai_key = os.environ.get("OPENAI_API_KEY")
    if not gemini_key and not openai_key:
        return None

    lang_name = {"en": "English", "hi": "Hindi (Devanagari)", "mr": "Marathi (Devanagari)"}[lang]
    sys_prompt = (
        f"You are Sharp AI inside Sharp ERP. Answer the user's question concisely in {lang_name} "
        "(1-3 short sentences, easy to read aloud for voice) using ONLY the JSON facts provided. "
        "Never invent numbers not present in facts."
    )
    payload_text = f"Question: {question}\nVerified ERP Facts: {json.dumps(facts, ensure_ascii=False)}"

    try:
        if gemini_key:
            url = f"https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key={gemini_key}"
            body = json.dumps({"contents": [{"parts": [{"text": f"{sys_prompt}\n\n{payload_text}"}]}]}).encode()
            req = urllib.request.Request(url, data=body, headers={"Content-Type": "application/json"}, method="POST")
            with urllib.request.urlopen(req, timeout=5) as resp:
                data = json.loads(resp.read().decode())
                txt = data["candidates"][0]["content"]["parts"][0]["text"].strip()
                return txt or None
        if openai_key:
            url = "https://api.openai.com/v1/chat/completions"
            body = json.dumps(
                {
                    "model": "gpt-4o-mini",
                    "messages": [{"role": "system", "content": sys_prompt}, {"role": "user", "content": payload_text}],
                    "max_tokens": 180,
                }
            ).encode()
            req = urllib.request.Request(
                url,
                data=body,
                headers={"Content-Type": "application/json", "Authorization": f"Bearer {openai_key}"},
                method="POST",
            )
            with urllib.request.urlopen(req, timeout=5) as resp:
                data = json.loads(resp.read().decode())
                txt = data["choices"][0]["message"]["content"].strip()
                return txt or None
    except (urllib.error.URLError, KeyError, IndexError, TimeoutError, ValueError):
        return None
    return None


def answer_question(ctx, question: str, *, language: str | None = None, store_id: str | None = None) -> dict:
    """Route a natural-language voice/text question to verified tenant ERP queries."""
    q = (question or "").strip()
    lang = detect_language(q, preferred=language)
    if not q:
        return _reply(
            _t(
                lang,
                "Ask me anything about today's sales, bills, profit, low stock, customer dues, supplier payables, or staff attendance.",
                "मुझसे आज की बिक्री, बिल, मुनाफा, कम स्टॉक, ग्राहक उधार या कर्मचारी उपस्थिति के बारे में कुछ भी पूछें।",
                "आजची विक्री, बिले, नफा, कमी स्टॉक, ग्राहक थकबाकी किंवा कर्मचारी हजेरीबद्दल काहीही विचारा.",
            ),
            intent="help",
            lang=lang,
        )

    low = q.lower()

    # Greetings / help
    if re.fullmatch(r"(hi|hello|hey|namaste|namaskar|help|what can you do\??)", low) or any(w in low for w in ("नमस्ते", "नमस्कार", "मदद")):
        return _reply(
            _t(
                lang,
                f"Hello! I am Sharp AI for {ctx.organization.name}. You can type or tap the mic to ask about sales, top items, stock levels, customer dues, supplier balances, attendance, or upcoming festivals.",
                f"नमस्ते! मैं {ctx.organization.name} के लिए Sharp AI हूँ। आप बोलकर या लिखकर आज की बिक्री, टॉप आइटम, स्टॉक, उधार या उपस्थिति पूछ सकते हैं।",
                f"नमस्कार! मी {ctx.organization.name} साठी Sharp AI आहे. तुम्ही बोलून किंवा लिहून आजची विक्री, स्टॉक, थकबाकी किंवा हजेरी विचारू शकता.",
            ),
            intent="help",
            lang=lang,
        )

    nav_res = _handle_navigation(ctx, q, lang)
    if nav_res is not None:
        return nav_res

    result: dict | None = None

    # Customer receivables / udhar
    if any(w in low for w in ("customer due", "owes", "owe money", "debtor", "receivable", "udhar", "udhari", "hisab", "balance of", "उधार", "बकाया", "थकबाकी", "ग्राहक")):
        result = _handle_customers(ctx, q, lang)
    # Purchasing & supplier dues
    elif any(w in low for w in ("supplier", "vendor", "payable", "purchase order", "po ", "saman", "सप्लायर", "पुरवठादार", "परचेज")):
        result = _handle_purchasing(ctx, lang)
    # Top selling products
    elif any(w in low for w in ("top selling", "top product", "top item", "best seller", "most sold", "sabse zyada", "ज्यादा बिकने", "सर्वाधिक विक", "टॉप")):
        result = _handle_top_products(ctx, q, lang, store_id)
    # Inventory / stock / expiry / product price lookup
    elif any(w in low for w in ("stock", "inventory", "reorder", "expir", "price of", "rate of", "kitna", "स्टॉक", "एक्सपायर", "मुदत")):
        result = _handle_inventory(ctx, q, lang, store_id)
    # Staff & attendance
    elif any(w in low for w in ("staff", "employee", "attendance", "present", "absent", "worker", "कर्मचारी", "उपस्थिति", "हजर", "हजेरी")):
        result = _handle_staff(ctx, lang, store_id)
    # Cashiers / Shifts
    elif any(w in low for w in ("shift", "drawer", "counter", "शिफ्ट", "काउंटर")):
        result = _handle_shifts(ctx, lang, store_id)
    # Festivals & Posters
    elif any(w in low for w in ("festival", "poster", "diwali", "offer template", "त्योहार", "पोस्टर", "सण")):
        result = _handle_festivals(ctx, lang)
    # Sales / revenue / bills / profit / margin / gst / upi / cash / overview
    elif any(w in low for w in ("sale", "sales", "sell", "revenue", "bill", "invoice", "profit", "margin", "gst", "tax", "upi", "cash", "card", "bikri", "kamai", "बिक्री", "विक्री", "बिल", "मुनाफा", "नफा", "कितना", "किती")):
        result = _handle_sales(ctx, q, lang, store_id)

    if result is None:
        # Smart business snapshot fallback when user asks a broad question like "how is business today?"
        today = timezone.localdate()
        stores = _stores_scope(ctx, store_id)
        summary_parts = []
        metrics = []
        actions = []
        if ctx.has("pos.sell"):
            t = _sales_queryset(ctx, stores).filter(billed_at__date=today).aggregate(s=Coalesce(Sum("grand_total"), ZERO), n=Count("id"))
            summary_parts.append(_t(lang, f"Today's sales are {_money(t['s'])} ({t['n']} bills)", f"आज की बिक्री {_money(t['s'])} ({t['n']} बिल)", f"आजची विक्री {_money(t['s'])} ({t['n']} बिले)"))
            metrics.append({"label": _t(lang, "Today Sales", "आज की बिक्री", "आजची विक्री"), "value": f"{_money(t['s'])} ({t['n']})"})
            actions.append({"label": _t(lang, "Sales", "बिक्री", "विक्री"), "to": "/sales"})
        if ctx.has("customer.view"):
            due = CustomerLedgerEntry.objects.filter(organization=ctx.organization).aggregate(s=Coalesce(Sum("amount"), ZERO))["s"]
            summary_parts.append(_t(lang, f"customer dues are {_money(max(ZERO, due))}", f"ग्राहक बकाया {_money(max(ZERO, due))}", f"ग्राहक थकबाकी {_money(max(ZERO, due))}"))
            metrics.append({"label": _t(lang, "Customer Dues", "ग्राहक उधार", "ग्राहक थकबाकी"), "value": _money(max(ZERO, due))})
        if ctx.has("inventory.view"):
            low_count = sum(len(reorder_suggestions(st)) for st in stores.filter(is_active=True))
            summary_parts.append(_t(lang, f"{low_count} item(s) need restocking", f"{low_count} आइटम कम स्टॉक में हैं", f"{low_count} उत्पादनांचा स्टॉक कमी आहे"))
            metrics.append({"label": _t(lang, "Low Stock", "कम स्टॉक", "कमी स्टॉक"), "value": str(low_count)})

        ans = (
            _t(lang, "Here is your quick business snapshot: ", "आपका त्वरित व्यवसाय सारांश: ", "तुमचा झटपट व्यवसाय सारांश: ")
            + "; ".join(summary_parts)
            + "."
            if summary_parts
            else _t(lang, "Ask me about today's sales, low stock, top products, or customer dues.", "आज की बिक्री, स्टॉक या ग्राहक उधार के बारे में पूछें।", "आजची विक्री, स्टॉक किंवा थकबाकीबद्दल विचारा.")
        )
        result = _reply(ans, intent="overview", lang=lang, metrics=metrics, actions=actions)

    # Optional grounded LLM phrasing if API key configured
    llm_text = _optional_llm_phrase({"answer": result["answer"], "metrics": result["metrics"], "items": result["items"]}, q, lang)
    if llm_text:
        result["answer"] = llm_text
        result["spoken"] = llm_text.replace("₹", "rupees ")

    return result
