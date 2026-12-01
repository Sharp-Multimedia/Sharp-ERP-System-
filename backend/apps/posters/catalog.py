"""Curated Indian & retail festival calendar + the four designer template styles made for every festival."""

from datetime import date

from .models import AspectRatio, Festival, StyleVariant

# The four designer styles applied to every festival.
STYLE_DEFINITIONS = [
    # Flat colour, one emblem, serif type, hairlines and generous space. Colours come from each festival's
    # first three palettes (see minimal_palette).
    {
        "variant": StyleVariant.MINIMAL_IVORY,
        "name": "Ivory Serif",
        "subtitle": "Warm ivory, fine serif headline, hairline frame and a small festival emblem",
        "tier": "signature",
        "font_pair": "luxury",
        "border_style": "hairline",
        "layout_align": "center",
        "pattern": "none",
        "dark": False,
    },
    {
        "variant": StyleVariant.MINIMAL_NOIR,
        "name": "Noir Gold",
        "subtitle": "Near-black with a single gold accent, left-aligned editorial grid",
        "tier": "signature",
        "font_pair": "luxury",
        "border_style": "hairline",
        "layout_align": "left",
        "pattern": "none",
        "dark": True,
    },
    {
        "variant": StyleVariant.MINIMAL_ARCH,
        "name": "Gallery Arch",
        "subtitle": "One festival-coloured arch window on a quiet stone background",
        "tier": "signature",
        "font_pair": "luxury",
        "border_style": "none",
        "layout_align": "center",
        "pattern": "none",
        "dark": False,
    },
    {
        "variant": StyleVariant.MINIMAL_COLORFIELD,
        "name": "Colour Field",
        "subtitle": "A single deep festival colour, large serif type and an outlined offer",
        "tier": "signature",
        "font_pair": "luxury",
        "border_style": "hairline",
        "layout_align": "center",
        "pattern": "none",
        "dark": True,
    },
]

MINIMAL_VARIANTS = {StyleVariant.MINIMAL_IVORY, StyleVariant.MINIMAL_NOIR, StyleVariant.MINIMAL_ARCH, StyleVariant.MINIMAL_COLORFIELD}

# Retired ornate styles -> the closest designer style (used by migration 0003 for posters made before).
RETIRED_STYLE_MAP = {
    "royal_heritage": "minimal_arch",
    "ribbon_celebration": "minimal_arch",
    "midnight_velvet": "minimal_noir",
    "neon_aurora": "minimal_noir",
    "deco_luxe": "minimal_noir",
    "mandala_symphony": "minimal_colorfield",
    "bazaar_grand_sale": "minimal_colorfield",
    "editorial_magazine": "minimal_ivory",
    "watercolor_craft": "minimal_ivory",
    "minimal_monolith": "minimal_ivory",
}

IVORY = "#f7f3ec"
STONE = "#f3eee5"
NOIR = "#0f0f10"
INK = "#1c1917"
INK_MUTED = "#625b53"


def _rgb(hex_color: str) -> tuple[int, int, int]:
    h = hex_color.lstrip("#")
    if len(h) == 3:
        h = "".join(c * 2 for c in h)
    return int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)


def _luminance(hex_color: str) -> float:
    def ch(v: int) -> float:
        c = v / 255
        return c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4

    r, g, b = (ch(v) for v in _rgb(hex_color))
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def contrast(a: str, b: str) -> float:
    la, lb = sorted((_luminance(a), _luminance(b)), reverse=True)
    return (la + 0.05) / (lb + 0.05)


def readable_on(color: str, bg: str, minimum: float = 4.5) -> str:
    """Darken (on light backgrounds) or lighten (on dark ones) `color` just enough to be readable as small text on `bg`."""
    toward = (0, 0, 0) if _luminance(bg) > 0.4 else (255, 255, 255)
    r, g, b = _rgb(color)
    for step in range(21):
        t = step / 20
        mixed = "#{:02x}{:02x}{:02x}".format(*(round(c + (tw - c) * t) for c, tw in zip((r, g, b), toward, strict=True)))
        if contrast(mixed, bg) >= minimum:
            return mixed
    return "#000000" if toward == (0, 0, 0) else "#ffffff"


def minimal_palette(variant: str, deep: tuple[str, ...], night: tuple[str, ...], light: tuple[str, ...]) -> tuple[str, ...]:
    """Palette for a minimal style from three of a festival's palettes: a deep one, a night one (gold-ish accent on dark)
    and a light one (strong accent on cream). Same order as the palettes: bgStart, bgEnd, surface, accent, secondary,
    text, muted, badgeBg, badgeText.

    Gallery Arch reuses two slots: `surface` fills the arch and badgeBg / badgeText colour the emblem inside it."""
    if variant == StyleVariant.MINIMAL_IVORY:
        accent = readable_on(light[3], IVORY)
        return (IVORY, IVORY, "#ffffff", accent, light[4], INK, INK_MUTED, accent, "#ffffff")
    if variant == StyleVariant.MINIMAL_NOIR:
        accent = readable_on(night[3], NOIR)
        return (NOIR, NOIR, "#18181a", accent, night[4], "#f5f2ec", "#a8a29e", accent, NOIR)
    if variant == StyleVariant.MINIMAL_ARCH:
        arch = deep[0] if _luminance(deep[0]) < 0.2 else readable_on(deep[0], "#ffffff", 7)
        return (STONE, STONE, arch, readable_on(light[3], STONE), light[4], INK, INK_MUTED, readable_on(deep[3], arch), deep[4])
    # Colour field
    field = deep[0] if _luminance(deep[0]) < 0.2 else readable_on(deep[0], "#ffffff", 7)
    return (field, field, deep[2], readable_on(deep[3], field), deep[4], "#ffffff", readable_on(deep[6], field), readable_on(deep[3], field), field)


