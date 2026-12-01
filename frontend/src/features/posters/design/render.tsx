import type { ReactNode, Ref } from "react";

import { motifInnerMarkup } from "../motifs";
import { fontStack } from "./fonts";
import { baselineOf, layoutText, textWidth } from "./measure";
import { generateQrMatrix, qrSvgPath } from "./qr";
import type {
  Background,
  Design,
  ImageFilters,
  Layer,
  LayerShadow,
  ShapeLayer,
  StrokeDash,
  TextLayer,
} from "./types";

/** SVG geometry helpers for star, polygon, starburst seal, arch, arrow, and heart shapes. */
export function starPolygonPoints(w: number, h: number, count: number, innerRatio: number): string {
  const pts: string[] = [];
  const total = Math.max(3, Math.round(count)) * 2;
  const cx = w / 2;
  const cy = h / 2;
  const rx = w / 2;
  const ry = h / 2;
  for (let i = 0; i < total; i++) {
    const rFactor = i % 2 === 0 ? 1 : Math.max(0.18, Math.min(0.95, innerRatio));
    const a = (Math.PI * 2 * i) / total - Math.PI / 2;
    pts.push(`${(cx + Math.cos(a) * rx * rFactor).toFixed(1)},${(cy + Math.sin(a) * ry * rFactor).toFixed(1)}`);
  }
  return pts.join(" ");
}

export function regularPolygonPoints(w: number, h: number, sides: number): string {
  const n = Math.max(3, Math.round(sides));
  const cx = w / 2;
  const cy = h / 2;
  const rx = w / 2;
  const ry = h / 2;
  const pts: string[] = [];
  for (let i = 0; i < n; i++) {
    const a = (Math.PI * 2 * i) / n - Math.PI / 2;
    pts.push(`${(cx + Math.cos(a) * rx).toFixed(1)},${(cy + Math.sin(a) * ry).toFixed(1)}`);
  }
  return pts.join(" ");
}

function archPathD(w: number, h: number): string {
  const r = Math.min(w / 2, h * 0.6);
  return `M 0 ${h} V ${r} A ${w / 2} ${r} 0 0 1 ${w} ${r} V ${h} Z`;
}

function heartPathD(w: number, h: number): string {
  const sx = w / 100;
  const sy = h / 90;
  return `M ${(50 * sx).toFixed(1)} ${(86 * sy).toFixed(1)} C ${(18 * sx).toFixed(1)} ${(64 * sy).toFixed(1)} ${(2 * sx).toFixed(1)} ${(42 * sy).toFixed(1)} ${(4 * sx).toFixed(1)} ${(24 * sy).toFixed(1)} C ${(6 * sx).toFixed(1)} ${(10 * sy).toFixed(1)} ${(20 * sx).toFixed(1)} ${(2 * sy).toFixed(1)} ${(33 * sx).toFixed(1)} ${(4 * sy).toFixed(1)} C ${(41 * sx).toFixed(1)} ${(5 * sy).toFixed(1)} ${(47 * sx).toFixed(1)} ${(11 * sy).toFixed(1)} ${(50 * sx).toFixed(1)} ${(18 * sy).toFixed(1)} C ${(53 * sx).toFixed(1)} ${(11 * sy).toFixed(1)} ${(59 * sx).toFixed(1)} ${(5 * sy).toFixed(1)} ${(67 * sx).toFixed(1)} ${(4 * sy).toFixed(1)} C ${(80 * sx).toFixed(1)} ${(2 * sy).toFixed(1)} ${(94 * sx).toFixed(1)} ${(10 * sy).toFixed(1)} ${(96 * sx).toFixed(1)} ${(24 * sy).toFixed(1)} C ${(98 * sx).toFixed(1)} ${(42 * sy).toFixed(1)} ${(82 * sx).toFixed(1)} ${(64 * sy).toFixed(1)} ${(50 * sx).toFixed(1)} ${(86 * sy).toFixed(1)} Z`;
}

