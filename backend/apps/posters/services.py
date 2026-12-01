"""Services for festival calendar seeding, 10-template auto-generation, Pillow rendering, and WhatsApp attach."""

import io
import math
from datetime import date

from django.core.files.base import ContentFile
from django.db import transaction
from django.db.models import Q
from django.utils import timezone
from django.utils.text import slugify
from PIL import Image, ImageDraw, ImageFont

from apps.audit import services as audit
from apps.core.exceptions import ServiceError
from apps.tenancy.models import Store

from .catalog import (
    FESTIVAL_DEFINITIONS,
    OFFER_TEMPLATE_DEFINITIONS,
    STYLE_DEFINITIONS,
    next_occurrence,
    template_specs_for_custom_festival,
    template_specs_for_festival,
    universal_offer_template_specs,
)
from .models import (
    AspectRatio,
    Festival,
    FestivalPoster,
    PosterBrandSettings,
    PosterTemplate,
    Scope,
    StyleVariant,
)

DIMENSIONS = {
    AspectRatio.SQUARE: (1080, 1080),
    AspectRatio.PORTRAIT: (1080, 1920),
    AspectRatio.BANNER: (1200, 628),
}

BUSINESS_TAGLINES = {
    "grocery": "Fresh Groceries & Everyday Essentials",
    "supermarket": "Your Neighbourhood Value Supermarket",
    "clothing": "Festive Fashion & Curated Apparel",
    "footwear": "Step Into Festive Style & Comfort",
    "mobile": "Smartphones, Electronics & Best Deals",
    "hardware": "Quality Paints, Tools & Home Solutions",
    "medical": "Trusted Pharmacy & Wellness Care",
    "other": "Quality Products & Festive Value",
}


def _hex_rgb(code: str, fallback=(180, 22, 29)) -> tuple[int, int, int]:
    s = (code or "").strip().lstrip("#")
    if len(s) == 3:
        s = "".join(ch * 2 for ch in s)
    if len(s) != 6:
        return fallback
    try:
        return (int(s[0:2], 16), int(s[2:4], 16), int(s[4:6], 16))
    except ValueError:
        return fallback


def _rgba(code: str, alpha: int = 255, fallback=(180, 22, 29)) -> tuple[int, int, int, int]:
    r, g, b = _hex_rgb(code, fallback)
    return (r, g, b, max(0, min(255, alpha)))


def _font(size: int, bold: bool = False):
    candidates = (
        ["arialbd.ttf", "DejaVuSans-Bold.ttf", "LiberationSans-Bold.ttf"]
        if bold
        else ["arial.ttf", "DejaVuSans.ttf", "LiberationSans-Regular.ttf"]
    )
    for name in candidates:
        try:
            return ImageFont.truetype(name, size)
        except OSError:
            continue
    return ImageFont.load_default()


def _unique_slug(base: str, qs) -> str:
    root = slugify(base)[:70] or "item"
    candidate = root
    n = 2
    while qs.filter(slug=candidate).exists():
        candidate = f"{root[:64]}-{n}"
        n += 1
    return candidate