# 17 major Indian & retail festivals with localized copy, motifs, and curated 10-theme color stories.
# Palettes order aligns with STYLE_DEFINITIONS:
# (bgStart, bgEnd, surface, accent, secondary, text, muted, badgeBg, badgeText)
FESTIVAL_DEFINITIONS = [
    {
        "slug": "diwali",
        "name": "Diwali",
        "name_hi": "दीपावली",
        "name_mr": "दिवाळी",
        "category": Festival.Category.CULTURAL,
        "month_day": (11, 8),
        "motif_key": "diya_mandala",
        "default_greeting": "Wishing you & your family a luminous, prosperous Diwali!",
        "default_greeting_hi": "आपको और आपके परिवार को दीपावली की हार्दिक शुभकामनाएँ!",
        "default_greeting_mr": "तुम्हाला व तुमच्या परिवाराला दिवाळीच्या मंगलमय शुभेच्छा!",
        "default_offer_headline": "Diwali Grand Festive Dhamaka",
        "default_offer_badge": "UP TO 30% OFF",
        "cta": "Shop Festive Specials Today",
        "accent_colors": ["#f59e0b", "#b91c1c", "#fbbf24"],
        "palettes": [
            ("#3f0715", "#140207", "#531020", "#f6c453", "#fb7185", "#fff8eb", "#f7d9b4", "#f6c453", "#2b050f"),
            ("#090d24", "#1b1442", "#161d40", "#fcd34d", "#f97316", "#f8fafc", "#cbd5e1", "#fcd34d", "#111827"),
            ("#fbf6ee", "#f4eadb", "#ffffff", "#b91c1c", "#d97706", "#1f1712", "#6b5a4e", "#b91c1c", "#ffffff"),
            ("#7c2d12", "#431407", "#9a3412", "#fde047", "#fb923c", "#fffbeb", "#fed7aa", "#fde047", "#431407"),
            ("#150826", "#2d0b4e", "#22123c", "#fbbf24", "#ec4899", "#fdf4ff", "#e9d5ff", "#ec4899", "#ffffff"),
            ("#991b1b", "#dc2626", "#7f1d1d", "#fde047", "#fb923c", "#ffffff", "#fee2e2", "#fde047", "#7f1d1d"),
            ("#fdf7ed", "#f8ecd7", "#ffffff", "#9a3412", "#ca8a04", "#292018", "#786655", "#9a3412", "#fffbeb"),
            ("#042622", "#093a33", "#0b463e", "#eab308", "#fde047", "#f8fafc", "#cbd5e1", "#eab308", "#042622"),
            ("#fff7ed", "#ffedd5", "#ffffff", "#c2410c", "#15803d", "#27180e", "#7c5840", "#c2410c", "#ffffff"),
            ("#111827", "#1f2937", "#182132", "#f59e0b", "#fde68a", "#f9fafb", "#d1d5db", "#f59e0b", "#111827"),
        ],
    },
    {
        "slug": "dhanteras",
        "name": "Dhanteras",
        "name_hi": "धनतेरस",
        "name_mr": "धनत्रयोदशी",
        "category": Festival.Category.CULTURAL,
        "month_day": (11, 6),
        "motif_key": "kalash_coins",
        "default_greeting": "May Goddess Lakshmi bless your home with abundance & gold.",
        "default_greeting_hi": "माँ लक्ष्मी आपके घर सुख, समृद्धि और वैभव का वास करें।",
        "default_greeting_mr": "धनत्रयोदशीच्या हार्दिक शुभेच्छा! समृद्धी आणि आनंद सदैव राहो.",
        "default_offer_headline": "Auspicious Dhanteras Gold Deals",
        "default_offer_badge": "SHUBH SAVING 25%",
        "cta": "Celebrate Shubh Muhurat Offers",
        "accent_colors": ["#eab308", "#854d0e", "#fde047"],
        "palettes": [
            ("#2e1805", "#140901", "#422408", "#fbbf24", "#f59e0b", "#fffbeb", "#fde68a", "#fbbf24", "#2e1805"),
            ("#0d1b1e", "#071114", "#13292d", "#fcd34d", "#14b8a6", "#f8fafc", "#cbd5e1", "#fcd34d", "#071114"),
            ("#fcf8f0", "#f4ead4", "#ffffff", "#a16207", "#991b1b", "#1c1917", "#6b5e4c", "#a16207", "#ffffff"),
            ("#4c0519", "#881337", "#6b0f2a", "#fde047", "#fbbf24", "#fff1f2", "#fecdd3", "#fde047", "#4c0519"),
            ("#171329", "#2a1e47", "#211b3b", "#facc15", "#a855f7", "#faf5ff", "#ddd6fe", "#facc15", "#171329"),
            ("#854d0e", "#b45309", "#713f12", "#fef08a", "#fde047", "#ffffff", "#fef3c7", "#fef08a", "#713f12"),
            ("#faf6eb", "#f1e7cf", "#ffffff", "#92400e", "#15803d", "#292116", "#786954", "#92400e", "#ffffff"),
            ("#052e16", "#064e3b", "#065f46", "#fbbf24", "#fde68a", "#f0fdf4", "#bbf7d0", "#fbbf24", "#052e16"),
            ("#fffbeb", "#fef3c7", "#ffffff", "#b45309", "#b91c1c", "#271c0a", "#7c6543", "#b45309", "#ffffff"),
            ("#18181b", "#27272a", "#202024", "#eab308", "#fef08a", "#fafafa", "#d4d4d8", "#eab308", "#18181b"),
        ],
    },
    {
        "slug": "holi",
        "name": "Holi",
        "name_hi": "होली",
        "name_mr": "होळी",
        "category": Festival.Category.CULTURAL,
        "month_day": (3, 14),
        "motif_key": "gulal_splash",
        "default_greeting": "Splash into joy with vibrant colours, sweets & togetherness!",
        "default_greeting_hi": "रंगों के इस पावन पर्व होली की आप सभी को ढेरों शुभकामनाएँ!",
        "default_greeting_mr": "रंगपंचमी आणि होळीच्या रंगीत, आनंददायी शुभेच्छा!",
        "default_offer_headline": "Colourful Holi Mega Fest",
        "default_offer_badge": "FLAT 25% OFF",
        "cta": "Grab Festive Colours & Combos",
        "accent_colors": ["#ec4899", "#06b6d4", "#f59e0b"],
        "palettes": [
            ("#4a044e", "#1e0530", "#6b0b6f", "#facc15", "#22d3ee", "#fdf4ff", "#f5d0fe", "#facc15", "#4a044e"),
            ("#0f172a", "#1e1b4b", "#1e293b", "#f472b6", "#38bdf8", "#f8fafc", "#cbd5e1", "#f472b6", "#0f172a"),
            ("#fff7fb", "#fdf2f8", "#ffffff", "#db2777", "#0284c7", "#1f1625", "#6e5675", "#db2777", "#ffffff"),
            ("#831843", "#be185d", "#9d174d", "#fde047", "#34d399", "#fff1f2", "#fbcfe8", "#fde047", "#831843"),
            ("#090d1e", "#1d103a", "#151636", "#ec4899", "#06b6d4", "#ffffff", "#cbd5e1", "#06b6d4", "#090d1e"),
            ("#be185d", "#7e22ce", "#9d174d", "#fde047", "#22d3ee", "#ffffff", "#fce7f3", "#fde047", "#831843"),
            ("#fffbf2", "#fdf4ff", "#ffffff", "#db2777", "#eab308", "#221829", "#6c5b75", "#db2777", "#ffffff"),
            ("#134e4a", "#0f766e", "#115e59", "#f472b6", "#facc15", "#f0fdfa", "#ccfbf1", "#facc15", "#134e4a"),
            ("#fef2f8", "#fffbeb", "#ffffff", "#e11d48", "#7c3aed", "#1f1224", "#705675", "#e11d48", "#ffffff"),
            ("#fafafa", "#f4f4f5", "#ffffff", "#db2777", "#0891b2", "#18181b", "#52525b", "#db2777", "#ffffff"),
        ],
    },
    {
        "slug": "ganesh-chaturthi",
        "name": "Ganesh Chaturthi",
        "name_hi": "गणेश चतुर्थी",
        "name_mr": "गणेश चतुर्थी",
        "category": Festival.Category.CULTURAL,
        "month_day": (9, 4),
        "motif_key": "ganesha_lotus",
        "default_greeting": "Ganpati Bappa Morya! May wisdom & happiness fill your home.",
        "default_greeting_hi": "गणपति बप्पा मोरया! विघ्नहर्ता आपके जीवन में सुख-शांति लाएँ।",
        "default_greeting_mr": "गणपती बाप्पा मोरया! मंगलमूर्तींच्या कृपेने सर्व कामे यशस्वी होवोत.",
        "default_offer_headline": "Ganeshotsav Special Store Offers",
        "default_offer_badge": "BAPPA SPECIAL",
        "cta": "Shop Puja & Festive Combos",
        "accent_colors": ["#ea580c", "#facc15", "#991b1b"],
        "palettes": [
            ("#4c0a0a", "#1f0404", "#661212", "#fbbf24", "#fb923c", "#fff7ed", "#fed7aa", "#fbbf24", "#4c0a0a"),
            ("#1c1008", "#0c0704", "#2d1a0d", "#f59e0b", "#fb7185", "#fffbeb", "#fde68a", "#f59e0b", "#1c1008"),
            ("#fffaf3", "#fef0dc", "#ffffff", "#c2410c", "#b45309", "#241409", "#785a44", "#c2410c", "#ffffff"),
            ("#7c2d12", "#9a3412", "#b45309", "#fef08a", "#fde047", "#fffbeb", "#fed7aa", "#fef08a", "#7c2d12"),
            ("#1e1029", "#3b0764", "#2e1045", "#fb923c", "#facc15", "#fdf4ff", "#e9d5ff", "#fb923c", "#1e1029"),
            ("#c2410c", "#ea580c", "#9a3412", "#fef08a", "#ffffff", "#ffffff", "#ffedd5", "#fef08a", "#7c2d12"),
            ("#fdf6ec", "#fae9d2", "#ffffff", "#b91c1c", "#d97706", "#27170d", "#735847", "#b91c1c", "#ffffff"),
            ("#2b1105", "#431407", "#521a09", "#facc15", "#fb923c", "#fff7ed", "#fed7aa", "#facc15", "#2b1105"),
            ("#fff7ed", "#ffedd5", "#ffffff", "#b91c1c", "#15803d", "#29150b", "#7a5844", "#b91c1c", "#ffffff"),
            ("#1c1917", "#292524", "#24201e", "#f97316", "#facc15", "#fafaf9", "#d6d3d1", "#f97316", "#ffffff"),
        ],
    },
    {
        "slug": "navratri",
        "name": "Navratri",
        "name_hi": "नवरात्रि",
        "name_mr": "नवरात्रौत्सव",
        "category": Festival.Category.CULTURAL,
        "month_day": (10, 12),
        "motif_key": "garba_dandiya",
        "default_greeting": "Nine nights of devotion, rhythm & radiant festive celebrations!",
        "default_greeting_hi": "शक्ति, भक्ति और उल्लास के पावन पर्व नवरात्रि की शुभकामनाएँ!",
        "default_greeting_mr": "नवरात्रौत्सवाच्या व घटस्थापनेच्या हार्दिक शुभेच्छा!",
        "default_offer_headline": "9 Days · 9 Grand Festive Deals",
        "default_offer_badge": "NAVRATRI SALE",
        "cta": "Explore Festive Collection",
        "accent_colors": ["#be123c", "#f59e0b", "#7e22ce"],
        "palettes": [
            ("#3b0764", "#1b0433", "#4c1d95", "#fbbf24", "#f43f5e", "#faf5ff", "#e9d5ff", "#fbbf24", "#3b0764"),
            ("#160824", "#2e0b36", "#230c38", "#f43f5e", "#facc15", "#fff1f2", "#fecdd3", "#facc15", "#160824"),
            ("#fff8f6", "#feece8", "#ffffff", "#be123c", "#7e22ce", "#23121b", "#6e5260", "#be123c", "#ffffff"),
            ("#881337", "#be123c", "#9f1239", "#fde047", "#fb923c", "#fff1f2", "#fecdd3", "#fde047", "#881337"),
            ("#14092a", "#1e1b4b", "#241242", "#e879f9", "#fbbf24", "#fdf4ff", "#e9d5ff", "#e879f9", "#14092a"),
            ("#be123c", "#9333ea", "#9f1239", "#fde047", "#f9a8d4", "#ffffff", "#ffe4e6", "#fde047", "#881337"),
            ("#fffaf5", "#fef2f2", "#ffffff", "#9f1239", "#d97706", "#29151d", "#755964", "#9f1239", "#ffffff"),
            ("#042f2e", "#115e59", "#134e4a", "#f43f5e", "#fbbf24", "#f0fdfa", "#ccfbf1", "#fbbf24", "#042f2e"),
            ("#fff7ed", "#ffe4e6", "#ffffff", "#be123c", "#0f766e", "#241118", "#70535d", "#be123c", "#ffffff"),
            ("#18181b", "#27272a", "#1f1f23", "#f43f5e", "#fbbf24", "#fafafa", "#d4d4d8", "#f43f5e", "#ffffff"),
        ],
    },
    {
        "slug": "dussehra",
        "name": "Dussehra",
        "name_hi": "दशहरा",
        "name_mr": "दसरा",
        "category": Festival.Category.CULTURAL,
        "month_day": (10, 21),
        "motif_key": "bow_arrow_gold",
        "default_greeting": "Celebrating the triumph of truth, light & new beginnings!",
        "default_greeting_hi": "विजयादशमी और दशहरा की हार्दिक बधाई एवं शुभकामनाएँ!",
        "default_greeting_mr": "विजयादशमी व दसऱ्याच्या सोन्यासारख्या शुभेच्छा!",
        "default_offer_headline": "Vijayadashami Golden Savings",
        "default_offer_badge": "GOLD SAVINGS",
        "cta": "Visit Us for Festive Deals",
        "accent_colors": ["#d97706", "#991b1b", "#fde047"],
        "palettes": [
            ("#451a03", "#1c0a01", "#5c2405", "#fde047", "#f97316", "#fffbeb", "#fde68a", "#fde047", "#451a03"),
            ("#171219", "#2a1622", "#221824", "#fbbf24", "#ef4444", "#fafafa", "#d4d4d8", "#fbbf24", "#171219"),
            ("#fcf9f2", "#f5ebd6", "#ffffff", "#b45309", "#991b1b", "#1c1917", "#6b5d4e", "#b45309", "#ffffff"),
            ("#7f1d1d", "#991b1b", "#b91c1c", "#fde047", "#fbbf24", "#fef2f2", "#fecaca", "#fde047", "#7f1d1d"),
            ("#0f172a", "#31102f", "#1e1b33", "#fbbf24", "#f97316", "#f8fafc", "#cbd5e1", "#fbbf24", "#0f172a"),
            ("#b45309", "#dc2626", "#92400e", "#fef08a", "#ffffff", "#ffffff", "#fef3c7", "#fef08a", "#78350f"),
            ("#fbf8ef", "#f4ecd6", "#ffffff", "#92400e", "#166534", "#271f13", "#70624d", "#92400e", "#ffffff"),
            ("#1e293b", "#0f172a", "#334155", "#facc15", "#f59e0b", "#f8fafc", "#cbd5e1", "#facc15", "#0f172a"),
            ("#fffbeb", "#fef3c7", "#ffffff", "#b91c1c", "#ca8a04", "#24170a", "#735d47", "#b91c1c", "#ffffff"),
            ("#111827", "#1f2937", "#18202c", "#fbbf24", "#f97316", "#f9fafb", "#d1d5db", "#fbbf24", "#111827"),
        ],
    },
    {
        "slug": "raksha-bandhan",
        "name": "Raksha Bandhan",
        "name_hi": "रक्षाबंधन",
        "name_mr": "रक्षाबंधन",
        "category": Festival.Category.CULTURAL,
        "month_day": (8, 28),
        "motif_key": "rakhi_silk",
        "default_greeting": "Honouring the timeless bond of love, care & celebration!",
        "default_greeting_hi": "भाई-बहन के अटूट प्रेम के पर्व रक्षाबंधन की शुभकामनाएँ!",
        "default_greeting_mr": "रक्षाबंधनाच्या स्नेहपूर्ण व गोड शुभेच्छा!",
        "default_offer_headline": "Rakhi Gift Hampers & Sweets",
        "default_offer_badge": "GIFT SPECIAL",
        "cta": "Pick Thoughtful Rakhi Gifts",
        "accent_colors": ["#db2777", "#f59e0b", "#7c3aed"],
        "palettes": [
            ("#4c0519", "#24030d", "#6b0827", "#f9a8d4", "#fbbf24", "#fff1f2", "#fecdd3", "#fbbf24", "#4c0519"),
            ("#1e1028", "#0d0614", "#2b163b", "#f472b6", "#fcd34d", "#fdf4ff", "#f3e8ff", "#f472b6", "#1e1028"),
            ("#fff9fb", "#fce7f3", "#ffffff", "#be185d", "#b45309", "#26131c", "#755765", "#be185d", "#ffffff"),
            ("#7e22ce", "#be185d", "#9333ea", "#fef08a", "#fbcfe8", "#fdf4ff", "#e9d5ff", "#fef08a", "#581c87"),
            ("#150b2e", "#2d124d", "#20103d", "#f472b6", "#fbbf24", "#ffffff", "#e9d5ff", "#f472b6", "#150b2e"),
            ("#be185d", "#e11d48", "#9d174d", "#fde047", "#ffffff", "#ffffff", "#ffe4e6", "#fde047", "#881337"),
            ("#fffaf5", "#fdf2f8", "#ffffff", "#9d174d", "#ca8a04", "#2b1520", "#755866", "#9d174d", "#ffffff"),
            ("#0f172a", "#3b0764", "#1e1b4b", "#f472b6", "#fbbf24", "#f8fafc", "#cbd5e1", "#fbbf24", "#0f172a"),
            ("#fdf2f8", "#fff7ed", "#ffffff", "#db2777", "#d97706", "#24111b", "#705463", "#db2777", "#ffffff"),
            ("#fafafa", "#f5f5f5", "#ffffff", "#be185d", "#ca8a04", "#18181b", "#52525b", "#be185d", "#ffffff"),
        ],
    },
    {
        "slug": "eid-ul-fitr",
        "name": "Eid-ul-Fitr",
        "name_hi": "ईद-उल-फ़ितर",
        "name_mr": "ईद-उल-फित्र",
        "category": Festival.Category.CULTURAL,
        "month_day": (3, 21),
        "motif_key": "crescent_lantern",
        "default_greeting": "Eid Mubarak! Wishing you peace, joy & abundant blessings.",
        "default_greeting_hi": "ईद मुबारक! यह ईद आपके जीवन में खुशियाँ और अमन लेकर आए।",
        "default_greeting_mr": "ईद मुबारक! सुख, शांती आणि आनंदाची ही पर्वणी मंगलमय होवो.",
        "default_offer_headline": "Eid Mubarak Special Savings",
        "default_offer_badge": "EID SPECIAL",
        "cta": "Shop Festive Feast & Gifts",
        "accent_colors": ["#047857", "#fbbf24", "#0f766e"],
        "palettes": [
            ("#022c22", "#011712", "#064e3b", "#fbbf24", "#34d399", "#ecfdf5", "#a7f3d0", "#fbbf24", "#022c22"),
            ("#091526", "#050a14", "#0f233d", "#fcd34d", "#2dd4bf", "#f8fafc", "#cbd5e1", "#fcd34d", "#050a14"),
            ("#f7fbf9", "#e6f4ee", "#ffffff", "#047857", "#b45309", "#0f241c", "#4b6b5e", "#047857", "#ffffff"),
            ("#064e3b", "#0f766e", "#047857", "#fde047", "#6ee7b7", "#ecfdf5", "#a7f3d0", "#fde047", "#064e3b"),
            ("#071a2b", "#064e3b", "#0d2b3e", "#34d399", "#fbbf24", "#f0fdfa", "#99f6e4", "#fbbf24", "#071a2b"),
            ("#047857", "#059669", "#065f46", "#fde047", "#ffffff", "#ffffff", "#d1fae5", "#fde047", "#022c22"),
            ("#fafcf9", "#eef6f0", "#ffffff", "#065f46", "#ca8a04", "#132a20", "#557063", "#065f46", "#ffffff"),
            ("#0c192c", "#162d47", "#12243a", "#fbbf24", "#5eead4", "#f8fafc", "#cbd5e1", "#fbbf24", "#0c192c"),
            ("#f0fdf4", "#fefce8", "#ffffff", "#047857", "#ca8a04", "#11261b", "#4e6b5c", "#047857", "#ffffff"),
            ("#111827", "#064e3b", "#18242b", "#34d399", "#fbbf24", "#f9fafb", "#d1d5db", "#34d399", "#052e16"),
        ],
    },
    {
        "slug": "makar-sankranti",
        "name": "Makar Sankranti",
        "name_hi": "मकर संक्रांति",
        "name_mr": "मकर संक्रांती",
        "category": Festival.Category.SEASONAL,
        "month_day": (1, 14),
        "motif_key": "kite_sun",
        "default_greeting": "Soar high with warmth, til-gul sweetness & bright new horizons!",
        "default_greeting_hi": "तिल-गुड़ की मिठास और पतंगों की उमंग संग मकर संक्रांति की बधाई!",
        "default_greeting_mr": "तिळगुळ घ्या, गोड गोड बोला! मकर संक्रांतीच्या हार्दिक शुभेच्छा!",
        "default_offer_headline": "Sankranti Harvest & Winter Offers",
        "default_offer_badge": "KITE FEST DEALS",
        "cta": "Shop Seasonal Essentials",
        "accent_colors": ["#0284c7", "#f59e0b", "#ea580c"],
        "palettes": [
            ("#0c4a6e", "#082f49", "#075985", "#facc15", "#fb923c", "#f0f9ff", "#bae6fd", "#facc15", "#082f49"),
            ("#0f172a", "#1e3a5f", "#172554", "#fbbf24", "#38bdf8", "#f8fafc", "#cbd5e1", "#fbbf24", "#0f172a"),
            ("#fffdf7", "#fef3c7", "#ffffff", "#0284c7", "#ea580c", "#172554", "#475569", "#0284c7", "#ffffff"),
            ("#c2410c", "#ea580c", "#9a3412", "#fef08a", "#38bdf8", "#fff7ed", "#fed7aa", "#fef08a", "#7c2d12"),
            ("#082f49", "#1d4ed8", "#0c4a6e", "#38bdf8", "#facc15", "#f0f9ff", "#bae6fd", "#facc15", "#082f49"),
            ("#0284c7", "#0369a1", "#075985", "#fde047", "#fb923c", "#ffffff", "#e0f2fe", "#fde047", "#082f49"),
            ("#fffbf0", "#f0f9ff", "#ffffff", "#d97706", "#0284c7", "#1e293b", "#64748b", "#d97706", "#ffffff"),
            ("#1e293b", "#0c4a6e", "#0f172a", "#fbbf24", "#38bdf8", "#f8fafc", "#cbd5e1", "#fbbf24", "#0f172a"),
            ("#f0f9ff", "#fff7ed", "#ffffff", "#ea580c", "#0284c7", "#1e293b", "#475569", "#ea580c", "#ffffff"),
            ("#f8fafc", "#e2e8f0", "#ffffff", "#0369a1", "#ea580c", "#0f172a", "#475569", "#0369a1", "#ffffff"),
        ],
    },
    {
        "slug": "pongal",
        "name": "Pongal",
        "name_hi": "पोंगल",
        "name_mr": "पोंगल",
        "category": Festival.Category.SEASONAL,
        "month_day": (1, 15),
        "motif_key": "pongal_pot",
        "default_greeting": "Happy Pongal! Wishing abundant harvests, health & happiness.",
        "default_greeting_hi": "फसल और खुशहाली के पर्व पोंगल की हार्दिक शुभकामनाएँ!",
        "default_greeting_mr": "पोंगल सणाच्या आरोग्यदायी व समृद्ध शुभेच्छा!",
        "default_offer_headline": "Pongal Harvest Mega Deals",
        "default_offer_badge": "HARVEST SALE",
        "cta": "Shop Fresh Harvest Specials",
        "accent_colors": ["#15803d", "#eab308", "#b45309"],
        "palettes": [
            ("#14532d", "#052e16", "#166534", "#fde047", "#fb923c", "#f0fdf4", "#bbf7d0", "#fde047", "#052e16"),
            ("#1c1917", "#14532d", "#292524", "#fbbf24", "#4ade80", "#fafaf9", "#d6d3d1", "#fbbf24", "#1c1917"),
            ("#fefce8", "#ecfdf5", "#ffffff", "#15803d", "#b45309", "#14291c", "#4d6b58", "#15803d", "#ffffff"),
            ("#854d0e", "#a16207", "#713f12", "#fef08a", "#4ade80", "#fefce8", "#fef08a", "#fef08a", "#713f12"),
            ("#052e16", "#065f46", "#064e3b", "#facc15", "#34d399", "#f0fdf4", "#a7f3d0", "#facc15", "#052e16"),
            ("#15803d", "#16a34a", "#166534", "#fde047", "#ffffff", "#ffffff", "#dcfce7", "#fde047", "#052e16"),
            ("#fffdf5", "#fef9c3", "#ffffff", "#92400e", "#15803d", "#262013", "#6e6248", "#92400e", "#ffffff"),
            ("#064e3b", "#042f2e", "#065f46", "#fbbf24", "#fde047", "#ecfdf5", "#a7f3d0", "#fbbf24", "#064e3b"),
            ("#fefce8", "#dcfce7", "#ffffff", "#ca8a04", "#15803d", "#1e291b", "#5c6b54", "#ca8a04", "#ffffff"),
            ("#fafaf9", "#f5f5f4", "#ffffff", "#15803d", "#ca8a04", "#1c1917", "#57534e", "#15803d", "#ffffff"),
        ],
    },
    {
        "slug": "onam",
        "name": "Onam",
        "name_hi": "ओणम",
        "name_mr": "ओणम",
        "category": Festival.Category.SEASONAL,
        "month_day": (8, 26),
        "motif_key": "pookalam_boat",
        "default_greeting": "Warm Onam wishes filled with floral joy, feast & prosperity!",
        "default_greeting_hi": "ओणम के पावन अवसर पर समृद्धि और आनंद की शुभकामनाएँ!",
        "default_greeting_mr": "ओणमच्या मंगलमय व आनंददायी शुभेच्छा!",
        "default_offer_headline": "Onam Sadya & Festive Offers",
        "default_offer_badge": "ONAM SPECIAL",
        "cta": "Shop Kasavu & Festive Deals",
        "accent_colors": ["#ca8a04", "#15803d", "#dc2626"],
        "palettes": [
            ("#052e16", "#02180b", "#064e3b", "#fde047", "#f59e0b", "#fefce8", "#fde68a", "#fde047", "#052e16"),
            ("#1c1917", "#292524", "#26221f", "#facc15", "#22c55e", "#fafaf9", "#d6d3d1", "#facc15", "#1c1917"),
            ("#fffdf4", "#fef6d8", "#ffffff", "#b45309", "#15803d", "#241d0f", "#73654b", "#b45309", "#ffffff"),
            ("#713f12", "#854d0e", "#a16207", "#fef08a", "#86efac", "#fefce8", "#fde68a", "#fef08a", "#713f12"),
            ("#064e3b", "#14532d", "#065f46", "#facc15", "#fb923c", "#f0fdf4", "#bbf7d0", "#facc15", "#052e16"),
            ("#ca8a04", "#15803d", "#a16207", "#fef08a", "#ffffff", "#ffffff", "#fef9c3", "#fef08a", "#422006"),
            ("#fffef7", "#fef3c7", "#ffffff", "#a16207", "#166534", "#261f12", "#70634d", "#a16207", "#ffffff"),
            ("#0c2419", "#133a27", "#102e20", "#fbbf24", "#fde047", "#f8fafc", "#cbd5e1", "#fbbf24", "#0c2419"),
            ("#fefce8", "#f0fdf4", "#ffffff", "#b45309", "#15803d", "#1f2414", "#636b4f", "#b45309", "#ffffff"),
            ("#fefdf8", "#f7f3e4", "#ffffff", "#a16207", "#15803d", "#1c1917", "#57534e", "#a16207", "#ffffff"),
        ],
    },
    {
        "slug": "janmashtami",
        "name": "Janmashtami",
        "name_hi": "जन्माष्टमी",
        "name_mr": "कृष्ण जन्माष्टमी",
        "category": Festival.Category.CULTURAL,
        "month_day": (9, 3),
        "motif_key": "flute_peacock",
        "default_greeting": "May Lord Krishna's blessings bring harmony, love & joy!",
        "default_greeting_hi": "श्री कृष्ण जन्माष्टमी की आप सभी को हार्दिक शुभकामनाएँ!",
        "default_greeting_mr": "श्रीकृष्ण जन्माष्टमी आणि दहीहंडीच्या हार्दिक शुभेच्छा!",
        "default_offer_headline": "Janmashtami Celebration Offers",
        "default_offer_badge": "FESTIVE TREAT",
        "cta": "Discover Sweets & Specials",
        "accent_colors": ["#1d4ed8", "#10b981", "#fbbf24"],
        "palettes": [
            ("#172554", "#0a1029", "#1e3a8a", "#fde047", "#2dd4bf", "#eff6ff", "#bfdbfe", "#fde047", "#172554"),
            ("#090d1f", "#132145", "#121a3a", "#fbbf24", "#34d399", "#f8fafc", "#cbd5e1", "#fbbf24", "#090d1f"),
            ("#f5f9ff", "#e0edff", "#ffffff", "#1d4ed8", "#059669", "#0f172a", "#475569", "#1d4ed8", "#ffffff"),
            ("#1e3a8a", "#0f766e", "#1d4ed8", "#fde047", "#5eead4", "#f0fdfa", "#ccfbf1", "#fde047", "#172554"),
            ("#0f172a", "#1e1b4b", "#172554", "#38bdf8", "#facc15", "#f8fafc", "#bae6fd", "#facc15", "#0f172a"),
            ("#1d4ed8", "#0d9488", "#1e40af", "#fde047", "#ffffff", "#ffffff", "#dbeafe", "#fde047", "#172554"),
            ("#f8fbff", "#ecfdf5", "#ffffff", "#1e40af", "#059669", "#172554", "#475569", "#1e40af", "#ffffff"),
            ("#0c1d3d", "#093338", "#102a43", "#fbbf24", "#2dd4bf", "#f8fafc", "#cbd5e1", "#fbbf24", "#0c1d3d"),
            ("#eff6ff", "#ecfdf5", "#ffffff", "#1d4ed8", "#d97706", "#0f172a", "#475569", "#1d4ed8", "#ffffff"),
            ("#f8fafc", "#e2e8f0", "#ffffff", "#1e40af", "#0d9488", "#0f172a", "#475569", "#1e40af", "#ffffff"),
        ],
    },
    {
        "slug": "gudi-padwa",
        "name": "Gudi Padwa",
        "name_hi": "गुड़ी पड़वा",
        "name_mr": "गुढीपाडवा",
        "category": Festival.Category.CULTURAL,
        "month_day": (3, 30),
        "motif_key": "kalash_toran",
        "default_greeting": "Wishing you auspicious new beginnings, growth & prosperity!",
        "default_greeting_hi": "नववर्ष एवं गुड़ी पड़वा की हार्दिक शुभकामनाएँ!",
        "default_greeting_mr": "मराठी नववर्ष आणि गुढीपाडव्याच्या हार्दिक शुभेच्छा!",
        "default_offer_headline": "New Year · Shubh Muhurat Offers",
        "default_offer_badge": "SHUBH START",
        "cta": "Begin the Year With Savings",
        "accent_colors": ["#c2410c", "#15803d", "#f59e0b"],
        "palettes": [
            ("#431407", "#1c0802", "#7c2d12", "#facc15", "#4ade80", "#fff7ed", "#fed7aa", "#facc15", "#431407"),
            ("#18100c", "#2d1a0f", "#24160e", "#fbbf24", "#22c55e", "#fffbeb", "#fde68a", "#fbbf24", "#18100c"),
            ("#fff9f2", "#ffedd5", "#ffffff", "#c2410c", "#15803d", "#271409", "#785741", "#c2410c", "#ffffff"),
            ("#9a3412", "#166534", "#c2410c", "#fef08a", "#86efac", "#fff7ed", "#fed7aa", "#fef08a", "#431407"),
            ("#1f0d06", "#14532d", "#33170b", "#fb923c", "#facc15", "#fff7ed", "#fed7aa", "#facc15", "#1f0d06"),
            ("#c2410c", "#ea580c", "#9a3412", "#fde047", "#ffffff", "#ffffff", "#ffedd5", "#fde047", "#431407"),
            ("#fffcf5", "#fef3c7", "#ffffff", "#b45309", "#15803d", "#24180d", "#75604a", "#b45309", "#ffffff"),
            ("#052e16", "#431407", "#14532d", "#fbbf24", "#fb923c", "#f0fdf4", "#bbf7d0", "#fbbf24", "#052e16"),
            ("#fff7ed", "#f0fdf4", "#ffffff", "#ea580c", "#15803d", "#24140a", "#6e5543", "#ea580c", "#ffffff"),
            ("#fafafa", "#f4f4f5", "#ffffff", "#c2410c", "#15803d", "#18181b", "#52525b", "#c2410c", "#ffffff"),
        ],
    },
    {
        "slug": "independence-day",
        "name": "Independence Day",
        "name_hi": "स्वतंत्रता दिवस",
        "name_mr": "स्वातंत्र्य दिन",
        "category": Festival.Category.NATIONAL,
        "month_day": (8, 15),
        "motif_key": "tricolor_chakra",
        "default_greeting": "Saluting the spirit of freedom, unity & a proud India!",
        "default_greeting_hi": "स्वतंत्रता दिवस की हार्दिक शुभकामनाएँ! जय हिंद!",
        "default_greeting_mr": "भारतीय स्वातंत्र्य दिनाच्या मनःपूर्वक शुभेच्छा! जय हिंद!",
        "default_offer_headline": "Freedom Mega Savings Week",
        "default_offer_badge": "FREEDOM SALE",
        "cta": "Celebrate With Special Deals",
        "accent_colors": ["#f97316", "#16a34a", "#1e3a8a"],
        "palettes": [
            ("#0f172a", "#082f49", "#1e293b", "#fb923c", "#22c55e", "#f8fafc", "#cbd5e1", "#fb923c", "#0f172a"),
            ("#091124", "#0c2d1f", "#13203b", "#f97316", "#4ade80", "#ffffff", "#cbd5e1", "#ffffff", "#0f172a"),
            ("#ffffff", "#f1f5f9", "#ffffff", "#ea580c", "#15803d", "#0f172a", "#475569", "#1e3a8a", "#ffffff"),
            ("#1e3a8a", "#0f172a", "#1e40af", "#fb923c", "#4ade80", "#ffffff", "#dbeafe", "#fb923c", "#0f172a"),
            ("#091224", "#064e3b", "#13203d", "#fb923c", "#34d399", "#ffffff", "#cbd5e1", "#fb923c", "#091224"),
            ("#ea580c", "#15803d", "#1e3a8a", "#ffffff", "#fde047", "#ffffff", "#f8fafc", "#ffffff", "#1e3a8a"),
            ("#fffdf9", "#f0fdf4", "#ffffff", "#ea580c", "#15803d", "#0f172a", "#475569", "#ea580c", "#ffffff"),
            ("#0f172a", "#1e293b", "#172554", "#fb923c", "#22c55e", "#f8fafc", "#cbd5e1", "#fb923c", "#0f172a"),
            ("#fff7ed", "#f0fdf4", "#ffffff", "#ea580c", "#15803d", "#0f172a", "#475569", "#1e3a8a", "#ffffff"),
            ("#ffffff", "#f8fafc", "#f1f5f9", "#1e3a8a", "#ea580c", "#0f172a", "#475569", "#1e3a8a", "#ffffff"),
        ],
    },
    {
        "slug": "republic-day",
        "name": "Republic Day",
        "name_hi": "गणतंत्र दिवस",
        "name_mr": "प्रजासत्ताक दिन",
        "category": Festival.Category.NATIONAL,
        "month_day": (1, 26),
        "motif_key": "tricolor_arch",
        "default_greeting": "Proudly celebrating India's Constitution, heritage & progress!",
        "default_greeting_hi": "गणतंत्र दिवस की आप सभी को हार्दिक शुभकामनाएँ!",
        "default_greeting_mr": "भारतीय प्रजासत्ताक दिनाच्या हार्दिक शुभेच्छा!",
        "default_offer_headline": "Republic Day Pride Sale",
        "default_offer_badge": "26 JAN SPECIAL",
        "cta": "Shop Patriotic Deals Now",
        "accent_colors": ["#ea580c", "#1e3a8a", "#15803d"],
        "palettes": [
            ("#172554", "#0f172a", "#1e3a8a", "#fb923c", "#4ade80", "#f8fafc", "#cbd5e1", "#fb923c", "#0f172a"),
            ("#0b1324", "#172554", "#13203d", "#f59e0b", "#22c55e", "#ffffff", "#cbd5e1", "#f59e0b", "#0b1324"),
            ("#ffffff", "#f8fafc", "#ffffff", "#1e3a8a", "#ea580c", "#0f172a", "#475569", "#ea580c", "#ffffff"),
            ("#0f172a", "#14532d", "#1e293b", "#fb923c", "#fde047", "#ffffff", "#cbd5e1", "#fb923c", "#0f172a"),
            ("#10172a", "#0f3d2e", "#192642", "#f97316", "#34d399", "#ffffff", "#cbd5e1", "#34d399", "#0f172a"),
            ("#1e3a8a", "#ea580c", "#172554", "#ffffff", "#4ade80", "#ffffff", "#e0f2fe", "#ffffff", "#1e3a8a"),
            ("#fffaf3", "#eff6ff", "#ffffff", "#ea580c", "#15803d", "#0f172a", "#475569", "#1e3a8a", "#ffffff"),
            ("#0f172a", "#1e3a8a", "#172554", "#f97316", "#22c55e", "#f8fafc", "#cbd5e1", "#f97316", "#ffffff"),
            ("#fff7ed", "#eff6ff", "#ffffff", "#ea580c", "#15803d", "#0f172a", "#475569", "#15803d", "#ffffff"),
            ("#f8fafc", "#eef2ff", "#ffffff", "#1e3a8a", "#15803d", "#0f172a", "#475569", "#1e3a8a", "#ffffff"),
        ],
    },
    {
        "slug": "christmas",
        "name": "Christmas",
        "name_hi": "क्रिसमस",
        "name_mr": "नाताळ",
        "category": Festival.Category.CULTURAL,
        "month_day": (12, 25),
        "motif_key": "holly_star",
        "default_greeting": "Merry Christmas! Wishing warmth, wonder & festive cheer.",
        "default_greeting_hi": "मेरी क्रिसमस! खुशियों और प्यार से भरा यह त्योहार मुबारक हो!",
        "default_greeting_mr": "नाताळच्या स्नेहपूर्ण व आनंदमय शुभेच्छा!",
        "default_offer_headline": "Merry Christmas Wonderland Sale",
        "default_offer_badge": "XMAS SPECIAL",
        "cta": "Shop Holiday Gifts & Cakes",
        "accent_colors": ["#b91c1c", "#15803d", "#fbbf24"],
        "palettes": [
            ("#450a0a", "#1f0404", "#7f1d1d", "#fde047", "#4ade80", "#fef2f2", "#fecaca", "#fde047", "#450a0a"),
            ("#052e16", "#02180b", "#064e3b", "#facc15", "#f87171", "#f0fdf4", "#bbf7d0", "#facc15", "#052e16"),
            ("#fffbfa", "#fef2f2", "#ffffff", "#b91c1c", "#15803d", "#1f1212", "#6e5555", "#b91c1c", "#ffffff"),
            ("#7f1d1d", "#064e3b", "#991b1b", "#fde047", "#bbf7d0", "#ffffff", "#fee2e2", "#fde047", "#7f1d1d"),
            ("#091524", "#064e3b", "#11243a", "#34d399", "#f87171", "#f8fafc", "#cbd5e1", "#f87171", "#ffffff"),
            ("#b91c1c", "#15803d", "#991b1b", "#fef08a", "#ffffff", "#ffffff", "#fee2e2", "#fef08a", "#7f1d1d"),
            ("#fffdf8", "#f0fdf4", "#ffffff", "#991b1b", "#166534", "#1f1715", "#6e5c57", "#991b1b", "#ffffff"),
            ("#064e3b", "#022c22", "#065f46", "#fbbf24", "#ef4444", "#f8fafc", "#d1fae5", "#fbbf24", "#022c22"),
            ("#fef2f2", "#f0fdf4", "#ffffff", "#dc2626", "#15803d", "#1c1917", "#57534e", "#dc2626", "#ffffff"),
            ("#ffffff", "#f4f4f5", "#fafafa", "#b91c1c", "#15803d", "#18181b", "#52525b", "#b91c1c", "#ffffff"),
        ],
    },
    {
        "slug": "new-year",
        "name": "New Year",
        "name_hi": "नया साल",
        "name_mr": "नवीन वर्ष",
        "category": Festival.Category.RETAIL,
        "month_day": (1, 1),
        "motif_key": "fireworks_star",
        "default_greeting": "Happy New Year! Cheers to growth, success & fresh milestones.",
        "default_greeting_hi": "नव वर्ष की हार्दिक शुभकामनाएँ! नया साल नई खुशियाँ लेकर आए।",
        "default_greeting_mr": "नवीन वर्षाच्या हार्दिक शुभेच्छा! हे वर्ष सुखसमृद्धीचे जावो.",
        "default_offer_headline": "New Year Mega Clearance & Offers",
        "default_offer_badge": "NEW YEAR SALE",
        "cta": "Celebrate With Exclusive Deals",
        "accent_colors": ["#f59e0b", "#111827", "#6366f1"],
        "palettes": [
            ("#09090b", "#18181b", "#27272a", "#facc15", "#fb923c", "#fafafa", "#d4d4d8", "#facc15", "#09090b"),
            ("#0f172a", "#1e1b4b", "#1e293b", "#fcd34d", "#818cf8", "#f8fafc", "#cbd5e1", "#fcd34d", "#0f172a"),
            ("#fafafa", "#f4f4f5", "#ffffff", "#18181b", "#d97706", "#09090b", "#52525b", "#d97706", "#ffffff"),
            ("#1e1b4b", "#312e81", "#2e1065", "#fde047", "#c084fc", "#f5f3ff", "#ddd6fe", "#fde047", "#1e1b4b"),
            ("#090d1e", "#1e1b4b", "#171738", "#38bdf8", "#facc15", "#ffffff", "#cbd5e1", "#facc15", "#090d1e"),
            ("#18181b", "#b45309", "#27272a", "#fde047", "#ffffff", "#ffffff", "#e4e4e7", "#fde047", "#18181b"),
            ("#fffef9", "#fef3c7", "#ffffff", "#92400e", "#1e293b", "#18181b", "#52525b", "#92400e", "#ffffff"),
            ("#090d16", "#162032", "#111a2b", "#eab308", "#fde047", "#f8fafc", "#cbd5e1", "#eab308", "#090d16"),
            ("#fffbeb", "#eef2ff", "#ffffff", "#b45309", "#4338ca", "#18181b", "#52525b", "#b45309", "#ffffff"),
            ("#09090b", "#111827", "#18181b", "#fbbf24", "#ffffff", "#ffffff", "#a1a1aa", "#fbbf24", "#09090b"),
        ],
    },
]


