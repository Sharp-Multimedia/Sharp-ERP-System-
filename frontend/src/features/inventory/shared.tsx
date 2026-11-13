import { useTranslation } from "react-i18next";

import { Field, Select } from "@/components/ui/Form";
import { useSession } from "@/features/auth/session";
import { localName } from "@/features/catalog/api";
import { formatNumber } from "@/lib/format";
import type { ProductBrief } from "@/types/api";

/** Stores the user can work in, for document pickers. */
export function useWorkStores() {
  const session = useSession();
  return session.membership?.stores ?? [];
}

export function StoreSelect({
  value,
  onChange,
  label,
  exclude,
  perm,
}: {
  value: string;
  onChange: (v: string) => void;
  label: string;
  exclude?: string;
  /** Only list stores where the user holds this permission. */
  perm?: string;
}) {
  const stores = useWorkStores().filter((s) => s.id !== exclude && (!perm || s.permissions.includes(perm)));
  return (
    <Field label={label} required>
      {(p) => (
        <Select {...p} value={value} onChange={(e) => onChange(e.target.value)}>
          <option value="" disabled>
            —
          </option>
          {stores.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </Select>
      )}
    </Field>
  );
}

export function ProductCell({ product }: { product: ProductBrief }) {
  const { i18n } = useTranslation();
  const name = localName(product, i18n.language);
  return (
    <div className="min-w-0">
      <p className="truncate font-medium">{name}</p>
      <p className="font-mono text-xs text-muted">{product.sku}</p>
    </div>
  );
}

/** Quantity with unit, locale-formatted; trailing zeros removed. */
export function Qty({ value, unit, signed = false }: { value: string | number; unit?: string; signed?: boolean }) {
  const { i18n } = useTranslation();
  const n = Number(value);
  const text = formatNumber(n, i18n.language);
  return (
    <span className="tabular whitespace-nowrap">
      {signed && n > 0 ? "+" : ""}
      {text}
      {unit && <span className="ml-1 text-xs text-muted">{unit}</span>}
    </span>
  );
}

export function isExpired(date: string | null) {
  return !!date && new Date(date) < new Date(new Date().toDateString());
}

export function daysUntil(date: string) {
  return Math.round((new Date(date).getTime() - new Date(new Date().toDateString()).getTime()) / 86_400_000);
}