@transaction.atomic
def ensure_catalog_seeded() -> None:
    """Idempotently seed all system Indian/retail festivals, style templates, and universal offer templates."""
    expected_festivals = len(FESTIVAL_DEFINITIONS)
    expected_templates = expected_festivals * len(STYLE_DEFINITIONS) + len(OFFER_TEMPLATE_DEFINITIONS)
    today = timezone.localdate()

    if (
        Festival.objects.filter(is_system=True, organization__isnull=True).count() >= expected_festivals
        and PosterTemplate.objects.filter(is_system=True, organization__isnull=True).count() >= expected_templates
    ):
        # Keep upcoming dates current across year boundaries.
        stale = Festival.objects.filter(is_system=True, organization__isnull=True, festival_date__lt=today)
        if stale.exists():
            by_slug = {f["slug"]: f for f in FESTIVAL_DEFINITIONS}
            for fest in stale:
                fdef = by_slug.get(fest.slug)
                if fdef:
                    fest.festival_date = next_occurrence(*fdef["month_day"], today=today)
                    fest.save(update_fields=["festival_date", "updated_at"])
        return

    for fdef in FESTIVAL_DEFINITIONS:
        m, d = fdef["month_day"]
        fest, created = Festival.objects.get_or_create(
            slug=fdef["slug"],
            organization=None,
            defaults={
                "name": fdef["name"],
                "name_hi": fdef["name_hi"],
                "name_mr": fdef["name_mr"],
                "category": fdef["category"],
                "festival_date": next_occurrence(m, d, today=today),
                "lead_days": 14,
                "motif_key": fdef["motif_key"],
                "default_greeting": fdef["default_greeting"],
                "default_greeting_hi": fdef["default_greeting_hi"],
                "default_greeting_mr": fdef["default_greeting_mr"],
                "default_offer_headline": fdef["default_offer_headline"],
                "default_offer_badge": fdef["default_offer_badge"],
                "accent_colors": fdef["accent_colors"],
                "is_system": True,
                "is_active": True,
            },
        )
        if not created and fest.festival_date < today and fest.is_system:
            fest.festival_date = next_occurrence(m, d, today=today)
            fest.save(update_fields=["festival_date", "updated_at"])

        existing_slugs = set(
            PosterTemplate.objects.filter(festival=fest, organization__isnull=True).values_list("slug", flat=True)
        )
        to_create = []
        for spec in template_specs_for_festival(fdef):
            if spec["slug"] in existing_slugs:
                continue
            to_create.append(
                PosterTemplate(
                    festival=fest,
                    organization=None,
                    is_system=True,
                    is_published=True,
                    **spec,
                )
            )
        if to_create:
            PosterTemplate.objects.bulk_create(to_create)

    existing_universal = set(
        PosterTemplate.objects.filter(festival__isnull=True, organization__isnull=True).values_list("slug", flat=True)
    )
    universal_to_create = [
        PosterTemplate(
            festival=None,
            organization=None,
            is_system=True,
            is_published=True,
            **spec,
        )
        for spec in universal_offer_template_specs()
        if spec["slug"] not in existing_universal
    ]
    if universal_to_create:
        PosterTemplate.objects.bulk_create(universal_to_create)


def ensure_templates_for_custom_festival(festival: Festival, *, organization=None, created_by=None) -> list[PosterTemplate]:
    """Give a festival a business added one template per style, in its own colours."""
    existing = list(PosterTemplate.objects.filter(festival=festival).order_by("sort_order"))
    have = {t.slug for t in existing}
    created = [
        PosterTemplate.objects.create(
            festival=festival, organization=organization, is_system=False, is_published=organization is None, created_by=created_by, **spec
        )
        for spec in template_specs_for_custom_festival(festival)
        if spec["slug"] not in have
    ]
    return existing + created


def _org_brand_defaults(org) -> dict:
    store = Store.objects.filter(organization=org, is_active=True).order_by("created_at").first()
    address_parts = []
    if store:
        address_parts = [p for p in [store.address_line1, store.city, store.state] if p]
    address = ", ".join(address_parts) or org.address or ""
    phone = (store.phone if store and store.phone else org.phone) or ""
    email = (store.email if store and store.email else org.email) or ""
    tagline = BUSINESS_TAGLINES.get(org.business_type, BUSINESS_TAGLINES["other"])
    return {
        "brand_name": org.name,
        "tagline": tagline,
        "phone": phone,
        "email": email,
        "address": address,
        "website": f"/shop/{org.slug}",
        "primary_color": "#b0161d",
        "accent_color": "#f59e0b",
    }


def get_or_create_brand_settings(scope: str, organization=None) -> PosterBrandSettings:
    if scope == Scope.PLATFORM:
        obj, _ = PosterBrandSettings.objects.get_or_create(
            scope=Scope.PLATFORM,
            organization=None,
            defaults={
                "brand_name": "Sharp ERP",
                "tagline": "Smart GST Billing & Retail ERP for Indian Stores",
                "phone": "+91 98230 00000",
                "email": "hello@sharperp.in",
                "address": "Serving Kirana Stores & Supermarkets Across India",
                "website": "sharperp.in",
                "primary_color": "#b0161d",
                "accent_color": "#f59e0b",
                "auto_create_enabled": True,
                "auto_days_before": 15,
            },
        )
        return obj

    if organization is None:
        raise ServiceError("Organization is required for organization poster settings.", code="organization_required")

    defaults = _org_brand_defaults(organization)
    obj, _ = PosterBrandSettings.objects.get_or_create(
        organization=organization,
        defaults={"scope": Scope.ORGANIZATION, **defaults},
    )
    return obj