function arrowPathD(w: number, h: number): string {
  const headW = Math.min(w * 0.42, h);
  const shaftH = Math.max(4, h * 0.28);
  const y1 = (h - shaftH) / 2;
  const y2 = (h + shaftH) / 2;
  const neck = Math.max(0, w - headW);
  return `M 0 ${y1.toFixed(1)} H ${neck.toFixed(1)} V 0 L ${w.toFixed(1)} ${(h / 2).toFixed(1)} L ${neck.toFixed(1)} ${h.toFixed(1)} V ${y2.toFixed(1)} H 0 Z`;
}

function dashArrayFor(dash: StrokeDash | undefined, sw: number): string | undefined {
  if (!dash || dash === "solid") return undefined;
  const s = Math.max(1, sw);
  return dash === "dashed" ? `${s * 3.2} ${s * 2.2}` : `${s} ${s * 2}`;
}

function angleCoords(angle: number) {
  const a = ((angle - 90) * Math.PI) / 180;
  return {
    x1: `${50 - Math.cos(a) * 50}%`,
    y1: `${50 - Math.sin(a) * 50}%`,
    x2: `${50 + Math.cos(a) * 50}%`,
    y2: `${50 + Math.sin(a) * 50}%`,
  };
}

function hasActiveFilters(f?: ImageFilters): boolean {
  if (!f) return false;
  return (
    (f.brightness != null && f.brightness !== 100) ||
    (f.contrast != null && f.contrast !== 100) ||
    (f.saturate != null && f.saturate !== 100) ||
    (f.blur != null && f.blur > 0) ||
    (f.grayscale != null && f.grayscale > 0)
  );
}

function LayerFilterDef({ id, filters, shadow }: { id: string; filters?: ImageFilters; shadow?: LayerShadow | null }) {
  const hasImgFilter = hasActiveFilters(filters);
  if (!hasImgFilter && !shadow) return null;

  const b = (filters?.brightness ?? 100) / 100;
  const c = (filters?.contrast ?? 100) / 100;
  const sat = (filters?.saturate ?? 100) / 100;
  const gray = Math.max(0, Math.min(1, (filters?.grayscale ?? 0) / 100));
  const blur = Math.max(0, filters?.blur ?? 0);
  const effectiveSat = sat * (1 - gray);
  const intercept = (0.5 * (1 - c)) + (b - 1) * c;

  return (
    <filter id={id} x="-35%" y="-35%" width="170%" height="170%">
      {hasImgFilter && (
        <>
          <feColorMatrix type="saturate" values={String(effectiveSat.toFixed(3))} />
          {(b !== 1 || c !== 1) && (
            <feComponentTransfer>
              <feFuncR type="linear" slope={c.toFixed(3)} intercept={intercept.toFixed(3)} />
              <feFuncG type="linear" slope={c.toFixed(3)} intercept={intercept.toFixed(3)} />
              <feFuncB type="linear" slope={c.toFixed(3)} intercept={intercept.toFixed(3)} />
            </feComponentTransfer>
          )}
          {blur > 0 && <feGaussianBlur stdDeviation={blur} />}
        </>
      )}
      {shadow && (
        <feDropShadow
          dx={shadow.dx}
          dy={shadow.dy}
          stdDeviation={Math.max(0, shadow.blur)}
          floodColor={shadow.color}
          floodOpacity="1"
        />
      )}
    </filter>
  );
}

