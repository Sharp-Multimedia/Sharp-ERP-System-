import { Eye, Monitor, MousePointerClick, Smartphone, Tablet, UserPlus, Users } from "lucide-react";
import type { CSSProperties, ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { AnimatedNumber, BarList, ChartCard, ColumnChart, SimpleTable } from "@/features/analytics/charts";
import { cn } from "@/lib/cn";

export interface TrafficSummary {
  views_today: number;
  visitors_today: number;
  visitors_7d: number;
  visitors_30d: number;
  views_30d: number;
  leads_30d: number;
  signups_30d: number;
  leads_new: number;
  leads_by_status: Record<string, number>;
  lead_sources: { name: string; count: number }[];
  daily: { date: string; views: number; visitors: number; leads: number }[];
  sources: { name: string; visitors: number; views: number }[];
  devices: { name: string; visitors: number; views: number }[];
  pages: { name: string; visitors: number; views: number }[];
  campaigns: { name: string; visitors: number; views: number }[];
}

const DEVICE_ICON = { mobile: Smartphone, tablet: Tablet, desktop: Monitor } as const;
const count = (n: number) => String(Math.round(n));
const intAxis = (n: number) => (Number.isInteger(n) ? String(n) : "");

/** Anonymous website analytics: how many people visit, from where, and how many turn into leads and signups. */
export function PlatformTraffic({ d }: { d: TrafficSummary }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const shortDay = (iso: string) => new Date(iso + "T00:00:00").toLocaleDateString(lang === "en" ? "en-IN" : lang, { day: "numeric", month: "short" });
  const pct = (a: number, b: number) => (b > 0 ? `${((a / b) * 100).toFixed(a / b < 0.1 ? 1 : 0)}%` : "—");
  const totalDevice = d.devices.reduce((a, x) => a + x.visitors, 0);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi i={0} icon={Eye} label={t("platform.traffic.today")} value={<AnimatedNumber value={d.visitors_today} />} hint={t("platform.traffic.viewsHint", { count: d.views_today })} />
        <Kpi i={1} icon={Users} label={t("platform.traffic.visitors7")} value={<AnimatedNumber value={d.visitors_7d} />} hint={t("platform.traffic.visitors30", { count: d.visitors_30d })} />
        <Kpi i={2} icon={MousePointerClick} label={t("platform.traffic.leads30")} value={<AnimatedNumber value={d.leads_30d} />} hint={t("platform.traffic.rate", { pct: pct(d.leads_30d, d.visitors_30d) })} />
        <Kpi i={3} icon={UserPlus} label={t("platform.traffic.signups30")} value={<AnimatedNumber value={d.signups_30d} />} hint={t("platform.traffic.rate", { pct: pct(d.signups_30d, d.visitors_30d) })} />
      </div>

      <ChartCard
        title={t("platform.traffic.daily")}
        subtitle={t("platform.traffic.dailyHint")}
        table={
          <SimpleTable
            head={[t("platform.date"), t("platform.traffic.visitors"), t("platform.traffic.views"), t("platform.traffic.leads")]}
            rows={d.daily.filter((x) => x.views || x.leads).map((x) => [shortDay(x.date), x.visitors, x.views, x.leads])}
          />
        }
      >
        <ColumnChart
          height={220}
          format={count}
          axisFormat={intAxis}
          caption={t("platform.traffic.daily")}
          data={d.daily.map((x, i) => ({
            key: x.date,
            label: i % 5 === 0 ? shortDay(x.date) : "",
            title: shortDay(x.date),
            value: x.visitors,
            detail: t("platform.traffic.dayDetail", { views: x.views, leads: x.leads }),
          }))}
        />
      </ChartCard>

      <div className="grid gap-4 lg:grid-cols-3">
        {/* Funnel */}
        <ChartCard title={t("platform.traffic.funnel")} subtitle={t("platform.traffic.funnelHint")}>
          <ol className="space-y-3">
            <FunnelStep label={t("platform.traffic.visitors")} value={d.visitors_30d} max={d.visitors_30d} className="bg-brand-200" />
            <FunnelStep label={t("platform.traffic.leads")} value={d.leads_30d} max={d.visitors_30d} className="bg-brand-500" note={pct(d.leads_30d, d.visitors_30d)} />
            <FunnelStep label={t("platform.traffic.signups")} value={d.signups_30d} max={d.visitors_30d} className="bg-brand-700" note={pct(d.signups_30d, d.visitors_30d)} />
          </ol>
        </ChartCard>

        <ChartCard title={t("platform.traffic.sources")} subtitle={t("platform.traffic.sourcesHint")}>
          <BarList
            empty={t("platform.traffic.noData")}
            data={d.sources.map((s) => ({ key: s.name, label: s.name, value: s.visitors, valueLabel: count(s.visitors), sub: t("platform.traffic.viewsHint", { count: s.views }) }))}
          />
        </ChartCard>

        <ChartCard title={t("platform.traffic.devices")}>
          {d.devices.length === 0 ? (
            <p className="py-6 text-center text-[13px] text-muted">{t("platform.traffic.noData")}</p>
          ) : (
            <ul className="space-y-3">
              {d.devices.map((dv) => {
                const Icon = DEVICE_ICON[dv.name as keyof typeof DEVICE_ICON] ?? Monitor;
                const share = totalDevice ? (dv.visitors / totalDevice) * 100 : 0;
                return (
                  <li key={dv.name}>
                    <div className="flex items-center justify-between text-[13px]">
                      <span className="flex items-center gap-2">
                        <Icon className="size-4 text-muted" /> {t(`platform.traffic.device.${dv.name}`, { defaultValue: dv.name })}
                      </span>
                      <span className="tabular font-semibold">{Math.round(share)}%</span>
                    </div>
                    <div className="mt-1 h-2 overflow-hidden rounded-full bg-surface">
                      <div className="h-full rounded-full bg-brand-700 transition-[width] duration-700" style={{ width: `${share}%` }} />
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </ChartCard>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <ChartCard title={t("platform.traffic.leadSources")} subtitle={t("platform.traffic.leadSourcesHint")}>
          <BarList empty={t("platform.traffic.noLeads")} data={d.lead_sources.map((s) => ({ key: s.name, label: s.name, value: s.count, valueLabel: count(s.count) }))} />
        </ChartCard>
        <ChartCard title={t("platform.traffic.campaigns")} subtitle={t("platform.traffic.campaignsHint")}>
          <BarList empty={t("platform.traffic.noCampaigns")} data={d.campaigns.map((c) => ({ key: c.name, label: c.name, value: c.visitors, valueLabel: count(c.visitors) }))} />
        </ChartCard>
        <ChartCard title={t("platform.traffic.pages")}>
          <BarList empty={t("platform.traffic.noData")} data={d.pages.map((p) => ({ key: p.name, label: p.name, value: p.views, valueLabel: count(p.views) }))} />
        </ChartCard>
      </div>

      <p className="text-xs text-muted">{t("platform.traffic.privacy")}</p>
    </div>
  );
}

function Kpi({ icon: Icon, label, value, hint, i }: { icon: typeof Eye; label: string; value: ReactNode; hint?: string; i: number }) {
  return (
    <div className="animate-fade-up rounded-lg border border-line bg-white p-4 shadow-card" style={{ "--delay": `${i * 50}ms` } as CSSProperties}>
      <div className="flex items-start justify-between gap-2">
        <p className="text-xs font-medium text-muted">{label}</p>
        <span className="inline-flex size-8 items-center justify-center rounded-md bg-brand-50 text-brand-700">
          <Icon className="size-4" />
        </span>
      </div>
      <p className="mt-1 text-2xl font-bold tracking-tight">{value}</p>
      {hint && <p className="mt-0.5 truncate text-[11px] text-muted">{hint}</p>}
    </div>
  );
}

function FunnelStep({ label, value, max, className, note }: { label: string; value: number; max: number; className: string; note?: string }) {
  const width = max > 0 ? Math.max(4, (value / max) * 100) : 4;
  return (
    <li>
      <div className="flex justify-between text-[13px]">
        <span>{label}</span>
        <span className="tabular font-semibold">
          {value}
          {note && <span className="ml-1.5 text-xs font-normal text-muted">{note}</span>}
        </span>
      </div>
      <div className="mt-1 h-7 overflow-hidden rounded-md bg-surface">
        <div className={cn("h-full rounded-md transition-[width] duration-700", className)} style={{ width: `${width}%` }} />
      </div>
    </li>
  );
}
