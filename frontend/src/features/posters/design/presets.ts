import { ASPECT_DIMENSIONS } from "../posterLayout";
import type { AspectRatio } from "../types";
import { withTextHeight } from "./measure";
import { nextId, type Design, type EmblemLayer, type ImageLayer, type Layer, type PatternKind, type QrLayer, type ShapeLayer } from "./types";

export interface BrandKitContext {
  brandName: string;
  tagline: string;
  phone: string;
  address: string;
  website: string;
  logoUrl?: string | null;
  primaryColor: string;
  accentColor: string;
  festivalName: string;
  headline: string;
  subheadline: string;
  offerBadge: string;
  offerText: string;
  ctaText: string;
  motifKey: string;
}

export interface ColorPalettePreset {
  id: string;
  name: string;
  dark: boolean;
  bgFrom: string;
  bgTo: string;
  text: string;
  accent: string;
  secondary: string;
  muted: string;
}

export const LUXURY_PALETTES: ColorPalettePreset[] = [
  { id: "obsidian-gold", name: "Obsidian & Champagne", dark: true, bgFrom: "#0c0a09", bgTo: "#1c1917", text: "#fafaf9", accent: "#f5c451", secondary: "#fde68a", muted: "#d6d3d1" },
  { id: "royal-crimson", name: "Royal Velvet Crimson", dark: true, bgFrom: "#3f0715", bgTo: "#1a0308", text: "#fff8eb", accent: "#fbbf24", secondary: "#fb7185", muted: "#f5d0c5" },
  { id: "midnight-peacock", name: "Midnight Peacock", dark: true, bgFrom: "#042f2e", bgTo: "#0f172a", text: "#f0fdfa", accent: "#38bdf8", secondary: "#fbbf24", muted: "#cbd5e1" },
  { id: "emerald-imperial", name: "Emerald Imperial", dark: true, bgFrom: "#052e16", bgTo: "#022c22", text: "#f0fdf4", accent: "#facc15", secondary: "#4ade80", muted: "#bbf7d0" },
  { id: "ivory-editorial", name: "Ivory Editorial", dark: false, bgFrom: "#f7f3ec", bgTo: "#efe6d8", text: "#1c1917", accent: "#b91c1c", secondary: "#d97706", muted: "#57534e" },
  { id: "rose-atelier", name: "Rose Quartz Studio", dark: false, bgFrom: "#fff1f2", bgTo: "#ffe4e6", text: "#4c0519", accent: "#be123c", secondary: "#f59e0b", muted: "#881337" },
  { id: "sand-espresso", name: "Warm Sand & Espresso", dark: false, bgFrom: "#fefce8", bgTo: "#fef3c7", text: "#451a03", accent: "#b45309", secondary: "#dc2626", muted: "#78350f" },
  { id: "saffron-fest", name: "Saffron Marigold", dark: false, bgFrom: "#fff7ed", bgTo: "#ffedd5", text: "#431407", accent: "#ea580c", secondary: "#ca8a04", muted: "#9a3412" },
];

export interface TextLockupPreset {
  id: string;
  name: string;
  previewText: string;
  subLabel: string;
  build: (w: number, h: number, brand: BrandKitContext) => Layer[];
}