function renderShapePrimitive(layer: ShapeLayer, uid: string): ReactNode {
  const fillGradId = `${uid}-grd-${layer.id}`;
  const fill = layer.fillGradient ? `url(#${fillGradId})` : (layer.fill ?? "none");
  const stroke = layer.stroke ?? "none";
  const sw = layer.strokeWidth;
  const dash = dashArrayFor(layer.strokeDash, sw);
  const rx = Math.min(layer.radius, layer.w / 2, layer.h / 2);

  switch (layer.shape) {
    case "line":
      return (
        <line
          x1={0}
          x2={layer.w}
          y1={layer.h / 2}
          y2={layer.h / 2}
          stroke={layer.stroke ?? (typeof fill === "string" && fill !== "none" ? fill : "#111827")}
          strokeWidth={Math.max(1, sw || 2)}
          strokeDasharray={dash}
          strokeLinecap="round"
        />
      );
    case "ellipse":
      return (
        <ellipse
          cx={layer.w / 2}
          cy={layer.h / 2}
          rx={layer.w / 2}
          ry={layer.h / 2}
          fill={fill}
          stroke={stroke}
          strokeWidth={sw}
          strokeDasharray={dash}
        />
      );
    case "pill":
      return (
        <rect
          width={layer.w}
          height={layer.h}
          rx={Math.min(layer.w, layer.h) / 2}
          fill={fill}
          stroke={stroke}
          strokeWidth={sw}
          strokeDasharray={dash}
        />
      );
    case "diamond":
      return (
        <polygon
          points={`${layer.w / 2},0 ${layer.w},${layer.h / 2} ${layer.w / 2},${layer.h} 0,${layer.h / 2}`}
          fill={fill}
          stroke={stroke}
          strokeWidth={sw}
          strokeDasharray={dash}
          strokeLinejoin="round"
        />
      );
    case "star":
      return (
        <polygon
          points={starPolygonPoints(layer.w, layer.h, layer.points ?? 5, layer.innerRatio ?? 0.44)}
          fill={fill}
          stroke={stroke}
          strokeWidth={sw}
          strokeDasharray={dash}
          strokeLinejoin="round"
        />
      );
    case "burst":
      return (
        <polygon
          points={starPolygonPoints(layer.w, layer.h, layer.points ?? 16, layer.innerRatio ?? 0.8)}
          fill={fill}
          stroke={stroke}
          strokeWidth={sw}
          strokeDasharray={dash}
          strokeLinejoin="round"
        />
      );
    case "polygon":
      return (
        <polygon
          points={regularPolygonPoints(layer.w, layer.h, layer.sides ?? 6)}
          fill={fill}
          stroke={stroke}
          strokeWidth={sw}
          strokeDasharray={dash}
          strokeLinejoin="round"
        />
      );
    case "arch":
      return (
        <path
          d={archPathD(layer.w, layer.h)}
          fill={fill}
          stroke={stroke}
          strokeWidth={sw}
          strokeDasharray={dash}
        />
      );
    case "heart":
      return (
        <path
          d={heartPathD(layer.w, layer.h)}
          fill={fill}
          stroke={stroke}
          strokeWidth={sw}
          strokeDasharray={dash}
          strokeLinejoin="round"
        />
      );
    case "arrow":
      return (
        <path
          d={arrowPathD(layer.w, layer.h)}
          fill={fill}
          stroke={stroke}
          strokeWidth={sw}
          strokeDasharray={dash}
          strokeLinejoin="round"
        />
      );
    default:
      return (
        <rect
          width={layer.w}
          height={layer.h}
          rx={rx}
          fill={fill}
          stroke={stroke}
          strokeWidth={sw}
          strokeDasharray={dash}
        />
      );
  }
}

function TextLayerView({ l, shId }: { l: TextLayer; shId?: string }) {
  const { lines, step } = layoutText(l);
  const ax = l.align === "center" ? l.w / 2 : l.align === "right" ? l.w : 0;
  const anchor = l.align === "center" ? "middle" : l.align === "right" ? "end" : "start";
  const stack = fontStack(l.fontFamily);
  const pad = Math.max(0, l.bgPadding ?? 14);
  const totalTextH = Math.max(l.fontSize * 1.1, l.fontSize * 0.9 + Math.max(0, lines.length - 1) * step + l.fontSize * 0.25);

  return (
    <g filter={shId ? `url(#${shId})` : undefined}>
      {l.bgFill && (
        <rect
          x={-pad}
          y={-pad * 0.65}
          width={l.w + pad * 2}
          height={Math.max(l.h, totalTextH) + pad * 1.3}
          rx={l.bgRadius ?? 14}
          fill={l.bgFill}
          fillOpacity={l.bgOpacity ?? 1}
        />
      )}
      {lines.map((line, i) => {
        const baseline = baselineOf({ ...l, y: 0 }, step, i);
        const wLine = l.underline ? Math.max(line.width, textWidth(line.text, l)) : 0;
        const ux = l.align === "center" ? ax - wLine / 2 : l.align === "right" ? ax - wLine : 0;
        return (
          <g key={i}>
            <text
              x={ax}
              y={baseline}
              textAnchor={anchor}
              fill={l.color}
              stroke={l.stroke ?? undefined}
              strokeWidth={l.stroke ? Math.max(1, l.strokeWidth ?? 3) : undefined}
              paintOrder={l.stroke ? "stroke fill" : undefined}
              strokeLinejoin="round"
              fontFamily={stack}
              fontSize={l.fontSize}
              fontWeight={l.fontWeight}
              fontStyle={l.italic ? "italic" : undefined}
              letterSpacing={l.letterSpacing ? l.letterSpacing * l.fontSize : undefined}
            >
              {line.text}
            </text>
            {l.underline && wLine > 0 && (
              <line x1={ux} x2={ux + wLine} y1={baseline + l.fontSize * 0.14} y2={baseline + l.fontSize * 0.14} stroke={l.color} strokeWidth={Math.max(1.5, l.fontSize * 0.05)} />
            )}
          </g>
        );
      })}
    </g>
  );
}