def visible_festivals_queryset(scope: str, organization=None):
    qs = Festival.objects.filter(is_active=True)
    if scope == Scope.PLATFORM:
        return qs.filter(organization__isnull=True)
    if organization is None:
        return qs.none()
    return qs.filter(Q(organization__isnull=True) | Q(organization=organization))


def visible_templates_queryset(scope: str, organization=None, festival_id=None):
    qs = PosterTemplate.objects.select_related("festival")
    if scope == Scope.PLATFORM:
        qs = qs.filter(organization__isnull=True)
    else:
        qs = qs.filter(
            Q(organization__isnull=True, is_published=True) | Q(organization=organization)
        )
    if festival_id:
        qs = qs.filter(Q(festival_id=festival_id) | Q(festival__isnull=True))
    return qs.order_by("sort_order", "name")


def _default_copy_for_festival(fest: Festival, tpl: PosterTemplate, lang: str = "en") -> tuple[str, str]:
    if lang == "hi" and fest.name_hi:
        headline = f"{fest.name_hi} की शुभकामनाएँ"
        sub = fest.default_greeting_hi or fest.default_greeting
    elif lang == "mr" and fest.name_mr:
        headline = f"{fest.name_mr}च्या शुभेच्छा"
        sub = fest.default_greeting_mr or fest.default_greeting
    else:
        headline = tpl.default_headline or f"Happy {fest.name}"
        sub = tpl.default_subheadline or fest.default_greeting
    return headline, sub


@transaction.atomic
def auto_sync_posters(
    scope: str,
    organization=None,
    *,
    force: bool = False,
    all_templates: bool = False,
    festival_id=None,
    created_by=None,
) -> dict:
    """Automatically ensure every active festival has ready-to-use branded posters."""
    ensure_catalog_seeded()
    brand = get_or_create_brand_settings(scope, organization=organization)
    if not brand.auto_create_enabled and not force:
        return {"created": 0, "updated": 0, "brand": brand}

    festivals = visible_festivals_queryset(scope, organization=organization)
    if festival_id:
        festivals = festivals.filter(pk=festival_id)
    festivals = list(festivals.order_by("festival_date", "name"))

    existing_qs = FestivalPoster.objects.filter(scope=scope, organization=organization).select_related("festival", "template")
    by_festival: dict = {}
    for p in existing_qs:
        by_festival.setdefault(p.festival_id, []).append(p)

    lang = getattr(organization, "default_language", "en") if organization else "en"
    created_count = 0
    updated_count = 0

    for idx, fest in enumerate(festivals):
        tpls = list(
            visible_templates_queryset(scope, organization=organization, festival_id=fest.pk).filter(festival=fest)
        )
        if not tpls:
            tpls = list(visible_templates_queryset(scope, organization=organization, festival_id=fest.pk))
        if not tpls:
            continue

        existing_for_fest = by_festival.get(fest.pk, [])
        existing_tpl_ids = {p.template_id for p in existing_for_fest}

        if all_templates:
            targets = [t for t in tpls if t.pk not in existing_tpl_ids]
        elif not existing_for_fest:
            # Rotate across the styles so the auto-created gallery shows each of them.
            targets = [tpls[idx % len(tpls)]]
        else:
            targets = []

        for tpl in targets:
            headline, subheadline = _default_copy_for_festival(fest, tpl, lang=lang)
            FestivalPoster.objects.create(
                scope=scope,
                organization=organization,
                festival=fest,
                template=tpl,
                title=f"{fest.name} — {tpl.name}",
                brand_name=brand.brand_name,
                tagline=brand.tagline,
                headline=headline,
                subheadline=subheadline,
                offer_badge=tpl.default_offer_badge or fest.default_offer_badge or "FESTIVE SPECIAL",
                offer_text=tpl.default_offer_text or fest.default_offer_headline or f"{fest.name} Exclusive Offers",
                cta_text=tpl.default_cta_text or "Visit Us Today",
                phone=brand.phone,
                address=brand.address,
                website=brand.website,
                aspect_ratio=brand.default_aspect_ratio or AspectRatio.SQUARE,
                custom_tokens={},
                is_auto_created=True,
                is_customized=False,
                status=FestivalPoster.Status.READY,
                created_by=created_by,
            )
            created_count += 1

        if force:
            for p in existing_for_fest:
                if p.is_auto_created and not p.is_customized:
                    p.brand_name = brand.brand_name
                    p.tagline = brand.tagline
                    p.phone = brand.phone
                    p.address = brand.address
                    p.website = brand.website
                    p.save(update_fields=["brand_name", "tagline", "phone", "address", "website", "updated_at"])
                    updated_count += 1

    return {"created": created_count, "updated": updated_count, "brand": brand}


