import { CalendarClock, CreditCard, Building2, IndianRupee, Mail, MessageCircle, Phone, Receipt, Store, TrendingUp, UserPlus, Users } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { Badge } from "@/components/ui/Card";
import { AnimatedMoney, AnimatedNumber, BarList, ChartCard, ColumnChart, compactInr, SimpleTable } from "@/features/analytics/charts";
import { Money } from "@/features/purchasing/shared";
import { cn } from "@/lib/cn";
import { formatDate } from "@/lib/format";

export interface PlatformSummary {
  businesses: number;
  active_businesses: number;
  suspended_businesses: number;
  stores: number;
  counters: number;
  users: number;
  today_bills: number;
  today_sales: string;
  month_bills: number;
  month_sales: string;
  trialing: number;
  paying: number;
  past_due: number;
  cancelled: number;
  mrr: string;
  signups_this_month: number;
  signups_last_month: number;
  plans: { plan: string; count: number }[];
  trials_ending: { id: string; name: string; owner_name: string; phone: string; email: string; trial_ends_at: string; days_left: number | null }[];
  signups: { date: string; count: number }[];
  sales_trend: { date: string; bills: number; total: string }[];
  top_businesses: { id: string; name: string; bills: number; total: string }[];
  recent_signups: { id: string; name: string; created_at: string; plan: string; status: string }[];
}