/** One layer inside its own rotated bounding box. */
export function LayerNode({ l, uid }: { l: Layer; uid: string }) {
  if (l.hidden) return null;
  const tf = `translate(${l.x} ${l.y})${l.rotation ? ` rotate(${l.rotation} ${l.w / 2} ${l.h / 2})` : ""}`;
  const fltId = `${uid}-flt-${l.id}`;
  const needsFilter = !!l.shadow || (l.kind === "image" && hasActiveFilters(l.filters));
  const clipId = `${uid}-clip-${l.id}`;

  if (l.kind === "text") {
    return (
      <g transform={tf} opacity={l.opacity}>
        {l.shadow && (
          <defs>
            <LayerFilterDef id={fltId} shadow={l.shadow} />
          </defs>
        )}
        <TextLayerView l={l} shId={l.shadow ? fltId : undefined} />
      </g>
    );
  }

  if (l.kind === "shape") {
    const grdId = `${uid}-grd-${l.id}`;
    const gc = l.fillGradient ? angleCoords(l.fillGradient.angle) : null;
    return (
      <g transform={tf} opacity={l.opacity} filter={l.shadow ? `url(#${fltId})` : undefined}>
        {(l.shadow || (l.fillGradient && gc)) && (
          <defs>
            {l.shadow && <LayerFilterDef id={fltId} shadow={l.shadow} />}
            {l.fillGradient && gc && (
              <linearGradient id={grdId} x1={gc.x1} y1={gc.y1} x2={gc.x2} y2={gc.y2}>
                <stop offset="0%" stopColor={l.fillGradient.from} />
                <stop offset="100%" stopColor={l.fillGradient.to} />
              </linearGradient>
            )}
          </defs>
        )}
        {renderShapePrimitive(l, uid)}
      </g>
    );
  }

  if (l.kind === "emblem") {
    const size = Math.min(l.w, l.h);
    return (
      <g transform={tf} opacity={l.opacity} filter={l.shadow ? `url(#${fltId})` : undefined}>
        {l.shadow && (
          <defs>
            <LayerFilterDef id={fltId} shadow={l.shadow} />
          </defs>
        )}
        <svg x={(l.w - size) / 2} y={(l.h - size) / 2} width={size} height={size} viewBox="0 0 240 240">
          <g dangerouslySetInnerHTML={{ __html: motifInnerMarkup(l.motifKey, l.accent, l.secondary, `${uid}-${l.id}`, { halo: false }) }} />
        </svg>
      </g>
    );
  }

  if (l.kind === "qr") {
    const matrix = generateQrMatrix(l.value);
    const hasLabel = !!(l.label ?? "").trim();
    const labelH = hasLabel ? Math.max(16, Math.round(l.h * 0.14)) : 0;
    const boxSize = Math.max(40, Math.min(l.w, l.h - labelH));
    const pad = Math.max(6, Math.round(boxSize * 0.08));
    const cell = (boxSize - pad * 2) / matrix.size;
    const ox = (l.w - boxSize) / 2 + pad;
    const oy = (l.h - labelH - boxSize) / 2 + pad;
    const pathD = qrSvgPath(matrix, ox, oy, cell, !!l.roundedModules);
    return (
      <g transform={tf} opacity={l.opacity} filter={l.shadow ? `url(#${fltId})` : undefined}>
        {l.shadow && (
          <defs>
            <LayerFilterDef id={fltId} shadow={l.shadow} />
          </defs>
        )}
        <rect width={l.w} height={l.h} rx={Math.min(l.radius, l.w / 2, l.h / 2)} fill={l.bgColor} />
        <path d={pathD} fill={l.fgColor} />
        {hasLabel && (
          <text
            x={l.w / 2}
            y={l.h - Math.max(6, labelH * 0.25)}
            textAnchor="middle"
            fill={l.fgColor}
            fontFamily="Inter, sans-serif"
            fontSize={Math.max(11, Math.round(labelH * 0.62))}
            fontWeight={700}
            letterSpacing={0.5}
          >
            {l.label}
          </text>
        )}
      </g>
    );
  }

  // ImageLayer
  const pad = l.plate ? l.platePad : 0;
  const ix = pad;
  const iy = pad;
  const iw = Math.max(1, l.w - pad * 2);
  const ih = Math.max(1, l.h - pad * 2);
  const mask = l.clipMask && l.clipMask !== "none" ? l.clipMask : l.radius > 0 ? "rounded" : "none";
  const hasClip = mask !== "none";
  const fx = l.flipX ? -1 : 1;
  const fy = l.flipY ? -1 : 1;
  const flipTf = l.flipX || l.flipY ? `translate(${l.flipX ? l.w : 0} ${l.flipY ? l.h : 0}) scale(${fx} ${fy})` : undefined;

  return (
    <g transform={tf} opacity={l.opacity} filter={needsFilter ? `url(#${fltId})` : undefined}>
      {(hasClip || needsFilter) && (
        <defs>
          {needsFilter && <LayerFilterDef id={fltId} filters={l.filters} shadow={l.shadow} />}
          {hasClip && (
            <clipPath id={clipId}>
              {mask === "circle" && <ellipse cx={ix + iw / 2} cy={iy + ih / 2} rx={iw / 2} ry={ih / 2} />}
              {mask === "arch" && (
                <path transform={`translate(${ix} ${iy})`} d={archPathD(iw, ih)} />
              )}
              {mask === "star" && (
                <polygon transform={`translate(${ix} ${iy})`} points={starPolygonPoints(iw, ih, 5, 0.44)} />
              )}
              {mask === "diamond" && (
                <polygon
                  points={`${ix + iw / 2},${iy} ${ix + iw},${iy + ih / 2} ${ix + iw / 2},${iy + ih} ${ix},${iy + ih / 2}`}
                />
              )}
              {mask === "hexagon" && (
                <polygon transform={`translate(${ix} ${iy})`} points={regularPolygonPoints(iw, ih, 6)} />
              )}
              {mask === "rounded" && (
                <rect x={ix} y={iy} width={iw} height={ih} rx={l.radius > 0 ? Math.min(l.radius, iw / 2, ih / 2) : Math.min(iw, ih) * 0.14} />
              )}
            </clipPath>
          )}
        </defs>
      )}
      {l.plate && <rect width={l.w} height={l.h} rx={Math.min(l.h * 0.2, 14)} fill={l.plate} />}
      <g clipPath={hasClip ? `url(#${clipId})` : undefined}>
        <image
          href={l.src}
          x={ix}
          y={iy}
          width={iw}
          height={ih}
          preserveAspectRatio={l.fit === "cover" ? "xMidYMid slice" : "xMidYMid meet"}
          transform={flipTf}
        />
      </g>
    </g>
  );
}

