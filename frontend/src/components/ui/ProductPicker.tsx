import { useQuery } from "@tanstack/react-query";
import { Search } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { localName } from "@/features/catalog/api";
import { useSession } from "@/features/auth/session";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { useDebounced } from "@/lib/useList";
import type { Paginated, Product } from "@/types/api";

/**
 * Searchable product combobox (name, SKU, barcode, Marathi/Hindi name).
 * Keyboard: arrows to move, Enter to pick. A scanner's Enter picks an exact barcode match.
 */
export function ProductPicker({
  onPick,
  placeholder,
  autoFocus,
  className,
  excludeIds = [],
}: {
  onPick: (p: Product) => void;
  placeholder?: string;
  autoFocus?: boolean;
  className?: string;
  excludeIds?: string[];
}) {
  const { t, i18n } = useTranslation();
  const session = useSession();
  const [term, setTerm] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const debounced = useDebounced(term.trim(), 200);
  const listId = useId();
  const box = useRef<HTMLDivElement>(null);

  const results = useQuery({
    queryKey: session.key("products", "picker", debounced),
    queryFn: () => api<Paginated<Product>>("/products/", { query: { search: debounced, status: "active", page_size: 12 } }),
    enabled: debounced.length > 0,
    staleTime: 30_000,
  });
  const items = (results.data?.results ?? []).filter((p) => !excludeIds.includes(p.id));

  useEffect(() => setActive(0), [debounced]);
  useEffect(() => {
    const close = (e: MouseEvent) => box.current && !box.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  const pick = (p: Product) => {
    onPick(p);
    setTerm("");
    setOpen(false);
  };

  return (
    <div ref={box} className={cn("relative", className)}>
      <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-subtle" aria-hidden />
      <input
        role="combobox"
        aria-expanded={open && items.length > 0}
        aria-controls={listId}
        aria-autocomplete="list"
        autoFocus={autoFocus}
        value={term}
        placeholder={placeholder ?? t("picker.searchProducts")}
        onChange={(e) => {
          setTerm(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setActive((i) => Math.min(i + 1, items.length - 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActive((i) => Math.max(i - 1, 0));
          } else if (e.key === "Enter") {
            e.preventDefault();
            const exact = items.find((p) => p.sku.toLowerCase() === term.trim().toLowerCase() || p.barcodes.some((b) => b.barcode === term.trim()));
            const chosen = exact ?? items[active];
            if (chosen) pick(chosen);
          } else if (e.key === "Escape") {
            setOpen(false);
          }
        }}
        className="h-9 w-full rounded-md border border-line-strong bg-white pr-3 pl-9 text-sm placeholder:text-subtle hover:border-subtle focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20 focus:outline-none"
      />
      {open && debounced && (
        <ul id={listId} role="listbox" className="absolute z-30 mt-1 max-h-72 w-full overflow-y-auto rounded-md border border-line bg-white py-1 shadow-pop">
          {results.isFetching && items.length === 0 && <li className="px-3 py-2 text-[13px] text-muted">{t("common.loading")}</li>}
          {!results.isFetching && items.length === 0 && <li className="px-3 py-2 text-[13px] text-muted">{t("common.noResults")}</li>}
          {items.map((p, i) => (
            <li
              key={p.id}
              role="option"
              aria-selected={i === active}
              onMouseEnter={() => setActive(i)}
              onMouseDown={(e) => {
                e.preventDefault();
                pick(p);
              }}
              className={cn("flex cursor-pointer items-center justify-between gap-3 px-3 py-2 text-[13px]", i === active && "bg-brand-50")}
            >
              <span className="min-w-0">
                <span className="block truncate font-medium">{localName(p, i18n.language)}</span>
                <span className="font-mono text-xs text-muted">{p.sku}</span>
              </span>
              <span className="text-xs whitespace-nowrap text-muted">{p.base_unit_code}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
