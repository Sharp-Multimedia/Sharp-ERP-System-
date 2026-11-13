import { useTranslation } from "react-i18next";

import { cn } from "@/lib/cn";

/** One IMEI / serial number per line. Scanners usually press Enter after each code, which adds the next line. */
export function parseSerials(text: string) {
  return text
    .split(/[\n,;]+/)
    .map((s) => s.trim().toUpperCase().replace(/\s+/g, ""))
    .filter(Boolean);
}

export function serialsProblem(text: string, expected: number): "count" | "duplicate" | null {
  const list = parseSerials(text);
  if (new Set(list).size !== list.length) return "duplicate";
  if (!Number.isInteger(expected) || list.length !== expected) return "count";
  return null;
}

export function SerialInput({
  value,
  onChange,
  expected,
  className,
}: {
  value: string;
  onChange: (v: string) => void;
  expected: number;
  className?: string;
}) {
  const { t } = useTranslation();
  const count = parseSerials(value).length;
  const problem = serialsProblem(value, expected);
  return (
    <div className={cn("min-w-[13rem]", className)}>
      <textarea
        aria-label={t("serials.label")}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        rows={Math.min(Math.max(expected || 1, 2), 6)}
        placeholder={t("serials.placeholder")}
        aria-invalid={!!problem}
        className={cn(
          "w-full rounded-md border bg-white px-2 py-1.5 font-mono text-xs leading-5 focus:border-brand-500 focus:outline-none",
          problem ? "border-danger-600/60" : "border-line-strong",
        )}
      />
      <p className={cn("mt-0.5 text-[11px]", problem ? "text-danger-700" : "text-success-700")}>
        {problem === "duplicate" ? t("serials.duplicate") : t("serials.count", { count, expected: Number.isInteger(expected) ? expected : "?" })}
      </p>
    </div>
  );
}