/** Background rectangle: flat colour or linear gradient + optional Canva pattern overlay. */
export function BackgroundFill({ bg, w, h, uid }: { bg: Background; w: number; h: number; uid: string }) {
  const pat = bg.pattern && bg.pattern.kind !== "none" ? bg.pattern : null;
  const patId = `${uid}-pat`;
  const scale = Math.max(0.5, Math.min(3, pat?.scale ?? 1));
  const step = Math.round(36 * scale);

  const grad = bg.type === "gradient" ? angleCoords(bg.angle) : null;

  return (
    <>
      {(grad || pat) && (
        <defs>
          {bg.type === "gradient" && grad && (
            <linearGradient id={`${uid}-bg`} x1={grad.x1} y1={grad.y1} x2={grad.x2} y2={grad.y2}>
              <stop offset="0%" stopColor={bg.from} />
              <stop offset="100%" stopColor={bg.to} />
            </linearGradient>
          )}
          {pat && (
            <pattern id={patId} width={step} height={step} patternUnits="userSpaceOnUse">
              {pat.kind === "dots" && <circle cx={step / 2} cy={step / 2} r={Math.max(1.5, 2.2 * scale)} fill={pat.color} fillOpacity={pat.opacity} />}
              {pat.kind === "grid" && (
                <path d={`M ${step} 0 L 0 0 0 ${step}`} fill="none" stroke={pat.color} strokeOpacity={pat.opacity} strokeWidth={1.2} />
              )}
              {pat.kind === "diagonal" && (
                <path d={`M -${step / 4} ${step / 4} l ${step / 2} -${step / 2} M 0 ${step} l ${step} -${step} M ${(step * 3) / 4} ${step + step / 4} l ${step / 2} -${step / 2}`} fill="none" stroke={pat.color} strokeOpacity={pat.opacity} strokeWidth={1.5} />
              )}
              {pat.kind === "confetti" && (
                <>
                  <circle cx={step * 0.22} cy={step * 0.25} r={2.2 * scale} fill={pat.color} fillOpacity={pat.opacity} />
                  <rect x={step * 0.68} y={step * 0.18} width={5 * scale} height={2.4 * scale} rx={1} transform={`rotate(30 ${step * 0.7} ${step * 0.2})`} fill={pat.color} fillOpacity={pat.opacity} />
                  <polygon points={`${step * 0.45},${step * 0.65} ${step * 0.52},${step * 0.78} ${step * 0.38},${step * 0.78}`} fill={pat.color} fillOpacity={pat.opacity} />
                </>
              )}
            </pattern>
          )}
        </defs>
      )}
      <rect width={w} height={h} fill={bg.type === "gradient" ? `url(#${uid}-bg)` : bg.color} />
      {pat && <rect width={w} height={h} fill={`url(#${patId})`} />}
    </>
  );
}

