import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Banknote, CalendarDays, CreditCard, FilterX, HandCoins, QrCode, ReceiptText, ScanBarcode, Smartphone, TrendingUp, XCircle } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate, useSearchParams } from "react-router-dom";

import { Button } from "@/components/ui/Button";
import { Badge, Card } from "@/components/ui/Card";
import { DataTable, Pagination, SearchInput, type Column } from "@/components/ui/DataTable";
import { Input, Select } from "@/components/ui/Form";
import { PageHeader } from "@/components/ui/PageHeader";
import { EmptyState } from "@/components/ui/States";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { useIsCounterUser } from "@/components/layout/counterMode";
import { useSession } from "@/features/auth/session";
import { useWorkStores } from "@/features/inventory/shared";
import { Money } from "@/features/purchasing/shared";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { formatCurrency, formatDateTime } from "@/lib/format";
import { useList } from "@/lib/useList";
import type { BillingCounter, POSInvoice, Paginated } from "@/types/api";

import { AnimatedMoney } from "@/features/analytics/charts";

import { InvoiceModal } from "./InvoiceView";

interface SalesSummary {
  bills: number;
  total: string;
  cancelled: number;
  cash: string;
  online: string;
  due: string;
  by_counter: { counter: string; counter_code: string; counter_name: string; store_name: string; bills: number; total: string }[];
  by_cashier: { cashier: string; name: string; bills: number; total: string }[];
}

type Period = "today" | "yesterday" | "week" | "month" | "lastMonth" | "custom";
type PayFilter = "" | "cash" | "online" | "upi" | "card" | "credit";

/** Local calendar date (not UTC), so "today" matches the counter's day in IST */
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

function periodRange(p: Period): [string, string] {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth();
  switch (p) {
    case "yesterday": {
      const d = new Date(y, m, now.getDate() - 1);
      return [iso(d), iso(d)];
    }
    case "week": {
      const monday = new Date(y, m, now.getDate() - ((now.getDay() + 6) % 7));
      return [iso(monday), iso(now)];
    }
    case "month":
      return [iso(new Date(y, m, 1)), iso(now)];
    case "lastMonth":
      return [iso(new Date(y, m - 1, 1)), iso(new Date(y, m, 0))];
    default:
      return [iso(now), iso(now)];
  }
}

const PAY_ICON: Record<string, typeof Banknote> = { cash: Banknote, upi: QrCode, card: CreditCard, other: Smartphone };

