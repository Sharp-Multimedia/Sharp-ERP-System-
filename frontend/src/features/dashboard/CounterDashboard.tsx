import { useQuery } from "@tanstack/react-query";
import { Banknote, BookUser, Clock, CreditCard, HandCoins, QrCode, ReceiptText, ScanBarcode, ShoppingBag, Trophy, Wallet } from "lucide-react";
import type { CSSProperties, ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";

import { LoadingState } from "@/components/ui/States";
import { useSession } from "@/features/auth/session";
import { AnimatedMoney, AnimatedNumber } from "@/features/analytics/charts";
import { Money } from "@/features/purchasing/shared";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { formatCurrency } from "@/lib/format";

interface Totals {
  invoice_count: number;
  cancelled_count: number;
  gross_sales: string;
  credit_sales: string;
  by_method: Record<string, { sales: string; pending: string; refunds: string }>;
  collections: string;
  expected_cash: string;
}

interface CounterData {
  counter?: {
    counters: { id: string; code: string; name: string; store: string }[];
    shift: null | { id: string; counter_code: string; counter_name: string; store_name: string; opened_at: string; opening_cash: string; totals: Totals };
  };
  sales?: {
    today: string;
    today_bills: number;
    avg_bill: string;
    recent: { id: string; number: string; customer: string; total: string; due: string; billed_at: string }[];
    top_today: { name: string; sales: string; qty: string }[];
  };
}

const delay = (ms: number) => ({ "--delay": `${ms}ms` }) as CSSProperties;

/** Home screen for a counter login: their shift, their cash drawer, one tap to bill. Built phone-first. */
export function CounterDashboard() {
  const { t, i18n } = useTranslation();
  const session = useSession();
  const d = useQuery({ queryKey: session.key("dashboard"), queryFn: () => api<CounterData>("/dashboard/"), refetchInterval: 30_000 });
  const pending = useQuery({
    queryKey: session.key("online-orders", "counts"),
    queryFn: () => api<Record<string, number>>("/online-orders/counts/"),
    refetchInterval: 30_000,
  });
  if (d.isPending) return <LoadingState />;
  const c = d.data?.counter;
  const s = d.data?.sales;
  const shift = c?.shift;
  const tt = shift?.totals;
  const money = (v: number | string) => formatCurrency(Number(v), i18n.language);
  const hour = new Date().getHours();
  const name = session.me.user.full_name.split(" ")[0];
  const newOrders = pending.data?.placed ?? 0;
  const method = (m: string) => Number(tt?.by_method[m]?.sales ?? 0);

  return (
    <div className="mx-auto max-w-3xl space-y-4 pb-6">
      {/* Hero: shift + big billing button */}
      <section className="relative animate-fade-up overflow-hidden rounded-3xl bg-gradient-to-br from-brand-800 via-brand-700 to-brand-500 p-5 text-white shadow-pop sm:p-6">
        <div className="pointer-events-none absolute -top-12 -right-12 size-44 animate-float rounded-full bg-white/10" />
        <div className="pointer-events-none absolute right-20 bottom-4 size-14 animate-float rounded-full bg-white/10" style={delay(1800)} />
        <p className="relative text-sm text-white/85">{t(hour < 12 ? "dashboard.goodMorning" : hour < 17 ? "dashboard.goodAfternoon" : "dashboard.goodEvening")}, {name}</p>
        <h1 className="relative mt-0.5 text-2xl font-bold">
          {shift ? `${shift.counter_name} · ${shift.counter_code}` : c?.counters.map((x) => x.name).join(", ")}
        </h1>
        <p className="relative mt-1 flex items-center gap-1.5 text-sm">
          {shift ? (
            <>
              <span className="relative flex size-2"><span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-300" /><span className="relative inline-flex size-2 rounded-full bg-emerald-300" /></span>
              {t("counterHome.shiftOpen", { time: new Date(shift.opened_at).toLocaleTimeString(i18n.language, { hour: "2-digit", minute: "2-digit" }) })}
            </>
          ) : (
            <><Clock className="size-4" /> {t("counterHome.noShift")}</>
          )}
        </p>
        <Link
          to="/pos"
          className="relative mt-5 flex h-16 items-center justify-center gap-3 rounded-2xl bg-white text-xl font-bold text-brand-800 shadow-lg transition active:scale-[0.98]"
        >
          <ScanBarcode className="size-7" /> {shift ? t("counterHome.startBilling") : t("counterHome.openShift")}
        </Link>
      </section>

      {/* My sales today */}
      <div className="grid animate-fade-up grid-cols-3 gap-2 sm:gap-3" style={delay(60)}>
        <Tile label={t("counterHome.mySales")} value={<AnimatedMoney value={Number(s?.today ?? 0)} />} big />
        <Tile label={t("dashboard.bills")} value={<AnimatedNumber value={s?.today_bills ?? 0} />} />
        <Tile label={t("dashboard.avgBill")} value={<AnimatedMoney value={Number(s?.avg_bill ?? 0)} />} />
      </div>

      {/* Cash drawer & payment split for the open shift */}
      {shift && tt && (
        <section className="animate-fade-up rounded-2xl border border-line bg-white p-4 shadow-card" style={delay(120)}>
          <div className="flex items-center justify-between gap-3">
            <p className="flex items-center gap-2 text-sm font-semibold"><Wallet className="size-4 text-brand-700" /> {t("counterHome.drawer")}</p>
            <p className="text-xs text-muted">{t("counterHome.opening", { amount: money(shift.opening_cash) })}</p>
          </div>
          <AnimatedMoney value={Number(tt.expected_cash)} className="mt-1 block text-3xl font-bold" />
          <p className="text-xs text-muted">{t("counterHome.drawerHelp")}</p>
          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Pay icon={<Banknote className="size-4" />} tone="bg-emerald-50 text-emerald-700" label={t("sales.pay.cash")} value={method("cash")} />
            <Pay icon={<QrCode className="size-4" />} tone="bg-sky-50 text-sky-700" label="UPI" value={method("upi")} />
            <Pay icon={<CreditCard className="size-4" />} tone="bg-indigo-50 text-indigo-700" label={t("sales.pay.card")} value={method("card")} />
            <Pay icon={<HandCoins className="size-4" />} tone="bg-danger-50 text-danger-700" label={t("sales.pay.credit")} value={Number(tt.credit_sales)} />
          </div>
          {tt.cancelled_count > 0 && <p className="mt-2 text-xs text-muted">{t("sales.cancelledCount", { count: tt.cancelled_count })}</p>}
        </section>
      )}

      {/* Quick actions */}
      <div className="grid animate-fade-up grid-cols-3 gap-2 sm:gap-3" style={delay(180)}>
        <Quick to="/online-orders" icon={<ShoppingBag className="size-5" />} label={t("nav.onlineOrders")} badge={newOrders} />
        <Quick to="/sales" icon={<ReceiptText className="size-5" />} label={t("counterHome.myBills")} />
        <Quick to="/customers" icon={<BookUser className="size-5" />} label={t("nav.customers")} />
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <section className="animate-fade-up rounded-2xl border border-line bg-white p-4 shadow-card" style={delay(240)}>
          <h2 className="mb-2 flex items-center gap-2 text-sm font-semibold"><ReceiptText className="size-4 text-brand-700" /> {t("dashboard.recentBills")}</h2>
          {s?.recent.length ? (
            <ul className="divide-y divide-line">
              {s.recent.map((r, i) => (
                <li key={r.id} className="flex animate-slide-in items-center justify-between gap-3 py-2 text-[13px]" style={delay(280 + i * 60)}>
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{r.customer || t("sales.walkIn")}</span>
                    <span className="font-mono text-[11px] text-muted">{new Date(r.billed_at).toLocaleTimeString(i18n.language, { hour: "2-digit", minute: "2-digit" })} · {r.number}</span>
                  </span>
                  <span className="text-right">
                    <span className="block font-semibold"><Money value={r.total} /></span>
                    {Number(r.due) > 0 && <span className="text-[11px] font-semibold text-danger-700">{t("sales.due")} <Money value={r.due} /></span>}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="py-6 text-center text-sm text-muted">{t("dashboard.noBillsYet")}</p>
          )}
        </section>
        <section className="animate-fade-up rounded-2xl border border-line bg-white p-4 shadow-card" style={delay(300)}>
          <h2 className="mb-2 flex items-center gap-2 text-sm font-semibold"><Trophy className="size-4 text-brand-700" /> {t("dashboard.topToday")}</h2>
          {s?.top_today.length ? (
            <ol className="space-y-2">
              {s.top_today.map((p, i) => (
                <li key={p.name} className="flex animate-slide-in items-baseline justify-between gap-2 text-[13px]" style={delay(340 + i * 60)}>
                  <span className="truncate"><span className="mr-1.5 font-bold text-muted">{i + 1}</span>{p.name}</span>
                  <span className="shrink-0 font-semibold"><Money value={p.sales} /></span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="py-6 text-center text-sm text-muted">{t("dashboard.noBillsYet")}</p>
          )}
        </section>
      </div>
    </div>
  );
}

function Tile({ label, value, big }: { label: string; value: ReactNode; big?: boolean }) {
  return (
    <div className="rounded-2xl border border-line bg-white p-3 shadow-card">
      <p className="text-[11px] font-semibold text-muted uppercase">{label}</p>
      <p className={cn("mt-0.5 font-bold tabular", big ? "text-lg sm:text-xl" : "text-base sm:text-lg")}>{value}</p>
    </div>
  );
}

function Pay({ icon, tone, label, value }: { icon: ReactNode; tone: string; label: string; value: number }) {
  return (
    <div className="rounded-xl bg-surface p-2.5">
      <p className="flex items-center gap-1.5 text-[11px] font-semibold text-muted"><span className={cn("flex size-6 items-center justify-center rounded-md", tone)}>{icon}</span>{label}</p>
      <AnimatedMoney value={value} className="mt-1 block text-sm font-bold" />
    </div>
  );
}

function Quick({ to, icon, label, badge }: { to: string; icon: ReactNode; label: string; badge?: number }) {
  return (
    <Link to={to} className="relative flex flex-col items-center gap-1.5 rounded-2xl border border-line bg-white px-2 py-3 text-center text-xs font-semibold shadow-card transition active:scale-95 hover:border-brand-200">
      <span className="flex size-10 items-center justify-center rounded-xl bg-brand-50 text-brand-700">{icon}</span>
      {label}
      {!!badge && <span className="absolute top-2 right-2 flex min-w-5 animate-pop items-center justify-center rounded-full bg-sky-600 px-1.5 text-[11px] font-bold text-white">{badge}</span>}
    </Link>
  );
}