export const TEXT_LOCKUPS: TextLockupPreset[] = [
  {
    id: "festival-pair",
    name: "Editorial Festival Title",
    previewText: "Happy Diwali",
    subLabel: "Italic serif + bold display",
    build: (w, h, b) => {
      const boxW = Math.round(w * 0.72);
      const x = Math.round((w - boxW) / 2);
      const t1 = withTextHeight({
        id: nextId("t"), kind: "text", name: "Greeting lead", x, y: Math.round(h * 0.34), w: boxW, h: 48,
        rotation: 0, opacity: 1, text: "Wishing you a", fontFamily: "Cormorant Garamond", fontSize: 38,
        fontWeight: 500, italic: true, underline: false, uppercase: false, letterSpacing: 0.04, lineHeight: 1.15,
        align: "center", color: b.accentColor || "#f59e0b",
      });
      const t2 = withTextHeight({
        id: nextId("t"), kind: "text", name: "Festival display", x, y: Math.round(h * 0.34) + t1.h + 4, w: boxW, h: 100,
        rotation: 0, opacity: 1, text: b.headline || `Happy ${b.festivalName}`, fontFamily: "Playfair Display", fontSize: 78,
        fontWeight: 700, italic: false, underline: false, uppercase: false, letterSpacing: 0, lineHeight: 1.08,
        align: "center", color: "#ffffff", shadow: { color: "rgba(0,0,0,0.4)", blur: 10, dx: 0, dy: 4 },
      });
      return [t1, t2];
    },
  },
  {
    id: "offer-pill",
    name: "Bold Offer Pill",
    previewText: "UP TO 40% OFF",
    subLabel: "Pill badge with highlight",
    build: (w, h, b) => [
      withTextHeight({
        id: nextId("t"), kind: "text", name: "Offer badge pill",
        x: Math.round(w * 0.25), y: Math.round(h * 0.62), w: Math.round(w * 0.5), h: 52,
        rotation: 0, opacity: 1, text: b.offerBadge || "FESTIVE 30% OFF", fontFamily: "Poppins", fontSize: 28,
        fontWeight: 800, italic: false, underline: false, uppercase: true, letterSpacing: 0.1, lineHeight: 1.15,
        align: "center", color: "#ffffff", bgFill: b.primaryColor || "#b91c1c", bgOpacity: 1, bgPadding: 20, bgRadius: 40,
        shadow: { color: "rgba(0,0,0,0.28)", blur: 12, dx: 0, dy: 6 },
      }),
    ],
  },
  {
    id: "mega-burst",
    name: "Sale Starburst Seal",
    previewText: "MEGA SALE",
    subLabel: "16-point sticker + copy",
    build: (w, h, b) => {
      const size = Math.round(Math.min(w, h) * 0.24);
      const sx = Math.round(w * 0.68);
      const sy = Math.round(h * 0.16);
      const burst: ShapeLayer = {
        id: nextId("s"), kind: "shape", name: "Sale starburst", shape: "burst",
        x: sx, y: sy, w: size, h: size, rotation: -8, opacity: 1,
        fill: b.accentColor || "#f59e0b", stroke: "#ffffff", strokeWidth: 4, radius: 0, points: 16, innerRatio: 0.8,
        shadow: { color: "rgba(0,0,0,0.3)", blur: 10, dx: 0, dy: 5 },
      };
      const label = withTextHeight({
        id: nextId("t"), kind: "text", name: "Burst offer text",
        x: sx + 14, y: Math.round(sy + size * 0.34), w: size - 28, h: 64,
        rotation: -8, opacity: 1, text: b.offerBadge || "FLAT 25% OFF", fontFamily: "Bebas Neue", fontSize: Math.max(28, Math.round(size * 0.22)),
        fontWeight: 700, italic: false, underline: false, uppercase: true, letterSpacing: 0.06, lineHeight: 1.05,
        align: "center", color: "#111827",
      });
      return [burst, label];
    },
  },
  {
    id: "bogo-stamp",
    name: "BOGO 1+1 Stamp",
    previewText: "BUY 1 GET 1",
    subLabel: "Double deal rounded card",
    build: (w, h, b) => [
      withTextHeight({
        id: nextId("t"), kind: "text", name: "BOGO Stamp",
        x: Math.round(w * 0.22), y: Math.round(h * 0.52), w: Math.round(w * 0.56), h: 72,
        rotation: -3, opacity: 1, text: "BUY 1 GET 1 FREE", fontFamily: "Bebas Neue", fontSize: 58,
        fontWeight: 700, italic: false, underline: false, uppercase: true, letterSpacing: 0.08, lineHeight: 1.05,
        align: "center", color: "#ffffff", bgFill: b.primaryColor || "#059669", bgOpacity: 1, bgPadding: 18, bgRadius: 16,
        shadow: { color: "rgba(0,0,0,0.32)", blur: 14, dx: 0, dy: 6 },
      }),
    ],
  },
  {
    id: "coupon-card",
    name: "Coupon Code Ticket",
    previewText: "USE CODE: FESTIVE",
    subLabel: "Dashed border promo box",
    build: (w, h, b) => {
      const bw = Math.round(w * 0.56);
      const bh = 110;
      const bx = Math.round((w - bw) / 2);
      const by = Math.round(h * 0.65);
      const box: ShapeLayer = {
        id: nextId("s"), kind: "shape", name: "Coupon box", shape: "rect",
        x: bx, y: by, w: bw, h: bh, rotation: 0, opacity: 1,
        fill: "rgba(255,255,255,0.94)", stroke: b.primaryColor || "#b91c1c", strokeWidth: 3, strokeDash: "dashed", radius: 16,
      };
      const txt = withTextHeight({
        id: nextId("t"), kind: "text", name: "Coupon copy",
        x: bx + 20, y: by + 26, w: bw - 40, h: 60,
        rotation: 0, opacity: 1, text: `${b.offerText || "Festive Special Savings"}\nCODE: FESTIVE20`,
        fontFamily: "Poppins", fontSize: 22, fontWeight: 700, italic: false, underline: false, uppercase: false,
        letterSpacing: 0.05, lineHeight: 1.35, align: "center", color: "#1c1917",
      });
      return [box, txt];
    },
  },
  {
    id: "neon-display",
    name: "Glow Display Callout",
    previewText: "GRAND CELEBRATION",
    subLabel: "Outlined + glow shadow",
    build: (w, h, b) => [
      withTextHeight({
        id: nextId("t"), kind: "text", name: "Glow heading",
        x: Math.round(w * 0.14), y: Math.round(h * 0.44), w: Math.round(w * 0.72), h: 90,
        rotation: 0, opacity: 1, text: (b.offerBadge || b.festivalName || "CELEBRATE").toUpperCase(),
        fontFamily: "Bebas Neue", fontSize: 82, fontWeight: 700, italic: false, underline: false, uppercase: true,
        letterSpacing: 0.08, lineHeight: 1.05, align: "center", color: "#ffffff",
        stroke: b.primaryColor || "#b91c1c", strokeWidth: 5,
        shadow: { color: b.accentColor || "#f59e0b", blur: 18, dx: 0, dy: 0 },
      }),
    ],
  },
  {
    id: "shop-footer",
    name: "Store Contact Footer",
    previewText: "Patil Kirana · +91...",
    subLabel: "Shop name, phone & storefront",
    build: (w, h, b) => {
      const contact = [b.phone, b.website, b.address].filter(Boolean).join("  ·  ") || b.tagline;
      return [
        {
          id: nextId("s"), kind: "shape", name: "Footer rule", shape: "line",
          x: Math.round(w * 0.08), y: Math.round(h * 0.87), w: Math.round(w * 0.84), h: 10,
          rotation: 0, opacity: 0.4, fill: null, stroke: "#1c1917", strokeWidth: 2, radius: 0,
        },
        withTextHeight({
          id: nextId("t"), kind: "text", name: "Shop contact line",
          x: Math.round(w * 0.08), y: Math.round(h * 0.89), w: Math.round(w * 0.84), h: 52,
          rotation: 0, opacity: 1, text: `${(b.brandName || "Your Store").toUpperCase()}\n${contact}`,
          fontFamily: "Inter", fontSize: 20, fontWeight: 700, italic: false, underline: false, uppercase: false,
          letterSpacing: 0.06, lineHeight: 1.4, align: "center", color: "#1c1917",
        }),
      ];
    },
  },
];

