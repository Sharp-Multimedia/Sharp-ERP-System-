import { useQuery } from "@tanstack/react-query";
import { Search, Smartphone } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";

import { Badge, Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/Form";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/States";
import { useSession } from "@/features/auth/session";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { useDebounced } from "@/lib/useList";

interface SerialHit {
  serial: string;
  product: string;
  product_name: string;
  sku: string;
  store: string;
  status: "sellable" | "quarantine" | "damaged" | "sold" | "out";
  received_at: string | null;
  invoice_id: string | null;
  invoice_number: string | null;
  sold_at: string | null;
  customer: string | null;
  warranty_months: number;
}

const addMonths = (iso: string, m: number) => {
  const d = new Date(iso);
  d.setMonth(d.getMonth() + m);
  return d;
};

/** IMEI / serial lookup: where a unit is, or who bought it and whether it is still under warranty. */
export function SerialSearchTab() {
  const { t, i18n } = useTranslation();
  const session = useSession();
  const [q, setQ] = useState("");
  const term = useDebounced(q.trim());
  const res = useQuery({
    queryKey: session.key("inventory", "serials", term),
    queryFn: () => api<{ results: SerialHit[] }>("/inventory/serials/", { query: { q: term } }),
    enabled: term.length >= 4,
  });
  const tone = { sellable: "success", quarantine: "warning", damaged: "danger", sold: "info", out: "neutral" } as const;

  return (
    <Card>
      <div className="border-b border-line px-4 py-3">
        <label className="relative block max-w-md">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" aria-hidden />
          <Input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("serials.searchPlaceholder")} className="pl-9 font-mono" aria-label={t("serials.searchPlaceholder")} />
        </label>
      </div>
      {term.length < 4 ? (
        <EmptyState title={t("serials.searchTitle")} hint={t("serials.searchHint")} />
      ) : res.isPending ? (
        <LoadingState />
      ) : res.isError ? (
        <ErrorState error={res.error} onRetry={() => res.refetch()} />
      ) : res.data.results.length === 0 ? (
        <EmptyState title={t("serials.noMatch")} />
      ) : (
        <ul className="divide-y divide-line">
          {res.data.results.map((h) => {
            const until = h.sold_at && h.warranty_months ? addMonths(h.sold_at, h.warranty_months) : null;
            const inWarranty = until ? until.getTime() >= Date.now() : false;
            return (
              <li key={`${h.serial}-${h.store}`} className="flex flex-wrap items-start gap-x-6 gap-y-2 px-4 py-3 text-[13px]">
                <div className="flex min-w-[14rem] items-start gap-2">
                  <Smartphone className="mt-0.5 size-4 shrink-0 text-info-700" />
                  <div>
                    <p className="font-mono font-semibold">{h.serial}</p>
                    <Link to={`/products/${h.product}`} className="text-muted hover:text-brand-800">
                      {h.product_name} · <span className="font-mono text-xs">{h.sku}</span>
                    </Link>
                  </div>
                </div>
                <div>
                  <Badge tone={tone[h.status]}>{t(`serials.status.${h.status}`)}</Badge>
                  <p className="mt-1 text-xs text-muted">{h.store}{h.received_at && ` · ${t("serials.received", { date: formatDate(h.received_at, i18n.language) })}`}</p>
                </div>
                {h.invoice_number && (
                  <div>
                    <Link to={`/sales?invoice=${h.invoice_id}`} className="font-semibold text-brand-700 hover:underline">{h.invoice_number}</Link>
                    <p className="text-xs text-muted">{[h.sold_at && formatDate(h.sold_at, i18n.language), h.customer].filter(Boolean).join(" · ")}</p>
                  </div>
                )}
                {until && (
                  <div>
                    <Badge tone={inWarranty ? "success" : "neutral"}>{inWarranty ? t("serials.inWarranty") : t("serials.warrantyOver")}</Badge>
                    <p className="mt-1 text-xs text-muted">{t("serials.warrantyUntil", { date: formatDate(until.toISOString(), i18n.language) })}</p>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
