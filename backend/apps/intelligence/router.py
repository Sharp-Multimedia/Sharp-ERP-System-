"""Understand a business question (English, Hinglish, Hindi, Marathi) without any paid AI.

Each intent has weighted keywords; the best score wins. When the score is weak and a free AI key is configured, the
question text alone may be classified by the AI (see providers.py); business data is never sent.
"""

import re
from dataclasses import dataclass, field

from .periods import DEVANAGARI_DIGITS

INTENTS = (
    "sales", "gross_profit", "net_profit", "top_products", "least_products", "slow_movers", "stock_value", "reorder",
    "product_stock", "expiry", "receivables", "payables", "branches", "monthly", "overview", "help",
)

# keyword -> weight. Multi-word phrases score higher than single words.
KEYWORDS: dict[str, dict[str, float]] = {
    "sales": {
        "sale": 2, "sales": 2, "sell": 1.5, "sold": 1.5, "revenue": 2, "turnover": 2, "business": 1, "bill": 1, "bills": 1.5,
        "income": 1, "collection": 1, "bikri": 2, "bikri kitni": 3, "dhandha": 2, "kamai": 1.5, "बिक्री": 2.5, "विक्री": 2.5,
        "धंदा": 2, "कमाई": 1.5, "बिल": 1.5, "सेल": 2, "सेल्स": 2.5,
    },
    "gross_profit": {
        "profit": 3, "margin": 3, "gross profit": 4, "munafa": 3, "fayda": 2.5, "मुनाफा": 3, "मुनाफ़ा": 3, "फायदा": 2.5,
        "नफा": 3, "नफ्याची": 3, "मार्जिन": 3, "earn": 1, "प्रॉफिट": 3, "प्रोफिट": 3, "प्रॉफीट": 3, "प्रोफ़िट": 3,
    },
    "net_profit": {"net profit": 6, "actual profit": 4, "real profit": 4, "शुद्ध नफा": 6, "शुद्ध मुनाफा": 6, "निव्वळ नफा": 6, "असली मुनाफा": 5},
    "top_products": {
        "top": 2.5, "best selling": 4, "best seller": 4, "most sold": 4, "highest": 2, "maximum": 2, "max": 1.5, "popular": 2.5,
        "sabse zyada": 3, "सबसे ज्यादा": 3, "सबसे अधिक": 3, "सर्वाधिक": 3, "जास्त विकल": 3, "सर्वात जास्त": 3, "टॉप": 2.5,
    },
    "least_products": {"least sold": 5, "lowest selling": 5, "least selling": 5, "sabse kam": 4, "सबसे कम बिक": 5, "सर्वात कमी विक": 5},
    "slow_movers": {
        "slow": 3, "slow moving": 5, "not selling": 5, "dead stock": 5, "non moving": 5, "nahi bik": 4, "नहीं बिक": 4,
        "धीमे": 3, "विकल्या जात नाही": 5, "विकत नाही": 4, "हलत नाही": 4,
    },
    "stock_value": {
        "stock value": 5, "inventory value": 5, "valuation": 5, "worth of stock": 5, "blocked": 4, "money in stock": 5,
        "money stuck": 5, "investment in stock": 5, "स्टॉक की कीमत": 5, "माल की कीमत": 5, "फंसा": 4, "अडकल": 4, "स्टॉकची किंमत": 5,
        "मालाची किंमत": 5,
    },
    "reorder": {
        "reorder": 5, "low stock": 5, "running out": 4, "out of stock": 4, "purchase tomorrow": 5, "what to buy": 5,
        "what should i buy": 5, "what to order": 5, "need to order": 4, "should i purchase": 5, "restock": 5, "kam stock": 5,
        "कम स्टॉक": 5, "कमी स्टॉक": 5, "खरीदना": 4, "खरीद": 3, "खरेदी": 4, "मंगवा": 3, "संपत": 3, "ख़त्म": 3, "खत्म": 3,
    },
    "product_stock": {"stock of": 4, "how much": 1.5, "how many": 1.5, "kitna stock": 4, "kitna": 1, "स्टॉक": 2, "stock": 2, "किती": 1, "कितना": 1, "बाकी": 1.5},
    "expiry": {"expir": 5, "expire": 5, "expiring": 5, "expiry": 5, "एक्सपायर": 5, "मुदत संप": 5, "एक्सपायरी": 5, "खराब होने": 3},
    "receivables": {
        "pending payment": 5, "pending payments": 5, "customer due": 5, "dues": 4, "due": 2.5, "owe": 4, "owes": 4, "udhar": 5,
        "udhaar": 5, "outstanding": 4, "receivable": 5, "credit customer": 4, "baki": 2, "उधार": 5, "बकाया": 5, "थकबाकी": 5,
        "उधारी": 5, "येणे": 4,
    },
    "payables": {
        "supplier due": 6, "supplier dues": 6, "owe supplier": 6, "i owe": 4, "distributor": 3, "payable": 5, "pay supplier": 5, "supplier payment": 5, "vendor": 3, "supplier": 3,
        "सप्लायर": 4, "पुरवठादार": 4, "देणे": 4, "देना है": 4,
    },
    "branches": {
        "branch": 4, "branches": 4, "which store": 4, "store wise": 5, "store-wise": 5, "best store": 5, "compare store": 5,
        "शाखा": 4, "ब्रांच": 4, "दुकान": 1.5,
    },
    "monthly": {
        "monthly performance": 6, "month wise": 6, "month-wise": 6, "monthly report": 6, "every month": 4, "performance": 2.5,
        "trend": 3, "महीनेवार": 6, "महिनावार": 6, "मासिक": 5, "कामगिरी": 3,
    },
    "overview": {
        "how is business": 6, "how is my business": 6, "business status": 6, "summary": 4, "overview": 5, "snapshot": 5,
        "dhandha kaisa": 6, "धंधा कैसा": 6, "व्यवसाय कसा": 6, "धंदा कसा": 6, "सारांश": 5,
    },
    "help": {"help": 3, "what can you do": 5, "hello": 2, "hi": 1, "namaste": 2, "नमस्ते": 2, "नमस्कार": 2, "मदद": 3, "मदत": 3},
}