export type LayoutCategory = "offer" | "festival";

export interface CanvaLayoutTemplate {
  id: string;
  name: string;
  tag: string;
  category: LayoutCategory;
  palette: ColorPalettePreset;
  build: (ratio: AspectRatio, brand: BrandKitContext) => Design;
}

function makeLayoutDesign(
  ratio: AspectRatio,
  palette: ColorPalettePreset,
  brand: BrandKitContext,
  opts: { frame: "arch" | "double" | "spotlight" | "qr" | "ribbon"; pattern?: PatternKind },
): Design {
  const { w, h } = ASPECT_DIMENSIONS[ratio];
  const banner = ratio === "1.91:1";
  const portrait = ratio === "9:16";
  const layers: Layer[] = [];
  const pad = banner ? 48 : portrait ? 80 : 68;
  const cx = w / 2;

  if (opts.frame === "double") {
    layers.push(
      { id: nextId("s"), kind: "shape", name: "Outer border", shape: "rect", x: 28, y: 28, w: w - 56, h: h - 56, rotation: 0, opacity: 0.35, fill: null, stroke: palette.accent, strokeWidth: 2, radius: 0 },
      { id: nextId("s"), kind: "shape", name: "Inner border", shape: "rect", x: 42, y: 42, w: w - 84, h: h - 84, rotation: 0, opacity: 0.18, fill: null, stroke: palette.text, strokeWidth: 1, radius: 0 },
    );
  } else if (opts.frame === "arch") {
    const aw = banner ? 320 : portrait ? 580 : 420;
    const ah = banner ? h - 100 : portrait ? 640 : 410;
    const ax = banner ? 64 : cx - aw / 2;
    const ay = banner ? 50 : portrait ? 160 : 88;
    layers.push(
      { id: nextId("s"), kind: "shape", name: "Echo arch", shape: "arch", x: ax - 18, y: ay - 18, w: aw + 36, h: ah + 18, rotation: 0, opacity: 0.4, fill: null, stroke: palette.accent, strokeWidth: 2, radius: 0 },
      { id: nextId("s"), kind: "shape", name: "Arch backdrop", shape: "arch", x: ax, y: ay, w: aw, h: ah, rotation: 0, opacity: 0.25, fill: palette.accent, stroke: null, strokeWidth: 0, radius: 0 },
    );
  } else if (opts.frame === "spotlight") {
    const r = banner ? 360 : portrait ? 680 : 540;
    layers.push(
      { id: nextId("s"), kind: "shape", name: "Orbit outer", shape: "ellipse", x: (banner ? w * 0.22 : cx) - r / 2, y: (banner ? h / 2 : h * 0.3) - r / 2, w: r, h: r, rotation: 0, opacity: 0.25, fill: null, stroke: palette.accent, strokeWidth: 2, strokeDash: "dashed", radius: 0 },
      { id: nextId("s"), kind: "shape", name: "Burst accent", shape: "burst", x: w - (banner ? 210 : 260), y: pad - 10, w: banner ? 140 : 185, h: banner ? 140 : 185, rotation: 10, opacity: 1, fill: palette.accent, stroke: "#ffffff", strokeWidth: 3, radius: 0, points: 16, innerRatio: 0.82, shadow: { color: "rgba(0,0,0,0.28)", blur: 14, dx: 0, dy: 6 } },
    );
  }

  if (brand.logoUrl) {
    const lh = banner ? 56 : portrait ? 84 : 68;
    const logoLayer: ImageLayer = {
      id: nextId("i"), kind: "image", name: "Logo", x: banner ? pad : Math.round(cx - lh * 1.1), y: pad + 4,
      w: Math.round(lh * 2.2), h: lh, rotation: 0, opacity: 1, src: brand.logoUrl, fit: "contain",
      radius: 10, plate: palette.dark ? "#ffffff" : null, platePad: palette.dark ? 8 : 0,
    };
    layers.push(logoLayer);
  }

  const emSize = banner ? 185 : portrait ? 280 : 195;
  const emX = banner ? Math.round(w * 0.14) : Math.round(cx - emSize / 2);
  const emY = banner ? Math.round(h / 2 - emSize / 2) : Math.round(portrait ? 210 : 110);
  const emblem: EmblemLayer = {
    id: nextId("e"), kind: "emblem", name: "Festival emblem", motifKey: brand.motifKey || "diya_mandala",
    accent: palette.accent, secondary: palette.secondary, x: emX, y: emY, w: emSize, h: emSize, rotation: 0, opacity: 1,
  };
  layers.push(emblem);

  const textX = banner ? Math.round(w * 0.36) : pad + 20;
  const textW = banner ? w - textX - pad : w - (pad + 20) * 2;
  const align = banner ? "left" : "center";
  const headY = banner ? 90 : emY + emSize + (portrait ? 54 : 30);

  const kicker = withTextHeight({
    id: nextId("t"), kind: "text", name: "Festival tag", x: textX, y: headY, w: textW, h: 28, rotation: 0, opacity: 1,
    text: (brand.festivalName || "FESTIVE SPECIAL").toUpperCase(), fontFamily: "Montserrat", fontSize: banner ? 18 : portrait ? 24 : 20,
    fontWeight: 700, italic: false, underline: false, uppercase: true, letterSpacing: 0.22, lineHeight: 1.2, align, color: palette.accent,
  });
  const headline = withTextHeight({
    id: nextId("t"), kind: "text", name: "Headline", x: textX, y: headY + kicker.h + 10, w: textW, h: 90, rotation: 0, opacity: 1,
    text: brand.headline || `Happy ${brand.festivalName}`, fontFamily: "Playfair Display", fontSize: banner ? 56 : portrait ? 86 : 68,
    fontWeight: 700, italic: false, underline: false, uppercase: false, letterSpacing: 0, lineHeight: 1.08, align, color: palette.text,
  });
  const sub = withTextHeight({
    id: nextId("t"), kind: "text", name: "Greeting", x: textX, y: headline.y + headline.h + 14, w: textW, h: 52, rotation: 0, opacity: 1,
    text: brand.subheadline || "Wishing you prosperity, joy & festive moments.", fontFamily: "Inter", fontSize: banner ? 20 : portrait ? 28 : 22,
    fontWeight: 400, italic: false, underline: false, uppercase: false, letterSpacing: 0, lineHeight: 1.45, align, color: palette.muted,
  });
  layers.push(kicker, headline, sub);

  if (brand.offerBadge || brand.offerText) {
    const pillW = Math.min(textW, banner ? 420 : 520);
    const pillX = align === "center" ? Math.round(cx - pillW / 2) : textX;
    const pillY = Math.min(h - (portrait ? 340 : 210), sub.y + sub.h + (portrait ? 48 : 28));
    layers.push(
      withTextHeight({
        id: nextId("t"), kind: "text", name: "Offer pill", x: pillX, y: pillY, w: pillW, h: 48, rotation: 0, opacity: 1,
        text: brand.offerBadge || brand.offerText, fontFamily: "Poppins", fontSize: banner ? 22 : portrait ? 30 : 25,
        fontWeight: 800, italic: false, underline: false, uppercase: true, letterSpacing: 0.1, lineHeight: 1.2,
        align: "center", color: palette.dark ? "#111827" : "#ffffff",
        bgFill: palette.accent, bgOpacity: 1, bgPadding: 14, bgRadius: 30,
      }),
    );
  }

  if (opts.frame === "qr") {
    const qrSize = banner ? 120 : portrait ? 180 : 148;
    const qrLayer: QrLayer = {
      id: nextId("q"), kind: "qr", name: "Store QR code",
      x: w - pad - qrSize, y: h - pad - qrSize - (banner ? 10 : 56), w: qrSize, h: qrSize,
      rotation: 0, opacity: 1, value: brand.website || "https://sharperp.in",
      fgColor: "#111827", bgColor: "#ffffff", radius: 14, roundedModules: true, label: "SCAN SHOP",
    };
    layers.push(qrLayer);
  }

  if (opts.frame === "ribbon") {
    layers.unshift({
      id: nextId("s"), kind: "shape", name: "Ribbon accent bar", shape: "rect",
      x: 0, y: 0, w, h: banner ? 18 : 24, rotation: 0, opacity: 1,
      fill: palette.accent, stroke: null, strokeWidth: 0, radius: 0,
    });
  }

  const contactText = [brand.brandName, brand.phone, brand.website].filter(Boolean).join("  ·  ");
  if (contactText) {
    layers.push(
      withTextHeight({
        id: nextId("t"), kind: "text", name: "Contact footer", x: pad, y: h - pad - 34, w: w - pad * 2, h: 32,
        rotation: 0, opacity: 1, text: contactText.toUpperCase(), fontFamily: "Inter", fontSize: banner ? 15 : portrait ? 20 : 17,
        fontWeight: 700, italic: false, underline: false, uppercase: true, letterSpacing: 0.08, lineHeight: 1.3,
        align: banner ? "left" : "center", color: palette.muted,
      }),
    );
  }

  return {
    version: 1,
    width: w,
    height: h,
    background: {
      type: "gradient",
      from: palette.bgFrom,
      to: palette.bgTo,
      angle: 145,
      pattern: opts.pattern && opts.pattern !== "none" ? { kind: opts.pattern, color: palette.accent, opacity: 0.09, scale: 1 } : undefined,
    },
    layers,
  };
}