def create_custom_festival(data: dict, *, organization=None, created_by=None) -> Festival:
    ensure_catalog_seeded()
    name = data["name"].strip()
    qs = Festival.objects.filter(organization=organization)
    slug = _unique_slug(name, qs)
    fest = Festival.objects.create(
        organization=organization,
        slug=slug,
        name=name,
        name_hi=data.get("name_hi", "").strip(),
        name_mr=data.get("name_mr", "").strip(),
        category=data.get("category") or Festival.Category.CUSTOM,
        festival_date=data["festival_date"],
        lead_days=data.get("lead_days") or 14,
        motif_key=data.get("motif_key") or "diya_mandala",
        default_greeting=data.get("default_greeting", "").strip() or f"Warm wishes on {name}!",
        default_greeting_hi=data.get("default_greeting_hi", "").strip(),
        default_greeting_mr=data.get("default_greeting_mr", "").strip(),
        default_offer_headline=data.get("default_offer_headline", "").strip() or f"{name} Special Celebration",
        default_offer_badge=data.get("default_offer_badge", "").strip() or "SPECIAL OFFER",
        accent_colors=data.get("accent_colors") or ["#b0161d", "#f59e0b", "#1e3a8a"],
        is_system=False,
        is_active=True,
    )
    ensure_templates_for_custom_festival(fest, organization=organization, created_by=created_by)
    scope = Scope.PLATFORM if organization is None else Scope.ORGANIZATION
    auto_sync_posters(scope, organization=organization, festival_id=fest.pk, created_by=created_by)
    return fest


def create_custom_template(data: dict, *, organization=None, created_by=None) -> PosterTemplate:
    ensure_catalog_seeded()
    name = data["name"].strip()
    festival = data.get("festival")
    qs = PosterTemplate.objects.filter(organization=organization, festival=festival)
    slug = _unique_slug(name, qs)
    tokens = dict(data.get("design_tokens") or {})
    style_variant = data.get("style_variant") or StyleVariant.MINIMAL_IVORY
    style_meta = next((s for s in STYLE_DEFINITIONS if s["variant"] == style_variant), STYLE_DEFINITIONS[0])
    # Missing colours fall back to the Ivory Serif palette.
    tokens.setdefault("bgStart", "#f7f3ec")
    tokens.setdefault("bgEnd", "#f7f3ec")
    tokens.setdefault("surface", "#4c0a14")
    tokens.setdefault("accent", "#b0161d")
    tokens.setdefault("secondary", "#d97706")
    tokens.setdefault("text", "#1c1917")
    tokens.setdefault("muted", "#625b53")
    tokens.setdefault("badgeBg", "#f6c453")
    tokens.setdefault("badgeText", "#d97706")
    tokens.setdefault("fontPair", style_meta["font_pair"])
    tokens.setdefault("borderStyle", style_meta["border_style"])
    tokens.setdefault("layoutAlign", style_meta["layout_align"])
    tokens.setdefault("pattern", style_meta["pattern"])
    tokens.setdefault("motifKey", festival.motif_key if festival else "diya_mandala")
    tokens.setdefault("dark", style_meta["dark"])

    next_order = PosterTemplate.objects.filter(festival=festival).count() + 1
    return PosterTemplate.objects.create(
        festival=festival,
        organization=organization,
        slug=slug,
        name=name,
        subtitle=data.get("subtitle", "").strip() or style_meta["subtitle"],
        style_variant=style_variant,
        tier=PosterTemplate.Tier.CUSTOM,
        aspect_ratio=data.get("aspect_ratio") or AspectRatio.SQUARE,
        design_tokens=tokens,
        default_headline=data.get("default_headline", "").strip(),
        default_subheadline=data.get("default_subheadline", "").strip(),
        default_offer_text=data.get("default_offer_text", "").strip(),
        default_offer_badge=data.get("default_offer_badge", "").strip(),
        default_cta_text=data.get("default_cta_text", "").strip(),
        is_system=False,
        is_published=bool(data.get("is_published", organization is None)),
        sort_order=next_order,
        created_by=created_by,
    )