STOPWORDS = {
    "the", "of", "is", "are", "how", "much", "many", "what", "which", "my", "me", "show", "tell", "do", "i", "have", "in", "for",
    "and", "a", "an", "to", "stock", "left", "today", "yesterday", "kitna", "kitni", "hai", "ka", "ki", "ke", "please", "give",
    "available", "quantity", "qty", "units", "kya", "mere", "pass", "किती", "आहे", "माझ्याकडे", "कितना", "है", "का", "की",
    "के", "स्टॉक", "मेरे", "पास", "बाकी", "शिल्लक", "आज", "कल", "काल", "दाखवा", "बताओ", "बताइए", "चा", "ची", "चे",
    "did", "does", "was", "were", "get", "got", "make", "made", "can", "you", "your", "our", "shop", "store", "now", "right",
    "current", "currently", "there", "this", "that", "with", "from", "all", "any", "has", "had", "will", "would", "should",
    "customer", "customers", "client", "about", "details", "detail", "info", "information", "account", "who", "much", "does",
    "ग्राहक", "ग्राहकाची", "ग्राहकाचा", "बारे", "में", "माहिती", "जानकारी", "बताओ", "किती", "कितना", "देना", "आहेत", "हैं",
}


@dataclass
class Parsed:
    intent: str
    confidence: float
    limit: int = 10
    by: str = "revenue"
    product_terms: list[str] = field(default_factory=list)
    days: int | None = None
    source: str = "rules"


def _norm(q: str) -> str:
    return re.sub(r"\s+", " ", (q or "").lower().translate(DEVANAGARI_DIGITS)).strip()


def _contains(q: str, kw: str) -> bool:
    if kw.isascii():
        return re.search(rf"(?<![a-z]){re.escape(kw)}", q) is not None
    return kw in q


def score_intents(question: str) -> list[tuple[str, float]]:
    q = _norm(question)
    scores = {intent: sum(w for kw, w in kws.items() if _contains(q, kw)) for intent, kws in KEYWORDS.items()}
    # A net-profit question is not a gross-profit one; "top ... profit" is a top-products question ranked by profit.
    if scores["net_profit"]:
        scores["gross_profit"] = 0
    if scores["top_products"] and scores["gross_profit"]:
        scores["top_products"] += 2
    if scores["least_products"]:
        scores["top_products"] = 0
    # "owe" + supplier = what the business owes, not what customers owe it.
    if scores["payables"] and any(_contains(q, k) for k in ("supplier", "vendor", "सप्लायर", "पुरवठादार", "distributor")):
        scores["receivables"] = 0
    return sorted(((i, s) for i, s in scores.items() if s > 0), key=lambda x: -x[1])


def product_terms(question: str) -> list[str]:
    words = re.findall(r"[a-z]{3,}|[ऀ-ॿ]{2,}", _norm(question))
    known = {k for kws in KEYWORDS.values() for k in kws}
    return [w for w in words if w not in STOPWORDS and w not in known][:4]


def parse(question: str) -> Parsed:
    q = _norm(question)
    ranked = score_intents(q)
    m = re.search(r"\b(?:top|best|first)\s*(\d{1,2})\b|(\d{1,2})\s*(?:products|items|प्रॉडक्ट|उत्पाद|वस्तू)", q)
    limit = int(next(g for g in m.groups() if g)) if m else 10
    by = "profit" if any(_contains(q, k) for k in ("profit", "margin", "munafa", "मुनाफा", "नफा", "फायदा")) else (
        "qty" if any(_contains(q, k) for k in ("quantity", "units", "qty", "मात्रा", "नग")) else "revenue")
    dm = re.search(r"(\d{1,3})\s*(?:days?|din|दिन|दिवस)", q)
    days = int(dm.group(1)) if dm else None

    if not ranked:
        return Parsed("overview", 0.0, limit, by, product_terms(q), days)
    intent, top = ranked[0]
    second = ranked[1][1] if len(ranked) > 1 else 0
    # A bare "stock" question naming a product is a product lookup.
    terms = product_terms(q)
    stock_words = ("stock", "स्टॉक", "बाकी", "शिल्लक", "available", "left")
    if intent in ("product_stock", "sales") and terms and any(_contains(q, k) for k in stock_words):
        intent = "product_stock"
    elif intent == "product_stock" and not terms:
        intent = "reorder" if any(_contains(q, k) for k in ("low", "कम", "कमी")) else "stock_value"
    confidence = min(1.0, top / 5) * (0.6 if second and top - second < 1 else 1.0)
    return Parsed(intent, round(confidence, 2), max(1, min(limit, 50)), by, terms, days)
