import type { ReactNode, Ref } from "react";

import { motifInnerMarkup } from "./motifs";
import { ASPECT_DIMENSIONS, formatShortDate, type PosterRenderSpec } from "./posterLayout";
import type { StyleVariant } from "./types";

/**
 * The four designer poster styles. Flat colour, one emblem, a fine serif headline, hairlines and generous space, each with
 * a few signature details a designer would add:
 *  - Ivory Editorial: double hairline frame, magazine masthead, the emblem in a fine seal ring.
 *  - Noir Gold: gold orbit lines around the emblem (one runs off the page) and a vertical side label.
 *  - Gallery Arch: an echo outline around the arch, a ground line with a centre diamond, three small stars.
 *  - Colour Field: the festival name set huge, tone-on-tone, behind everything; the offer in a notched coupon outline.
 * Greetings such as "Happy Diwali" are set as a small italic "Happy" over a large "Diwali".
 *
 * Layout is measured before anything is drawn: the copy is centred in the free space when it is short, and when it is
 * long it shrinks step by step, then drops the least important lines, so text never overlaps or leaves the canvas.
 *
 * Exports rasterise the SVG as an image, which cannot load web fonts, so only fonts that phones and PCs already have are used.
 */

export const MINIMAL_STYLE_VARIANTS = new Set<StyleVariant>(["minimal_ivory", "minimal_noir", "minimal_arch", "minimal_colorfield"]);

const SERIF = `Georgia, "Iowan Old Style", "Palatino Linotype", "Book Antiqua", "Noto Serif", "Noto Serif Devanagari", "Noto Sans Devanagari", serif`;
const SANS = `"Inter Variable", "Segoe UI", Roboto, "Helvetica Neue", Arial, "Noto Sans Devanagari", sans-serif`;

// Average glyph width as a share of the font size. Deliberately generous so estimates err on the side of fitting.
const DEVANAGARI = /[ऀ-ॿ]/;
type Kind = "serif" | "sans" | "caps";
const widthFactor = (text: string, kind: Kind) => (kind === "caps" ? 0.7 : kind === "serif" ? 0.53 : 0.52) * (DEVANAGARI.test(text) ? 1.18 : 1);

/** Greedy word wrap; null when it needs more than `maxLines`. A single over-long word is cut. */
function wrap(text: string, maxChars: number, maxLines: number): string[] | null {
  const lines: string[] = [];
  let cur = "";
  for (const raw of text.trim().split(/\s+/).filter(Boolean)) {
    const word = raw.length > maxChars ? `${raw.slice(0, Math.max(1, maxChars - 1))}…` : raw;
    if (!cur) cur = word;
    else if (cur.length + 1 + word.length <= maxChars) cur = `${cur} ${word}`;
    else {
      lines.push(cur);
      cur = word;
    }
  }
  if (cur) lines.push(cur);
  return lines.length <= maxLines ? lines : null;
}

/** Largest size from `max` down to `min` at which `text` fits `width` in `maxLines`; at `min` it is cut with "…". */
function fit(text: string, width: number, max: number, min: number, maxLines: number, kind: "serif" | "sans") {
  const clean = (text || "").trim();
  if (!clean || maxLines < 1) return { lines: [] as string[], size: max };
  for (let size = Math.round(max); size >= min; size -= 2) {
    const lines = wrap(clean, Math.floor(width / (size * widthFactor(clean, kind))), maxLines);
    if (lines) return { lines, size };
  }
  const maxChars = Math.floor(width / (min * widthFactor(clean, kind)));
  const all = wrap(clean, maxChars, 999) ?? [clean];
  const lines = all.slice(0, maxLines);
  if (all.length > maxLines) lines[maxLines - 1] = `${lines[maxLines - 1]!.slice(0, Math.max(1, maxChars - 1)).trimEnd()}…`;
  return { lines, size: Math.round(min) };
}

/** Text cut to fit `width` on one line (letter-spaced capitals when `upper`). */
function oneLine(text: string, width: number, size: number, spacing: number, upper: boolean) {
  const clean = upper ? (text || "").trim().toUpperCase() : (text || "").trim();
  const per = size * widthFactor(clean, upper ? "caps" : "sans") + spacing;
  const max = Math.max(1, Math.floor(width / per));
  return clean.length > max ? `${clean.slice(0, max - 1).trimEnd()}…` : clean;
}
const capsWidth = (text: string, size: number, spacing: number) => text.length * (size * widthFactor(text, "caps") + spacing);

const GREETING_LEADS = new Set(["happy", "merry", "shubh", "subh", "joyous", "blessed", "warm", "seasons", "season's", "joyful"]);
/** "Happy Diwali" -> lead "Happy" + main "Diwali", so the greeting word can be set small and italic. */
function splitGreeting(headline: string): { lead: string; main: string } {
  const words = (headline || "").trim().split(/\s+/);
  if (words.length >= 2 && GREETING_LEADS.has(words[0]!.toLowerCase())) return { lead: words[0]!, main: words.slice(1).join(" ") };
  return { lead: "", main: (headline || "").trim() };
}

/** Four-pointed star centred on (cx, cy). */
const star = (cx: number, cy: number, r: number) =>
  `M${cx} ${cy - r} Q${cx + r * 0.18} ${cy - r * 0.18} ${cx + r} ${cy} Q${cx + r * 0.18} ${cy + r * 0.18} ${cx} ${cy + r} Q${cx - r * 0.18} ${cy + r * 0.18} ${cx - r} ${cy} Q${cx - r * 0.18} ${cy - r * 0.18} ${cx} ${cy - r} Z`;