interface OfferSpec {
  kicker: string;
  hero: string;
  title: string;
  sub: string;
  promo: string;
  cta: string;
  pattern?: PatternKind;
  variant: "burst" | "coupon" | "qr" | "ribbon" | "arch" | "double";
}

function makeOfferLayout(ratio: AspectRatio, palette: ColorPalettePreset, brand: BrandKitContext, spec: OfferSpec): Design {
  const { w, h } = ASPECT_DIMENSIONS[ratio];
  const banner = ratio === "1.91:1";
  const portrait = ratio === "9:16";
  const layers: Layer[] = [];
  const pad = banner ? 44 : portrait ? 82 : 68;
  const cx = w / 2;

  if (spec.variant === "double") {
    layers.push(
      { id: nextId("s"), kind: "shape", name: "Outer border", shape: "rect", x: 26, y: 26, w: w - 52, h: h - 52, rotation: 0, opacity: 0.38, fill: null, stroke: palette.accent, strokeWidth: 2, radius: 8 },
      { id: nextId("s"), kind: "shape", name: "Inner border", shape: "rect", x: 42, y: 42, w: w - 84, h: h - 84, rotation: 0, opacity: 0.2, fill: null, stroke: palette.text, strokeWidth: 1, radius: 4 },
    );
  } else if (spec.variant === "ribbon") {
    layers.push(
      { id: nextId("s"), kind: "shape", name: "Top ribbon", shape: "rect", x: 0, y: 0, w, h: banner ? 20 : 28, rotation: 0, opacity: 1, fill: palette.accent, stroke: null, strokeWidth: 0, radius: 0 },
      { id: nextId("s"), kind: "shape", name: "Bottom accent bar", shape: "rect", x: 0, y: h - (banner ? 12 : 16), w, h: banner ? 12 : 16, rotation: 0, opacity: 0.9, fill: palette.secondary, stroke: null, strokeWidth: 0, radius: 0 },
    );
  } else if (spec.variant === "arch") {
    const aw = banner ? 320 : portrait ? 680 : 540;
    const ah = banner ? h - 88 : portrait ? 780 : 560;
    layers.push({
      id: nextId("s"), kind: "shape", name: "Offer arch panel", shape: "arch",
      x: banner ? pad : cx - aw / 2, y: banner ? 44 : portrait ? 240 : 128, w: aw, h: ah,
      rotation: 0, opacity: 0.16, fill: palette.accent, stroke: palette.accent, strokeWidth: 2, radius: 0,
    });
  } else if (spec.variant === "burst") {
    const bs = banner ? 156 : portrait ? 235 : 196;
    const bx = banner ? w - bs - pad : w - bs - pad;
    const by = banner ? pad : pad + 24;
    layers.push(
      { id: nextId("s"), kind: "shape", name: "Promo starburst", shape: "burst", x: bx, y: by, w: bs, h: bs, rotation: 10, opacity: 1, fill: palette.accent, stroke: "#ffffff", strokeWidth: 4, radius: 0, points: 16, innerRatio: 0.82, shadow: { color: "rgba(0,0,0,0.3)", blur: 14, dx: 0, dy: 6 } },
      withTextHeight({
        id: nextId("t"), kind: "text", name: "Burst badge text",
        x: bx + 12, y: Math.round(by + bs * 0.32), w: bs - 24, h: 64, rotation: 10, opacity: 1,
        text: spec.kicker, fontFamily: "Bebas Neue", fontSize: banner ? 24 : portrait ? 36 : 30,
        fontWeight: 700, italic: false, underline: false, uppercase: true, letterSpacing: 0.05, lineHeight: 1.05,
        align: "center", color: palette.dark ? "#111827" : "#ffffff",
      }),
    );
  }

  // Brand logo
  if (brand.logoUrl) {
    const lh = banner ? 48 : portrait ? 74 : 58;
    layers.push({
      id: nextId("i"), kind: "image", name: "Logo",
      x: banner ? pad : Math.round(cx - lh * 1.1), y: pad, w: Math.round(lh * 2.2), h: lh,
      rotation: 0, opacity: 1, src: brand.logoUrl, fit: "contain", radius: 10,
      plate: palette.dark ? "#ffffff" : null, platePad: palette.dark ? 8 : 0,
    });
  }

  const colX = banner ? pad + (brand.logoUrl ? 128 : 0) : pad + 20;
  const colW = banner ? w - colX - (spec.variant === "qr" || spec.variant === "burst" ? 220 : pad) : w - (pad + 20) * 2;
  const align = banner ? "left" : "center";

  const topKickerY = banner ? 62 : portrait ? 240 : 148;
  const kickerPill = withTextHeight({
    id: nextId("t"), kind: "text", name: "Offer badge",
    x: align === "center" ? Math.round(cx - 210) : colX, y: topKickerY, w: banner ? 320 : 420, h: 38,
    rotation: 0, opacity: 1, text: spec.kicker, fontFamily: "Poppins", fontSize: banner ? 17 : portrait ? 24 : 20,
    fontWeight: 800, italic: false, underline: false, uppercase: true, letterSpacing: 0.14, lineHeight: 1.2,
    align: "center", color: palette.dark ? "#111827" : "#ffffff", bgFill: palette.accent, bgOpacity: 1, bgPadding: 12, bgRadius: 28,
  });

  const heroNum = withTextHeight({
    id: nextId("t"), kind: "text", name: "Discount hero",
    x: colX, y: kickerPill.y + kickerPill.h + (portrait ? 54 : 26), w: colW, h: 120,
    rotation: 0, opacity: 1, text: spec.hero, fontFamily: "Bebas Neue", fontSize: banner ? 86 : portrait ? 168 : 132,
    fontWeight: 700, italic: false, underline: false, uppercase: true, letterSpacing: 0.04, lineHeight: 0.96,
    align, color: palette.accent, shadow: { color: "rgba(0,0,0,0.32)", blur: 12, dx: 0, dy: 5 },
  });

  const titleTxt = withTextHeight({
    id: nextId("t"), kind: "text", name: "Offer title",
    x: colX, y: heroNum.y + heroNum.h + (portrait ? 26 : 14), w: colW, h: 64,
    rotation: 0, opacity: 1, text: spec.title, fontFamily: "Playfair Display", fontSize: banner ? 38 : portrait ? 62 : 48,
    fontWeight: 700, italic: false, underline: false, uppercase: false, letterSpacing: 0, lineHeight: 1.12,
    align, color: palette.text,
  });

  const subTxt = withTextHeight({
    id: nextId("t"), kind: "text", name: "Offer description",
    x: colX, y: titleTxt.y + titleTxt.h + (portrait ? 22 : 12), w: colW, h: 52,
    rotation: 0, opacity: 1, text: spec.sub, fontFamily: "Inter", fontSize: banner ? 19 : portrait ? 28 : 22,
    fontWeight: 400, italic: false, underline: false, uppercase: false, letterSpacing: 0, lineHeight: 1.4,
    align, color: palette.muted,
  });

  layers.push(kickerPill, heroNum, titleTxt, subTxt);

  // Coupon box or CTA pill
  if (spec.variant === "coupon" && !banner) {
    const cw = Math.round(w * 0.62);
    const cy = Math.min(h - (portrait ? 340 : 215), subTxt.y + subTxt.h + (portrait ? 54 : 30));
    layers.push(
      { id: nextId("s"), kind: "shape", name: "Coupon border", shape: "rect", x: cx - cw / 2, y: cy, w: cw, h: portrait ? 112 : 94, rotation: 0, opacity: 1, fill: palette.dark ? "rgba(255,255,255,0.08)" : "rgba(255,255,255,0.86)", stroke: palette.accent, strokeWidth: 3, strokeDash: "dashed", radius: 16 },
      withTextHeight({
        id: nextId("t"), kind: "text", name: "Promo code",
        x: cx - cw / 2 + 16, y: cy + (portrait ? 34 : 28), w: cw - 32, h: 42,
        rotation: 0, opacity: 1, text: `USE CODE: ${spec.promo}  ·  ${spec.cta.toUpperCase()}`,
        fontFamily: "Poppins", fontSize: portrait ? 24 : 20, fontWeight: 700, italic: false, underline: false, uppercase: true,
        letterSpacing: 0.08, lineHeight: 1.2, align: "center", color: palette.text,
      }),
    );
  } else {
    const ctaW = Math.min(colW, banner ? 320 : 440);
    const ctaX = align === "center" ? Math.round(cx - ctaW / 2) : colX;
    const ctaY = Math.min(h - (portrait ? 270 : 175), subTxt.y + subTxt.h + (portrait ? 48 : 26));
    layers.push(
      withTextHeight({
        id: nextId("t"), kind: "text", name: "Offer CTA",
        x: ctaX, y: ctaY, w: ctaW, h: 44, rotation: 0, opacity: 1,
        text: `${spec.cta.toUpperCase()} · ${spec.promo}`, fontFamily: "Poppins", fontSize: banner ? 18 : portrait ? 24 : 20,
        fontWeight: 700, italic: false, underline: false, uppercase: true, letterSpacing: 0.08, lineHeight: 1.2,
        align: "center", color: palette.text, bgFill: palette.secondary, bgOpacity: palette.dark ? 0.22 : 0.16, bgPadding: 14, bgRadius: 12,
      }),
    );
  }

  if (spec.variant === "qr") {
    const qs = banner ? 132 : portrait ? 176 : 148;
    layers.push({
      id: nextId("q"), kind: "qr", name: "Offer QR Code",
      x: w - pad - qs, y: banner ? Math.round((h - qs) / 2) : h - pad - qs - (portrait ? 60 : 46),
      w: qs, h: qs, rotation: 0, opacity: 1, value: brand.website || "https://sharperp.in",
      fgColor: "#111827", bgColor: "#ffffff", radius: 14, roundedModules: true, label: "SCAN OFFER",
    });
  }

  const footerTxt = [brand.brandName, brand.phone, brand.website].filter(Boolean).join("  ·  ");
  if (footerTxt) {
    layers.push(
      withTextHeight({
        id: nextId("t"), kind: "text", name: "Shop footer", x: pad, y: h - pad - 30, w: w - pad * 2, h: 28,
        rotation: 0, opacity: 1, text: footerTxt.toUpperCase(), fontFamily: "Inter", fontSize: banner ? 14 : portrait ? 20 : 16,
        fontWeight: 700, italic: false, underline: false, uppercase: true, letterSpacing: 0.08, lineHeight: 1.3,
        align: banner ? "left" : "center", color: palette.muted,
      }),
    );
  }

  return {
    version: 1,
    width: w,
    height: h,
    background: {
      type: "gradient",
      from: palette.bgFrom,
      to: palette.bgTo,
      angle: 140,
      pattern: spec.pattern && spec.pattern !== "none" ? { kind: spec.pattern, color: palette.accent, opacity: 0.09, scale: 1 } : undefined,
    },
    layers,
  };
}

