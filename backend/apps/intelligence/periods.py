"""Turn "yesterday", "पिछले 7 दिन", "या महिन्यात", "last month" … into exact date ranges. The server decides dates,
never an AI model."""

import re
from dataclasses import dataclass
from datetime import date, timedelta

DEVANAGARI_DIGITS = str.maketrans("०१२३४५६७८९", "0123456789")


@dataclass(frozen=True)
class Period:
    kind: str
    start: date
    end: date

    @property
    def days(self) -> int:
        return (self.end - self.start).days + 1

    def previous(self) -> "Period":
        """The same number of days immediately before (for comparisons)."""
        end = self.start - timedelta(days=1)
        return Period(f"before_{self.kind}", end - timedelta(days=self.days - 1), end)


def _month_start(d: date) -> date:
    return d.replace(day=1)


def _financial_year_start(d: date) -> date:
    return date(d.year if d.month >= 4 else d.year - 1, 4, 1)


def parse_period(text: str, today: date, default: str = "today") -> Period:
    q = (text or "").lower().translate(DEVANAGARI_DIGITS)

    m = re.search(r"(?:last|past|pichhle|pichle|पिछले|मागील|गेल्या)\s*(\d{1,3})\s*(?:days?|din|दिन|दिवस|दिवसांत|दिवसात)", q)
    if m:
        n = max(1, min(int(m.group(1)), 366))
        return Period(f"last_{n}_days", today - timedelta(days=n - 1), today)

    def has(*words: str) -> bool:
        return any(w in q for w in words)

    if has("last month", "previous month", "pichhle mahine", "पिछले महीने", "पिछला महीना", "मागील महिन", "गेल्या महिन"):
        end = _month_start(today) - timedelta(days=1)
        return Period("last_month", _month_start(end), end)
    if has("this month", "is mahine", "इस महीने", "इस माह", "या महिन", "ह्या महिन", "चालू महिन", "monthly", "month"):
        return Period("this_month", _month_start(today), today)
    if has("last week", "previous week", "pichhle hafte", "पिछले हफ्ते", "पिछले सप्ताह", "मागील आठवड", "गेल्या आठवड"):
        this_monday = today - timedelta(days=today.weekday())
        return Period("last_week", this_monday - timedelta(days=7), this_monday - timedelta(days=1))
    if has("this week", "is hafte", "इस हफ्ते", "इस सप्ताह", "या आठवड", "week", "हफ्ते", "आठवड"):
        return Period("this_week", today - timedelta(days=today.weekday()), today)
    if has("financial year", "this fy", "वित्तीय वर्ष", "आर्थिक वर्ष"):
        return Period("financial_year", _financial_year_start(today), today)
    if has("this year", "is saal", "इस साल", "या वर्षी", "यंदा", "year"):
        return Period("this_year", date(today.year, 1, 1), today)
    if has("day before yesterday", "parso", "परसों", "परवा"):
        d = today - timedelta(days=2)
        return Period("day_before_yesterday", d, d)
    if has("yesterday", "कल", "काल", "kal ") or re.search(r"\bkal\b", q):
        d = today - timedelta(days=1)
        return Period("yesterday", d, d)
    if has("today", "aaj", "आज", "आजची", "आजचा"):
        return Period("today", today, today)

    if default == "last_30_days":
        return Period("last_30_days", today - timedelta(days=29), today)
    if default == "this_month":
        return Period("this_month", _month_start(today), today)
    return Period("today", today, today)


_LABELS = {
    "today": ("Today", "आज", "आज"),
    "yesterday": ("Yesterday", "कल", "काल"),
    "day_before_yesterday": ("Day before yesterday", "परसों", "परवा"),
    "this_week": ("This week", "इस हफ्ते", "या आठवड्यात"),
    "last_week": ("Last week", "पिछले हफ्ते", "मागील आठवड्यात"),
    "this_month": ("This month", "इस महीने", "या महिन्यात"),
    "last_month": ("Last month", "पिछले महीने", "मागील महिन्यात"),
    "this_year": ("This year", "इस साल", "या वर्षी"),
    "financial_year": ("This financial year", "इस वित्तीय वर्ष", "या आर्थिक वर्षात"),
}


def period_label(p: Period, lang: str) -> str:
    if p.kind in _LABELS:
        en, hi, mr = _LABELS[p.kind]
        return {"hi": hi, "mr": mr}.get(lang, en)
    m = re.match(r"last_(\d+)_days", p.kind)
    if m:
        n = m.group(1)
        return {"hi": f"पिछले {n} दिन", "mr": f"मागील {n} दिवस"}.get(lang, f"Last {n} days")
    return f"{p.start:%d %b} – {p.end:%d %b %Y}"
