import { useId } from "react";

import { cn } from "@/lib/cn";

/**
 * Sharp ERP System logo: the red triangle with the white arrow, drawn inline so it
 * stays crisp at every size, plus a live-text wordmark. PNG copies for emails,
 * structured data and app icons live in public/brand/.
 */
export const LOGO_SRC = "/brand/sharp-logo.png";
export const LOGO_MARK_SRC = "/brand/sharp-logo-mark.png";

export function BrandMark({ className }: { className?: string }) {
  const id = useId().replace(/:/g, "");
  return (
    <svg viewBox="0 0 100 100" className={cn("shrink-0", className)} aria-hidden="true">
      <defs>
        <linearGradient id={`sharp-g-${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#E53935" />
          <stop offset="1" stopColor="#B0161D" />
        </linearGradient>
      </defs>
      <polygon
        points="50,9 93,88 7,88"
        fill={`url(#sharp-g-${id})`}
        stroke={`url(#sharp-g-${id})`}
        strokeWidth="11"
        strokeLinejoin="round"
      />
      <polygon points="50,42 70,79 50,69 30,79" fill="#fff" stroke="#fff" strokeWidth="3" strokeLinejoin="round" />
    </svg>
  );
}

export function BrandLogo({
  className,
  compact = false,
}: {
  className?: string;
  /** Collapsed sidebar: only the mark, in a small square box. */
  compact?: boolean;
}) {
  if (compact) {
    return (
      <span role="img" aria-label="Sharp ERP System" className={cn("inline-flex", className)}>
        <BrandMark className="size-9" />
      </span>
    );
  }

  return (
    <span
      role="img"
      aria-label="Sharp ERP System"
      className={cn("inline-flex items-center gap-2 select-none", className)}
    >
      <BrandMark className="size-9" />
      <span className="flex flex-col leading-none">
        <span className="text-[22px] font-bold tracking-tight text-ink">Sharp</span>
        <span className="mt-0.5 text-[9.5px] font-semibold tracking-[0.28em] text-brand-700">ERP SYSTEM</span>
      </span>
    </span>
  );
}