def next_occurrence(month: int, day: int, today: date | None = None) -> date:
    """Return the next upcoming date for `(month, day)` (or today if it matches today)."""
    ref = today or date.today()
    year = ref.year
    try:
        candidate = date(year, month, day)
    except ValueError:
        candidate = date(year, month, 28)
    if candidate < ref:
        try:
            candidate = date(year + 1, month, day)
        except ValueError:
            candidate = date(year + 1, month, 28)
    return candidate


def build_design_tokens(style: dict, palette: tuple[str, ...], motif_key: str) -> dict:
    (
        bg_start,
        bg_end,
        surface,
        accent,
        secondary,
        text,
        muted,
        badge_bg,
        badge_text,
    ) = palette
    return {
        "bgStart": bg_start,
        "bgEnd": bg_end,
        "surface": surface,
        "accent": accent,
        "secondary": secondary,
        "text": text,
        "muted": muted,
        "badgeBg": badge_bg,
        "badgeText": badge_text,
        "fontPair": style["font_pair"],
        "borderStyle": style["border_style"],
        "layoutAlign": style["layout_align"],
        "pattern": style["pattern"],
        "motifKey": motif_key,
        "dark": style["dark"],
        "showMandala": False,
        "showSparkles": False,
        "showOfferBadge": True,
        "showContactBar": True,
    }


