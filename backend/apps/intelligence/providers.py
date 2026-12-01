"""Optional free AI help for understanding unusual questions.

Off unless GEMINI_API_KEY is set (Google AI Studio offers a free tier). Only the question text is sent, after phone
numbers and long digit runs are removed; never any business data. The model may only pick an intent from a fixed
list; it never sees or produces numbers. Any failure falls back to the built-in rules.

Note: on Google's free tier, prompts may be used by Google to improve its products. Turn it off by removing the key.
"""

import json
import logging
import os
import re
import urllib.error
import urllib.request

from .router import INTENTS

log = logging.getLogger(__name__)

GEMINI_URL = "https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"


def external_ai_enabled() -> bool:
    return bool(os.environ.get("GEMINI_API_KEY")) and os.environ.get("AI_EXTERNAL_INTENT", "1") != "0"


def _scrub(text: str) -> str:
    text = re.sub(r"\+?\d[\d\s-]{7,}\d", "[number]", text)  # phone numbers, account numbers
    text = re.sub(r"\S+@\S+", "[email]", text)
    return text[:300]


def classify_with_ai(question: str) -> dict | None:
    """Returns {"intent": ..., "limit": int|None, "product": str|None} or None."""
    key = os.environ.get("GEMINI_API_KEY")
    if not key or not external_ai_enabled():
        return None
    model = os.environ.get("GEMINI_MODEL", "gemini-2.0-flash")
    prompt = (
        "You route questions for a retail shop management app in India. The question may be English, Hinglish, Hindi or Marathi.\n"
        f"Choose exactly one intent from: {', '.join(INTENTS)}.\n"
        "Meanings: sales=sales amount; gross_profit=profit or margin; net_profit=net/actual profit; top_products=best sellers; "
        "least_products=worst sellers; slow_movers=items not selling; stock_value=value of inventory or money blocked in it; "
        "reorder=low stock or what to buy; product_stock=stock of a named product; expiry=expiring items; receivables=customer dues/udhaar; "
        "payables=supplier dues; branches=compare stores; monthly=month-wise performance; overview=general business status; help=greeting.\n"
        'Reply with JSON only: {"intent": "...", "limit": number or null, "product": "product words in English or null"}.\n'
        f"Question: {_scrub(question)}"
    )
    body = json.dumps({
        "contents": [{"parts": [{"text": prompt}]}],
        "generationConfig": {"temperature": 0, "maxOutputTokens": 80, "responseMimeType": "application/json"},
    }).encode()
    req = urllib.request.Request(
        GEMINI_URL.format(model=model), data=body,
        headers={"Content-Type": "application/json", "x-goog-api-key": key},  # key in a header, never the URL
    )
    try:
        with urllib.request.urlopen(req, timeout=4) as resp:  # noqa: S310 - fixed https Google URL
            data = json.loads(resp.read())
        text = data["candidates"][0]["content"]["parts"][0]["text"]
        out = json.loads(text)
    except (urllib.error.URLError, TimeoutError, KeyError, IndexError, ValueError) as exc:
        log.info("AI intent classification unavailable: %s", exc.__class__.__name__)
        return None
    if out.get("intent") not in INTENTS:
        return None
    limit = out.get("limit")
    product = out.get("product")
    return {
        "intent": out["intent"],
        "limit": int(limit) if isinstance(limit, (int, float)) and 0 < limit <= 50 else None,
        "product": product.strip()[:60] if isinstance(product, str) and product.strip() else None,
    }
