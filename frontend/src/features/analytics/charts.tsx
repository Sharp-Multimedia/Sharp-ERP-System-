import { useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/cn";
import { formatCurrency } from "@/lib/format";

/**
 * Hand-built SVG charts following the dataviz rules: one series, brand hue (#b0161d, validated
 * against the white surface), thin columns with a 4px rounded data-end, hairline grid, per-mark
 * hover tooltip, and every value also reachable in a table.
 */
const MARK = "var(--color-brand-700)";
const MARK_HOVER = "var(--color-brand-500)";

/** ₹1,23,456 -> "₹1.2L"; for axis ticks only (tooltips and tables show full values) */
export function compactInr(n: number) {
  const a = Math.abs(n);
  if (a >= 1e7) return `₹${(n / 1e7).toFixed(a >= 1e8 ? 0 : 1)}Cr`;
  if (a >= 1e5) return `₹${(n / 1e5).toFixed(a >= 1e6 ? 0 : 1)}L`;
  if (a >= 1e3) return `₹${(n / 1e3).toFixed(a >= 1e4 ? 0 : 1)}K`;
  return `₹${Math.round(n)}`;
}

function niceMax(v: number) {
  // Empty chart: 0 / 5 / 10 instead of 0 / 0.5 / 1, which rounded to "₹0, ₹1, ₹1".
  if (v <= 0) return 10;
  const p = 10 ** Math.floor(Math.log10(v));
  const n = v / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p;
}

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.floor(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width] as const;
}

export interface ColumnDatum {
  key: string;
  label: string; // axis label (may be blank to thin labels)
  title: string; // full label for tooltip/table
  value: number;
  detail?: string; // secondary tooltip line, e.g. "12 bills"
}

