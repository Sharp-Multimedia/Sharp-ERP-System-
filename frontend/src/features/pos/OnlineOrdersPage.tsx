import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bike, Check, Clock, Copy, ExternalLink, MapPin, Phone, ReceiptText, ScanBarcode, Store, XCircle } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";

import { Button } from "@/components/ui/Button";
import { PageHeader } from "@/components/ui/PageHeader";
import { EmptyState, ErrorState, LoadingState, errorMessage } from "@/components/ui/States";
import { useToast } from "@/components/ui/Toast";
import { useIsCounterUser } from "@/components/layout/counterMode";
import { useSession } from "@/features/auth/session";
import { Money } from "@/features/purchasing/shared";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { formatDateTime } from "@/lib/format";
import type { Paginated } from "@/types/api";

/** The customer website for this business, on the same host the staff app is running on (works locally too). */
function ShopLinkActions() {
  const { t } = useTranslation();
  const session = useSession();
  const toast = useToast();
  const slug = session.membership?.organization.slug;
  if (!slug) return null;
  const url = `${window.location.origin}/shop/${slug}`;
  return (
    <>
      <Button
        variant="secondary"
        icon={<Copy className="size-4" />}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(url);
            toast.success(t("onlineOrders.shopLinkCopied", { url }));
          } catch {
            window.prompt(t("onlineOrders.copyShopLink"), url);
          }
        }}
      >
        {t("onlineOrders.copyShopLink")}
      </Button>
      <Button icon={<ExternalLink className="size-4" />} onClick={() => window.open(url, "_blank", "noopener")}>
        {t("onlineOrders.openShop")}
      </Button>
    </>
  );
}

export type OnlineStatus = "placed" | "confirmed" | "ready" | "out_for_delivery" | "completed" | "cancelled";

export interface StaffOnlineOrder {
  id: string;
  number: string;
  status: OnlineStatus;
  fulfilment: "pickup" | "delivery";
  store: string;
  store_name: string;
  customer: string;
  customer_name: string;
  customer_phone: string;
  address: string;
  note: string;
  items_total: string;
  history: { status: OnlineStatus; at: string; by: string }[];
  invoice: string | null;
  cancel_reason: string;
  created_at: string;
  items: { product: string; name: string; unit: string; quantity: string; rate: string; amount: string }[];
}

const TABS = ["open", "placed", "confirmed", "ready", "out_for_delivery", "completed", "cancelled"] as const;
const TONE: Record<OnlineStatus, string> = {
  placed: "bg-sky-50 text-sky-700 ring-sky-200",
  confirmed: "bg-indigo-50 text-indigo-700 ring-indigo-200",
  ready: "bg-amber-50 text-amber-800 ring-amber-200",
  out_for_delivery: "bg-brand-50 text-brand-800 ring-brand-200",
  completed: "bg-success-50 text-success-700 ring-success-700/20",
  cancelled: "bg-danger-50 text-danger-700 ring-danger-600/20",
};
/** The one obvious next step for each status */
const NEXT: Partial<Record<OnlineStatus, (o: StaffOnlineOrder) => OnlineStatus>> = {
  placed: () => "confirmed",
  confirmed: () => "ready",
  ready: (o) => (o.fulfilment === "delivery" ? "out_for_delivery" : "completed"),
  out_for_delivery: () => "completed",
};

