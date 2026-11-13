import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { ArrowDownRight, ArrowUpRight } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { Card, CardBody } from "@/components/ui/Card";
import { Input, Select } from "@/components/ui/Form";
import { PageHeader } from "@/components/ui/PageHeader";
import { ErrorState, LoadingState } from "@/components/ui/States";
import { useSession } from "@/features/auth/session";
import { useWorkStores } from "@/features/inventory/shared";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { formatCurrency } from "@/lib/format";

import { BarList, ChartCard, ColumnChart, SimpleTable } from "./charts";

interface Analytics {
  date_from: string;
  date_to: string;
  kpis: Record<string, string | number>;
  daily: { date: string; sales: string; bills: number }[];
  hourly: { hour: number; sales: string; bills: number }[];
  weekday: { weekday: number; sales: string; bills: number }[];
  payments: { method: string; amount: string; count: number }[];
  top_products: { product: string; name: string; unit: string; quantity: string; sales: string; bills: number }[];
  categories: { name: string; sales: string }[];
  counters: { counter: string; code: string; store: string; sales: string; bills: number }[];
  cashiers: { name: string; sales: string; bills: number }[];
  top_customers: { id: string; name: string; phone: string; sales: string; bills: number }[];
}

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const daysAgo = (n: number) => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return iso(d);
};

type Preset = "today" | "7d" | "30d" | "month" | "lastMonth" | "custom";

function presetRange(p: Preset): [string, string] {
  const now = new Date();
  switch (p) {
    case "today":
      return [iso(now), iso(now)];
    case "7d":
      return [daysAgo(6), iso(now)];
    case "month":
      return [iso(new Date(now.getFullYear(), now.getMonth(), 1)), iso(now)];
    case "lastMonth":
      return [iso(new Date(now.getFullYear(), now.getMonth() - 1, 1)), iso(new Date(now.getFullYear(), now.getMonth(), 0))];
    default:
      return [daysAgo(29), iso(now)];
  }
}

