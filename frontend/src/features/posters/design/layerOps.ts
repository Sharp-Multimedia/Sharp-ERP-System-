import { nextId, type Layer, type LayerShadow } from "./types";

export type AlignTarget = "left" | "center" | "right" | "top" | "middle" | "bottom";
export type DistributeAxis = "horizontal" | "vertical";
export type ZAction = "front" | "forward" | "backward" | "back";

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function boundingBoxOf(layers: Layer[]): Box | null {
  if (!layers.length) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const l of layers) {
    minX = Math.min(minX, l.x);
    minY = Math.min(minY, l.y);
    maxX = Math.max(maxX, l.x + l.w);
    maxY = Math.max(maxY, l.y + l.h);
  }
  return { x: minX, y: minY, w: Math.max(1, maxX - minX), h: Math.max(1, maxY - minY) };
}

/**
 * Align 1 layer to canvas dimensions (w x h), or align 2+ selected layers to their shared bounding box.
 * Locked layers stay anchored.
 */
export function alignLayers(layers: Layer[], selectedIds: string[], canvasW: number, canvasH: number, target: AlignTarget): Layer[] {
  const idSet = new Set(selectedIds);
  const movable = layers.filter((l) => idSet.has(l.id) && !l.locked);
  if (!movable.length) return layers;

  const ref: Box = movable.length === 1 ? { x: 0, y: 0, w: canvasW, h: canvasH } : boundingBoxOf(movable)!;

  return layers.map((l) => {
    if (!idSet.has(l.id) || l.locked) return l;
    switch (target) {
      case "left":
        return { ...l, x: Math.round(ref.x) };
      case "center":
        return { ...l, x: Math.round(ref.x + (ref.w - l.w) / 2) };
      case "right":
        return { ...l, x: Math.round(ref.x + ref.w - l.w) };
      case "top":
        return { ...l, y: Math.round(ref.y) };
      case "middle":
        return { ...l, y: Math.round(ref.y + (ref.h - l.h) / 2) };
      case "bottom":
        return { ...l, y: Math.round(ref.y + ref.h - l.h) };
    }
  });
}

/** Distribute 3+ selected unlocked layers with equal center-to-center spacing along an axis. */
export function distributeLayers(layers: Layer[], selectedIds: string[], axis: DistributeAxis): Layer[] {
  const idSet = new Set(selectedIds);
  const items = layers.filter((l) => idSet.has(l.id) && !l.locked);
  if (items.length < 3) return layers;

  const sorted = [...items].sort((a, b) => (axis === "horizontal" ? a.x + a.w / 2 - (b.x + b.w / 2) : a.y + a.h / 2 - (b.y + b.h / 2)));
  const first = sorted[0]!;
  const last = sorted[sorted.length - 1]!;
  const span =
    axis === "horizontal"
      ? last.x + last.w / 2 - (first.x + first.w / 2)
      : last.y + last.h / 2 - (first.y + first.h / 2);
  const step = span / (sorted.length - 1);
  const posMap = new Map<string, { x?: number; y?: number }>();

  sorted.forEach((item, idx) => {
    if (idx === 0 || idx === sorted.length - 1) return;
    if (axis === "horizontal") {
      const cx = first.x + first.w / 2 + step * idx;
      posMap.set(item.id, { x: Math.round(cx - item.w / 2) });
    } else {
      const cy = first.y + first.h / 2 + step * idx;
      posMap.set(item.id, { y: Math.round(cy - item.h / 2) });
    }
  });

  return layers.map((l) => {
    const patch = posMap.get(l.id);
    return patch ? { ...l, ...patch } : l;
  });
}

/** Reorder one or more selected layers in Z-order (preserving their relative ordering). */
export function moveLayersZ(layers: Layer[], selectedIds: string[], action: ZAction): Layer[] {
  const idSet = new Set(selectedIds);
  if (!idSet.size) return layers;

  if (action === "front") {
    return [...layers.filter((l) => !idSet.has(l.id)), ...layers.filter((l) => idSet.has(l.id))];
  }
  if (action === "back") {
    return [...layers.filter((l) => idSet.has(l.id)), ...layers.filter((l) => !idSet.has(l.id))];
  }

  const out = [...layers];
  if (action === "forward") {
    for (let i = out.length - 2; i >= 0; i--) {
      if (idSet.has(out[i]!.id) && !idSet.has(out[i + 1]!.id)) {
        [out[i], out[i + 1]] = [out[i + 1]!, out[i]!];
      }
    }
  } else {
    for (let i = 1; i < out.length; i++) {
      if (idSet.has(out[i]!.id) && !idSet.has(out[i - 1]!.id)) {
        [out[i - 1], out[i]] = [out[i]!, out[i - 1]!];
      }
    }
  }
  return out;
}

/** Clone selected layers with offset + new IDs, placed cleanly on top. */
export function duplicateLayers(layers: Layer[], selectedIds: string[], offset = 24): { layers: Layer[]; newIds: string[] } {
  const idSet = new Set(selectedIds);
  const targets = layers.filter((l) => idSet.has(l.id));
  if (!targets.length) return { layers, newIds: [] };
  const clones = targets.map((l) => ({
    ...structuredClone(l),
    id: nextId(),
    locked: false,
    x: l.x + offset,
    y: l.y + offset,
  }));
  return {
    layers: [...layers, ...clones],
    newIds: clones.map((c) => c.id),
  };
}

export interface CopiedStyle {
  opacity: number;
  shadow?: LayerShadow | null;
  textStyle?: {
    fontFamily: string;
    fontSize: number;
    fontWeight: number;
    italic: boolean;
    underline: boolean;
    uppercase: boolean;
    letterSpacing: number;
    lineHeight: number;
    color: string;
    bgFill?: string | null;
    bgOpacity?: number;
    bgPadding?: number;
    bgRadius?: number;
    stroke?: string | null;
    strokeWidth?: number;
  };
  shapeStyle?: {
    fill: string | null;
    stroke: string | null;
    strokeWidth: number;
    strokeDash?: "solid" | "dashed" | "dotted";
    radius: number;
  };
}

export function extractStyle(l: Layer): CopiedStyle {
  const base: CopiedStyle = { opacity: l.opacity, shadow: l.shadow ? { ...l.shadow } : null };
  if (l.kind === "text") {
    base.textStyle = {
      fontFamily: l.fontFamily,
      fontSize: l.fontSize,
      fontWeight: l.fontWeight,
      italic: l.italic,
      underline: l.underline,
      uppercase: l.uppercase,
      letterSpacing: l.letterSpacing,
      lineHeight: l.lineHeight,
      color: l.color,
      bgFill: l.bgFill,
      bgOpacity: l.bgOpacity,
      bgPadding: l.bgPadding,
      bgRadius: l.bgRadius,
      stroke: l.stroke,
      strokeWidth: l.strokeWidth,
    };
  } else if (l.kind === "shape") {
    base.shapeStyle = {
      fill: l.fill,
      stroke: l.stroke,
      strokeWidth: l.strokeWidth,
      strokeDash: l.strokeDash,
      radius: l.radius,
    };
  }
  return base;
}

export function applyCopiedStyle(l: Layer, style: CopiedStyle): Layer {
  let out: Layer = { ...l, opacity: style.opacity, shadow: style.shadow ? { ...style.shadow } : null };
  if (out.kind === "text" && style.textStyle) {
    out = { ...out, ...style.textStyle };
  } else if (out.kind === "shape" && style.shapeStyle) {
    out = { ...out, ...style.shapeStyle };
  }
  return out;
}