def _style_specs(*, slug, name, motif_key, deep, night, light, greeting, offer_headline, offer_badge, cta) -> list[dict]:
    specs = []
    for idx, style in enumerate(STYLE_DEFINITIONS):
        tokens = build_design_tokens(style, minimal_palette(style["variant"], deep, night, light), motif_key)
        specs.append(
            {
                "slug": f"{slug}-{style['variant']}",
                "name": style["name"],
                "subtitle": f"{name} · {style['subtitle']}",
                "style_variant": style["variant"],
                "tier": style["tier"],
                "aspect_ratio": AspectRatio.SQUARE,
                "design_tokens": tokens,
                "default_headline": f"Happy {name}",
                "default_subheadline": greeting,
                "default_offer_text": offer_headline,
                "default_offer_badge": offer_badge,
                "default_cta_text": cta,
                "sort_order": idx + 1,
            }
        )
    return specs


def template_specs_for_festival(fest_def: dict) -> list[dict]:
    """One template per style for a built-in festival."""
    pal = fest_def["palettes"]
    return _style_specs(
        slug=fest_def["slug"], name=fest_def["name"], motif_key=fest_def["motif_key"], deep=pal[0], night=pal[1], light=pal[2],
        greeting=fest_def["default_greeting"], offer_headline=fest_def["default_offer_headline"],
        offer_badge=fest_def["default_offer_badge"], cta=fest_def["cta"],
    )