const diamond = (cx: number, cy: number, r: number) => `M${cx} ${cy - r} L${cx + r} ${cy} L${cx} ${cy + r} L${cx - r} ${cy} Z`;

/** A measured piece of the layout: its height, and how to draw it with its top at `y`. */
interface Item {
  h: number;
  draw: (y: number) => ReactNode;
}

/** Measured once the logo image loads: its shape, and whether its corners are solid (a white or coloured background). */
export interface LogoInfo {
  aspect: number;
  opaque: boolean;
}

/** A piece of text the template would draw, handed to a collector instead ("Design freely" turns these into layers). */
export interface CollectedText {
  name: string;
  lines: string[];
  /** Anchor point and box width, as the template laid them out. */
  x: number;
  width: number;
  anchor: "start" | "middle" | "end";
  firstBaseline: number;
  step: number;
  size: number;
  family: "serif" | "sans";
  weight: number;
  italic: boolean;
  fill: string;
  letterSpacing: number;
  uppercase: boolean;
  underline: boolean;
  opacity?: number;
  rotation?: number;
}
export interface CollectedImage {
  name: string;
  src: string;
  x: number;
  y: number;
  w: number;
  h: number;
  plate: string | null;
  platePad: number;
}
export interface CollectedShape {
  name: string;
  shape: "rect" | "ellipse" | "line" | "arch" | "star" | "diamond";
  x: number;
  y: number;
  w: number;
  h: number;
  fill: string | null;
  stroke: string | null;
  strokeWidth: number;
  strokeDash?: "solid" | "dashed" | "dotted";
  opacity?: number;
  points?: number;
  innerRatio?: number;
}
export interface CollectedEmblem {
  name: string;
  motifKey: string;
  accent: string;
  secondary: string;
  x: number;
  y: number;
  size: number;
}
export interface Collector {
  text: (t: CollectedText) => void;
  image: (i: CollectedImage) => void;
  shape?: (s: CollectedShape) => void;
  emblem?: (e: CollectedEmblem) => void;
}

interface Props {
  spec: PosterRenderSpec;
  uid: string;
  className?: string;
  svgRef?: Ref<SVGSVGElement>;
  logo?: LogoInfo | null;
  /** When set, text and the logo are handed to the collector and only the artwork is drawn. */
  collect?: Collector;
}