/** Single-series column chart with hover tooltip. */
export function ColumnChart({
  data,
  height = 200,
  format,
  caption,
  axisFormat = compactInr,
}: {
  data: ColumnDatum[];
  height?: number;
  format: (n: number) => string;
  caption: string;
  /** Y-axis tick labels; rupees by default. */
  axisFormat?: (n: number) => string;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const pad = { top: 12, right: 8, bottom: 22, left: 48 };
  const max = niceMax(Math.max(0, ...data.map((d) => d.value)));
  const innerW = Math.max(0, width - pad.left - pad.right);
  const innerH = height - pad.top - pad.bottom;
  const band = data.length ? innerW / data.length : 0;
  const barW = Math.max(2, Math.min(24, band - 2)); // capped at 24px; >= 2px surface gap between touching bars
  const y = (v: number) => pad.top + innerH - (v / max) * innerH;
  const ticks = [0, max / 2, max];
  const h = hover !== null ? data[hover] : null;

  return (
    <div ref={ref} className="relative" onPointerLeave={() => setHover(null)}>
      {width > 0 && (
        <svg width={width} height={height} role="img" aria-label={caption}>
          {ticks.map((tk) => (
            <g key={tk}>
              <line x1={pad.left} x2={width - pad.right} y1={y(tk)} y2={y(tk)} stroke="var(--color-line)" strokeWidth={1} />
              <text x={pad.left - 6} y={y(tk)} dy="0.32em" textAnchor="end" className="fill-[var(--color-muted)] text-[10px] tabular">
                {axisFormat(tk)}
              </text>
            </g>
          ))}
          {data.map((d, i) => {
            const x = pad.left + i * band + (band - barW) / 2;
            const top = y(d.value);
            const bh = pad.top + innerH - top;
            const r = Math.min(4, barW / 2, bh);
            return (
              <g key={d.key}>
                {bh > 0 && (
                  // 4px rounded data-end, square at the baseline
                  <path
                    d={`M${x},${top + bh}V${top + r}Q${x},${top} ${x + r},${top}H${x + barW - r}Q${x + barW},${top} ${x + barW},${top + r}V${top + bh}Z`}
                    fill={hover === i ? MARK_HOVER : MARK}
                    className="animate-grow-y transition-[fill]"
                    style={{ "--delay": `${Math.min(i * 40, 600)}ms` } as React.CSSProperties}
                  />
                )}
                {/* Hit target: the whole band, taller than the mark */}
                <rect
                  x={pad.left + i * band}
                  y={pad.top}
                  width={band}
                  height={innerH}
                  fill="transparent"
                  tabIndex={0}
                  aria-label={`${d.title}: ${format(d.value)}`}
                  onPointerEnter={() => setHover(i)}
                  onFocus={() => setHover(i)}
                  onBlur={() => setHover(null)}
                />
                {d.label && (
                  <text x={pad.left + i * band + band / 2} y={height - 6} textAnchor="middle" className="fill-[var(--color-muted)] text-[10px]">
                    {d.label}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      )}
      {h && hover !== null && (
        <div
          className="pointer-events-none absolute z-10 -translate-x-1/2 rounded-md border border-line bg-white px-2.5 py-1.5 text-xs shadow-pop"
          style={{ left: Math.min(Math.max(pad.left + hover * band + band / 2, 70), width - 70), top: 0 }}
        >
          <p className="font-semibold tabular text-ink">{format(h.value)}</p>
          <p className="text-muted">{h.title}</p>
          {h.detail && <p className="text-muted">{h.detail}</p>}
        </div>
      )}
    </div>
  );
}

export interface BarDatum {
  key: string;
  label: ReactNode;
  value: number;
  valueLabel: string;
  sub?: string;
}

/** Ranked horizontal bars (HTML): label left, value at the bar tip. */
export function BarList({ data, empty }: { data: BarDatum[]; empty: string }) {
  const max = Math.max(0, ...data.map((d) => d.value));
  if (!data.length) return <p className="py-6 text-center text-[13px] text-muted">{empty}</p>;
  return (
    <ul className="space-y-2.5">
      {data.map((d) => (
        <li key={d.key} className="grid grid-cols-[minmax(0,9rem)_1fr] items-center gap-3 text-[13px] sm:grid-cols-[minmax(0,12rem)_1fr]">
          <div className="min-w-0">
            <p className="truncate font-medium text-ink">{d.label}</p>
            {d.sub && <p className="truncate text-xs text-muted">{d.sub}</p>}
          </div>
          <div className="flex items-center gap-2" title={d.valueLabel}>
            <div className="h-3 rounded-r-[4px] bg-[var(--color-brand-700)]" style={{ width: `${max ? Math.max(1.5, (d.value / max) * 82) : 0}%` }} />
            <span className="shrink-0 tabular text-xs font-semibold text-ink">{d.valueLabel}</span>
          </div>
        </li>
      ))}
    </ul>
  );
}

/** Chart card with a "show as table" toggle so no value is hover-only. */
export function ChartCard({ title, subtitle, children, table, className }: { title: string; subtitle?: string; children: ReactNode; table?: ReactNode; className?: string }) {
  const { t } = useTranslation();
  const [asTable, setAsTable] = useState(false);
  return (
    <section className={cn("rounded-lg border border-line bg-white p-4 shadow-card", className)}>
      <header className="mb-3 flex items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold">{title}</h2>
          {subtitle && <p className="text-xs text-muted">{subtitle}</p>}
        </div>
        {table && (
          <button type="button" onClick={() => setAsTable((v) => !v)} className="shrink-0 text-xs font-medium text-brand-700 hover:underline">
            {asTable ? t("analytics.showChart") : t("analytics.showTable")}
          </button>
        )}
      </header>
      {asTable && table ? <div className="max-h-72 overflow-y-auto">{table}</div> : children}
    </section>
  );
}

export function SimpleTable({ head, rows }: { head: string[]; rows: ReactNode[][] }) {
  return (
    <table className="w-full text-left text-[13px]">
      <thead>
        <tr className="border-b border-line text-xs text-muted uppercase">
          {head.map((h, i) => <th key={h} className={cn("py-1.5", i > 0 && "text-right")}>{h}</th>)}
        </tr>
      </thead>
      <tbody>
        {rows.map((r, ri) => (
          <tr key={ri} className="border-b border-line/60 last:border-0">
            {r.map((c, ci) => <td key={ci} className={cn("py-1.5 tabular", ci > 0 && "text-right")}>{c}</td>)}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Animates a number from its previous value to the new one; jumps straight there under reduced motion. */
export function useCountUp(target: number, ms = 700) {
  // Starts at 0 so numbers count up when a page first opens
  const [value, setValue] = useState(0);
  const from = useRef(0);
  useEffect(() => {
    const start = from.current;
    if (start === target || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      from.current = target;
      setValue(target);
      return;
    }
    let raf = 0;
    const t0 = performance.now();
    const tick = (now: number) => {
      const k = Math.min(1, (now - t0) / ms);
      setValue(start + (target - start) * (1 - (1 - k) ** 3));
      if (k < 1) raf = requestAnimationFrame(tick);
      else from.current = target;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, ms]);
  return value;
}


export function AnimatedMoney({ value, className }: { value: number; className?: string }) {
  const { i18n } = useTranslation();
  const v = useCountUp(value);
  return <span className={cn("tabular", className)}>{formatCurrency(v, i18n.language)}</span>;
}


/** Any number counting up (integers or decimals with `format`). */
export function AnimatedNumber({ value, format = (n) => String(Math.round(n)), className }: { value: number; format?: (n: number) => string; className?: string }) {
  const v = useCountUp(value);
  return <span className={cn("tabular", className)}>{format(v)}</span>;
}

/** False on the first frame, true right after: lets bars animate from 0 to their width on mount. */
export function useAppear(delayMs = 60) {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const id = window.setTimeout(() => setShown(true), delayMs);
    return () => window.clearTimeout(id);
  }, [delayMs]);
  return shown;
}
