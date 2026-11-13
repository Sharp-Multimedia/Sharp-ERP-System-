import { useQuery } from "@tanstack/react-query";
import { Users } from "lucide-react";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { useSession } from "@/features/auth/session";
import { Money } from "@/features/purchasing/shared";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { useDebounced } from "@/lib/useList";
import type { Customer, Paginated } from "@/types/api";

type FieldName = "phone" | "name";

/** "+919876543210" -> "9876543210" (what cashiers type) */
const localMobile = (phone: string) => phone.replace(/^\+91(?=\d{10}$)/, "");

/**
 * POS customer mobile + name inputs with suggestions from saved customers.
 * Typing 2+ characters in either box searches; picking a suggestion fills both.
 */
export function CustomerLookup({
  phone,
  name,
  onChange,
  size = "sm",
}: {
  phone: string;
  name: string;
  onChange: (phone: string, name: string) => void;
  /** "lg": stacked, full-width, easy-to-read fields (POS side panel) */
  size?: "sm" | "lg";
}) {
  const { t } = useTranslation();
  const session = useSession();
  const [active, setActive] = useState<FieldName | null>(null);
  const [highlight, setHighlight] = useState(0);
  const blurTimer = useRef<number | undefined>(undefined);

  // Phone searches by digits only so "98765 43210" still matches the stored +91 number
  const raw = active === "phone" ? phone.replace(/\D/g, "") : active === "name" ? name.trim() : "";
  const q = useDebounced(raw, 200);
  const enabled = q.length >= 2 && session.can("customer.view");
  const results = useQuery({
    queryKey: session.key("customers", "lookup", q),
    queryFn: () => api<Paginated<Customer>>("/customers/", { query: { search: q, page_size: 6, is_active: "true" } }),
    enabled,
    staleTime: 30_000,
  });
  const options = enabled ? results.data?.results ?? [] : [];
  const open = active !== null && options.length > 0;

  const pick = (c: Customer) => {
    onChange(localMobile(c.phone), c.name);
    setActive(null);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!open) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setHighlight((h) => (h + 1) % options.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setHighlight((h) => (h - 1 + options.length) % options.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      pick(options[Math.min(highlight, options.length - 1)]);
    } else if (e.key === "Escape") {
      setActive(null);
    }
  };

  const focus = (f: FieldName) => {
    window.clearTimeout(blurTimer.current);
    setActive(f);
    setHighlight(0);
  };
  // Delay so a click on a suggestion lands before the list closes
  const blur = () => {
    blurTimer.current = window.setTimeout(() => setActive(null), 150);
  };

  const lg = size === "lg";
  const input = lg
    ? "w-full rounded-lg border border-line-strong bg-white px-3 h-11 text-[15px] outline-none transition focus:border-brand-500 focus:ring-2 focus:ring-brand-500/15"
    : "w-1/2 rounded-lg border border-line bg-white px-2 py-1 text-xs outline-none focus:border-brand-500";

  return (
    <div className={cn("relative", lg ? "flex flex-col gap-2" : "flex items-center gap-2")}>
      {!lg && <Users className="size-4 shrink-0 text-muted" />}
      <input
        type="tel"
        value={phone}
        onChange={(e) => {
          onChange(e.target.value, name);
          focus("phone");
        }}
        onFocus={() => focus("phone")}
        onBlur={blur}
        onKeyDown={onKeyDown}
        placeholder={t("pos.customerMobile")}
        aria-autocomplete="list"
        aria-expanded={open && active === "phone"}
        className={cn(input, "font-mono")}
      />
      <input
        type="text"
        value={name}
        onChange={(e) => {
          onChange(phone, e.target.value);
          focus("name");
        }}
        onFocus={() => focus("name")}
        onBlur={blur}
        onKeyDown={onKeyDown}
        placeholder={t("pos.customerName")}
        aria-autocomplete="list"
        aria-expanded={open && active === "name"}
        className={input}
      />

      {open && (
        <ul role="listbox" className={cn("absolute top-full right-0 z-30 mt-1 max-h-64 overflow-y-auto rounded-lg border border-line bg-white py-1 shadow-pop", lg ? "left-0" : "left-6")}>
          {options.map((c, idx) => (
            <li key={c.id} role="option" aria-selected={idx === highlight}>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onMouseEnter={() => setHighlight(idx)}
                onClick={() => pick(c)}
                className={cn("flex w-full items-center justify-between gap-3 px-3 py-1.5 text-left text-xs", idx === highlight && "bg-brand-50")}
              >
                <span className="min-w-0">
                  <span className="block truncate font-semibold text-zinc-900">{c.name}</span>
                  <span className="font-mono text-muted">{localMobile(c.phone) || "—"}</span>
                </span>
                <span className="shrink-0 text-right text-[11px] text-muted">
                  {t("pos.customerBills", { count: c.bills })}
                  {Number(c.balance) > 0 && (
                    <span className="block font-semibold text-danger-700">
                      {t("customers.due")} <Money value={c.balance} />
                    </span>
                  )}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