def custom_festival_palettes(colors: list[str] | None) -> tuple[tuple[str, ...], tuple[str, ...], tuple[str, ...]]:
    """Deep, night and light palettes for a festival a business added, from its own colours."""
    colors = colors or ["#b0161d", "#f59e0b", "#1e3a8a"]
    primary = colors[0] if len(colors) > 0 else "#b0161d"
    accent = colors[1] if len(colors) > 1 else "#f59e0b"
    deep = (primary, "#140910", "#291420", accent, "#fde68a", "#fffbeb", "#fde68a", accent, "#140910")
    night = ("#0f172a", "#1e1b4b", "#1e293b", accent, primary, "#f8fafc", "#cbd5e1", accent, "#0f172a")
    light = ("#fcf8f2", "#f5ebd9", "#ffffff", primary, accent, "#18181b", "#52525b", primary, "#ffffff")
    return deep, night, light


def template_specs_for_custom_festival(festival) -> list[dict]:
    """One template per style for a festival a business added (`festival` is a Festival, or any object with its fields)."""
    deep, night, light = custom_festival_palettes(festival.accent_colors)
    return _style_specs(
        slug=festival.slug, name=festival.name, motif_key=festival.motif_key or "diya_mandala", deep=deep, night=night, light=light,
        greeting=festival.default_greeting or f"Celebrate {festival.name} with us!",
        offer_headline=festival.default_offer_headline or f"{festival.name} Special Offers",
        offer_badge=festival.default_offer_badge or "FESTIVE SALE", cta="Visit Us Today",
    )