export function SalesPage() {
  const { t, i18n } = useTranslation();
  const session = useSession();
  const navigate = useNavigate();
  const stores = useWorkStores();
  const counterUser = useIsCounterUser();
  const [period, setPeriod] = useState<Period>("today");
  const [[dateFrom, dateTo], setRange] = useState(periodRange("today"));
  const [payment, setPayment] = useState<PayFilter>("");
  const [status, setStatus] = useState("");
  const [counter, setCounter] = useState("");
  const [cashier, setCashier] = useState("");
  const [open, setOpen] = useState<POSInvoice | null>(null);
  // Deep link from IMEI search: /sales?invoice=<id> opens that bill
  const [searchParams, setSearchParams] = useSearchParams();
  const linkedInvoice = searchParams.get("invoice");
  useEffect(() => {
    if (!linkedInvoice) return;
    api<POSInvoice>(`/sales/invoices/${linkedInvoice}/`)
      .then(setOpen)
      .catch(() => {})
      .finally(() => setSearchParams({}, { replace: true }));
  }, [linkedInvoice, setSearchParams]);
  // Owners/managers see every counter; a counter user's API results are already limited to their own bills.
  const seesAll = session.can("shift.view_all");

  const filters = { status, date_from: dateFrom, date_to: dateTo, payment, counter, cashier };
  const list = useList<POSInvoice>(session.key("sales-invoices"), "/sales/invoices/", { filters });
  // Totals follow every filter; the server keeps the counter cards listing every counter
  const summaryFilters = { status, date_from: dateFrom, date_to: dateTo, payment, counter, cashier };
  const summary = useQuery({
    queryKey: session.key("sales-invoices", "summary", summaryFilters, list.search),
    queryFn: () => api<SalesSummary>("/sales/invoices/summary/", { query: { ...summaryFilters, search: list.search || undefined } }),
    placeholderData: keepPreviousData,
  });
  // Every counter (not just those with sales), so a quiet counter can still be picked
  const counters = useQuery({
    queryKey: session.key("counters", "all"),
    queryFn: () => api<Paginated<BillingCounter>>("/counters/", { query: { page_size: 200 } }),
    enabled: seesAll,
    staleTime: 300_000,
  });
  const storeName = (id: string) => stores.find((st) => st.id === id)?.name ?? "";
  const data = list.query.data;
  const s = summary.data;
  const total = Number(s?.total ?? 0);
  const openById = async (id: string) => setOpen(await api<POSInvoice>(`/sales/invoices/${id}/`));

  const choosePeriod = (p: Period) => {
    setPeriod(p);
    if (p !== "custom") setRange(periodRange(p));
  };
  const filtered = period !== "today" || payment || status || counter || cashier || list.search;
  const clearAll = () => {
    choosePeriod("today");
    setPayment("");
    setStatus("");
    setCounter("");
    setCashier("");
    list.setSearch("");
  };

  const columns: Column<POSInvoice>[] = [
    {
      key: "number",
      header: t("sales.number"),
      sortKey: "number",
      cell: (i) => (
        <div>
          <span className="font-mono text-[13px] font-medium">{i.number}</span>
          <p className="text-xs text-muted">{t("customers.itemsCount", { count: i.items.length })}</p>
        </div>
      ),
    },
    { key: "date", header: t("sales.date"), sortKey: "billed_at", cell: (i) => <span className="text-muted">{formatDateTime(i.billed_at, i18n.language)}</span> },
    {
      key: "customer",
      header: t("sales.customer"),
      cell: (i) =>
        i.customer_name || i.customer_phone ? (
          <div className="flex items-center gap-2">
            <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-brand-50 text-[11px] font-bold text-brand-800">
              {(i.customer_name || "?").slice(0, 1).toUpperCase()}
            </span>
            <div className="min-w-0">
              <p className="truncate">{i.customer_name || t("sales.walkIn")}</p>
              {i.customer_phone && <p className="font-mono text-xs text-muted">{i.customer_phone}</p>}
            </div>
          </div>
        ) : (
          <span className="text-muted">{t("sales.walkIn")}</span>
        ),
    },
    {
      key: "counter",
      header: t("sales.counterCashier"),
      cell: (i) => (
        <div>
          <span className="rounded bg-surface px-1.5 py-0.5 font-mono text-xs">{i.counter_code}</span>
          <p className="mt-0.5 text-xs text-muted">{i.cashier_name || "—"}</p>
        </div>
      ),
    },
    {
      key: "payment",
      header: t("sales.payment"),
      cell: (i) => (
        <div className="flex flex-wrap gap-1">
          {i.payments
            .filter((p) => p.status !== "refunded" || i.status === "cancelled")
            .map((p) => {
              const Icon = PAY_ICON[p.method] ?? Smartphone;
              return (
                <span key={p.id} className="inline-flex items-center gap-1 rounded-full border border-line px-2 py-0.5 text-[11px] font-medium uppercase">
                  <Icon className="size-3" aria-hidden /> {p.method}
                </span>
              );
            })}
          {Number(i.credit_total) > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full border border-danger-600/30 bg-danger-50 px-2 py-0.5 text-[11px] font-medium text-danger-700">
              <HandCoins className="size-3" aria-hidden /> {t("sales.due")}
            </span>
          )}
        </div>
      ),
    },
    {
      key: "total",
      header: t("sales.amount"),
      sortKey: "grand_total",
      className: "text-right",
      headerClassName: "text-right",
      cell: (i) => (
        <div>
          <span className="font-semibold"><Money value={i.grand_total} /></span>
          {Number(i.credit_total) > 0 && i.status === "completed" && (
            <p className="text-xs font-semibold text-danger-700">{t("sales.due")} <Money value={i.credit_total} /></p>
          )}
        </div>
      ),
    },
    {
      key: "status",
      header: t("common.status"),
      cell: (i) =>
        i.revised_to ? (
          <Badge tone="warning">{t("sales.revised")}</Badge>
        ) : (
          <span className="inline-flex items-center gap-1.5">
            <StatusBadge status={i.status} />
            {i.revised_from && <span className="text-[11px] text-muted">{t("sales.corrected")}</span>}
          </span>
        ),
    },
  ];

  return (
    <>
      <PageHeader
        title={t("sales.title")}
        description={t("sales.subtitle")}
        actions={counterUser && <Button icon={<ScanBarcode className="size-4" />} onClick={() => navigate("/pos")}>{t("nav.pos")}</Button>}
      />

      {/* Filters: one row above everything they scope; period first */}
      <div className="mb-4 space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <Chips
            icon={<CalendarDays className="size-3.5" />}
            value={period}
            onChange={choosePeriod}
            options={(["today", "yesterday", "week", "month", "lastMonth", "custom"] as Period[]).map((p) => ({ value: p, label: t(`sales.period.${p}`) }))}
          />
          {period === "custom" && (
            <div className="flex animate-fade-up items-center gap-1.5">
              <Input type="date" aria-label={t("sales.from")} value={dateFrom} max={dateTo} onChange={(e) => e.target.value && setRange([e.target.value, dateTo])} className="h-9 w-40" />
              <span className="text-muted">–</span>
              <Input type="date" aria-label={t("sales.to")} value={dateTo} min={dateFrom} max={iso(new Date())} onChange={(e) => e.target.value && setRange([dateFrom, e.target.value])} className="h-9 w-40" />
            </div>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Chips
            value={payment}
            onChange={setPayment}
            options={[
              { value: "" as PayFilter, label: t("sales.pay.all") },
              { value: "cash" as PayFilter, label: t("sales.pay.cash"), icon: <Banknote className="size-3.5" /> },
              { value: "online" as PayFilter, label: t("sales.pay.online"), icon: <Smartphone className="size-3.5" /> },
              { value: "upi" as PayFilter, label: "UPI", icon: <QrCode className="size-3.5" /> },
              { value: "card" as PayFilter, label: t("sales.pay.card"), icon: <CreditCard className="size-3.5" /> },
              { value: "credit" as PayFilter, label: t("sales.pay.credit"), icon: <HandCoins className="size-3.5" /> },
            ]}
          />
          <SearchInput value={list.search} onChange={list.setSearch} className="w-full max-w-[14rem]" />
          {seesAll && (
            <Select aria-label={t("sales.counter")} value={counter} onChange={(e) => setCounter(e.target.value)} className="h-9 w-auto">
              <option value="">{t("sales.allCounters")}</option>
              {counters.data?.results.map((c) => (
                <option key={c.id} value={c.id}>
                  {storeName(c.store)} · {c.name} ({c.code}){!c.is_active ? ` — ${t("common.inactive")}` : ""}
                </option>
              ))}
            </Select>
          )}
          {seesAll && (s?.by_cashier.length ?? 0) > 0 && (
            <Select aria-label={t("sales.cashier")} value={cashier} onChange={(e) => setCashier(e.target.value)} className="h-9 w-auto">
              <option value="">{t("sales.allCashiers")}</option>
              {s?.by_cashier.map((c) => <option key={c.cashier} value={c.cashier}>{c.name}</option>)}
            </Select>
          )}
          <Select aria-label={t("common.status")} value={status} onChange={(e) => setStatus(e.target.value)} className="h-9 w-auto">
            <option value="">{t("sales.allStatuses")}</option>
            {(["completed", "cancelled"] as const).map((x) => <option key={x} value={x}>{t(`status.${x}`)}</option>)}
          </Select>
          {filtered && (
            <Button variant="ghost" size="sm" icon={<FilterX className="size-4" />} onClick={clearAll}>{t("sales.clearFilters")}</Button>
          )}
        </div>
      </div>

      {/* Headline numbers */}
      <div className={cn("mb-4 grid gap-3 transition-opacity sm:grid-cols-2 lg:grid-cols-[1.5fr_1fr_1fr_1fr]", summary.isFetching && "opacity-70")}>
        <div className="relative animate-fade-up overflow-hidden rounded-xl bg-gradient-to-br from-brand-800 via-brand-700 to-brand-500 p-5 text-white shadow-card sm:col-span-2 lg:col-span-1 lg:row-span-2">
          <div className="pointer-events-none absolute inset-0 animate-shimmer bg-gradient-to-r from-transparent via-white/10 to-transparent" />
          <div className="relative">
            <p className="flex items-center gap-1.5 text-sm text-white/85"><TrendingUp className="size-4" /> {t("sales.total")}</p>
            <AnimatedMoney value={total} className="mt-2 block text-4xl font-bold tracking-tight sm:text-5xl" />
            <p className="mt-2 text-sm text-white/85">
              {t("sales.billsSummary", { count: s?.bills ?? 0 })} · {t("sales.avgBill")} {formatCurrency(s?.bills ? total / s.bills : 0, i18n.language)}
            </p>
            {s && s.cancelled > 0 && (
              <p className="mt-3 inline-flex items-center gap-1 rounded-full bg-white/15 px-2.5 py-0.5 text-xs">
                <XCircle className="size-3.5" /> {t("sales.cancelledCount", { count: s.cancelled })}
              </p>
            )}
          </div>
        </div>
        <StatTile delay={60} icon={<Banknote className="size-4" />} tone="bg-emerald-50 text-emerald-700" label={t("sales.pay.cash")} value={Number(s?.cash ?? 0)} share={total ? Number(s?.cash ?? 0) / total : 0} />
        <StatTile delay={120} icon={<Smartphone className="size-4" />} tone="bg-sky-50 text-sky-700" label={t("sales.pay.online")} value={Number(s?.online ?? 0)} share={total ? Number(s?.online ?? 0) / total : 0} />
        <StatTile delay={180} icon={<HandCoins className="size-4" />} tone="bg-danger-50 text-danger-700" label={t("sales.pay.credit")} value={Number(s?.due ?? 0)} share={total ? Number(s?.due ?? 0) / total : 0} />
        <div className="animate-fade-up rounded-xl border border-line bg-white p-4 shadow-card sm:col-span-2 lg:col-span-3" style={{ "--delay": "240ms" } as React.CSSProperties}>
          <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-muted uppercase"><ReceiptText className="size-3.5" /> {t("sales.byCounter")}</p>
          {s && s.by_counter.length > 0 ? (
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {s.by_counter.map((c) => {
                const share = total ? Number(c.total) / total : 0;
                const active = counter === c.counter;
                return (
                  <button
                    key={c.counter}
                    type="button"
                    disabled={!seesAll}
                    onClick={() => setCounter(active ? "" : c.counter)}
                    className={cn(
                      "rounded-lg border p-2.5 text-left transition-all hover:-translate-y-0.5 hover:shadow-card",
                      active ? "border-brand-500 bg-brand-50" : "border-line",
                    )}
                  >
                    <div className="flex items-baseline justify-between gap-2">
                      <p className="truncate text-[13px] font-semibold">{c.counter_name} <span className="font-mono text-xs text-muted">{c.counter_code}</span></p>
                      <span className="text-[13px] font-bold"><Money value={c.total} /></span>
                    </div>
                    <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface">
                      <div className="h-full rounded-full bg-brand-600 transition-[width] duration-700 ease-out" style={{ width: `${Math.round(share * 100)}%` }} />
                    </div>
                    <p className="mt-1 text-[11px] text-muted">{c.store_name} · {t("sales.billsSummary", { count: c.bills })} · {Math.round(share * 100)}%</p>
                  </button>
                );
              })}
            </div>
          ) : (
            <p className="text-[13px] text-muted">{t("sales.noCounterSales")}</p>
          )}
        </div>
      </div>

      <Card className="animate-fade-up overflow-hidden">
        <DataTable
          caption={t("sales.title")}
          columns={columns}
          rows={data?.results}
          rowKey={(i) => i.id}
          loading={list.query.isFetching}
          error={list.query.error}
          onRetry={() => list.query.refetch()}
          sort={list.sort}
          onSortChange={list.setSort}
          onRowClick={setOpen}
          empty={<EmptyState title={t("sales.empty")} />}
          footer={data && <Pagination page={list.page} pageSize={list.pageSize} count={data.count} onPageChange={list.setPage} />}
        />
      </Card>

      {open && <InvoiceModal key={open.id} invoice={open} onClose={() => setOpen(null)} onOpenNumber={openById} />}
    </>
  );
}

function Chips<T extends string>({ value, onChange, options, icon }: { value: T; onChange: (v: T) => void; options: { value: T; label: string; icon?: ReactNode }[]; icon?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-1 rounded-xl border border-line bg-white p-1 shadow-card">
      {icon && <span className="px-1.5 text-muted">{icon}</span>}
      {options.map((o) => (
        <button
          key={o.value || "all"}
          type="button"
          aria-pressed={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            "inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium transition-all",
            value === o.value ? "bg-ink text-white shadow-sm" : "text-muted hover:bg-surface hover:text-ink",
          )}
        >
          {o.icon}
          {o.label}
        </button>
      ))}
    </div>
  );
}

function StatTile({ label, value, share, icon, tone, delay }: { label: string; value: number; share: number; icon: ReactNode; tone: string; delay: number }) {
  const { t } = useTranslation();
  return (
    <div className="animate-fade-up rounded-xl border border-line bg-white p-4 shadow-card transition-shadow hover:shadow-pop" style={{ "--delay": `${delay}ms` } as React.CSSProperties}>
      <div className="flex items-center justify-between">
        <p className="text-xs font-semibold text-muted uppercase">{label}</p>
        <span className={cn("flex size-7 items-center justify-center rounded-lg", tone)}>{icon}</span>
      </div>
      <AnimatedMoney value={value} className="mt-1.5 block text-xl font-bold" />
      <div className="mt-2 h-1 overflow-hidden rounded-full bg-surface">
        <div className="h-full rounded-full bg-ink/70 transition-[width] duration-700 ease-out" style={{ width: `${Math.round(share * 100)}%` }} />
      </div>
      <p className="mt-1 text-[11px] text-muted">{t("sales.shareOfSales", { pct: Math.round(share * 100) })}</p>
    </div>
  );
}