export const CANVA_LAYOUTS: CanvaLayoutTemplate[] = [
  // 10 Multi-style Offer Templates
  {
    id: "offer-flash-50",
    name: "Flash Sale 50% OFF",
    tag: "Offer",
    category: "offer",
    palette: LUXURY_PALETTES[1]!,
    build: (r, b) => makeOfferLayout(r, LUXURY_PALETTES[1]!, b, {
      kicker: "FLASH SALE · TODAY ONLY", hero: "50% OFF", title: b.offerText || "Mega Festive Markdowns",
      sub: "Grab bestselling items before midnight while fresh stocks last.", promo: "FLASH50", cta: "Shop Now",
      variant: "burst", pattern: "confetti",
    }),
  },
  {
    id: "offer-bogo",
    name: "Buy 1 Get 1 Free",
    tag: "BOGO",
    category: "offer",
    palette: LUXURY_PALETTES[3]!,
    build: (r, b) => makeOfferLayout(r, LUXURY_PALETTES[3]!, b, {
      kicker: "DOUBLE DELIGHT DEAL", hero: "BUY 1 GET 1", title: "Free On Every Pair",
      sub: "Mix & match across featured shelves — lowest price item is free.", promo: "BOGO11", cta: "Claim Deal",
      variant: "double", pattern: "dots",
    }),
  },
  {
    id: "offer-cashback-500",
    name: "Flat ₹500 Cashback",
    tag: "Cashback",
    category: "offer",
    palette: LUXURY_PALETTES[0]!,
    build: (r, b) => makeOfferLayout(r, LUXURY_PALETTES[0]!, b, {
      kicker: "INSTANT BILL SAVING", hero: "FLAT ₹500 OFF", title: "Orders Above ₹2,499",
      sub: "Instant discount at counter billing plus complimentary gift wrap.", promo: "SAVE500", cta: "Redeem Now",
      variant: "coupon", pattern: "grid",
    }),
  },
  {
    id: "offer-weekend-saver",
    name: "Weekend Super Saver",
    tag: "Weekend",
    category: "offer",
    palette: LUXURY_PALETTES[2]!,
    build: (r, b) => makeOfferLayout(r, LUXURY_PALETTES[2]!, b, {
      kicker: "FRI · SAT · SUN SPECIAL", hero: "EXTRA 25% OFF", title: "Weekend Super Saver",
      sub: "Fresh groceries, festive sweets & gifting bundles at special prices.", promo: "WEEKEND25", cta: "Visit Us",
      variant: "ribbon", pattern: "diagonal",
    }),
  },
  {
    id: "offer-clearance-70",
    name: "Grand Clearance 70%",
    tag: "Clearance",
    category: "offer",
    palette: LUXURY_PALETTES[1]!,
    build: (r, b) => makeOfferLayout(r, LUXURY_PALETTES[1]!, b, {
      kicker: "FINAL SEASON CLEARANCE", hero: "UP TO 70% OFF", title: "Everything Must Move",
      sub: "Limited pieces remaining — first come, best selection in store.", promo: "CLEAR70", cta: "Rush Today",
      variant: "coupon", pattern: "diagonal",
    }),
  },
  {
    id: "offer-combo-pack",
    name: "Family Combo Value",
    tag: "Combo",
    category: "offer",
    palette: LUXURY_PALETTES[6]!,
    build: (r, b) => makeOfferLayout(r, LUXURY_PALETTES[6]!, b, {
      kicker: "VALUE BUNDLE PACK", hero: "SAVE 35%", title: "Festive Family Combo",
      sub: "Pre-packed celebration essentials curated for maximum household savings.", promo: "COMBO35", cta: "Order Pack",
      variant: "double", pattern: "dots",
    }),
  },
  {
    id: "offer-vip-qr",
    name: "VIP Scan & Save QR",
    tag: "VIP QR",
    category: "offer",
    palette: LUXURY_PALETTES[2]!,
    build: (r, b) => makeOfferLayout(r, LUXURY_PALETTES[2]!, b, {
      kicker: "VIP MEMBER EXCLUSIVE", hero: "FLAT 20% OFF", title: "Scan To Unlock Offer",
      sub: "Show QR at checkout or browse our digital catalogue on WhatsApp.", promo: "VIP20", cta: "Scan Code",
      variant: "qr", pattern: "dots",
    }),
  },
  {
    id: "offer-48hr-drop",
    name: "48-Hr Lightning Drop",
    tag: "Urgent",
    category: "offer",
    palette: LUXURY_PALETTES[7]!,
    build: (r, b) => makeOfferLayout(r, LUXURY_PALETTES[7]!, b, {
      kicker: "48 HOURS ONLY", hero: "MEGA DEALS", title: "Festival Kickoff Drop",
      sub: "Hourly doorbuster offers across electronics, fashion & kirana staples.", promo: "DROP48", cta: "Shop Fast",
      variant: "burst", pattern: "confetti",
    }),
  },
  {
    id: "offer-exchange-mela",
    name: "Exchange & Upgrade Mela",
    tag: "Exchange",
    category: "offer",
    palette: LUXURY_PALETTES[4]!,
    build: (r, b) => makeOfferLayout(r, LUXURY_PALETTES[4]!, b, {
      kicker: "OLD FOR NEW BONUS", hero: "₹2,000 BONUS", title: "Festive Exchange Mela",
      sub: "Bring older items and unlock guaranteed upgrade credit on new models.", promo: "SWAP2K", cta: "Bring & Swap",
      variant: "coupon",
    }),
  },
  {
    id: "offer-new-arrival",
    name: "New Arrival Launch",
    tag: "Launch",
    category: "offer",
    palette: LUXURY_PALETTES[5]!,
    build: (r, b) => makeOfferLayout(r, LUXURY_PALETTES[5]!, b, {
      kicker: "NEW SEASON COLLECTION", hero: "15% INTRO OFF", title: "Just Landed In Store",
      sub: "Be first to pick fresh festive arrivals with introductory savings.", promo: "NEW15", cta: "Explore New",
      variant: "arch",
    }),
  },

  // 6 Festival Editorial Starter Templates
  {
    id: "royal-sale-burst",
    name: "Royal Sale Starburst",
    tag: "Promo",
    category: "festival",
    palette: LUXURY_PALETTES[1]!,
    build: (r, b) => makeLayoutDesign(r, LUXURY_PALETTES[1]!, b, { frame: "spotlight", pattern: "confetti" }),
  },
  {
    id: "obsidian-luxe",
    name: "Obsidian Gold Studio",
    tag: "Luxury",
    category: "festival",
    palette: LUXURY_PALETTES[0]!,
    build: (r, b) => makeLayoutDesign(r, LUXURY_PALETTES[0]!, b, { frame: "double", pattern: "dots" }),
  },
  {
    id: "gallery-arch",
    name: "Ivory Arch Gallery",
    tag: "Minimal",
    category: "festival",
    palette: LUXURY_PALETTES[4]!,
    build: (r, b) => makeLayoutDesign(r, LUXURY_PALETTES[4]!, b, { frame: "arch" }),
  },
  {
    id: "smart-qr-poster",
    name: "Smart Shop QR Flyer",
    tag: "QR Shop",
    category: "festival",
    palette: LUXURY_PALETTES[2]!,
    build: (r, b) => makeLayoutDesign(r, LUXURY_PALETTES[2]!, b, { frame: "qr", pattern: "dots" }),
  },
  {
    id: "emerald-ribbon",
    name: "Emerald Festive Ribbon",
    tag: "Festive",
    category: "festival",
    palette: LUXURY_PALETTES[3]!,
    build: (r, b) => makeLayoutDesign(r, LUXURY_PALETTES[3]!, b, { frame: "ribbon", pattern: "confetti" }),
  },
  {
    id: "saffron-edition",
    name: "Saffron Grand Edition",
    tag: "Bright",
    category: "festival",
    palette: LUXURY_PALETTES[7]!,
    build: (r, b) => makeLayoutDesign(r, LUXURY_PALETTES[7]!, b, { frame: "double" }),
  },
];

/** Build a custom palette matching the active organization's brand colors. */
export function brandPaletteFromContext(b: BrandKitContext): ColorPalettePreset {
  return {
    id: "brand-kit",
    name: b.brandName || "Your Brand Theme",
    dark: true,
    bgFrom: b.primaryColor || "#b0161d",
    bgTo: "#18181b",
    text: "#ffffff",
    accent: b.accentColor || "#f59e0b",
    secondary: "#fde68a",
    muted: "#f4f4f5",
  };
}