# 8 reusable Universal Retail Offer Templates shown across every festival and Canva Studio.
OFFER_TEMPLATE_DEFINITIONS = [
    {
        "slug": "offer-flash-50",
        "name": "Flash Sale · 50% OFF",
        "subtitle": "High-contrast crimson sale offer template for urgent festive markdowns",
        "variant": StyleVariant.MINIMAL_COLORFIELD,
        "tier": "premium",
        "motif_key": "fireworks_star",
        "deep": ("#3f0715", "#1a0308", "#581022", "#fbbf24", "#fde68a", "#ffffff", "#fecaca", "#fbbf24", "#3f0715"),
        "night": ("#09090b", "#18181b", "#27272a", "#fbbf24", "#fb7185", "#ffffff", "#cbd5e1", "#fbbf24", "#09090b"),
        "light": ("#fffbfa", "#fef2f2", "#ffffff", "#b91c1c", "#f59e0b", "#1c1917", "#57534e", "#b91c1c", "#ffffff"),
        "headline": "Flash Mega Sale",
        "greeting": "Limited-hours festive markdowns across bestselling store favourites.",
        "offer_text": "Flat 50% Off Selected Bestsellers",
        "offer_badge": "FLASH 50% OFF",
        "cta": "Shop Flash Deals",
        "promo": "FLASH50",
    },
    {
        "slug": "offer-bogo-deal",
        "name": "Buy 1 Get 1 Free",
        "subtitle": "Noir gold editorial double-delight offer layout for BOGO promos",
        "variant": StyleVariant.MINIMAL_NOIR,
        "tier": "signature",
        "motif_key": "kalash_coins",
        "deep": ("#140910", "#09090b", "#27272a", "#facc15", "#fde68a", "#ffffff", "#d4d4d8", "#facc15", "#09090b"),
        "night": ("#09090b", "#18181b", "#27272a", "#facc15", "#f59e0b", "#fafafa", "#a1a1aa", "#facc15", "#09090b"),
        "light": ("#fefce8", "#fef3c7", "#ffffff", "#b45309", "#dc2626", "#1c1917", "#57534e", "#b45309", "#ffffff"),
        "headline": "Double Delight Offer",
        "greeting": "Pick any two favourites and pay for one across festive collections.",
        "offer_text": "Buy 1 Get 1 Free Storewide Special",
        "offer_badge": "BUY 1 GET 1",
        "cta": "Claim BOGO Now",
        "promo": "BOGO11",
    },
    {
        "slug": "offer-weekend-saver",
        "name": "Weekend Super Saver",
        "subtitle": "Clean editorial ivory layout for Friday-to-Sunday savings",
        "variant": StyleVariant.MINIMAL_IVORY,
        "tier": "premium",
        "motif_key": "diya_mandala",
        "deep": ("#7f1d1d", "#450a0a", "#991b1b", "#fde047", "#f59e0b", "#ffffff", "#fecaca", "#fde047", "#7f1d1d"),
        "night": ("#0f172a", "#020617", "#1e293b", "#f59e0b", "#38bdf8", "#f8fafc", "#cbd5e1", "#f59e0b", "#0f172a"),
        "light": ("#f7f3ec", "#efe6d8", "#ffffff", "#b91c1c", "#d97706", "#1c1917", "#625b53", "#b91c1c", "#ffffff"),
        "headline": "Weekend Super Saver",
        "greeting": "Three days of extra festive value on daily essentials & gift packs.",
        "offer_text": "Save Extra 25% This Weekend",
        "offer_badge": "WEEKEND DEAL",
        "cta": "Visit Store Today",
        "promo": "WEEKEND25",
    },
    {
        "slug": "offer-flat-cashback",
        "name": "Flat ₹500 Cashback",
        "subtitle": "Gallery arch showcase tailored for minimum-bill instant discounts",
        "variant": StyleVariant.MINIMAL_ARCH,
        "tier": "signature",
        "motif_key": "ganesha_lotus",
        "deep": ("#4c0519", "#1a0308", "#7f1d1d", "#fde047", "#fb7185", "#ffffff", "#fecaca", "#fde047", "#4c0519"),
        "night": ("#0f172a", "#1e1b4b", "#1e293b", "#fbbf24", "#818cf8", "#f8fafc", "#cbd5e1", "#fbbf24", "#0f172a"),
        "light": ("#f3eee5", "#efe6d8", "#ffffff", "#991b1b", "#d97706", "#1c1917", "#57534e", "#991b1b", "#ffffff"),
        "headline": "Instant Bill Cashback",
        "greeting": "Assured instant savings applied directly at checkout on festive shopping.",
        "offer_text": "Flat ₹500 Off on Bills Above ₹2,499",
        "offer_badge": "FLAT ₹500 OFF",
        "cta": "Grab Cashback",
        "promo": "SAVE500",
    },
    {
        "slug": "offer-stock-clearance",
        "name": "Grand Stock Clearance",
        "subtitle": "Deep indigo colour-field announcement for seasonal clearance drives",
        "variant": StyleVariant.MINIMAL_COLORFIELD,
        "tier": "premium",
        "motif_key": "kite_sun",
        "deep": ("#1e1b4b", "#0f172a", "#312e81", "#fde047", "#c084fc", "#f5f3ff", "#ddd6fe", "#fde047", "#1e1b4b"),
        "night": ("#090d16", "#162032", "#1e293b", "#38bdf8", "#facc15", "#ffffff", "#cbd5e1", "#facc15", "#090d16"),
        "light": ("#f8fafc", "#eef2ff", "#ffffff", "#3730a3", "#f59e0b", "#0f172a", "#475569", "#3730a3", "#ffffff"),
        "headline": "Grand Clearance Sale",
        "greeting": "Final festive markdowns while stocks last — shop early for top picks.",
        "offer_text": "Clearance Prices · Up to 70% Off",
        "offer_badge": "UP TO 70% OFF",
        "cta": "Shop Clearance",
        "promo": "CLEAR70",
    },
    {
        "slug": "offer-combo-pack",
        "name": "Family Combo Pack",
        "subtitle": "Warm editorial ivory card designed for multi-item bundle offers",
        "variant": StyleVariant.MINIMAL_IVORY,
        "tier": "premium",
        "motif_key": "gulal_splash",
        "deep": ("#7c2d12", "#431407", "#9a3412", "#fde047", "#fb923c", "#fff7ed", "#fed7aa", "#fde047", "#431407"),
        "night": ("#18181b", "#09090b", "#27272a", "#fb923c", "#facc15", "#fafafa", "#d4d4d8", "#fb923c", "#18181b"),
        "light": ("#fff7ed", "#ffedd5", "#ffffff", "#9a3412", "#d97706", "#1c1917", "#57534e", "#9a3412", "#ffffff"),
        "headline": "Festive Family Combo",
        "greeting": "Value gift hampers & curated family packs priced for extra savings.",
        "offer_text": "Combo Value Bundles · Save 35%",
        "offer_badge": "COMBO SAVER",
        "cta": "Order Combo Pack",
        "promo": "COMBO35",
    },
    {
        "slug": "offer-vip-exclusive",
        "name": "VIP Member Exclusive",
        "subtitle": "Emerald noir gold template crafted for repeat customers & loyalty offers",
        "variant": StyleVariant.MINIMAL_NOIR,
        "tier": "signature",
        "motif_key": "crescent_lantern",
        "deep": ("#022c22", "#052e16", "#064e3b", "#facc15", "#4ade80", "#f0fdf4", "#bbf7d0", "#facc15", "#022c22"),
        "night": ("#09090b", "#022c22", "#18181b", "#fbbf24", "#34d399", "#fafafa", "#d1fae5", "#fbbf24", "#09090b"),
        "light": ("#f0fdf4", "#dcfce7", "#ffffff", "#065f46", "#d97706", "#052e16", "#166534", "#065f46", "#ffffff"),
        "headline": "VIP Members Sale",
        "greeting": "Exclusive early-bird savings and priority billing for our loyal guests.",
        "offer_text": "Extra 20% Off for Store Members",
        "offer_badge": "VIP EXCLUSIVE",
        "cta": "Unlock VIP Offer",
        "promo": "VIP20",
    },
    {
        "slug": "offer-new-arrival",
        "name": "New Collection Launch",
        "subtitle": "Royal arch showcase for newly stocked merchandise and intro pricing",
        "variant": StyleVariant.MINIMAL_ARCH,
        "tier": "premium",
        "motif_key": "rakhi_silk",
        "deep": ("#1e3a8a", "#0f172a", "#1d4ed8", "#fde047", "#38bdf8", "#f8fafc", "#cbd5e1", "#fde047", "#0f172a"),
        "night": ("#0f172a", "#1e1b4b", "#1e293b", "#38bdf8", "#fbbf24", "#f8fafc", "#cbd5e1", "#38bdf8", "#0f172a"),
        "light": ("#f8fafc", "#eff6ff", "#ffffff", "#1e3a8a", "#ea580c", "#0f172a", "#475569", "#1e3a8a", "#ffffff"),
        "headline": "Fresh Stock Launch",
        "greeting": "Explore newly arrived festive collections with special launch pricing.",
        "offer_text": "Flat 15% Intro Off on New Stock",
        "offer_badge": "NEW ARRIVALS",
        "cta": "Explore New Stock",
        "promo": "NEW15",
    },
]


def universal_offer_template_specs() -> list[dict]:
    """Reusable commercial offer templates (`festival=None`) available across every campaign."""
    by_var = {s["variant"]: s for s in STYLE_DEFINITIONS}
    specs = []
    for idx, odef in enumerate(OFFER_TEMPLATE_DEFINITIONS):
        style = by_var[odef["variant"]]
        tokens = build_design_tokens(
            style,
            minimal_palette(odef["variant"], odef["deep"], odef["night"], odef["light"]),
            odef["motif_key"],
        )
        tokens["promoCode"] = odef["promo"]
        specs.append(
            {
                "slug": odef["slug"],
                "name": odef["name"],
                "subtitle": odef["subtitle"],
                "style_variant": odef["variant"],
                "tier": odef["tier"],
                "aspect_ratio": AspectRatio.SQUARE,
                "design_tokens": tokens,
                "default_headline": odef["headline"],
                "default_subheadline": odef["greeting"],
                "default_offer_text": odef["offer_text"],
                "default_offer_badge": odef["offer_badge"],
                "default_cta_text": odef["cta"],
                "sort_order": 10 + idx + 1,
            }
        )
    return specs