def _wrap_text(draw: ImageDraw.ImageDraw, text: str, font, max_width: int) -> list[str]:
    words = (text or "").split()
    if not words:
        return []
    lines = []
    cur = words[0]
    for w in words[1:]:
        test = f"{cur} {w}"
        box = draw.textbbox((0, 0), test, font=font)
        if box[2] - box[0] <= max_width:
            cur = test
        else:
            lines.append(cur)
            cur = w
    lines.append(cur)
    return lines


def render_poster_image(poster: FestivalPoster, aspect_ratio: str | None = None, fmt: str = "PNG") -> bytes:
    """Render a crisp studio-style poster image server-side with Pillow (used for API downloads & fallback banners)."""
    ratio = aspect_ratio or poster.aspect_ratio or AspectRatio.SQUARE
    w, h = DIMENSIONS.get(ratio, DIMENSIONS[AspectRatio.SQUARE])
    tokens = {**(poster.template.design_tokens or {}), **(poster.custom_tokens or {})}

    c1 = _hex_rgb(tokens.get("bgStart", "#3f0715"))
    c2 = _hex_rgb(tokens.get("bgEnd", "#140207"), fallback=c1)
    accent = _hex_rgb(tokens.get("accent", "#f6c453"), fallback=(246, 196, 83))
    secondary = _hex_rgb(tokens.get("secondary", "#fb7185"), fallback=accent)
    text_col = _hex_rgb(tokens.get("text", "#fff8eb"), fallback=(255, 248, 235))
    muted_col = _hex_rgb(tokens.get("muted", "#f7d9b4"), fallback=text_col)
    badge_bg = _hex_rgb(tokens.get("badgeBg", "#f6c453"), fallback=accent)
    badge_text = _hex_rgb(tokens.get("badgeText", "#1c0a01"), fallback=(20, 20, 20))

    img = Image.new("RGBA", (w, h), (*c1, 255))
    draw = ImageDraw.Draw(img, "RGBA")

    # Vertical rich gradient
    for y in range(h):
        t = y / max(1, h - 1)
        r = int(c1[0] + (c2[0] - c1[0]) * t)
        g = int(c1[1] + (c2[1] - c1[1]) * t)
        b = int(c1[2] + (c2[2] - c1[2]) * t)
        draw.line([(0, y), (w, y)], fill=(r, g, b, 255))

    # Decorative radial mandala rings & festive bokeh circles
    cx, cy = w // 2, int(h * (0.43 if ratio != AspectRatio.BANNER else 0.45))
    max_r = int(min(w, h) * 0.42)
    for ring in (max_r, int(max_r * 0.8), int(max_r * 0.58), int(max_r * 0.36)):
        draw.ellipse((cx - ring, cy - ring, cx + ring, cy + ring), outline=(*accent, 38), width=2)

    for i in range(16):
        ang = (2 * math.pi * i) / 16
        px = int(cx + math.cos(ang) * max_r * 0.72)
        py = int(cy + math.sin(ang) * max_r * 0.72)
        pr = max(4, int(min(w, h) * 0.012))
        draw.ellipse((px - pr, py - pr, px + pr, py + pr), fill=(*secondary, 65))

    # Ornate double inset border frame
    pad = int(min(w, h) * 0.036)
    draw.rounded_rectangle((pad, pad, w - pad, h - pad), radius=24, outline=(*accent, 145), width=3)
    inner = pad + 12
    draw.rounded_rectangle((inner, inner, w - inner, h - inner), radius=18, outline=(*accent, 75), width=1)

    scale = min(w, h) / 1080.0
    f_brand = _font(max(18, int(30 * scale)), bold=True)
    f_badge = _font(max(16, int(24 * scale)), bold=True)
    f_title = _font(max(30, int(74 * scale if ratio != AspectRatio.BANNER else 54 * scale)), bold=True)
    f_sub = _font(max(16, int(28 * scale if ratio != AspectRatio.BANNER else 22 * scale)), bold=False)
    f_offer = _font(max(18, int(32 * scale if ratio != AspectRatio.BANNER else 25 * scale)), bold=True)
    f_meta = _font(max(14, int(22 * scale)), bold=False)

    # Top brand pill
    top_y = inner + int(28 * scale)
    brand_txt = poster.brand_name.upper()[:42]
    bb = draw.textbbox((0, 0), brand_txt, font=f_brand)
    bw, bh = bb[2] - bb[0], bb[3] - bb[1]
    pill_w = min(w - 2 * (inner + 24), bw + int(56 * scale))
    pill_h = bh + int(24 * scale)
    draw.rounded_rectangle(
        (cx - pill_w // 2, top_y, cx + pill_w // 2, top_y + pill_h),
        radius=pill_h // 2,
        fill=(*accent, 34),
        outline=(*accent, 140),
        width=2,
    )
    draw.text((cx, top_y + pill_h // 2), brand_txt, fill=(*text_col, 255), font=f_brand, anchor="mm")

    # Offer badge
    cur_y = top_y + pill_h + int(34 * scale)
    if poster.offer_badge:
        ob = draw.textbbox((0, 0), poster.offer_badge.upper(), font=f_badge)
        ow = min(w - 2 * (inner + 40), (ob[2] - ob[0]) + int(52 * scale))
        oh = (ob[3] - ob[1]) + int(22 * scale)
        draw.rounded_rectangle((cx - ow // 2, cur_y, cx + ow // 2, cur_y + oh), radius=oh // 2, fill=(*badge_bg, 255))
        draw.text((cx, cur_y + oh // 2), poster.offer_badge.upper(), fill=(*badge_text, 255), font=f_badge, anchor="mm")
        cur_y += oh + int(30 * scale)

    # Headline
    max_text_w = w - 2 * (inner + int(48 * scale))
    for line in _wrap_text(draw, poster.headline, f_title, max_text_w)[:3]:
        tb = draw.textbbox((0, 0), line, font=f_title)
        draw.text((cx, cur_y + (tb[3] - tb[1]) // 2), line, fill=(*text_col, 255), font=f_title, anchor="mm")
        cur_y += (tb[3] - tb[1]) + int(16 * scale)

    # Subheadline
    if poster.subheadline:
        cur_y += int(8 * scale)
        for line in _wrap_text(draw, poster.subheadline, f_sub, max_text_w)[:3]:
            sb = draw.textbbox((0, 0), line, font=f_sub)
            draw.text((cx, cur_y + (sb[3] - sb[1]) // 2), line, fill=(*muted_col, 240), font=f_sub, anchor="mm")
            cur_y += (sb[3] - sb[1]) + int(10 * scale)

    # Offer callout box
    if poster.offer_text:
        cur_y += int(24 * scale)
        offer_lines = _wrap_text(draw, poster.offer_text, f_offer, max_text_w - int(48 * scale))[:2]
        box_h = max(int(68 * scale), len(offer_lines) * int(42 * scale) + int(26 * scale))
        box_w = min(max_text_w, int(w * 0.78))
        if cur_y + box_h < h - inner - int(110 * scale):
            draw.rounded_rectangle(
                (cx - box_w // 2, cur_y, cx + box_w // 2, cur_y + box_h),
                radius=18,
                fill=(*accent, 36),
                outline=(*accent, 175),
                width=2,
            )
            ly = cur_y + int(22 * scale)
            for line in offer_lines:
                lb = draw.textbbox((0, 0), line, font=f_offer)
                draw.text((cx, ly + (lb[3] - lb[1]) // 2), line, fill=(*text_col, 255), font=f_offer, anchor="mm")
                ly += (lb[3] - lb[1]) + int(8 * scale)

    # Footer contact strip
    foot_h = int(92 * scale)
    foot_y = h - inner - foot_h
    draw.rounded_rectangle(
        (inner + 14, foot_y, w - inner - 14, h - inner - 12),
        radius=16,
        fill=(*_hex_rgb(tokens.get("surface", "#201018"), fallback=c2), 210),
        outline=(*accent, 90),
        width=1,
    )
    contact_parts = [p for p in (poster.phone, poster.website, poster.address) if p]
    footer_line = "  ·  ".join(contact_parts)[:95] or poster.tagline[:95]
    draw.text((cx, foot_y + foot_h // 2 - 4), footer_line, fill=(*text_col, 240), font=f_meta, anchor="mm")

    out = io.BytesIO()
    if fmt.upper() in ("JPG", "JPEG"):
        img.convert("RGB").save(out, format="JPEG", quality=92)
    else:
        img.save(out, format="PNG")
    return out.getvalue()


def days_until(d: date, today: date | None = None) -> int:
    ref = today or timezone.localdate()
    return (d - ref).days


def attach_poster_to_whatsapp(
    ctx,
    poster: FestivalPoster,
    *,
    template_name: str = "",
    message: str = "",
    image_file=None,
    request=None,
):
    """Create or update a WhatsApp MessageTemplate with this poster's 1.91:1 banner ready for campaigns."""
    from apps.messaging import meta_templates
    from apps.messaging.models import MessageTemplate

    org = ctx.organization
    if poster.organization_id and poster.organization_id != org.pk:
        raise ServiceError("Poster does not belong to this organization.", code="forbidden")

    title = (template_name or f"{poster.festival.name} Poster Offer").strip()[:120]
    body_text = (message or "").strip() or (
        f"Hello {{name}}! {poster.headline} from {{shop}}. "
        f"{poster.offer_text or poster.subheadline} Visit us or reply to order!"
    )
    if len(body_text) < 10:
        body_text = f"Hello {{name}}! Special {poster.festival.name} offers at {{shop}}."

    tpl = poster.last_whatsapp_template
    if tpl is not None and tpl.organization_id == org.pk and tpl.meta_status in (
        MessageTemplate.MetaStatus.DRAFT,
        MessageTemplate.MetaStatus.REJECTED,
        MessageTemplate.MetaStatus.PAUSED,
    ):
        tpl.name = title
        tpl.message = body_text
        tpl.header_type = MessageTemplate.HeaderType.IMAGE
        tpl.footer = "Reply STOP to unsubscribe"
        tpl.buttons = [{"type": "QUICK_REPLY", "text": "Stop offers"}]
    else:
        base_title = title
        n = 2
        while MessageTemplate.objects.filter(organization=org, name__iexact=title).exists():
            title = f"{base_title[:110]} ({n})"
            n += 1
        tpl = MessageTemplate(
            organization=org,
            name=title,
            category=MessageTemplate.Category.MARKETING,
            language=org.default_language if org.default_language in ("en", "hi", "mr") else "en",
            header_type=MessageTemplate.HeaderType.IMAGE,
            message=body_text,
            template_name=meta_templates.meta_name(f"{poster.festival.slug}_{poster.template.style_variant}")[:100],
            footer="Reply STOP to unsubscribe",
            buttons=[{"type": "QUICK_REPLY", "text": "Stop offers"}],
        )

    if image_file is not None:
        raw_bytes = image_file.read()
        ext = "png" if (getattr(image_file, "name", "").lower().endswith(".png")) else "jpg"
    else:
        raw_bytes = render_poster_image(poster, aspect_ratio=AspectRatio.BANNER, fmt="JPEG")
        ext = "jpg"

    tpl.save()
    if tpl.header_image:
        tpl.header_image.delete(save=False)
    tpl.header_image.save(f"{poster.festival.slug}-banner.{ext}", ContentFile(raw_bytes), save=False)
    tpl.media_id, tpl.media_id_at, tpl.header_handle = "", None, ""
    tpl.save()

    poster.last_whatsapp_template = tpl
    poster.status = FestivalPoster.Status.PUBLISHED
    poster.save(update_fields=["last_whatsapp_template", "status", "updated_at"])

    audit.record(
        "posters.whatsapp_attached",
        request=request,
        actor=ctx.user,
        organization=org,
        entity=poster,
        summary=f"Created WhatsApp banner template '{tpl.name}' from {poster.festival.name} poster",
    )
    return tpl
