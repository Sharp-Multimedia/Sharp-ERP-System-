/** Locale-aware display formatting. Values stay numeric/ISO in state and on the wire. */

const LOCALES: Record<string, string> = { en: "en-IN", mr: "mr-IN", hi: "hi-IN" };

export const toLocale = (lang: string) => LOCALES[lang] ?? "en-IN";

/** Money arrives from the API as a decimal string; never do arithmetic on the formatted value. */
export function formatCurrency(value: string | number, lang: string, currency = "INR") {
  const n = typeof value === "string" ? Number(value) : value;
  return new Intl.NumberFormat(toLocale(lang), { style: "currency", currency }).format(n);
}

export function formatNumber(value: number, lang: string) {
  return new Intl.NumberFormat(toLocale(lang)).format(value);
}

export function formatDateTime(iso: string | null | undefined, lang: string) {
  if (!iso) return "—";
  return new Intl.DateTimeFormat(toLocale(lang), {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(iso));
}

export function formatDate(iso: string | null | undefined, lang: string) {
  if (!iso) return "—";
  return new Intl.DateTimeFormat(toLocale(lang), { dateStyle: "medium" }).format(new Date(iso));
}
