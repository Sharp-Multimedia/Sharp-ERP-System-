"""Turning raw browser info into a traffic source / device, and saving leads."""

import re
from urllib.parse import urlparse

from django.utils import timezone

from apps.customers.models import normalize_phone

from .models import KnownVisitor, Lead, SiteVisit

# Referrer domain fragment -> friendly source name
_REFERRERS = [
    ("google.", "Google"),
    ("bing.", "Bing"),
    ("yahoo.", "Yahoo"),
    ("duckduckgo.", "DuckDuckGo"),
    ("instagram.", "Instagram"),
    ("facebook.", "Facebook"),
    ("fb.", "Facebook"),
    ("whatsapp.", "WhatsApp"),
    ("wa.me", "WhatsApp"),
    ("youtube.", "YouTube"),
    ("linkedin.", "LinkedIn"),
    ("lnkd.in", "LinkedIn"),
    ("t.co", "X / Twitter"),
    ("twitter.", "X / Twitter"),
    ("x.com", "X / Twitter"),
    ("indiamart.", "IndiaMART"),
    ("justdial.", "JustDial"),
]


def referrer_domain(referrer: str) -> str:
    try:
        host = (urlparse(referrer).hostname or "").lower()
    except ValueError:
        return ""
    return host[4:] if host.startswith("www.") else host


def classify_source(utm_source: str, referrer: str, own_host: str = "") -> str:
    """Campaign tag wins; otherwise the referring site; otherwise 'Direct'."""
    utm = (utm_source or "").strip()
    if utm:
        return utm[:60].title() if utm.islower() else utm[:60]
    domain = referrer_domain(referrer)
    if not domain or (own_host and domain == own_host.lower().removeprefix("www.")):
        return "Direct"
    for fragment, name in _REFERRERS:
        if fragment in domain:
            return name
    return domain[:60]


def device_from_user_agent(ua: str) -> str:
    ua = (ua or "").lower()
    if "ipad" in ua or "tablet" in ua or ("android" in ua and "mobile" not in ua):
        return SiteVisit.Device.TABLET
    if re.search(r"mobi|iphone|android", ua):
        return SiteVisit.Device.MOBILE
    return SiteVisit.Device.DESKTOP


def record_visit(*, visitor_id, path, referrer, utm_source, utm_medium, utm_campaign, user_agent, own_host=""):
    return SiteVisit.objects.create(
        visitor_id=visitor_id[:40],
        path=(path or "/").rstrip("/")[:200] or "/",  # "/page" and "/page/" are the same page
        source=classify_source(utm_source, referrer, own_host),
        referrer_domain=referrer_domain(referrer)[:120],
        utm_medium=(utm_medium or "")[:60],
        utm_campaign=(utm_campaign or "")[:100],
        device=device_from_user_agent(user_agent),
    )


def create_lead(data: dict, *, referrer="", utm_source="", own_host="") -> Lead:
    lead = Lead.objects.create(
        name=data["name"].strip(),
        phone=normalize_phone(data["phone"]),
        email=data.get("email", "").strip(),
        business_name=data.get("business_name", "").strip(),
        city=data.get("city", "").strip(),
        store_type=data.get("store_type", ""),
        message=data.get("message", "").strip(),
        form=data.get("form", "")[:40],
        source=classify_source(utm_source, referrer, own_host),
        utm_campaign=data.get("utm_campaign", "")[:100],
        visitor_id=data.get("visitor_id", "")[:40],
    )
    identify_lead(lead)
    return lead


def identify_lead(lead: Lead) -> None:
    """Name this browser's visits after the person who sent the form, unless it already belongs to an account."""
    if not lead.visitor_id:
        return
    known = KnownVisitor.objects.filter(visitor_id=lead.visitor_id).first()
    if known and known.kind == KnownVisitor.Kind.ACCOUNT:
        return
    KnownVisitor.objects.update_or_create(
        visitor_id=lead.visitor_id,
        defaults={
            "kind": KnownVisitor.Kind.LEAD,
            "name": lead.name,
            "phone": lead.phone,
            "email": lead.email,
            "business_name": lead.business_name,
            "lead": lead,
        },
    )


def identify_user(visitor_id: str, user) -> KnownVisitor:
    """A signed-in user's browser: their account details replace any earlier demo-form details."""
    membership = user.memberships.filter(is_active=True).select_related("organization").order_by("created_at").first()
    org = membership.organization if membership else None
    lead = Lead.objects.filter(visitor_id=visitor_id).first()
    known, _ = KnownVisitor.objects.update_or_create(
        visitor_id=visitor_id,
        defaults={
            "kind": KnownVisitor.Kind.ACCOUNT,
            "name": user.full_name or user.email,
            "phone": getattr(user, "phone", "") or "",
            "email": user.email,
            "business_name": org.name if org else "",
            "user": user,
            "organization": org,
            "lead": lead,
        },
    )
    return known


def update_lead(lead: Lead, *, status=None, notes=None) -> Lead:
    fields = []
    if status is not None and status != lead.status:
        lead.status = status
        fields.append("status")
        if status != Lead.Status.NEW and lead.contacted_at is None:
            lead.contacted_at = timezone.now()
            fields.append("contacted_at")
    if notes is not None and notes != lead.notes:
        lead.notes = notes
        fields.append("notes")
    if fields:
        lead.save(update_fields=[*fields, "updated_at"])
    return lead
