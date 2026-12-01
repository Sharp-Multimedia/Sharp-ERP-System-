export type LayerAlign = "left" | "center" | "right";
export type ShapeKind =
  | "rect"
  | "ellipse"
  | "line"
  | "star"
  | "polygon"
  | "burst"
  | "arrow"
  | "diamond"
  | "arch"
  | "pill"
  | "heart";

export type StrokeDash = "solid" | "dashed" | "dotted";
export type ImageClipMask = "none" | "rounded" | "circle" | "arch" | "star" | "diamond" | "hexagon";

export interface LayerShadow {
  color: string;
  blur: number;
  dx: number;
  dy: number;
}

export interface FillGradient {
  from: string;
  to: string;
  angle: number;
}

export interface ImageFilters {
  /** Percentage (100 = normal). */
  brightness?: number;
  /** Percentage (100 = normal). */
  contrast?: number;
  /** Percentage (100 = normal). */
  saturate?: number;
  /** Gaussian blur stdDeviation (0 = none). */
  blur?: number;
  /** Percentage 0..100 (0 = full colour). */
  grayscale?: number;
}

export interface BaseLayer {
  id: string;
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  rotation: number;
  opacity: number;
  locked?: boolean;
  hidden?: boolean;
  shadow?: LayerShadow | null;
}

export interface TextLayer extends BaseLayer {
  kind: "text";
  text: string;
  fontFamily: string;
  fontSize: number;
  fontWeight: number;
  italic: boolean;
  underline: boolean;
  uppercase: boolean;
  letterSpacing: number;
  lineHeight: number;
  align: LayerAlign;
  color: string;
  /** Optional Canva pill/highlight background behind the text box. */
  bgFill?: string | null;
  bgOpacity?: number;
  bgPadding?: number;
  bgRadius?: number;
  /** Optional text outline stroke. */
  stroke?: string | null;
  strokeWidth?: number;
}

export interface ImageLayer extends BaseLayer {
  kind: "image";
  src: string;
  fit: "contain" | "cover";
  radius: number;
  plate: string | null;
  platePad: number;
  flipX?: boolean;
  flipY?: boolean;
  clipMask?: ImageClipMask;
  filters?: ImageFilters;
}

export interface ShapeLayer extends BaseLayer {
  kind: "shape";
  shape: ShapeKind;
  fill: string | null;
  fillGradient?: FillGradient | null;
  stroke: string | null;
  strokeWidth: number;
  strokeDash?: StrokeDash;
  radius: number;
  /** Number of points for star/burst (default 5 / 14). */
  points?: number;
  /** Number of sides for polygon (default 6). */
  sides?: number;
  /** Inner radius ratio for star/burst (0.2..0.9). */
  innerRatio?: number;
}

export interface EmblemLayer extends BaseLayer {
  kind: "emblem";
  motifKey: string;
  accent: string;
  secondary: string;
}

export interface QrLayer extends BaseLayer {
  kind: "qr";
  value: string;
  fgColor: string;
  bgColor: string;
  radius: number;
  roundedModules?: boolean;
  label?: string;
}

export type Layer = TextLayer | ImageLayer | ShapeLayer | EmblemLayer | QrLayer;

export type PatternKind = "none" | "dots" | "grid" | "diagonal" | "confetti";

export interface BackgroundPattern {
  kind: PatternKind;
  color: string;
  opacity: number;
  scale?: number;
}

export type Background =
  | { type: "solid"; color: string; pattern?: BackgroundPattern }
  | { type: "gradient"; from: string; to: string; angle: number; pattern?: BackgroundPattern };

export interface Design {
  version: 1;
  width: number;
  height: number;
  background: Background;
  /** Bottom first. */
  layers: Layer[];
}

export function isDesign(v: unknown): v is Design {
  if (!v || typeof v !== "object") return false;
  const d = v as Partial<Design>;
  return d.version === 1 && typeof d.width === "number" && typeof d.height === "number" && Array.isArray(d.layers);
}

export const nextId = (prefix = "l") => `${prefix}-${Math.random().toString(36).slice(2, 9)}`;