/** Complete poster SVG rendered from a Design (thumbnails, preview, and high-res export). */
export function DesignSvg({
  design,
  uid,
  className,
  svgRef,
  outW,
  outH,
}: {
  design: Design;
  uid: string;
  className?: string;
  svgRef?: Ref<SVGSVGElement>;
  outW?: number;
  outH?: number;
}) {
  const { width: w, height: h, background, layers } = design;
  return (
    <svg
      ref={svgRef}
      xmlns="http://www.w3.org/2000/svg"
      viewBox={`0 0 ${outW ?? w} ${outH ?? h}`}
      className={className}
      role="img"
      aria-label="Poster design"
    >
      {outW && outH && (outW !== w || outH !== h) ? (
        <>
          <rect width={outW} height={outH} fill={background.type === "gradient" ? background.from : background.color} />
          <svg
            x={(outW - Math.min(outW, outH * (w / h))) / 2}
            y={(outH - Math.min(outH, outW / (w / h))) / 2}
            width={Math.min(outW, outH * (w / h))}
            height={Math.min(outH, outW / (w / h))}
            viewBox={`0 0 ${w} ${h}`}
          >
            <BackgroundFill bg={background} w={w} h={h} uid={uid} />
            {layers.map((l) => (
              <LayerNode key={l.id} l={l} uid={uid} />
            ))}
          </svg>
        </>
      ) : (
        <>
          <BackgroundFill bg={background} w={w} h={h} uid={uid} />
          {layers.map((l) => (
            <LayerNode key={l.id} l={l} uid={uid} />
          ))}
        </>
      )}
    </svg>
  );
}

/** Fonts referenced in the design (so export can load & embed only what is used). */
export const designFonts = (d: Design) => [
  ...new Set(d.layers.filter((l): l is TextLayer => l.kind === "text" && !l.hidden).map((l) => l.fontFamily)),
];