export function OnlineOrdersPage() {
  const { t, i18n } = useTranslation();
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const navigate = useNavigate();
  const [tab, setTab] = useState<(typeof TABS)[number]>("open");
  const counterUser = useIsCounterUser();
  const counts = useQuery({ queryKey: session.key("online-orders", "counts"), queryFn: () => api<Record<string, number>>("/online-orders/counts/"), refetchInterval: 30_000 });
  const orders = useQuery({
    queryKey: session.key("online-orders", tab),
    queryFn: () => api<Paginated<StaffOnlineOrder>>("/online-orders/", { query: { status: tab, page_size: 100 } }),
    refetchInterval: 30_000,
  });
  // A soft chime when a new order arrives while this page is open
  const seen = useRef<number | null>(null);
  useEffect(() => {
    const placed = counts.data?.placed ?? 0;
    if (seen.current !== null && placed > seen.current) {
      toast.success(t("onlineOrders.newOrder"));
      try {
        const ctx = new AudioContext();
        [880, 1175].forEach((f, i) => {
          const o = ctx.createOscillator();
          const g = ctx.createGain();
          o.frequency.value = f;
          g.gain.setValueAtTime(0.12, ctx.currentTime + i * 0.15);
          g.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + i * 0.15 + 0.25);
          o.connect(g).connect(ctx.destination);
          o.start(ctx.currentTime + i * 0.15);
          o.stop(ctx.currentTime + i * 0.15 + 0.25);
        });
      } catch {
        /* audio blocked until the user interacts */
      }
    }
    seen.current = placed;
  }, [counts.data, t, toast]);

  const move = useMutation({
    mutationFn: ({ o, status, reason }: { o: StaffOnlineOrder; status: OnlineStatus; reason?: string }) =>
      api<StaffOnlineOrder>(`/online-orders/${o.id}/status/`, { method: "POST", body: { status, reason } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: session.key("online-orders") }),
    onError: (e) => toast.error(errorMessage(e, t)),
  });
  const open = Object.entries(counts.data ?? {}).filter(([k]) => !["completed", "cancelled"].includes(k)).reduce((a, [, n]) => a + n, 0);

  return (
    <>
      <PageHeader title={t("onlineOrders.title")} description={t("onlineOrders.subtitle")} actions={<ShopLinkActions />} />
      <div className="mb-4 flex flex-wrap gap-1 rounded-xl border border-line bg-white p-1 shadow-card">
        {TABS.map((k) => {
          const n = k === "open" ? open : counts.data?.[k] ?? 0;
          return (
            <button
              key={k}
              type="button"
              onClick={() => setTab(k)}
              className={cn("inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition", tab === k ? "bg-ink text-white" : "text-muted hover:bg-surface")}
            >
              {t(`onlineOrders.tab.${k}`)}
              {n > 0 && <span className={cn("rounded-full px-1.5 text-[10px]", tab === k ? "bg-white/20" : k === "placed" ? "animate-pulse bg-sky-100 text-sky-700" : "bg-surface")}>{n}</span>}
            </button>
          );
        })}
      </div>

      {orders.isPending ? (
        <LoadingState />
      ) : orders.isError ? (
        <ErrorState error={orders.error} onRetry={() => orders.refetch()} />
      ) : orders.data.results.length === 0 ? (
        <EmptyState title={t("onlineOrders.empty")} />
      ) : (
        <div className="grid gap-3 lg:grid-cols-2 2xl:grid-cols-3">
          {orders.data.results.map((o, i) => {
            const next = NEXT[o.status]?.(o);
            const final = o.status === "completed" || o.status === "cancelled";
            return (
              <article key={o.id} className={cn("flex animate-fade-up flex-col rounded-xl border bg-white shadow-card", o.status === "placed" ? "border-sky-300 ring-2 ring-sky-100" : "border-line")} style={{ "--delay": `${Math.min(i, 9) * 40}ms` } as React.CSSProperties}>
                <header className="flex items-start justify-between gap-2 border-b border-line px-4 py-3">
                  <div>
                    <p className="flex items-center gap-2 font-mono text-sm font-bold">
                      {o.number}
                      <span className={cn("rounded-full px-2 py-0.5 font-sans text-[10px] font-bold ring-1", TONE[o.status])}>{t(`portal.status.${o.status}`)}</span>
                    </p>
                    <p className="mt-0.5 flex items-center gap-1 text-xs text-muted"><Clock className="size-3" /> {formatDateTime(o.created_at, i18n.language)}</p>
                  </div>
                  <span className={cn("inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold", o.fulfilment === "delivery" ? "bg-brand-50 text-brand-800" : "bg-surface text-ink")}>
                    {o.fulfilment === "delivery" ? <Bike className="size-3.5" /> : <Store className="size-3.5" />}
                    {t(o.fulfilment === "delivery" ? "portal.cart.delivery" : "portal.cart.pickup")}
                  </span>
                </header>
                <div className="space-y-2 px-4 py-3 text-[13px]">
                  <p className="flex items-center justify-between gap-2">
                    <span className="font-semibold">{o.customer_name}</span>
                    <a href={`tel:${o.customer_phone}`} className="inline-flex items-center gap-1 font-mono text-xs text-brand-700"><Phone className="size-3" /> {o.customer_phone}</a>
                  </p>
                  {o.address && <p className="flex items-start gap-1 text-xs text-muted"><MapPin className="mt-0.5 size-3 shrink-0" /> {o.address}</p>}
                  {o.note && <p className="rounded-md bg-amber-50 px-2 py-1 text-xs text-amber-900">“{o.note}”</p>}
                  <ul className="max-h-40 divide-y divide-line overflow-y-auto rounded-lg border border-line">
                    {o.items.map((it) => (
                      <li key={it.product} className="flex justify-between gap-2 px-2.5 py-1.5 text-xs">
                        <span className="min-w-0 truncate">{it.name}</span>
                        <span className="shrink-0 font-semibold tabular">{Number(it.quantity)} {it.unit}</span>
                      </li>
                    ))}
                  </ul>
                  <p className="flex justify-between font-semibold"><span>{t("onlineOrders.estimate")}</span><Money value={o.items_total} /></p>
                  {o.cancel_reason && <p className="text-xs text-danger-700">{o.cancel_reason}</p>}
                </div>
                {!final && (
                  <footer className="mt-auto flex flex-wrap gap-2 border-t border-line px-4 py-3">
                    {!o.invoice && counterUser && (
                      <Button size="sm" icon={<ScanBarcode className="size-4" />} onClick={() => navigate("/pos", { state: { onlineOrder: o } })}>
                        {t("onlineOrders.billInPos")}
                      </Button>
                    )}
                    {next && (
                      <Button size="sm" variant="secondary" icon={<Check className="size-4" />} loading={move.isPending && move.variables?.o.id === o.id} onClick={() => move.mutate({ o, status: next })}>
                        {t(`onlineOrders.to.${next}`)}
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="ghost"
                      icon={<XCircle className="size-4" />}
                      onClick={() => {
                        const reason = window.prompt(t("onlineOrders.cancelReason"));
                        if (reason !== null) move.mutate({ o, status: "cancelled", reason });
                      }}
                    >
                      {t("common.cancel")}
                    </Button>
                  </footer>
                )}
                {o.invoice && <p className="flex items-center gap-1 border-t border-line px-4 py-2 text-xs text-success-700"><ReceiptText className="size-3.5" /> {t("onlineOrders.billed")}</p>}
              </article>
            );
          })}
        </div>
      )}
    </>
  );
}
