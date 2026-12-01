export type PosterScope = "platform" | "organization";
export type AspectRatio = "1:1" | "9:16" | "1.91:1";

export type StyleVariant = "minimal_ivory" | "minimal_noir" | "minimal_arch" | "minimal_colorfield";

export interface DesignTokens {
  bgStart: string;
  bgEnd: string;
  surface: string;
  accent: string;
  secondary: string;
  text: string;
  muted: string;
  badgeBg: string;
  badgeText: string;
  fontPair?: string;
  borderStyle?: string;
  layoutAlign?: string;
  pattern?: string;
  motifKey?: string;
  styleVariant?: StyleVariant;
  dark?: boolean;
  showMandala?: boolean;
  showSparkles?: boolean;
  showOfferBadge?: boolean;
  showContactBar?: boolean;
  showDealCard?: boolean;
  showCtaButton?: boolean;
  headlineScale?: number;
  motifScale?: number;
  promoCode?: string;
  highlights?: string;
  logoPosition?: "header" | "corner";
}

export interface Festival {
  id: string;
  slug: string;
  name: string;
  name_hi: string;
  name_mr: string;
  category: "cultural" | "national" | "seasonal" | "retail" | "custom";
  festival_date: string;
  lead_days: number;
  days_until: number;
  motif_key: string;
  default_greeting: string;
  default_greeting_hi: string;
  default_greeting_mr: string;
  default_offer_headline: string;
  default_offer_badge: string;
  accent_colors: string[];
  is_system: boolean;
  is_active: boolean;
  is_custom: boolean;
  template_count: number;
}

export interface PosterTemplate {
  id: string;
  festival: string | null;
  festival_name: string;
  festival_slug: string;
  slug: string;
  name: string;
  subtitle: string;
  style_variant: StyleVariant;
  tier: "premium" | "signature" | "custom";
  aspect_ratio: AspectRatio;
  design_tokens: DesignTokens;
  default_headline: string;
  default_subheadline: string;
  default_offer_text: string;
  default_offer_badge: string;
  default_cta_text: string;
  is_system: boolean;
  is_published: boolean;
  is_custom: boolean;
  sort_order: number;
}

export interface PosterBrandSettings {
  id: string;
  scope: PosterScope;
  organization: string | null;
  brand_name: string;
  tagline: string;
  phone: string;
  email: string;
  address: string;
  website: string;
  primary_color: string;
  accent_color: string;
  has_logo: boolean;
  auto_create_enabled: boolean;
  auto_days_before: number;
  default_aspect_ratio: AspectRatio;
  updated_at: string;
}

export interface FestivalPoster {
  id: string;
  scope: PosterScope;
  organization: string | null;
  festival: string;
  festival_name: string;
  festival_name_hi: string;
  festival_name_mr: string;
  festival_slug: string;
  festival_date: string;
  festival_motif: string;
  days_until: number;
  template: string;
  template_name: string;
  style_variant: StyleVariant;
  design_tokens: DesignTokens;
  title: string;
  brand_name: string;
  tagline: string;
  headline: string;
  subheadline: string;
  offer_badge: string;
  offer_text: string;
  cta_text: string;
  phone: string;
  address: string;
  website: string;
  aspect_ratio: AspectRatio;
  custom_tokens: Partial<DesignTokens>;
  /** Free design from the editor (see design/types.ts); {} when the poster uses its template. */
  design?: unknown;
  has_logo: boolean;
  has_rendered_image: boolean;
  is_auto_created: boolean;
  is_customized: boolean;
  status: "ready" | "customized" | "published";
  last_whatsapp_template: string | null;
  created_at: string;
  updated_at: string;
}