function luminance(hex: string) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return 1;
  const ch = (i: number) => {
    const c = parseInt(m[1]!.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * ch(0) + 0.7152 * ch(2) + 0.0722 * ch(4);
}

export function MinimalPoster({ spec, uid, className, svgRef, logo, collect }: Props) {
  const { w, h } = ASPECT_DIMENSIONS[spec.aspectRatio] ?? ASPECT_DIMENSIONS["1:1"];
  const t = spec.tokens;
  const variant = spec.styleVariant;
  const banner = spec.aspectRatio === "1.91:1";
  const portrait = spec.aspectRatio === "9:16";
  const headScale = Math.max(0.75, Math.min(1.3, Number(t.headlineScale ?? 1)));
  const artScale = Math.max(0.75, Math.min(1.3, Number(t.motifScale ?? 1)));
  const s = banner ? 0.8 : portrait ? 1.3 : 1;

  const promo = (t.promoCode ?? "").trim();
  const showBadge = t.showOfferBadge !== false && !!spec.offerBadge.trim();
  const showOfferText = t.showDealCard !== false && !!spec.offerText.trim();
  const showPromo = t.showDealCard !== false && !!promo;
  const showCta = t.showCtaButton !== false && !!spec.ctaText.trim();
  const contact = t.showContactBar === false ? "" : [spec.phone, spec.website].filter(Boolean).join("   ·   ") || spec.address || spec.tagline;
  const date = spec.festivalDate ? formatShortDate(spec.festivalDate) : "";
  const kicker = [spec.festivalName, date].filter(Boolean).join("  ·  ");

  let n = 0;
  const key = () => `m${n++}`;

  /** Draws text, or hands it to the collector. */
  const textOut = (o: Omit<CollectedText, "italic" | "letterSpacing" | "uppercase" | "underline"> & Partial<CollectedText>): ReactNode => {
    const full: CollectedText = { italic: false, letterSpacing: 0, uppercase: false, underline: false, ...o };
    if (collect) {
      collect.text(full);
      return null;
    }
    return (
      <g key={key()}>
        {full.lines.map((line, i) => (
          <text key={i} x={full.x} y={full.firstBaseline + i * full.step} textAnchor={full.anchor} fill={full.fill} fontFamily={full.family === "serif" ? SERIF : SANS}
            fontSize={full.size} fontWeight={full.weight} fontStyle={full.italic ? "italic" : undefined} letterSpacing={full.letterSpacing || undefined}>
            {line}
          </text>
        ))}
      </g>
    );
  };

  // ---------------------------------------------------------------- store logo
  // "header" (default): large, at the top of the poster. "corner": small, in the footer next to the shop name.
  const hasLogo = !!spec.logoUrl;
  const logoOnTop = hasLogo && t.logoPosition !== "corner";
  const darkBg = luminance(t.bgStart) < 0.35;
  // A white tile behind the logo on dark posters, and when the logo has its own solid background, so it looks placed.
  const logoTile = darkBg || !!logo?.opaque;
  /** The logo at its real shape (never cropped), fitted inside maxH x maxW, vertically centred on `cy`. */
  const logoMark = (x: number, cy: number, maxH: number, maxW: number, align: "start" | "middle" | "end") => {
    const aspect = Math.max(0.25, Math.min(6, logo?.aspect || 1));
    let lw = maxH * aspect;
    let lh = maxH;
    if (lw > maxW) {
      lw = maxW;
      lh = lw / aspect;
    }
    const padPx = logoTile ? Math.max(6, lh * 0.2) : 0;
    const tw = lw + padPx * 2;
    const th = lh + padPx * 2;
    const left = align === "start" ? x : align === "middle" ? x - tw / 2 : x - tw;
    if (collect) {
      collect.image({ name: "Logo", src: spec.logoUrl ?? "", x: left, y: cy - th / 2, w: tw, h: th, plate: logoTile ? "#ffffff" : null, platePad: padPx });
      return { node: null, width: tw, height: th };
    }
    const node = (
      <g key={key()}>
        {logoTile && (
          <rect x={left} y={cy - th / 2} width={tw} height={th} rx={Math.min(th * 0.2, 14)} fill="#ffffff"
            stroke={darkBg ? "none" : t.text} strokeOpacity={0.12} strokeWidth={1} />
        )}
        <image href={spec.logoUrl ?? undefined} x={left + padPx} y={cy - lh / 2} width={lw} height={lh} preserveAspectRatio="xMidYMid meet" />
      </g>
    );
    return { node, width: tw, height: th };
  };

  const emblem = (cx: number, cy: number, size: number, accent = t.accent, secondary = t.secondary, id = "e") => {
    if (collect?.emblem) {
      collect.emblem({
        name: "Festival emblem",
        motifKey: spec.motifKey,
        accent,
        secondary,
        x: cx - size / 2,
        y: cy - size / 2,
        size,
      });
      return null;
    }
    return (
      <svg key={key()} x={cx - size / 2} y={cy - size / 2} width={size} height={size} viewBox="0 0 240 240" aria-hidden>
        <g dangerouslySetInnerHTML={{ __html: motifInnerMarkup(spec.motifKey, accent, secondary, `${uid}-${id}`, { halo: false }) }} />
      </svg>
    );
  };
  const hairline = (x1: number, x2: number, y: number, stroke = t.text, opacity = 0.22, width = 1.5) => {
    if (collect?.shape) {
      const hBox = Math.max(12, width * 2);
      collect.shape({
        name: "Divider line",
        shape: "line",
        x: Math.min(x1, x2),
        y: y - hBox / 2,
        w: Math.max(8, Math.abs(x2 - x1)),
        h: hBox,
        fill: null,
        stroke,
        strokeWidth: width,
        opacity,
      });
      return null;
    }
    return <line key={key()} x1={x1} x2={x2} y1={y} y2={y} stroke={stroke} strokeOpacity={opacity} strokeWidth={width} />;
  };

  // ---------------------------------------------------------------- measured items
  const textItem = (o: { text: string; x: number; width: number; max: number; min: number; lines: number; kind: "serif" | "sans"; fill: string; anchor: "start" | "middle"; italic?: boolean; weight?: number; lh?: number; name?: string }): Item | null => {
    const f = fit(o.text, o.width, o.max, o.min, o.lines, o.kind);
    if (!f.lines.length) return null;
    const lh = f.size * (o.lh ?? (o.kind === "serif" ? 1.1 : 1.45));
    return {
      h: f.size * 0.92 + (f.lines.length - 1) * lh + f.size * 0.25,
      draw: (y) =>
        textOut({
          name: o.name ?? "Text", lines: f.lines, x: o.x, width: o.width, anchor: o.anchor, firstBaseline: y + f.size * 0.92, step: lh,
          size: f.size, family: o.kind, weight: o.weight ?? 400, italic: !!o.italic, fill: o.fill,
        }),
    };
  };
  const capsItem = (text: string, x: number, width: number, size: number, fill: string, anchor: "start" | "middle", weight = 600, spacing = size * 0.3, name = "Label"): Item | null => {
    if (!text.trim()) return null;
    return {
      h: size * 1.2,
      draw: (y) =>
        textOut({
          name, lines: [oneLine(text, width, size, spacing, true)], x, width, anchor, firstBaseline: y + size, step: size * 1.2, size,
          family: "sans", weight, fill, letterSpacing: spacing, uppercase: true,
        }),
    };
  };
  const gap = (size: number): Item => ({ h: size, draw: () => null });
  const ruleItem = (x: number, anchor: "start" | "middle", len: number, pad: number): Item => ({
    h: pad * 2,
    draw: (y) => hairline(anchor === "middle" ? x - len / 2 : x, anchor === "middle" ? x + len / 2 : x + len, y + pad, t.accent, 1, 2),
  });
  const ctaItem = (x: number, width: number, size: number, anchor: "start" | "middle"): Item => {
    const spacing = size * 0.28;
    const label = `${oneLine(spec.ctaText, width - size * 2, size, spacing, true)} →`;
    const len = capsWidth(label, size, spacing);
    const x1 = anchor === "middle" ? x - len / 2 : x;
    return {
      h: size * 1.75,
      draw: (y) =>
        collect ? (
          textOut({
            name: "Call to action", lines: [label], x, width, anchor, firstBaseline: y + size, step: size * 1.2, size, family: "sans",
            weight: 600, fill: t.text, letterSpacing: spacing, uppercase: true, underline: true,
          })
        ) : (
        <g key={key()}>
          <text x={x} y={y + size} textAnchor={anchor} fill={t.text} fontFamily={SANS} fontSize={size} fontWeight={600} letterSpacing={spacing}>{label}</text>
          <line x1={x1} x2={x1 + len} y1={y + size * 1.6} y2={y + size * 1.6} stroke={t.text} strokeOpacity={0.5} strokeWidth={1.4} />
        </g>
        ),
    };
  };
  const height = (items: (Item | null)[]) => items.reduce((a, i) => a + (i?.h ?? 0), 0);
  const drawStack = (items: (Item | null)[], top: number) => {
    let y = top;
    const out: ReactNode[] = [];
    for (const i of items) {
      if (!i) continue;
      out.push(i.draw(y));
      y += i.h;
    }
    return out;
  };

  /** Headline, greeting and offer for a text column. Tries each level until the copy fits `room`. */
  const compose = (x: number, width: number, anchor: "start" | "middle", room: number, withKicker: string, outlined: boolean) => {
    const levels = [
      { head: 1, sub: portrait ? 3 : 2, offer: 2, cta: true },
      { head: 0.86, sub: 2, offer: 2, cta: true },
      { head: 0.74, sub: 1, offer: 1, cta: true },
      { head: 0.66, sub: 1, offer: 1, cta: false },
      { head: 0.6, sub: 0, offer: 1, cta: false },
    ];
    const headMax = (banner ? 64 : 96) * s * headScale * (variant === "minimal_colorfield" ? 1.1 : 1);
    for (const [i, L] of levels.entries()) {
      const last = i === levels.length - 1;
      const { lead, main } = splitGreeting(spec.headline);
      const head = textItem({ text: main, x, width, max: headMax * L.head, min: Math.min(headMax * L.head, (banner ? 34 : 46) * s), lines: portrait ? 3 : 2, kind: "serif", fill: t.text, anchor, name: "Headline" });
      const leadSize = Math.max(22 * s, headMax * L.head * 0.42);
      const mid = [
        capsItem(withKicker, x, width, Math.round(19 * s), t.accent, anchor, 600, Math.round(19 * s) * 0.3, "Festival & date"),
        withKicker ? gap(18 * s) : null,
        lead ? textItem({ text: lead, x, width, max: leadSize, min: leadSize, lines: 1, kind: "serif", fill: variant === "minimal_noir" ? t.accent : t.muted, anchor, italic: true, name: "Greeting word" }) : null,
        lead ? gap(-leadSize * 0.12) : null,
        head,
        ruleItem(x, anchor, 60 * s, 22 * s),
        L.sub ? textItem({ text: spec.subheadline, x, width: width * (anchor === "middle" ? 0.9 : 0.94), max: 26 * s, min: 20 * s, lines: L.sub, kind: "sans", fill: t.muted, anchor, name: "Message" }) : null,
      ];
      const offer = [
        showBadge ? capsItem(spec.offerBadge, x, width, Math.round(28 * s), t.accent, anchor, 600, 28 * s * 0.18, "Offer badge") : null,
        showBadge && (showOfferText || showPromo) ? gap(8 * s) : null,
        showOfferText ? textItem({ text: spec.offerText, x, width: width * 0.92, max: 30 * s, min: 22 * s, lines: L.offer, kind: "serif", fill: t.text, anchor, italic: true, lh: 1.25, name: "Offer" }) : null,
        showPromo ? capsItem(`Code ${promo}`, x, width, Math.round(17 * s), t.muted, anchor, 500, 17 * s * 0.14, "Promo code") : null,
        showCta && L.cta ? gap(22 * s) : null,
        showCta && L.cta ? ctaItem(x, width, Math.round(17 * s), anchor) : null,
      ];
      const pad = outlined ? 40 * s : 0;
      const minGap = (banner ? 26 : 48) * s;
      const total = height(mid) + minGap + height(offer) + pad * 2;
      if (total <= room || last) return { mid, offer, midH: height(mid), offerH: height(offer), pad, minGap };
    }
    throw new Error("unreachable");
  };

  /** Shop name left, contact right, over a hairline; the name gets the room it needs, the contact the rest. */
  const footer = (x1: number, x2: number, baseline: number, size: number): ReactNode[] => {
    const out: ReactNode[] = [];
    let bx = x1;
    let ruleY = baseline - size * 2;
    if (hasLogo && !logoOnTop) {
      const m = logoMark(x1, baseline - size * 0.35, size * 2.6, size * 9, "start");
      out.push(m.node);
      bx = x1 + m.width + size * 0.8;
      ruleY = Math.min(ruleY, baseline - size * 0.35 - m.height / 2 - size * 0.9);
    }
    out.unshift(hairline(x1, x2, ruleY));
    const total = x2 - x1;
    const spacing = size * 0.24;
    const need = capsWidth(`${spec.brandName.trim()} `, size, spacing) + (bx - x1);
    const contactNeed = contact ? contact.length * size * widthFactor(contact, "sans") + size : 0;
    // The shop name wins: it gets what it needs up to two thirds of the row, and the contact line is shortened instead.
    const brandRoom = need <= total - contactNeed ? need : Math.max(Math.min(need, total * 0.66), total - contactNeed);
    out.push(
      textOut({
        name: "Shop name", lines: [oneLine(spec.brandName, brandRoom - (bx - x1), size, spacing, true)], x: bx, width: brandRoom - (bx - x1), anchor: "start",
        firstBaseline: baseline, step: size * 1.3, size, family: "sans", weight: 700, fill: t.text, letterSpacing: spacing, uppercase: true,
      }),
    );
    if (contact)
      out.push(
        textOut({
          name: "Contact", lines: [oneLine(contact, total - brandRoom - size, size, 0, false)], x: x2, width: total - brandRoom - size, anchor: "end",
          firstBaseline: baseline, step: size * 1.3, size, family: "sans", weight: 400, fill: t.muted,
        }),
      );
    return out;
  };

  // ---------------------------------------------------------------- signature details
  /** Emblem inside a fine ring with four small diamonds (Ivory Editorial). */
  const seal = (cx: number, cy: number, em: number): ReactNode[] => {
    const r = em * 0.62;
    if (collect?.shape) {
      collect.shape({ name: "Seal outer ring", shape: "ellipse", x: cx - r, y: cy - r, w: r * 2, h: r * 2, fill: null, stroke: t.text, strokeWidth: 1.5, opacity: 0.22 });
      collect.shape({ name: "Seal inner ring", shape: "ellipse", x: cx - (r - 7), y: cy - (r - 7), w: (r - 7) * 2, h: (r - 7) * 2, fill: null, stroke: t.accent, strokeWidth: 1, opacity: 0.35 });
      for (const deg of [0, 90, 180, 270]) {
        const a = (deg * Math.PI) / 180;
        collect.shape({ name: "Seal accent", shape: "diamond", x: cx + Math.cos(a) * r - 5, y: cy + Math.sin(a) * r - 5, w: 10, h: 10, fill: t.accent, stroke: null, strokeWidth: 0 });
      }
      emblem(cx, cy, em * 0.92);
      return [];
    }
    return [
      <circle key={key()} cx={cx} cy={cy} r={r} fill="none" stroke={t.text} strokeOpacity={0.22} strokeWidth={1.5} />,
      <circle key={key()} cx={cx} cy={cy} r={r - 7} fill="none" stroke={t.accent} strokeOpacity={0.35} strokeWidth={1} />,
      ...[0, 90, 180, 270].map((deg) => {
        const a = (deg * Math.PI) / 180;
        return <path key={key()} d={diamond(cx + Math.cos(a) * r, cy + Math.sin(a) * r, 5)} fill={t.accent} />;
      }),
      emblem(cx, cy, em * 0.92),
    ];
  };
  /** Gold orbit lines around the emblem; the outer one runs off the page (Noir Gold). */
  const orbit = (cx: number, cy: number, r1: number, r2: number): ReactNode[] => {
    if (collect?.shape) {
      collect.shape({ name: "Orbit inner", shape: "ellipse", x: cx - r1, y: cy - r1, w: r1 * 2, h: r1 * 2, fill: null, stroke: t.accent, strokeWidth: 1.5, opacity: 0.55 });
      collect.shape({ name: "Orbit outer", shape: "ellipse", x: cx - r2, y: cy - r2, w: r2 * 2, h: r2 * 2, fill: null, stroke: t.accent, strokeWidth: 1.2, opacity: 0.2 });
      collect.shape({ name: "Orbit jewel", shape: "diamond", x: cx - r1 - 5, y: cy - 5, w: 10, h: 10, fill: t.accent, stroke: null, strokeWidth: 0 });
      return [];
    }
    return [
      <circle key={key()} cx={cx} cy={cy} r={r1} fill="none" stroke={t.accent} strokeOpacity={0.55} strokeWidth={1.5} />,
      <circle key={key()} cx={cx} cy={cy} r={r2} fill="none" stroke={t.accent} strokeOpacity={0.2} strokeWidth={1.2} />,
      <path key={key()} d={diamond(cx - r1, cy, 5)} fill={t.accent} />,
    ];
  };
  /** Arch window with an echo outline, a ground line with a centre diamond, and three small stars. */
  const archGroup = (cx: number, aw: number, top: number, bottom: number, em: number, echo: number, groundL: number, groundR: number): ReactNode[] => {
    const arch = (half: number, t0: number) => `M${cx - half} ${bottom} V${t0 + half} A${half} ${half} 0 0 1 ${cx + half} ${t0 + half} V${bottom}`;
    const r = aw / 2;
    if (collect?.shape) {
      collect.shape({ name: "Arch window", shape: "arch", x: cx - r, y: top, w: aw, h: bottom - top, fill: t.surface, stroke: null, strokeWidth: 0 });
      collect.shape({ name: "Arch outer echo", shape: "arch", x: cx - r - echo, y: top - echo, w: (r + echo) * 2, h: bottom - (top - echo), fill: null, stroke: t.surface, strokeWidth: 1.5, opacity: 0.45 });
      collect.shape({ name: "Arch inner echo", shape: "arch", x: cx - (r - echo * 0.8), y: top + echo * 0.8, w: (r - echo * 0.8) * 2, h: bottom - (top + echo * 0.8), fill: null, stroke: t.badgeBg, strokeWidth: 1.2, opacity: 0.35 });
      hairline(groundL, groundR, bottom, t.text, 0.3);
      collect.shape({ name: "Arch jewel", shape: "diamond", x: cx - 6, y: bottom - 6, w: 12, h: 12, fill: t.accent, stroke: null, strokeWidth: 0 });
      [
        [cx - r * 0.42, top + r * 0.55, r * 0.06],
        [cx + r * 0.38, top + r * 0.42, r * 0.045],
        [cx + r * 0.08, top + r * 0.22, r * 0.035],
      ].forEach(([sx, sy, rr], idx) => {
        collect.shape!({ name: `Star ${idx + 1}`, shape: "star", x: sx! - rr!, y: sy! - rr!, w: rr! * 2, h: rr! * 2, fill: t.badgeBg, stroke: null, strokeWidth: 0, opacity: 0.85, points: 4, innerRatio: 0.22 });
      });
      emblem(cx, top + r + (bottom - top - r) / 2 - 4, em, t.badgeBg, t.badgeText, "arch");
      return [];
    }
    return [
      <path key={key()} d={`${arch(r, top)} Z`} fill={t.surface} />,
      <path key={key()} d={arch(r + echo, top - echo)} fill="none" stroke={t.surface} strokeOpacity={0.45} strokeWidth={1.5} />,
      <path key={key()} d={arch(r - echo * 0.8, top + echo * 0.8)} fill="none" stroke={t.badgeBg} strokeOpacity={0.35} strokeWidth={1.2} />,
      hairline(groundL, groundR, bottom, t.text, 0.3),
      <path key={key()} d={diamond(cx, bottom, 6)} fill={t.accent} />,
      ...[
        [cx - r * 0.42, top + r * 0.55, r * 0.06],
        [cx + r * 0.38, top + r * 0.42, r * 0.045],
        [cx + r * 0.08, top + r * 0.22, r * 0.035],
      ].map(([x, y, rr]) => <path key={key()} d={star(x!, y!, rr!)} fill={t.badgeBg} fillOpacity={0.85} />),
      emblem(cx, top + r + (bottom - top - r) / 2 - 4, em, t.badgeBg, t.badgeText, "arch"),
    ];
  };
  /** Double hairline frame (Ivory Editorial). */
  const doubleFrame = (inset: number, gapPx: number): ReactNode[] => {
    if (collect?.shape) {
      collect.shape({ name: "Outer frame", shape: "rect", x: inset, y: inset, w: w - inset * 2, h: h - inset * 2, fill: null, stroke: t.text, strokeWidth: 1.5, opacity: 0.3 });
      collect.shape({ name: "Inner frame", shape: "rect", x: inset + gapPx, y: inset + gapPx, w: w - (inset + gapPx) * 2, h: h - (inset + gapPx) * 2, fill: null, stroke: t.text, strokeWidth: 1, opacity: 0.14 });
      return [];
    }
    return [
      <rect key={key()} x={inset} y={inset} width={w - inset * 2} height={h - inset * 2} fill="none" stroke={t.text} strokeOpacity={0.3} strokeWidth={1.5} />,
      <rect key={key()} x={inset + gapPx} y={inset + gapPx} width={w - (inset + gapPx) * 2} height={h - (inset + gapPx) * 2} fill="none" stroke={t.text} strokeOpacity={0.14} strokeWidth={1} />,
    ];
  };
  /** The festival name set huge and tone-on-tone behind everything (Colour Field). */
  const watermark = (x: number, baseline: number, maxWidth: number, maxSize: number) => {
    const word = (spec.festivalName || spec.headline).trim().split(/\s+/)[0] ?? "";
    const size = Math.min(maxSize, maxWidth / Math.max(1, word.length * widthFactor(word, "serif") * 1.05));
    if (collect) {
      return textOut({
        name: "Watermark", lines: [word], x, width: maxWidth, anchor: "middle", firstBaseline: baseline, step: size * 1.1,
        size, family: "serif", weight: 400, italic: true, fill: t.text, opacity: 0.07,
      });
    }
    return (
      <text key={key()} data-decor="watermark" x={x} y={baseline} textAnchor="middle" fill={t.text} fillOpacity={0.07} fontFamily={SERIF} fontSize={size} fontStyle="italic">
        {word}
      </text>
    );
  };
  /** Outlined coupon with half-round notches cut into both sides (Colour Field offer). */
  const coupon = (x: number, y: number, bw: number, bh: number): ReactNode[] => {
    const r = 14;
    const my = y + bh / 2;
    if (collect?.shape) {
      collect.shape({ name: "Offer coupon frame", shape: "rect", x, y, w: bw, h: bh, fill: null, stroke: t.text, strokeWidth: 1.5, strokeDash: "dashed", opacity: 0.5 });
      return [];
    }
    return [
      <clipPath key={key()} id={`${uid}-coupon`}><rect x={x} y={y} width={bw} height={bh} /></clipPath>,
      <rect key={key()} x={x} y={y} width={bw} height={bh} fill="none" stroke={t.text} strokeOpacity={0.45} strokeWidth={1.5} />,
      <g key={key()} clipPath={`url(#${uid}-coupon)`}>
        <circle cx={x} cy={my} r={r} fill={t.bgStart} stroke={t.text} strokeOpacity={0.45} strokeWidth={1.5} />
        <circle cx={x + bw} cy={my} r={r} fill={t.bgStart} stroke={t.text} strokeOpacity={0.45} strokeWidth={1.5} />
      </g>,
      <line key={key()} x1={x + r * 2} x2={x + bw - r * 2} y1={y + 10} y2={y + 10} stroke={t.text} strokeOpacity={0.12} strokeWidth={1} strokeDasharray="3 6" />,
    ];
  };

  const nodes: ReactNode[] = [];

  // ------------------------------------------------------------------------------------------- banner 1.91:1
  if (banner) {
    const pad = 60;
    const splitX = Math.round(w * 0.34);
    const ecx = splitX / 2 + 24;
    if (variant === "minimal_colorfield") nodes.push(watermark(splitX / 2 + 24, h - 70, splitX * 1.1, 200));
    if (variant === "minimal_arch") {
      const aw = 290;
      const ax = ecx - aw / 2;
      nodes.push(...archGroup(ecx, aw, pad + 10, h - pad, 180 * artScale, 16, pad - 24, splitX + 20));
      void ax;
    } else {
      if (variant === "minimal_noir") nodes.push(...orbit(ecx, h / 2 - 8, 150, Math.min(h * 0.62, splitX + 34 - ecx - 6)));
      if (variant === "minimal_ivory") nodes.push(...seal(ecx, h / 2 - 8, 165 * artScale));
      else nodes.push(emblem(ecx, h / 2 - 8, 180 * artScale));
      if (collect?.shape) {
        collect.shape({ name: "Column divider", shape: "rect", x: splitX + 33, y: pad, w: 2, h: h - pad * 2, fill: t.text, stroke: null, strokeWidth: 0, opacity: 0.18 });
      } else {
        nodes.push(<line key={key()} x1={splitX + 34} x2={splitX + 34} y1={pad} y2={h - pad} stroke={t.text} strokeOpacity={0.18} strokeWidth={1.5} />);
      }
    }
    if (variant === "minimal_ivory") nodes.push(...doubleFrame(22, 10));
    if (variant === "minimal_colorfield") {
      if (collect?.shape) {
        collect.shape({ name: "Banner border", shape: "rect", x: 26, y: 26, w: w - 52, h: h - 52, fill: null, stroke: t.text, strokeWidth: 1.5, opacity: 0.3 });
      } else {
        nodes.push(<rect key={key()} x={26} y={26} width={w - 52} height={h - 52} fill="none" stroke={t.text} strokeOpacity={0.3} strokeWidth={1.5} />);
      }
    }
    const x = splitX + 80;
    const width = w - x - pad;
    const fsize = 15;
    const footerBase = h - pad + 6;
    const top = pad + 4;
    const bottom = footerBase - fsize * 2 - 24;
    let bannerKicker = kicker;
    if (logoOnTop) {
      const m = logoMark(w - pad, top + 18, 60, 260, "end");
      nodes.push(m.node);
      bannerKicker = oneLine(kicker, width - m.width - 40, Math.round(19 * s), 19 * s * 0.3, true);
    }
    const c = compose(x, width, "start", bottom - top, bannerKicker, false);
    const offerTop = bottom - c.offerH;
    // Short copy moves down a little so the column does not look empty in the middle.
    const free = offerTop - c.minGap * 1.6 - top - c.midH;
    nodes.push(...drawStack(c.mid, top + Math.max(0, free * 0.4)));
    nodes.push(...drawStack(c.offer, offerTop));
    nodes.push(...footer(x, w - pad, footerBase, fsize));
    return frame(nodes);
  }

  // -------------------------------------------------------------------------------------- square & portrait
  const pad = portrait ? 96 : 80;
  const cx = w / 2;
  const fsize = portrait ? 22 : 18;
  const footerBase = h - (portrait ? 112 : 78);
  const textBottom = footerBase - fsize * 2 - (portrait ? 64 : 40);

  if (variant === "minimal_noir") {
    // Left-aligned editorial grid: masthead, emblem top right, copy settles above the offer.
    const x = pad;
    const width = w - pad * 2;
    const mast = Math.round(17 * s);
    const mastSpacing = mast * 0.3;
    const dateText = date.toUpperCase();
    const dateW = capsWidth(dateText, mast, mastSpacing);
    let mastBottom = pad + mast;
    let dateY = pad + mast;
    if (logoOnTop) {
      const mcy = pad + (portrait ? 48 : 36);
      const m = logoMark(x, mcy, portrait ? 92 : 72, Math.min(420, width - dateW - mast * 3), "start");
      nodes.push(m.node);
      mastBottom = mcy + m.height / 2;
      dateY = mcy + mast * 0.35;
    } else {
      nodes.push(
        textOut({
          name: "Shop name", lines: [oneLine(spec.brandName, width - dateW - mast * 2, mast, mastSpacing, true)], x, width: width - dateW - mast * 2,
          anchor: "start", firstBaseline: pad + mast, step: mast * 1.3, size: mast, family: "sans", weight: 700, fill: t.text, letterSpacing: mastSpacing, uppercase: true,
        }),
      );
    }
    if (dateText)
      nodes.push(
        textOut({
          name: "Date", lines: [dateText], x: w - pad, width: dateW + mast, anchor: "end", firstBaseline: dateY, step: mast * 1.3, size: mast, family: "sans",
          weight: 400, fill: t.muted, letterSpacing: mastSpacing, uppercase: true,
        }),
      );
    const ruleY = mastBottom + 26 * s;
    nodes.push(hairline(x, w - pad, ruleY));
    const em = (portrait ? 300 : 190) * artScale;
    const ex = w - pad - em / 2;
    const ring = em * 0.74;
    const ey = ruleY + 30 * s + ring; // the ring clears the masthead line
    nodes.unshift(...orbit(ex, ey, ring, em * 1.75));
    nodes.push(emblem(ex, ey, em));
    // Vertical label along the left edge
    const side = Math.round(14 * s);
    const sideText = `${spec.festivalName} · Festive edition`.toUpperCase();
    const sy = h * (portrait ? 0.42 : 0.47);
    if (collect) {
      nodes.push(
        textOut({
          name: "Vertical edition label",
          lines: [oneLine(sideText, h * 0.52, side, side * 0.45, true)],
          x: pad * 0.5 + side * 0.35,
          width: h * 0.52,
          anchor: "middle",
          firstBaseline: sy + side * 0.3,
          step: side * 1.2,
          size: side,
          family: "sans",
          weight: 500,
          fill: t.muted,
          letterSpacing: side * 0.45,
          uppercase: true,
          rotation: -90,
        }),
      );
    } else {
      nodes.push(
        <text key={key()} x={0} y={0} transform={`translate(${pad * 0.5 + side * 0.35} ${sy}) rotate(-90)`} textAnchor="middle" fill={t.muted} fontFamily={SANS}
          fontSize={side} letterSpacing={side * 0.45}>{oneLine(sideText, h * 0.52, side, side * 0.45, true)}</text>,
      );
    }
    const regionTop = ey + ring + 20 * s;
    const c = compose(x, width * 0.94, "start", textBottom - regionTop, spec.festivalName, false);
    const offerTop = textBottom - c.offerH;
    nodes.push(...drawStack(c.offer, offerTop));
    // Editorial: the copy sits just above the offer, leaving calm space under the emblem.
    const midTop = Math.max(regionTop, offerTop - c.minGap * (portrait ? 2.2 : 1.4) - c.midH);
    nodes.push(...drawStack(c.mid, midTop));
    nodes.push(...footer(x, w - pad, footerBase, fsize));
    return frame(nodes);
  }

  // Centred: Ivory Serif, Gallery Arch, Colour Field.
  const width = w - pad * 2 - (portrait ? 40 : 60);
  let regionTop: number;
  if (variant === "minimal_arch") {
    const aw = portrait ? 580 : 330;
    let top = portrait ? 150 : 86;
    const bottom = portrait ? 850 : 400;
    if (logoOnTop) {
      if (portrait) {
        const m = logoMark(cx, 100, 88, 420, "middle");
        nodes.push(m.node);
        top = Math.max(top, 100 + m.height / 2 + 48);
      } else nodes.push(logoMark(52, 88, 68, cx - aw / 2 - 52 - 40, "start").node);
    }
    nodes.push(...archGroup(cx, aw, top, bottom, (portrait ? 340 : 200) * artScale, portrait ? 22 : 16, pad, w - pad));
    regionTop = bottom + (portrait ? 62 : 38);
  } else if (variant === "minimal_ivory") {
    nodes.push(...doubleFrame(34, 12));
    // Magazine masthead inside the frame
    const mast = Math.round(15 * s);
    let my = (portrait ? 112 : 92) + mast;
    let ruleY = my + mast * 1.1;
    if (logoOnTop) {
      // The masthead row grows to hold the logo, centred between "Festive edition" and the date.
      const rowCy = portrait ? 150 : 114;
      const m = logoMark(cx, rowCy, portrait ? 100 : 78, (w - pad * 2) * 0.38, "middle");
      nodes.push(m.node);
      my = rowCy + mast * 0.35;
      ruleY = rowCy + m.height / 2 + (portrait ? 22 : 16);
    }
    nodes.push(
      textOut({
        name: "Edition label", lines: ["FESTIVE EDITION"], x: pad, width: capsWidth("FESTIVE EDITION", mast, mast * 0.4) + mast, anchor: "start", firstBaseline: my,
        step: mast * 1.3, size: mast, family: "sans", weight: 700, fill: t.text, letterSpacing: mast * 0.4, uppercase: true,
      }),
    );
    if (date)
      nodes.push(
        textOut({
          name: "Date", lines: [date.toUpperCase()], x: w - pad, width: capsWidth(date, mast, mast * 0.4) + mast, anchor: "end", firstBaseline: my,
          step: mast * 1.3, size: mast, family: "sans", weight: 400, fill: t.muted, letterSpacing: mast * 0.4, uppercase: true,
        }),
      );
    nodes.push(hairline(pad, w - pad, ruleY, t.text, 0.2));
    const em = (portrait ? 250 : 140) * artScale * (logoOnTop ? 0.86 : 1);
    const ey = ruleY + (portrait ? 70 : 30) + em * 0.62;
    nodes.push(...seal(cx, ey, em));
    regionTop = ey + em * 0.62 + (portrait ? 56 : 30);
  } else {
    let em = (portrait ? 290 : 170) * artScale;
    let emTop = portrait ? 170 : 100;
    if (logoOnTop) {
      const lcy = portrait ? 150 : 96;
      const m = logoMark(cx, lcy, portrait ? 104 : 80, 440, "middle");
      nodes.push(m.node);
      emTop = lcy + m.height / 2 + (portrait ? 40 : 24);
      em *= 0.8;
    }
    nodes.push(emblem(cx, emTop + em / 2, em));
    regionTop = emTop + em + (portrait ? 56 : 34);
  }
  if (variant === "minimal_colorfield") nodes.unshift(watermark(cx, h - (portrait ? 330 : 230), w * 1.25, portrait ? 520 : 400));
  const outlined = variant === "minimal_colorfield";
  const c = compose(cx, width, "middle", textBottom - regionTop, variant === "minimal_ivory" ? spec.festivalName : kicker, outlined);
  const offerTop = textBottom - c.offerH - c.pad;
  if (outlined && c.offerH) {
    const bw = Math.min(width * 0.8 + c.pad * 2, w - 200);
    nodes.push(...coupon(cx - bw / 2, offerTop - c.pad * 0.2, bw, c.offerH + c.pad * 1.2));
  }
  nodes.push(...drawStack(c.offer, offerTop + c.pad * 0.4));
  // Centre the copy in the free space, nudged a little above the middle.
  const free = offerTop - c.pad * 0.2 - c.minGap * 0.4 - regionTop - c.midH;
  nodes.push(...drawStack(c.mid, regionTop + Math.max(0, free * 0.45)));
  nodes.push(...footer(pad, w - pad, footerBase, fsize));
  return frame(nodes);

  function frame(children: ReactNode[]) {
    return (
      <svg ref={svgRef} xmlns="http://www.w3.org/2000/svg" viewBox={`0 0 ${w} ${h}`} className={className} role="img" aria-label={spec.headline}>
        <rect width={w} height={h} fill={t.bgStart} />
        {children}
      </svg>
    );
  }
}
