import { fontStack } from "./fonts";
import type { TextLayer } from "./types";

/**
 * Text layout shared by the editor, thumbnails and exports, so text wraps the same everywhere. Uses the browser's own
 * font measurement; falls back to an estimate where there is no canvas (tests).
 */

let ctx: CanvasRenderingContext2D | null | undefined;
function context() {
  if (ctx === undefined) {
    try {
      ctx = typeof document !== "undefined" ? document.createElement("canvas").getContext("2d") : null;
    } catch {
      ctx = null;
    }
  }
  return ctx;
}

export function textWidth(text: string, layer: Pick<TextLayer, "fontFamily" | "fontSize" | "fontWeight" | "italic" | "letterSpacing">) {
  const c = context();
  const spacing = layer.letterSpacing * layer.fontSize * Math.max(0, text.length - 1);
  if (!c) return text.length * layer.fontSize * 0.55 + spacing;
  c.font = `${layer.italic ? "italic " : ""}${layer.fontWeight} ${layer.fontSize}px ${fontStack(layer.fontFamily)}`;
  return c.measureText(text).width + spacing;
}

export interface TextLayout {
  lines: { text: string; width: number }[];
  step: number;
  height: number;
}

/** Wrap the text to the layer width (explicit line breaks are kept). */
export function layoutText(layer: TextLayer): TextLayout {
  const raw = layer.uppercase ? layer.text.toUpperCase() : layer.text;
  const lines: { text: string; width: number }[] = [];
  for (const para of raw.split("\n")) {
    const words = para.split(/(\s+)/).filter((x) => x.length);
    let cur = "";
    for (const word of words) {
      const next = cur + word;
      if (cur && !/^\s+$/.test(word) && textWidth(next.trimEnd(), layer) > layer.w) {
        lines.push({ text: cur.trimEnd(), width: textWidth(cur.trimEnd(), layer) });
        cur = word.trimStart();
      } else cur = next;
    }
    lines.push({ text: cur.trimEnd(), width: textWidth(cur.trimEnd(), layer) });
  }
  const step = layer.fontSize * layer.lineHeight;
  return { lines, step, height: Math.max(step, lines.length * step) };
}

/** Baseline of line `i`: the line's box is centred on its step, nudged by roughly half the cap height. */
export const baselineOf = (layer: TextLayer, step: number, i: number) => layer.y + i * step + step / 2 + layer.fontSize * 0.34;

/** The layer with its height matched to its text. */
export function withTextHeight<T extends TextLayer>(layer: T): T {
  const h = layoutText(layer).height;
  return Math.abs(h - layer.h) < 0.5 ? layer : { ...layer, h };
}
