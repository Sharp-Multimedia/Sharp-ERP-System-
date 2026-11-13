import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  CalendarCheck,
  CheckCircle2,
  Circle,
  CreditCard,
  HandCoins,
  MonitorSmartphone,
  PackageSearch,
  ReceiptText,
  Store,
  TrendingUp,
  Trophy,
  Users,
} from "lucide-react";
import type { CSSProperties, ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";

import { useIsCounterUser } from "@/components/layout/counterMode";
import { Card, CardBody, CardHeader, KpiCard } from "@/components/ui/Card";
import { PageHeader } from "@/components/ui/PageHeader";
import { ErrorState, LoadingState } from "@/components/ui/States";
import { useSession } from "@/features/auth/session";
import { AnimatedMoney, AnimatedNumber, ColumnChart, useAppear } from "@/features/analytics/charts";
import { useOrganization } from "@/features/organization/api";
import { Money } from "@/features/purchasing/shared";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { formatCurrency, formatDate, formatNumber } from "@/lib/format";
import type { BillingCounter, Paginated } from "@/types/api";

import { CounterDashboard } from "./CounterDashboard";

interface Dashboard {
  sales?: {
    today: string;
    today_bills: number;
    yesterday: string;
    yesterday_bills: number;
    avg_bill: string;
    week: string;
    prev_week: string;
    last7: { date: string; sales: string; bills: number }[];
    recent: { id: string; number: string; customer: string; total: string; due: string; billed_at: string; counter: string }[];
    top_today: { name: string; sales: string; qty: string }[];
    open_shifts: number;
  };
  stock?: { low_count: number; low: { product: string; store: string; on_hand: string; min_stock: string; unit: string }[] };
  customers?: { total: number; new_this_week: number; due_total: string; debtors: number; top_debtors: { id: string; name: string; phone: string; due: string }[] };
  staff?: { employees: number; present: number; half_day: number; absent: number; off: number };
}

const delay = (ms: number) => ({ "--delay": `${ms}ms` }) as CSSProperties;

export function DashboardPage() {
  // Counter logins get their own phone-first home: shift, drawer, one tap to bill
  return useIsCounterUser() ? <CounterDashboard /> : <OwnerDashboard />;
}

function OwnerDashboard() {
  const { t, i18n } = useTranslation();
  const session = useSession();
  const org = useOrganization();
  const counters = useQuery({
    queryKey: session.key("counters", "count"),
    queryFn: () => api<Paginated<BillingCounter>>("/counters/", { query: { page_size: 1, is_active: true } }),
    enabled: session.can("store.view"),
  });
  const dash = useQuery({
    queryKey: session.key("dashboard"),
    queryFn: () => api<Dashboard>("/dashboard/"),
    refetchInterval: 60_000, // today's numbers stay live while the counter bills
  });

  if (org.isPending) return <LoadingState />;
  if (org.isError) return <ErrorState error={org.error} onRetry={() => org.refetch()} />;

  const o = org.data;
  const plan = o.subscription?.plan;
  const n = (v: number) => formatNumber(v, i18n.language);
  const money = (v: number | string) => formatCurrency(Number(v), i18n.language);
  const limit = (v: number | null | undefined) => (v == null ? t("dashboard.unlimited") : t("dashboard.ofLimit", { limit: n(v) }));
  const hour = new Date().getHours();
  const greeting = t(hour < 12 ? "dashboard.goodMorning" : hour < 17 ? "dashboard.goodAfternoon" : "dashboard.goodEvening");

  const steps = [
    { done: o.usage.stores > 0, label: t("dashboard.stepStore"), to: "/stores/new", perm: "store.manage" },
    { done: (counters.data?.count ?? 0) > 0, label: t("dashboard.stepCounters"), to: "/stores", perm: "counter.manage" },
    { done: o.usage.users > 1, label: t("dashboard.stepStaff"), to: "/staff", perm: "member.manage" },
    { done: o.usage.devices > 0, label: t("dashboard.stepDevice"), to: "/devices", perm: "device.manage" },
  ].filter((s) => session.can(s.perm));
  const doneCount = steps.filter((s) => s.done).length;
  const d = dash.data;
  const s = d?.sales;

  return (
    <>
      <PageHeader
        title={`${greeting}, ${session.me.user.full_name.split(" ")[0]}`}
        description={t("dashboard.subtitle", { org: o.name })}
        actions={
          d && (
            <span className="inline-flex items-center gap-2 rounded-full border border-line bg-white px-3 py-1 text-xs font-semibold text-muted shadow-card">
              <span className="relative flex size-2">
                <span className={cn("absolute inline-flex size-full rounded-full bg-success-700/60", !dash.isFetching && "animate-ping")} />
                <span className="relative inline-flex size-2 rounded-full bg-success-700" />
              </span>
              {dash.isFetching ? t("dashboard.updating") : t("dashboard.live")}
            </span>
          )
        }
      />

      {dash.isPending && <LoadingState />}

      {s && (
        <div className="grid gap-4 lg:grid-cols-[1.3fr_2fr]">
          {/* Hero: today's sales */}
          <div className="relative animate-fade-up overflow-hidden rounded-2xl bg-gradient-to-br from-brand-800 via-brand-700 to-brand-500 p-6 text-white shadow-card">
            <div className="pointer-events-none absolute inset-0 animate-shimmer bg-gradient-to-r from-transparent via-white/10 to-transparent" />
            <div className="pointer-events-none absolute -right-10 -bottom-12 size-48 animate-float rounded-full bg-white/10" />
            <div className="pointer-events-none absolute top-6 right-24 size-16 animate-float rounded-full bg-white/10" style={delay(1500)} />
            <div className="pointer-events-none absolute -top-8 left-1/3 size-24 animate-float rounded-full bg-white/5" style={delay(3000)} />
            <div className="relative">
              <p className="flex items-center gap-1.5 text-sm text-white/85"><TrendingUp className="size-4" /> {t("dashboard.todaySales")}</p>
              <AnimatedMoney value={Number(s.today)} className="mt-2 block text-5xl font-bold tracking-tight" />
              <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
                <Change now={Number(s.today)} prev={Number(s.yesterday)} light />
                <span className="text-white/80">{t("dashboard.vsYesterday", { amount: money(s.yesterday) })}</span>
              </div>
              <div className="mt-5 grid grid-cols-3 gap-2 text-center">
                <HeroStat label={t("dashboard.bills")} value={<AnimatedNumber value={s.today_bills} format={(v) => n(Math.round(v))} />} />
                <HeroStat label={t("dashboard.avgBill")} value={<AnimatedNumber value={Number(s.avg_bill)} format={money} />} />
                <HeroStat label={t("dashboard.openShifts")} value={<AnimatedNumber value={s.open_shifts} format={(v) => n(Math.round(v))} />} />
              </div>
            </div>
          </div>

          {/* Last 7 days */}
          <Card className="animate-fade-up" >
            <div style={delay(80)} className="p-4">
              <div className="mb-2 flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold">{t("dashboard.last7")}</h2>
                  <p className="flex items-center gap-2 text-xs text-muted">
                    {money(s.week)} <Change now={Number(s.week)} prev={Number(s.prev_week)} /> {t("dashboard.vsLastWeek")}
                  </p>
                </div>
                {session.can("report.view") && (
                  <Link to="/analytics" className="inline-flex items-center gap-1 text-xs font-semibold text-brand-700 hover:underline">
                    {t("dashboard.fullAnalytics")} <ArrowRight className="size-3.5" />
                  </Link>
                )}
              </div>
              <ColumnChart
                caption={t("dashboard.last7")}
                format={money}
                height={190}
                data={s.last7.map((r) => {
                  const dt = new Date(`${r.date}T00:00:00`);
                  return {
                    key: r.date,
                    label: dt.toLocaleDateString(i18n.language, { weekday: "short" }),
                    title: dt.toLocaleDateString(i18n.language, { weekday: "long", day: "numeric", month: "short" }),
                    value: Number(r.sales),
                    detail: t("analytics.billsCount", { count: r.bills }),
                  };
                })}
              />
            </div>
          </Card>
        </div>
      )}

      {d && (
        <div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {s && (
            <Panel delay={120} icon={<ReceiptText className="size-4" />} title={t("dashboard.recentBills")} to="/sales" linkLabel={t("dashboard.viewAll")}>
              {s.recent.length === 0 ? <Empty text={t("dashboard.noBillsYet")} /> : (
                <ul className="divide-y divide-line">
                  {s.recent.map((r, i) => (
                    <li key={r.id} className="flex animate-slide-in items-center justify-between gap-3 rounded-md py-2 text-[13px] transition-colors hover:bg-surface/70" style={delay(200 + i * 70)}>
                      <div className="min-w-0">
                        <p className="truncate font-medium">{r.customer || t("sales.walkIn")}</p>
                        <p className="font-mono text-[11px] text-muted">{r.number} · {new Date(r.billed_at).toLocaleTimeString(i18n.language, { hour: "2-digit", minute: "2-digit" })}</p>
                      </div>
                      <div className="text-right">
                        <p className="font-semibold"><Money value={r.total} /></p>
                        {Number(r.due) > 0 && <p className="text-[11px] font-semibold text-danger-700">{t("sales.due")} <Money value={r.due} /></p>}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          )}

          {s && (
            <Panel delay={160} icon={<Trophy className="size-4" />} title={t("dashboard.topToday")}>
              {s.top_today.length === 0 ? <Empty text={t("dashboard.noBillsYet")} /> : (
                <ol className="space-y-2.5">
                  {s.top_today.map((p, i) => {
                    const max = Number(s.top_today[0].sales) || 1;
                    return (
                      <li key={p.name} className="animate-slide-in text-[13px]" style={delay(240 + i * 80)}>
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="truncate"><span className="mr-1.5 font-bold text-muted">{i + 1}</span>{p.name}</span>
                          <span className="shrink-0 font-semibold"><Money value={p.sales} /></span>
                        </div>
                        <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-surface">
                          <GrowBar pct={(Number(p.sales) / max) * 100} delayMs={300 + i * 80} className="rounded-r-[4px] bg-[var(--color-brand-700)]" />
                        </div>
                        <p className="mt-0.5 text-[11px] text-muted">{t("dashboard.unitsSold", { qty: Number(p.qty) })}</p>
                      </li>
                    );
                  })}
                </ol>
              )}
            </Panel>
          )}

          {d.stock && (
            <Panel delay={200} icon={<PackageSearch className="size-4" />} title={t("dashboard.lowStock")} to="/reorder" linkLabel={t("dashboard.reorder")}
              badge={d.stock.low_count > 0 ? <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-800">{d.stock.low_count}</span> : undefined}
            >
              {d.stock.low.length === 0 ? (
                <p className="flex items-center gap-2 py-4 text-[13px] text-success-700"><CheckCircle2 className="size-4" /> {t("dashboard.stockOk")}</p>
              ) : (
                <ul className="divide-y divide-line">
                  {d.stock.low.map((r, i) => (
                    <li key={`${r.store}-${r.product}`} className="flex animate-slide-in items-center justify-between gap-3 py-2 text-[13px]" style={delay(280 + i * 70)}>
                      <span className="flex min-w-0 items-center gap-2">
                        <AlertTriangle className={cn("size-4 shrink-0", Number(r.on_hand) <= 0 ? "animate-pulse text-danger-600" : "text-amber-600")} aria-hidden />
                        <span className="truncate">{r.product}</span>
                      </span>
                      <span className="shrink-0 text-right text-xs">
                        <span className={cn("font-bold", Number(r.on_hand) <= 0 ? "text-danger-700" : "text-ink")}>{Number(r.on_hand)} {r.unit}</span>
                        <span className="text-muted"> / {t("dashboard.min")} {Number(r.min_stock)}</span>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          )}

          {d.customers && (
            <Panel delay={240} icon={<HandCoins className="size-4" />} title={t("dashboard.customerDues")} to="/customers" linkLabel={t("dashboard.viewAll")}>
              <div className="mb-3 grid grid-cols-3 gap-2 text-center">
                <MiniStat label={t("dashboard.toCollect")} value={<AnimatedNumber value={Number(d.customers.due_total)} format={money} />} tone="text-danger-700" />
                <MiniStat label={t("dashboard.debtors")} value={<AnimatedNumber value={d.customers.debtors} format={(v) => n(Math.round(v))} />} />
                <MiniStat label={t("dashboard.customers")} value={<AnimatedNumber value={d.customers.total} format={(v) => n(Math.round(v))} />} />
              </div>
              {d.customers.top_debtors.length > 0 && (
                <ul className="divide-y divide-line">
                  {d.customers.top_debtors.map((c, i) => (
                    <li key={c.id} className="flex animate-slide-in items-center justify-between gap-3 py-1.5 text-[13px]" style={delay(320 + i * 70)}>
                      <span className="flex min-w-0 items-center gap-2">
                        <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-brand-50 text-[10px] font-bold text-brand-800">{c.name.slice(0, 1)}</span>
                        <span className="truncate">{c.name}</span>
                      </span>
                      <span className="shrink-0 font-semibold text-danger-700"><Money value={c.due} /></span>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          )}

          {d.staff && (
            <Panel delay={280} icon={<CalendarCheck className="size-4" />} title={t("dashboard.staffToday")} to="/attendance" linkLabel={t("dashboard.attendance")}>
              {d.staff.employees === 0 ? <Empty text={t("hr.noEmployees")} /> : (
                <>
                  <div className="flex h-3 overflow-hidden rounded-full bg-surface" role="img" aria-label={t("dashboard.staffToday")}>
                    <StaffBar staff={d.staff} />
                  </div>
                  <div className="mt-3 grid grid-cols-4 gap-2 text-center">
                    <MiniStat label={t("hr.status.present")} value={<AnimatedNumber value={d.staff.present} />} tone="text-success-700" />
                    <MiniStat label={t("hr.status.half_day")} value={<AnimatedNumber value={d.staff.half_day} />} tone="text-amber-700" />
                    <MiniStat label={t("hr.status.absent")} value={<AnimatedNumber value={d.staff.absent} />} tone="text-danger-700" />
                    <MiniStat label={t("dashboard.off")} value={<AnimatedNumber value={d.staff.off} />} />
                  </div>
                </>
              )}
            </Panel>
          )}
        </div>
      )}

      {/* Account & plan */}
      <div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard label={t("dashboard.kpiStores")} value={n(o.usage.stores)} sub={limit(plan?.max_stores)} icon={<Store className="size-4" />} />
        <KpiCard label={t("dashboard.kpiMembers")} value={n(o.usage.users)} sub={limit(plan?.max_users)} icon={<Users className="size-4" />} />
        <KpiCard label={t("dashboard.kpiDevices")} value={n(o.usage.devices)} sub={limit(plan?.max_devices)} icon={<MonitorSmartphone className="size-4" />} />
        <KpiCard
          label={t("dashboard.kpiPlan")}
          value={plan?.name ?? "—"}
          sub={
            o.subscription?.status === "trialing" && o.subscription.trial_ends_at
              ? t("dashboard.trialEnds", { date: formatDate(o.subscription.trial_ends_at, i18n.language) })
              : o.subscription
                ? t(`org.status.${o.subscription.status}`)
                : undefined
          }
          icon={<CreditCard className="size-4" />}
        />
      </div>

      {steps.length > 0 && doneCount < steps.length && (
        <Card className="mt-6">
          <CardHeader
            title={t("dashboard.setupTitle")}
            description={t("dashboard.setupSubtitle")}
            actions={<span className="tabular text-[13px] font-medium text-muted">{n(doneCount)}/{n(steps.length)}</span>}
          />
          <CardBody className="py-2">
            <div className="mb-3 h-1.5 overflow-hidden rounded-full bg-surface">
              <GrowBar pct={(doneCount / steps.length) * 100} className="rounded-full bg-brand-500" />
            </div>
            <ul className="divide-y divide-line">
              {steps.map((st) => (
                <li key={st.label}>
                  <Link to={st.to} className="flex items-center gap-3 py-3 hover:text-brand-800">
                    {st.done ? <CheckCircle2 className="size-5 text-success-700" aria-hidden /> : <Circle className="size-5 text-line-strong" aria-hidden />}
                    <span className={cn("font-medium", st.done && "text-muted line-through")}>{st.label}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </CardBody>
        </Card>
      )}
    </>
  );
}

function Panel({ title, icon, to, linkLabel, badge, delay: ms, children }: { title: string; icon: ReactNode; to?: string; linkLabel?: string; badge?: ReactNode; delay: number; children: ReactNode }) {
  return (
    <section
      className="group animate-fade-up rounded-xl border border-line bg-white p-4 shadow-card transition-[box-shadow,transform] duration-300 hover:-translate-y-1 hover:shadow-pop"
      style={delay(ms)}
    >
      <header className="mb-3 flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-sm font-semibold">
          <span className="flex size-7 items-center justify-center rounded-lg bg-brand-50 text-brand-700 transition-colors group-hover:animate-wiggle group-hover:bg-brand-100">{icon}</span>
          {title}
          {badge}
        </h2>
        {to && linkLabel && (
          <Link to={to} className="group/link inline-flex items-center gap-1 text-xs font-semibold text-brand-700 hover:underline">
            {linkLabel} <ArrowRight className="size-3.5 transition-transform group-hover/link:translate-x-0.5" />
          </Link>
        )}
      </header>
      {children}
    </section>
  );
}

function HeroStat({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="rounded-lg bg-white/12 px-2 py-2 backdrop-blur-sm transition-colors hover:bg-white/20">
      <p className="text-[11px] text-white/80">{label}</p>
      <p className="font-semibold">{value}</p>
    </div>
  );
}

function MiniStat({ label, value, tone }: { label: string; value: ReactNode; tone?: string }) {
  return (
    <div className="rounded-lg bg-surface px-2 py-2">
      <p className="text-[11px] text-muted">{label}</p>
      <p className={cn("text-sm font-bold", tone)}>{value}</p>
    </div>
  );
}

/** A bar that fills from 0 to `pct` when it first appears, then animates to later values. */
function GrowBar({ pct, delayMs = 150, className }: { pct: number; delayMs?: number; className?: string }) {
  const shown = useAppear(delayMs);
  return <div className={cn("h-full transition-[width] duration-1000 ease-out", className)} style={{ width: `${shown ? pct : 0}%` }} />;
}

function StaffBar({ staff }: { staff: NonNullable<Dashboard["staff"]> }) {
  const shown = useAppear(350);
  const parts = [
    ["present", "bg-success-700"],
    ["half_day", "bg-amber-500"],
    ["absent", "bg-danger-600"],
    ["off", "bg-line-strong"],
  ] as const;
  return (
    <>
      {parts.map(([k, bg], i) =>
        staff[k] > 0 ? (
          <div
            key={k}
            className={cn(bg, "border-r-2 border-white transition-[width] duration-1000 ease-out last:border-r-0")}
            style={{ width: `${shown ? (staff[k] / staff.employees) * 100 : 0}%`, transitionDelay: `${i * 120}ms` }}
          />
        ) : null,
      )}
    </>
  );
}

function Empty({ text }: { text: string }) {
  return <p className="py-6 text-center text-[13px] text-muted">{text}</p>;
}

/** Signed % change; up is good for sales. `light` = on the orange hero. */
function Change({ now, prev, light }: { now: number; prev: number; light?: boolean }) {
  if (!prev) return null;
  const pct = ((now - prev) / prev) * 100;
  const up = pct >= 0;
  const Icon = up ? ArrowUpRight : ArrowDownRight;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-xs font-semibold",
        light ? "bg-white/20 text-white" : up ? "bg-success-50 text-success-700" : "bg-danger-50 text-danger-700",
      )}
    >
      <Icon className="size-3.5" aria-hidden />
      {up ? "+" : "−"}
      {Math.abs(pct).toFixed(1)}%
    </span>
  );
}
