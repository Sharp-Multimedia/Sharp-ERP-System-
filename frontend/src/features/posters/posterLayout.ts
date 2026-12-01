import { isDesign, type Design } from "./design/types";
import type { AspectRatio, DesignTokens, FestivalPoster, PosterTemplate, StyleVariant } from "./types";

const STYLES: StyleVariant[] = ["minimal_ivory", "minimal_noir", "minimal_arch", "minimal_colorfield"];
/** A style the app still has; anything else (a retired style in old saved data) becomes Ivory Editorial. */
export const knownStyle = (v: string | undefined | null): StyleVariant => (STYLES.includes(v as StyleVariant) ? (v as StyleVariant) : "minimal_ivory");

export const ASPECT_DIMENSIONS: Record<AspectRatio, { w: number; h: number; label: string }> = {
  "1:1": { w: 1080, h: 1080, label: "1:1 Square" },
  "9:16": { w: 1080, h: 1920, label: "9:16 Status" },
  "1.91:1": { w: 1200, h: 628, label: "1.91:1 WhatsApp Banner" },
};

export interface PosterRenderSpec {
  styleVariant: StyleVariant;
  motifKey: string;
  aspectRatio: AspectRatio;
  tokens: DesignTokens;
  brandName: string;
  tagline: string;
  festivalName: string;
  festivalDate: string;
  headline: string;
  subheadline: string;
  offerBadge: string;
  offerText: string;
  ctaText: string;
  phone: string;
  address: string;
  website: string;
  logoUrl?: string | null;
  /** A free design made in the editor; when set it is drawn instead of the template. */
  design?: Design | null;
}

export function resolvePosterTokens(
  templateTokens?: Partial<DesignTokens> | null,
  customTokens?: Partial<DesignTokens> | null,
): DesignTokens {
  return {
    bgStart: "#3f0715",
    bgEnd: "#140207",
    surface: "#531020",
    accent: "#f6c453",
    secondary: "#fb7185",
    text: "#fff8eb",
    muted: "#f7d9b4",
    badgeBg: "#f6c453",
    badgeText: "#2b050f",
    fontPair: "heritage",
    borderStyle: "royal_arch",
    layoutAlign: "center",
    pattern: "damask",
    motifKey: "diya_mandala",
    dark: true,
    showMandala: true,
    showSparkles: true,
    showOfferBadge: true,
    showContactBar: true,
    showDealCard: true,
    showCtaButton: true,
    headlineScale: 1,
    motifScale: 1,
    promoCode: "",
    highlights: "",
    logoPosition: "header",
    ...(templateTokens ?? {}),
    ...(customTokens ?? {}),
  };
}

export function posterToRenderSpec(
  poster: FestivalPoster,
  opts?: {
    templateOverride?: PosterTemplate | null;
    aspectOverride?: AspectRatio;
    logoUrl?: string | null;
  },
): PosterRenderSpec {
  const tpl = opts?.templateOverride;
  const tokens = resolvePosterTokens(tpl ? tpl.design_tokens : poster.design_tokens, poster.custom_tokens);
  return {
    styleVariant: knownStyle(tokens.styleVariant || (tpl ? tpl.style_variant : poster.style_variant)),
    motifKey: tokens.motifKey || poster.festival_motif || "diya_mandala",
    aspectRatio: opts?.aspectOverride || poster.aspect_ratio || "1:1",
    tokens,
    brandName: poster.brand_name || "Sharp ERP",
    tagline: poster.tagline || "",
    festivalName: poster.festival_name || "",
    festivalDate: poster.festival_date || "",
    headline: poster.headline || `Happy ${poster.festival_name}`,
    subheadline: poster.subheadline || "",
    offerBadge: poster.offer_badge || "",
    offerText: poster.offer_text || "",
    ctaText: poster.cta_text || "",
    phone: poster.phone || "",
    address: poster.address || "",
    website: poster.website || "",
    logoUrl: opts?.logoUrl,
    // Template previews (templateOverride) always show the template, never the free design.
    design: !tpl && isDesign(poster.design) ? poster.design : null,
  };
}


export function formatShortDate(iso: string): string {
  if (!iso) return "";
  try {
    const dt = new Date(`${iso}T00:00:00`);
    return dt.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
  } catch {
    return iso;
  }
}
