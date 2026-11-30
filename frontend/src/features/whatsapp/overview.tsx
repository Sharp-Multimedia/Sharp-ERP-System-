import { useQuery } from "@tanstack/react-query";
import { CheckCheck, FileText, Inbox, Megaphone, MessageCircle, Plus, Reply, Upload, Users } from "lucide-react";
import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { Badge, Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { ErrorState, LoadingState } from "@/components/ui/States";
import { AnimatedNumber, BarList, ChartCard, ColumnChart, SimpleTable } from "@/features/analytics/charts";
import { useSession } from "@/features/auth/session";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { formatDateTime } from "@/lib/format";

interface Overview {
  days: number;
  messages: { sent: number; delivered: number; read: number; failed: number; received: number };
  funnel: { audience: number; sent: number; delivered: number; read: number; replied: number };
  daily: { date: string; sent: number; received: number }[];
  inbox: { open: number; unread: number; waiting: number };
  contacts: { total: number; opted_in: number; opted_out: number };
  templates: { approved: number; pending: number; rejected: number };
  recent_campaigns: { id: string; name: string; status: "draft" | "sending" | "done"; created_at: string; total: number; sent: number; read: number; replied: number }[];
}

type Go = (tab: "inbox" | "campaigns" | "templates") => void;
const RANGES = [7, 30, 90] as const;
const pct = (n: number, of: number) => (of > 0 ? Math.round((n / of) * 100) : 0);

/** WhatsApp home: headline numbers, the campaign funnel, daily activity and shortcuts. */
export function OverviewTab({ onGo, onNewCampaign }: { onGo: Go; onNewCampaign: () => void }) {
  const { t, i18n } = useTranslation();
  const session = useSession();
  const [days, setDays] = useState<(typeof RANGES)[number]>(30);
  const [series, setSeries] = useState<"sent" | "received">("sent");
  const q = useQuery({
    queryKey: session.key("whatsapp", "overview", days),
    queryFn: () => api<Overview>("/whatsapp/overview/", { query: { days } }),
    refetchInterval: 30_000,
  });
  if (q.isPending) return <LoadingState />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const o = q.data;
  const m = o.messages;
  const f = o.funnel;
  const dayLabel = (iso: string, long = false) =>
    new Date(`${iso}T00:00:00`).toLocaleDateString(i18n.language, long ? { weekday: "short", day: "numeric", month: "short" } : { day: "numeric", month: "short" });
  const columns = o.daily.map((d, i) => ({
    key: d.date,
    // thin the axis labels so they never collide
    label: i % Math.ceil(o.daily.length / 7) === 0 ? dayLabel(d.date) : "",
    title: dayLabel(d.date, true),
    value: d[series],
  }));
  const funnelRows = [
    { key: "audience", label: t("whatsapp.ov.funnel.audience"), value: f.audience },
    { key: "sent", label: t("whatsapp.counts.sent"), value: f.sent },
    { key: "delivered", label: t("whatsapp.counts.delivered"), value: f.delivered },
    { key: "read", label: t("whatsapp.counts.read"), value: f.read },
    { key: "replied", label: t("whatsapp.counts.replied"), value: f.replied },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="group" aria-label={t("whatsapp.ov.range")} className="inline-flex rounded-lg border border-line bg-white p-0.5 text-xs font-medium">
          {RANGES.map((d) => (
            <button key={d} type="button" aria-pressed={days === d} onClick={() => setDays(d)}
              className={cn("rounded-md px-3 py-1.5", days === d ? "bg-ink text-white" : "text-muted hover:text-ink")}>
              {t("whatsapp.ov.lastDays", { count: d })}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" size="sm" icon={<FileText className="size-4" />} onClick={() => onGo("templates")}>{t("whatsapp.newTemplate")}</Button>
          <Button size="sm" icon={<Plus className="size-4" />} onClick={onNewCampaign}>{t("whatsapp.newCampaign")}</Button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile icon={<Megaphone className="size-4" />} label={t("whatsapp.ov.kpi.sent")} value={m.sent}
          sub={m.failed ? t("whatsapp.ov.kpi.failed", { count: m.failed }) : t("whatsapp.ov.kpi.noFailed")} subTone={m.failed ? "danger" : undefined} />
        <Tile icon={<CheckCheck className="size-4" />} label={t("whatsapp.ov.kpi.delivered")} value={pct(m.delivered, m.sent)} suffix="%"
          sub={t("whatsapp.ov.kpi.ofSent", { n: m.delivered, total: m.sent })} />
        <Tile icon={<CheckCheck className="size-4 text-[#34B7F1]" />} label={t("whatsapp.ov.kpi.read")} value={pct(m.read, m.delivered)} suffix="%"
          sub={t("whatsapp.ov.kpi.ofDelivered", { n: m.read, total: m.delivered })} />
        <Tile icon={<Reply className="size-4" />} label={t("whatsapp.ov.kpi.received")} value={m.received}
          sub={t("whatsapp.ov.kpi.replyRate", { pct: pct(f.replied, f.sent) })} />
      </div>

      <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
        <ChartCard
          title={series === "sent" ? t("whatsapp.ov.chart.sent") : t("whatsapp.ov.chart.received")}
          subtitle={t("whatsapp.ov.chart.subtitle", { count: o.daily.length })}
          table={<SimpleTable head={[t("whatsapp.ov.chart.day"), t("whatsapp.counts.sent"), t("whatsapp.ov.kpi.received")]} rows={o.daily.slice().reverse().map((d) => [dayLabel(d.date, true), d.sent, d.received])} />}
        >
          <div role="group" aria-label={t("whatsapp.ov.chart.series")} className="mb-2 inline-flex rounded-md bg-surface p-0.5 text-xs font-medium">
            {(["sent", "received"] as const).map((k) => (
              <button key={k} type="button" aria-pressed={series === k} onClick={() => setSeries(k)}
                className={cn("rounded px-2.5 py-1", series === k ? "bg-white text-ink shadow-sm" : "text-muted")}>
                {k === "sent" ? t("whatsapp.counts.sent") : t("whatsapp.ov.kpi.received")}
              </button>
            ))}
          </div>
          <ColumnChart data={columns} height={190} format={(n) => t("whatsapp.ov.chart.messages", { count: n })} axisFormat={(n) => String(Math.round(n))}
            caption={series === "sent" ? t("whatsapp.ov.chart.sent") : t("whatsapp.ov.chart.received")} />
        </ChartCard>

        <ChartCard title={t("whatsapp.ov.funnel.title")} subtitle={t("whatsapp.ov.funnel.subtitle", { count: o.days })}
          table={<SimpleTable head={[t("whatsapp.ov.funnel.stage"), t("whatsapp.ov.funnel.people"), "%"]} rows={funnelRows.map((r) => [r.label, r.value, `${pct(r.value, f.audience)}%`])} />}>
          {f.audience === 0 ? (
            <div className="grid place-items-center gap-3 py-8 text-center">
              <p className="text-[13px] text-muted">{t("whatsapp.ov.funnel.empty")}</p>
              <Button size="sm" icon={<Plus className="size-4" />} onClick={onNewCampaign}>{t("whatsapp.newCampaign")}</Button>
            </div>
          ) : (
            <BarList empty="" data={funnelRows.map((r) => ({ key: r.key, label: r.label, value: r.value, valueLabel: `${r.value} · ${pct(r.value, f.audience)}%` }))} />
          )}
        </ChartCard>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <MiniCard icon={<Inbox className="size-4" />} title={t("whatsapp.tabs.inbox")} action={t("whatsapp.ov.openInbox")} onAction={() => onGo("inbox")}>
          <Stat n={o.inbox.waiting} label={t("whatsapp.ov.inbox.waiting")} tone={o.inbox.waiting ? "warning" : undefined} />
          <Stat n={o.inbox.open} label={t("whatsapp.ov.inbox.open")} />
        </MiniCard>
        <MiniCard icon={<Users className="size-4" />} title={t("whatsapp.ov.contacts.title")} action={t("whatsapp.ov.contacts.import")} actionIcon={<Upload className="size-3.5" />} onAction={onNewCampaign}>
          <Stat n={o.contacts.opted_in} label={t("whatsapp.ov.contacts.optedIn", { total: o.contacts.total })} />
          <Stat n={o.contacts.opted_out} label={t("whatsapp.ov.contacts.optedOut")} />
        </MiniCard>
        <MiniCard icon={<FileText className="size-4" />} title={t("whatsapp.tabs.templates")} action={t("whatsapp.ov.manage")} onAction={() => onGo("templates")}>
          <Stat n={o.templates.approved} label={t("whatsapp.tpl.status.APPROVED")} tone="success" />
          <Stat n={o.templates.pending} label={t("whatsapp.tpl.status.PENDING")} tone={o.templates.pending ? "warning" : undefined} />
          {o.templates.rejected > 0 && <Stat n={o.templates.rejected} label={t("whatsapp.tpl.status.REJECTED")} tone="danger" />}
        </MiniCard>
      </div>

      <Card>
        <div className="flex items-center justify-between border-b border-line px-4 py-3">
          <h2 className="flex items-center gap-2 text-sm font-semibold"><Megaphone className="size-4 text-muted" />{t("whatsapp.ov.recent")}</h2>
          <button type="button" className="text-xs font-semibold text-brand-700 hover:underline" onClick={() => onGo("campaigns")}>{t("whatsapp.ov.viewAll")}</button>
        </div>
        {o.recent_campaigns.length === 0 ? (
          <p className="px-4 py-8 text-center text-[13px] text-muted">{t("whatsapp.noCampaigns")}</p>
        ) : (
          <ul className="divide-y divide-line">
            {o.recent_campaigns.map((c) => (
              <li key={c.id} className="grid grid-cols-[1fr_auto] items-center gap-3 px-4 py-3 text-[13px] sm:grid-cols-[1fr_repeat(3,5.5rem)_6rem]">
                <div className="min-w-0">
                  <p className="truncate font-medium">{c.name}</p>
                  <p className="text-xs text-muted">{formatDateTime(c.created_at, i18n.language)}</p>
                </div>
                <Metric label={t("whatsapp.counts.sent")} value={`${c.sent}/${c.total}`} />
                <Metric label={t("whatsapp.counts.read")} value={`${pct(c.read, c.sent)}%`} />
                <Metric label={t("whatsapp.counts.replied")} value={`${c.replied}`} />
                <span className="hidden justify-self-end sm:block">
                  <Badge tone={c.status === "done" ? "success" : c.status === "sending" ? "warning" : "neutral"}>{t(`whatsapp.status.${c.status}`)}</Badge>
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

function Tile({ icon, label, value, suffix, sub, subTone }: { icon: ReactNode; label: string; value: number; suffix?: string; sub: string; subTone?: "danger" }) {
  return (
    <Card className="px-4 py-4">
      <div className="flex items-start justify-between gap-2">
        <p className="text-[13px] font-medium text-muted">{label}</p>
        <span className="grid size-7 place-items-center rounded-full bg-[#25D366]/12 text-[#128C7E]">{icon}</span>
      </div>
      <p className="tabular mt-2 text-2xl font-semibold tracking-tight text-ink">
        <AnimatedNumber value={value} />{suffix}
      </p>
      <p className={cn("mt-0.5 text-xs", subTone === "danger" ? "text-danger-700" : "text-muted")}>{sub}</p>
    </Card>
  );
}

function MiniCard({ icon, title, action, actionIcon, onAction, children }: { icon: ReactNode; title: string; action: string; actionIcon?: ReactNode; onAction: () => void; children: ReactNode }) {
  return (
    <Card className="flex flex-col px-4 py-3.5">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="flex items-center gap-2 text-sm font-semibold"><span className="text-muted">{icon}</span>{title}</h2>
        <button type="button" onClick={onAction} className="inline-flex items-center gap-1 text-xs font-semibold text-brand-700 hover:underline">{actionIcon}{action}</button>
      </div>
      <div className="flex flex-wrap gap-x-6 gap-y-2">{children}</div>
    </Card>
  );
}

function Stat({ n, label, tone }: { n: number; label: string; tone?: "success" | "warning" | "danger" }) {
  const dot = tone === "success" ? "bg-success-700" : tone === "warning" ? "bg-warning-700" : tone === "danger" ? "bg-danger-700" : "bg-line-strong";
  return (
    <div>
      <p className="tabular text-xl font-semibold text-ink">{n}</p>
      <p className="flex items-center gap-1.5 text-xs text-muted"><span className={cn("size-1.5 rounded-full", dot)} />{label}</p>
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="hidden text-right sm:block">
      <p className="tabular font-semibold text-ink">{value}</p>
      <p className="text-[11px] text-muted">{label}</p>
    </div>
  );
}

export { MessageCircle as OverviewIcon };
