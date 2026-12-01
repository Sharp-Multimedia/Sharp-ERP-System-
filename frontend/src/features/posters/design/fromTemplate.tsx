import { MinimalPoster, type CollectedEmblem, type CollectedImage, type CollectedShape, type CollectedText, type LogoInfo } from "../MinimalPoster";
import { ASPECT_DIMENSIONS, type PosterRenderSpec } from "../posterLayout";
import type { AspectRatio } from "../types";
import { layoutText, withTextHeight } from "./measure";
import { nextId, type Design, type EmblemLayer, type ImageLayer, type Layer, type ShapeLayer, type TextLayer } from "./types";

function textToLayer(c: CollectedText, wCanvas: number): TextLayer {
  const family = c.family === "serif" ? "Playfair Display" : "Inter";
  const align = c.anchor === "middle" ? "center" : c.anchor === "end" ? "right" : "left";
  const w = Math.max(40, Math.min(wCanvas, c.width));
  const x = align === "center" ? c.x - w / 2 : align === "right" ? c.x - w : c.x;
  const lineH = Math.round((c.step / Math.max(1, c.size)) * 100) / 100;
  const step = c.size * lineH;
  const y = c.firstBaseline - (step / 2 + c.size * 0.34);
  const layer: TextLayer = {
    id: nextId("t"),
    kind: "text",
    name: c.name,
    x: Math.round(x),
    y: Math.round(y),
    w: Math.round(w),
    h: 40,
    rotation: c.rotation ?? 0,
    opacity: c.opacity ?? 1,
    text: c.lines.join("\n"),
    fontFamily: family,
    fontSize: Math.round(c.size),
    fontWeight: c.weight,
    italic: c.italic,
    underline: c.underline,
    uppercase: c.uppercase,
    letterSpacing: Math.round((c.letterSpacing / Math.max(1, c.size)) * 1000) / 1000,
    lineHeight: lineH,
    align,
    color: c.fill,
  };
  return withTextHeight(layer);
}

function imageToLayer(c: CollectedImage): ImageLayer {
  return {
    id: nextId("i"),
    kind: "image",
    name: c.name,
    x: Math.round(c.x),
    y: Math.round(c.y),
    w: Math.round(c.w),
    h: Math.round(c.h),
    rotation: 0,
    opacity: 1,
    src: c.src,
    fit: "contain",
    radius: c.plate ? Math.min(c.h * 0.2, 14) : 0,
    plate: c.plate,
    platePad: Math.round(c.platePad),
  };
}

function shapeToLayer(c: CollectedShape): ShapeLayer {
  return {
    id: nextId("s"),
    kind: "shape",
    name: c.name,
    shape: c.shape,
    x: Math.round(c.x),
    y: Math.round(c.y),
    w: Math.max(4, Math.round(c.w)),
    h: Math.max(4, Math.round(c.h)),
    rotation: 0,
    opacity: c.opacity ?? 1,
    fill: c.fill,
    stroke: c.stroke,
    strokeWidth: c.strokeWidth,
    strokeDash: c.strokeDash,
    radius: 0,
    points: c.points,
    innerRatio: c.innerRatio,
  };
}

function emblemToLayer(c: CollectedEmblem): EmblemLayer {
  return {
    id: nextId("e"),
    kind: "emblem",
    name: c.name,
    motifKey: c.motifKey,
    accent: c.accent,
    secondary: c.secondary,
    x: Math.round(c.x),
    y: Math.round(c.y),
    w: Math.round(c.size),
    h: Math.round(c.size),
    rotation: 0,
    opacity: 1,
  };
}

/**
 * Convert a template poster spec into a fully editable layered Canva design:
 * background fills, individual frames/arches/hairlines/stars/seals, the festival emblem, logo, and all text boxes.
 */
export function designFromTemplate(spec: PosterRenderSpec, logo?: LogoInfo | null): Design {
  const { w, h } = ASPECT_DIMENSIONS[spec.aspectRatio] ?? ASPECT_DIMENSIONS["1:1"];
  const collected: Layer[] = [];
  const collector = {
    text: (t: CollectedText) => collected.push(textToLayer(t, w)),
    image: (i: CollectedImage) => collected.push(imageToLayer(i)),
    shape: (s: CollectedShape) => collected.push(shapeToLayer(s)),
    emblem: (e: CollectedEmblem) => collected.push(emblemToLayer(e)),
  };

  MinimalPoster({ spec, uid: "seed", logo, collect: collector });

  return {
    version: 1,
    width: w,
    height: h,
    background: { type: "solid", color: spec.tokens.bgStart },
    layers: collected,
  };
}

/** Resize every layer proportionally to match a new aspect ratio or pixel dimensions (Magic Resize). */
export function resizeDesign(d: Design, ratioOrW: AspectRatio | number, explicitH?: number): Design {
  const { w, h } =
    typeof ratioOrW === "number"
      ? { w: ratioOrW, h: explicitH ?? d.height }
      : ASPECT_DIMENSIONS[ratioOrW];
  if (w === d.width && h === d.height) return d;
  const sx = w / d.width;
  const sy = h / d.height;
  const s = Math.min(sx, sy);
  return {
    ...d,
    width: w,
    height: h,
    layers: d.layers.map((l): Layer => {
      const base = {
        ...l,
        x: Math.round(l.x * sx),
        y: Math.round(l.y * sy),
        w: Math.max(12, Math.round(l.w * (l.kind === "text" ? sx : s))),
        h: Math.max(12, Math.round(l.h * (l.kind === "text" ? sy : s))),
      };
      if (base.kind === "text") {
        const fontSize = Math.max(12, Math.round(base.fontSize * s));
        const sized: TextLayer = {
          ...base,
          fontSize,
          letterSpacing: Math.round(base.letterSpacing * s * 10) / 10,
          bgPadding: base.bgPadding != null ? Math.round(base.bgPadding * s) : undefined,
          bgRadius: base.bgRadius != null ? Math.round(base.bgRadius * s) : undefined,
        };
        const { height } = layoutText(sized);
        return { ...sized, h: height };
      }
      if (base.kind === "shape") {
        return { ...base, strokeWidth: Math.max(1, Math.round(base.strokeWidth * s)), radius: Math.round(base.radius * s) };
      }
      if (base.kind === "qr") {
        const sq = Math.max(72, Math.round(Math.min(base.w, base.h)));
        return { ...base, w: sq, h: sq, radius: Math.round(base.radius * s) };
      }
      return base;
    }),
  };
}