/** Super-admin dashboard: platform health at a glance, above the businesses table. */
export function PlatformOverview({ s, onOpen }: { s: PlatformSummary; onOpen: (id: string) => void }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const shortDay = (iso: string) => new Date(iso + "T00:00:00").toLocaleDateString(lang === "en" ? "en-IN" : lang, { day: "numeric", month: "short" });

  const salesData = s.sales_trend.map((d, i) => ({
    key: d.date,
    label: i % 2 === 0 ? shortDay(d.date) : "",
    title: shortDay(d.date),
    value: Number(d.total),
    detail: t("platform.billsCount", { count: d.bills }),
  }));
  const signupData = s.signups.map((d, i) => ({
    key: d.date,
    label: i % 5 === 0 ? shortDay(d.date) : "",
    title: shortDay(d.date),
    value: d.count,
    detail: t("platform.newBusinesses", { count: d.count }),
  }));
  const signupDelta = s.signups_this_month - s.signups_last_month;
  const totalSubs = s.trialing + s.paying + s.past_due + s.cancelled;
  const conversion = s.trialing + s.paying > 0 ? Math.round((s.paying / (s.trialing + s.paying)) * 100) : 0;

  return (
    <div className="mb-6 space-y-4">
      {/* KPI tiles */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi i={0} icon={Building2} label={t("platform.kpi.businesses")} value={<AnimatedNumber value={s.active_businesses} />} hint={t("platform.kpi.businessesHint", { total: s.businesses, suspended: s.suspended_businesses })} />
        <Kpi i={1} icon={CalendarClock} tone="warning" label={t("platform.kpi.trialing")} value={<AnimatedNumber value={s.trialing} />} hint={t("platform.kpi.trialingHint", { count: s.trials_ending.length })} />
        <Kpi i={2} icon={CreditCard} tone="success" label={t("platform.kpi.paying")} value={<AnimatedNumber value={s.paying} />} hint={t("platform.kpi.conversion", { pct: conversion })} />
        <Kpi i={3} icon={IndianRupee} tone="brand" label={t("platform.kpi.mrr")} value={<AnimatedMoney value={Number(s.mrr)} />} hint={t("platform.kpi.mrrHint")} />
        <Kpi i={4} icon={Receipt} label={t("platform.todaySales")} value={<AnimatedMoney value={Number(s.today_sales)} />} hint={t("platform.billsCount", { count: s.today_bills })} />
        <Kpi i={5} icon={TrendingUp} label={t("platform.kpi.monthSales")} value={<AnimatedMoney value={Number(s.month_sales)} />} hint={t("platform.billsCount", { count: s.month_bills })} />
        <Kpi
          i={6}
          icon={UserPlus}
          label={t("platform.kpi.signups")}
          value={<AnimatedNumber value={s.signups_this_month} />}
          hint={t("platform.kpi.signupsHint", { count: s.signups_last_month })}
          badge={signupDelta !== 0 ? <span className={cn("text-xs font-semibold", signupDelta > 0 ? "text-success-700" : "text-danger-700")}>{signupDelta > 0 ? `+${signupDelta}` : signupDelta}</span> : undefined}
        />
        <Kpi i={7} icon={Store} label={t("platform.storesCounters")} value={<span className="tabular">{s.stores} / {s.counters}</span>} hint={t("platform.kpi.users", { count: s.users })} />
      </div>

      {/* Sales trend + subscriptions */}
      <div className="grid gap-4 lg:grid-cols-3">
        <ChartCard
          className="lg:col-span-2"
          title={t("platform.salesTrend")}
          subtitle={t("platform.salesTrendHint")}
          table={<SimpleTable head={[t("platform.date"), t("platform.todayBills"), t("platform.totalSales")]} rows={s.sales_trend.map((d) => [shortDay(d.date), d.bills, <Money key={d.date} value={d.total} />])} />}
        >
          <ColumnChart data={salesData} format={compactInr} caption={t("platform.salesTrend")} height={220} />
        </ChartCard>

        <ChartCard title={t("platform.subscriptions")} subtitle={t("platform.subscriptionsHint", { count: totalSubs })}>
          <div className="space-y-3">
            <StatusBar label={t("platform.status.trialing")} value={s.trialing} total={totalSubs} className="bg-warning-700" />
            <StatusBar label={t("platform.status.active")} value={s.paying} total={totalSubs} className="bg-success-700" />
            <StatusBar label={t("platform.status.past_due")} value={s.past_due} total={totalSubs} className="bg-danger-600" />
            <StatusBar label={t("platform.status.cancelled")} value={s.cancelled} total={totalSubs} className="bg-subtle" />
          </div>
          <p className="mt-5 mb-2 text-xs font-semibold text-muted uppercase">{t("platform.byPlan")}</p>
          <ul className="space-y-1.5">
            {s.plans.length === 0 && <li className="text-[13px] text-muted">—</li>}
            {s.plans.map((p) => (
              <li key={p.plan} className="flex items-center justify-between text-[13px]">
                <span>{p.plan}</span>
                <span className="tabular font-semibold">{p.count}</span>
              </li>
            ))}
          </ul>
        </ChartCard>
      </div>

      {/* Signups + trials ending */}
      <div className="grid gap-4 lg:grid-cols-2">
        <ChartCard
          title={t("platform.signupsChart")}
          subtitle={t("platform.signupsChartHint")}
          table={<SimpleTable head={[t("platform.date"), t("platform.kpi.signups")]} rows={s.signups.filter((d) => d.count > 0).map((d) => [shortDay(d.date), d.count])} />}
        >
          <ColumnChart data={signupData} format={(n) => String(Math.round(n))} axisFormat={(n) => (Number.isInteger(n) ? String(n) : "")} caption={t("platform.signupsChart")} height={200} />
        </ChartCard>

        <ChartCard title={t("platform.trialsEnding")} subtitle={t("platform.trialsEndingHint")}>
          {s.trials_ending.length === 0 ? (
            <p className="py-8 text-center text-[13px] text-muted">{t("platform.noTrialsEnding")}</p>
          ) : (
            <ul className="divide-y divide-line">
              {s.trials_ending.map((b) => {
                const wa = b.phone.replace(/\D/g, "");
                const waNumber = wa.length === 10 ? `91${wa}` : wa;
                return (
                  <li key={b.id} className="flex items-center gap-3 py-2.5">
                    <button type="button" onClick={() => onOpen(b.id)} className="min-w-0 flex-1 text-left">
                      <p className="truncate text-[13px] font-semibold hover:text-brand-700">{b.name}</p>
                      <p className="truncate text-xs text-muted">{[b.owner_name, b.phone || b.email].filter(Boolean).join(" · ")}</p>
                    </button>
                    <TrialBadge daysLeft={b.days_left} />
                    <div className="flex shrink-0 gap-1">
                      {waNumber && (
                        <IconLink href={`https://wa.me/${waNumber}?text=${encodeURIComponent(t("platform.followUpMessage", { name: b.owner_name || b.name }))}`} label="WhatsApp" external>
                          <MessageCircle className="size-4" />
                        </IconLink>
                      )}
                      {b.phone && (
                        <IconLink href={`tel:${b.phone}`} label={t("platform.call")}>
                          <Phone className="size-4" />
                        </IconLink>
                      )}
                      {b.email && (
                        <IconLink href={`mailto:${b.email}`} label="Email">
                          <Mail className="size-4" />
                        </IconLink>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </ChartCard>
      </div>

      {/* Top businesses + recent signups */}
      <div className="grid gap-4 lg:grid-cols-2">
        <ChartCard title={t("platform.topBusinesses")} subtitle={t("platform.topBusinessesHint")}>
          <BarList
            empty={t("platform.noSalesYet")}
            data={s.top_businesses.map((b) => ({
              key: b.id,
              label: (
                <button type="button" onClick={() => onOpen(b.id)} className="truncate hover:text-brand-700">
                  {b.name}
                </button>
              ),
              value: Number(b.total),
              valueLabel: compactInr(Number(b.total)),
              sub: t("platform.billsCount", { count: b.bills }),
            }))}
          />
        </ChartCard>

        <ChartCard title={t("platform.recentSignups")}>
          {s.recent_signups.length === 0 ? (
            <p className="py-8 text-center text-[13px] text-muted">{t("platform.empty")}</p>
          ) : (
            <ul className="divide-y divide-line">
              {s.recent_signups.map((b) => (
                <li key={b.id}>
                  <button type="button" onClick={() => onOpen(b.id)} className="flex w-full items-center gap-3 py-2.5 text-left hover:bg-surface/60">
                    <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-brand-50 text-xs font-bold text-brand-700">
                      {b.name.slice(0, 1).toUpperCase()}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-semibold">{b.name}</span>
                      <span className="block text-xs text-muted">{formatDate(b.created_at, lang)}</span>
                    </span>
                    {b.status && <Badge tone={b.status === "active" ? "success" : b.status === "trialing" ? "warning" : "neutral"}>{b.plan}</Badge>}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </ChartCard>
      </div>
    </div>
  );
}

const TONES = {
  neutral: "bg-surface text-ink",
  brand: "bg-brand-50 text-brand-700",
  success: "bg-success-50 text-success-700",
  warning: "bg-warning-50 text-warning-700",
} as const;

function Kpi({
  icon: Icon,
  label,
  value,
  hint,
  badge,
  tone = "neutral",
  i,
}: {
  icon: typeof Users;
  label: string;
  value: ReactNode;
  hint?: string;
  badge?: ReactNode;
  tone?: keyof typeof TONES;
  i: number;
}) {
  return (
    <div className="animate-fade-up rounded-lg border border-line bg-white p-4 shadow-card transition-shadow hover:shadow-pop" style={{ "--delay": `${i * 50}ms` } as React.CSSProperties}>
      <div className="flex items-start justify-between gap-2">
        <p className="text-xs font-medium text-muted">{label}</p>
        <span className={cn("inline-flex size-8 shrink-0 items-center justify-center rounded-md", TONES[tone])}>
          <Icon className="size-4" />
        </span>
      </div>
      <div className="mt-1 flex items-baseline gap-2">
        <p className="text-2xl font-bold tracking-tight">{value}</p>
        {badge}
      </div>
      {hint && <p className="mt-0.5 truncate text-[11px] text-muted">{hint}</p>}
    </div>
  );
}

function StatusBar({ label, value, total, className }: { label: string; value: number; total: number; className: string }) {
  const pct = total ? (value / total) * 100 : 0;
  return (
    <div>
      <div className="flex justify-between text-[13px]">
        <span>{label}</span>
        <span className="tabular font-semibold">{value}</span>
      </div>
      <div className="mt-1 h-2 overflow-hidden rounded-full bg-surface">
        <div className={cn("h-full rounded-full transition-[width] duration-700", className)} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

export function TrialBadge({ daysLeft }: { daysLeft: number | null }) {
  const { t } = useTranslation();
  if (daysLeft === null) return null;
  if (daysLeft === 0) return <Badge tone="danger">{t("platform.trialEnded")}</Badge>;
  return <Badge tone={daysLeft <= 3 ? "warning" : "neutral"}>{t("platform.daysLeft", { count: daysLeft })}</Badge>;
}

function IconLink({ href, label, children, external }: { href: string; label: string; children: ReactNode; external?: boolean }) {
  return (
    <a
      href={href}
      aria-label={label}
      title={label}
      {...(external ? { target: "_blank", rel: "noreferrer" } : {})}
      className="inline-flex size-8 items-center justify-center rounded-md border border-line text-muted transition-colors hover:border-brand-200 hover:bg-brand-50 hover:text-brand-700"
    >
      {children}
    </a>
  );
}