export function AnalyticsPage() {
  const { t, i18n } = useTranslation();
  const session = useSession();
  const stores = useWorkStores().filter((s) => s.permissions.includes("report.view"));
  const [preset, setPreset] = useState<Preset>("30d");
  const [[from, to], setRange] = useState(presetRange("30d"));
  const [store, setStore] = useState("");
  const q = useQuery({
    queryKey: session.key("analytics", from, to, store),
    queryFn: () => api<Analytics>("/sales/analytics/", { query: { date_from: from, date_to: to, store: store || undefined } }),
    placeholderData: keepPreviousData, // refetch keeps the frame
  });
  const money = (n: number | string) => formatCurrency(Number(n), i18n.language);
  const choose = (p: Preset) => {
    setPreset(p);
    if (p !== "custom") setRange(presetRange(p));
  };

  const d = q.data;
  const k = d?.kpis;
  const n = (key: string) => Number(k?.[key] ?? 0);
  const longRange = (d?.daily.length ?? 0) > 31;

  return (
    <>
      <PageHeader title={t("analytics.title")} description={t("analytics.subtitle")} />

      {/* Filters: one row above everything they scope; date range first */}
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap gap-1 rounded-lg border border-line bg-white p-1">
          {(["today", "7d", "30d", "month", "lastMonth", "custom"] as Preset[]).map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => choose(p)}
              className={cn("rounded-md px-2.5 py-1 text-xs font-medium", preset === p ? "bg-ink text-white" : "text-muted hover:bg-surface")}
            >
              {t(`analytics.preset.${p}`)}
            </button>
          ))}
        </div>
        {preset === "custom" && (
          <>
            <Input type="date" aria-label={t("sales.from")} value={from} max={to} onChange={(e) => e.target.value && setRange([e.target.value, to])} className="h-9 w-40" />
            <Input type="date" aria-label={t("sales.to")} value={to} min={from} max={iso(new Date())} onChange={(e) => e.target.value && setRange([from, e.target.value])} className="h-9 w-40" />
          </>
        )}
        {stores.length > 1 && (
          <Select aria-label={t("shell.store")} value={store} onChange={(e) => setStore(e.target.value)} className="h-9 w-auto">
            <option value="">{t("hr.allStores")}</option>
            {stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </Select>
        )}
      </div>

      {q.isPending ? (
        <LoadingState />
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : d && k && (
        <div className={cn("space-y-4 transition-opacity", q.isFetching && "opacity-60")}>
          {/* Hero + KPI tiles */}
          <div className="grid gap-3 lg:grid-cols-[1.4fr_3fr]">
            <Card>
              <CardBody>
                <p className="text-xs text-muted">{t("analytics.netSales")}</p>
                <p className="mt-1 text-5xl font-semibold tracking-tight">{money(n("sales"))}</p>
                <Delta now={n("sales")} prev={n("prev_sales")} label={t("analytics.vsPrevious")} />
              </CardBody>
            </Card>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Tile label={t("analytics.bills")} value={String(n("bills"))} extra={<Delta now={n("bills")} prev={n("prev_bills")} small />} />
              <Tile label={t("analytics.avgBill")} value={money(n("avg_bill"))} />
              <Tile label={t("analytics.grossMargin")} value={money(n("gross_margin"))} extra={<span className="text-xs text-muted">{k.margin_pct}% {t("analytics.ofTaxable")}</span>} />
              <Tile label={t("analytics.gst")} value={money(n("gst"))} />
              <Tile label={t("analytics.customers")} value={String(n("customers"))} extra={<span className="text-xs text-muted">{t("analytics.newCustomers", { count: n("new_customers") })}</span>} />
              <Tile label={t("analytics.walkIn")} value={String(n("walk_in_bills"))} />
              <Tile label={t("analytics.creditOutstanding")} value={money(n("credit_outstanding"))} extra={<span className="text-xs text-muted">{t("analytics.givenInPeriod", { amount: money(n("credit_given")) })}</span>} />
              <Tile label={t("analytics.cancelled")} value={String(n("cancelled_bills"))} extra={<span className="text-xs text-muted">{money(n("cancelled_value"))}</span>} />
            </div>
          </div>

          <ChartCard
            title={t("analytics.salesTrend")}
            subtitle={t("analytics.salesTrendHelp")}
            table={<SimpleTable head={[t("hr.date"), t("analytics.bills"), t("analytics.sales")]} rows={d.daily.map((r) => [r.date, r.bills, money(r.sales)])} />}
          >
            <ColumnChart
              caption={t("analytics.salesTrend")}
              format={money}
              data={d.daily.map((r, i) => {
                const dt = new Date(`${r.date}T00:00:00`);
                const every = longRange ? 14 : d.daily.length > 14 ? 5 : 1;
                return {
                  key: r.date,
                  label: i % every === 0 || i === d.daily.length - 1 ? dt.toLocaleDateString(i18n.language, { day: "numeric", month: "short" }) : "",
                  title: dt.toLocaleDateString(i18n.language, { weekday: "short", day: "numeric", month: "short", year: "numeric" }),
                  value: Number(r.sales),
                  detail: t("analytics.billsCount", { count: r.bills }),
                };
              })}
            />
          </ChartCard>

          <div className="grid gap-4 lg:grid-cols-2">
            <ChartCard
              title={t("analytics.byHour")}
              subtitle={t("analytics.byHourHelp")}
              table={<SimpleTable head={[t("analytics.hour"), t("analytics.bills"), t("analytics.sales")]} rows={d.hourly.filter((h) => h.bills).map((h) => [`${h.hour}:00`, h.bills, money(h.sales)])} />}
            >
              <ColumnChart
                caption={t("analytics.byHour")}
                format={money}
                height={180}
                data={d.hourly.map((h) => ({
                  key: String(h.hour),
                  label: h.hour % 3 === 0 ? String(h.hour) : "",
                  title: `${h.hour}:00 – ${h.hour + 1}:00`,
                  value: Number(h.sales),
                  detail: t("analytics.billsCount", { count: h.bills }),
                }))}
              />
            </ChartCard>
            <ChartCard
              title={t("analytics.byWeekday")}
              table={<SimpleTable head={[t("analytics.day"), t("analytics.bills"), t("analytics.sales")]} rows={d.weekday.map((w) => [t(`hr.weekday.${w.weekday}`), w.bills, money(w.sales)])} />}
            >
              <ColumnChart
                caption={t("analytics.byWeekday")}
                format={money}
                height={180}
                data={d.weekday.map((w) => ({
                  key: String(w.weekday),
                  label: t(`hr.weekdayShort.${w.weekday}`),
                  title: t(`hr.weekday.${w.weekday}`),
                  value: Number(w.sales),
                  detail: t("analytics.billsCount", { count: w.bills }),
                }))}
              />
            </ChartCard>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <ChartCard title={t("analytics.topProducts")} subtitle={t("analytics.byRevenue")}>
              <BarList
                empty={t("analytics.noData")}
                data={d.top_products.map((p) => ({
                  key: p.product,
                  label: p.name,
                  sub: `${Number(p.quantity)} ${p.unit} · ${t("analytics.billsCount", { count: p.bills })}`,
                  value: Number(p.sales),
                  valueLabel: money(p.sales),
                }))}
              />
            </ChartCard>
            <ChartCard title={t("analytics.categories")} subtitle={t("analytics.byRevenue")}>
              <BarList empty={t("analytics.noData")} data={d.categories.map((c) => ({ key: c.name, label: c.name, value: Number(c.sales), valueLabel: money(c.sales) }))} />
            </ChartCard>
            <ChartCard title={t("analytics.payments")}>
              <BarList
                empty={t("analytics.noData")}
                data={d.payments.map((p) => {
                  const total = d.payments.reduce((a, x) => a + Number(x.amount), 0);
                  return {
                    key: p.method,
                    label: t(`analytics.method.${p.method}`, { defaultValue: p.method.toUpperCase() }),
                    sub: total ? `${Math.round((Number(p.amount) / total) * 100)}%` : undefined,
                    value: Number(p.amount),
                    valueLabel: money(p.amount),
                  };
                })}
              />
            </ChartCard>
            <ChartCard title={t("analytics.counters")}>
              <BarList
                empty={t("analytics.noData")}
                data={d.counters.map((c) => ({ key: `${c.store}-${c.code}`, label: c.counter, sub: `${c.store} · ${t("analytics.billsCount", { count: c.bills })}`, value: Number(c.sales), valueLabel: money(c.sales) }))}
              />
            </ChartCard>
            <ChartCard title={t("analytics.cashiers")}>
              <BarList
                empty={t("analytics.noData")}
                data={d.cashiers.map((c) => ({ key: c.name, label: c.name, sub: t("analytics.billsCount", { count: c.bills }), value: Number(c.sales), valueLabel: money(c.sales) }))}
              />
            </ChartCard>
            <ChartCard title={t("analytics.topCustomers")}>
              {d.top_customers.length ? (
                <SimpleTable
                  head={[t("customers.customer"), t("analytics.bills"), t("analytics.sales")]}
                  rows={d.top_customers.map((c) => [
                    <span key="n"><span className="font-medium">{c.name}</span><span className="block font-mono text-xs text-muted">{c.phone}</span></span>,
                    c.bills,
                    money(c.sales),
                  ])}
                />
              ) : (
                <p className="py-6 text-center text-[13px] text-muted">{t("analytics.noData")}</p>
              )}
            </ChartCard>
          </div>
        </div>
      )}
    </>
  );
}

function Tile({ label, value, extra }: { label: string; value: string; extra?: React.ReactNode }) {
  return (
    <Card>
      <CardBody className="px-3 py-3">
        <p className="text-xs text-muted">{label}</p>
        <p className="mt-0.5 text-lg font-semibold">{value}</p>
        {extra}
      </CardBody>
    </Card>
  );
}

/** Signed change vs the previous period of the same length; up is good for sales and bills. */
function Delta({ now, prev, label, small }: { now: number; prev: number; label?: string; small?: boolean }) {
  if (!prev) return label ? <p className="mt-1 text-xs text-muted">{label}: —</p> : null;
  const pct = ((now - prev) / prev) * 100;
  const up = pct >= 0;
  const Icon = up ? ArrowUpRight : ArrowDownRight;
  return (
    <p className={cn("mt-1 inline-flex items-center gap-0.5 font-medium", small ? "text-xs" : "text-sm", up ? "text-success-700" : "text-danger-700")}>
      <Icon className="size-3.5" aria-hidden />
      {up ? "+" : "−"}
      {Math.abs(pct).toFixed(1)}%{label && <span className="ml-1 font-normal text-muted">{label}</span>}
    </p>
  );
}
