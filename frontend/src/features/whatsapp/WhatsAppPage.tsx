import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, CheckCheck, CheckCircle2, Copy, FileText, History, Inbox, LayoutDashboard, Megaphone, MessageCircle, Plus, Reply, Rocket, Send, Settings2, ShoppingBag, SkipForward, Sparkles, Zap } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import { Badge, Card, CardBody, CardHeader } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { DataTable, Pagination, type Column } from "@/components/ui/DataTable";
import { Field, Input, PasswordInput, Select, Switch, Textarea } from "@/components/ui/Form";
import { Modal } from "@/components/ui/Modal";
import { EmptyState, ErrorState, InlineAlert, LoadingState, errorMessage } from "@/components/ui/States";
import { useToast } from "@/components/ui/Toast";
import { useSession } from "@/features/auth/session";
import { ApiError, api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { formatDateTime } from "@/lib/format";
import { useList } from "@/lib/useList";

import { ConnectCard, type WaSettings } from "./connect";
import { ContactImport, type ImportedContact } from "./ContactImport";
import { InboxTab, useInboxCounts } from "./inbox";
import { OverviewTab } from "./overview";
import { ShopifyTab } from "./shopify";
import { GetStarted, useOnboarding } from "./onboarding";
import { TemplatesTab, WhatsAppBubble, fillSample, useBannerUrl, useTemplates } from "./templates";
import { FestivalPostersWorkspace } from "@/features/posters/FestivalPostersWorkspace";

interface Campaign {
  id: string;
  name: string;
  audience: "all" | "due" | "inactive" | "recent" | "upload";
  audience_days: number;
  message: string;
  template_name: string;
  template: string | null;
  template_title: string;
  status: "draft" | "sending" | "done";
  total: number;
  sent: number;
  delivered: number;
  read: number;
  replied: number;
  failed: number;
  skipped: number;
  created_at: string;
}
interface Recipient {
  id: number;
  name: string;
  phone: string;
  message: string;
  status: "pending" | "sent" | "failed" | "skipped";
  error: string;
  url: string;
  delivered_at: string | null;
  read_at: string | null;
  replied_at: string | null;
}
interface LogRow {
  id: string;
  kind: string;
  method: string;
  status: string;
  phone: string;
  invoice_number: string;
  error: string;
  created_at: string;
}

type Tab = "setup" | "overview" | "inbox" | "campaigns" | "templates" | "posters" | "shopify" | "settings" | "log";
const AUDIENCES = ["all", "due", "inactive", "recent", "upload"] as const;

export function WhatsAppPage() {
  const { t } = useTranslation();
  const session = useSession();
  const [picked, setTab] = useState<Tab | null>(null);
  const [newCampaign, setNewCampaign] = useState(false);
  const settings = useQuery({ queryKey: session.key("whatsapp", "settings"), queryFn: () => api<WaSettings>("/whatsapp/settings/") });
  const ob = useOnboarding();
  const inboxCounts = useInboxCounts();
  const tpls = useTemplates();
  const setupDone = !!ob.data?.complete;
  // Until setup is finished the page opens on 'Get started', like Interakt; afterwards on the Overview.
  const tab: Tab = picked ?? (ob.data && !setupDone ? "setup" : "overview");
  const pending = (tpls.data ?? []).filter((x) => x.meta_status === "PENDING").length;
  const unread = inboxCounts.data?.unread ?? 0;
  const main: NavItem[] = [
    ...(!setupDone ? [{ key: "setup" as Tab, label: t("whatsapp.tabs.setup"), icon: Rocket, badge: ob.data ? `${ob.data.done}/${ob.data.total}` : undefined, accent: true }] : []),
    { key: "overview", label: t("whatsapp.tabs.overview"), icon: LayoutDashboard },
    { key: "inbox", label: t("whatsapp.tabs.inbox"), icon: Inbox, badge: unread ? String(unread) : undefined, accent: unread > 0 },
    { key: "campaigns", label: t("whatsapp.tabs.campaigns"), icon: Megaphone },
    { key: "templates", label: t("whatsapp.tabs.templates"), icon: FileText, badge: pending ? String(pending) : undefined },
    { key: "posters", label: t("whatsapp.tabs.posters"), icon: Sparkles },
    { key: "shopify", label: t("whatsapp.tabs.shopify"), icon: ShoppingBag },
  ];
  const more: NavItem[] = [
    ...(setupDone ? [{ key: "setup" as Tab, label: t("whatsapp.tabs.setupDone"), icon: CheckCircle2 }] : []),
    { key: "settings", label: t("whatsapp.tabs.settings"), icon: Settings2 },
    { key: "log", label: t("whatsapp.tabs.log"), icon: History },
  ];
  const go = (k: Tab) => {
    setTab(k);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  return (
    <>
      <header className="mb-5 flex flex-wrap items-center gap-4">
        <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-[#25D366] text-white shadow-[0_6px_16px_-6px_rgba(37,211,102,0.7)]">
          <MessageCircle className="size-6" strokeWidth={2.2} />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-bold tracking-tight text-ink">{t("whatsapp.title")}</h1>
          <p className="text-sm text-muted">{t("whatsapp.headline")}</p>
        </div>
        {settings.data && <ConnectionPill s={settings.data} onSettings={() => go("settings")} onConnect={() => go("setup")} />}
      </header>

      <nav aria-label={t("whatsapp.title")}
        className="sticky top-0 z-20 -mx-4 mb-5 border-y border-line bg-white/90 px-2 backdrop-blur sm:mx-0 sm:rounded-xl sm:border sm:shadow-card">
        <div role="tablist" className="scrollbar-none flex items-center gap-1 overflow-x-auto py-1.5">
          {main.map((n) => <NavButton key={n.key} item={n} active={tab === n.key} onClick={() => go(n.key)} />)}
          <span aria-hidden className="mx-1 h-5 w-px shrink-0 bg-line" />
          {more.map((n) => <NavButton key={n.key} item={n} active={tab === n.key} onClick={() => go(n.key)} />)}
        </div>
      </nav>

      <div key={tab} className="animate-fade-up">
        {tab === "setup" && (settings.data ? <GetStarted s={settings.data} onGo={go} /> : <LoadingState />)}
        {tab === "overview" && <OverviewTab onGo={go} onNewCampaign={() => { setNewCampaign(true); go("campaigns"); }} />}
        {tab === "inbox" && <InboxTab apiReady={!!settings.data?.api_ready} onSetup={() => go("setup")} />}
        {tab === "campaigns" && (
          <CampaignsTab apiReady={!!settings.data?.api_ready} onTemplates={() => go("templates")} startNew={newCampaign} onStarted={() => setNewCampaign(false)} />
        )}
        {tab === "templates" && <TemplatesTab apiReady={!!settings.data?.api_ready} />}
        {tab === "posters" && <FestivalPostersWorkspace scope="organization" />}
        {tab === "shopify" && <ShopifyTab apiReady={!!settings.data?.api_ready} />}
        {tab === "settings" && (settings.isPending ? <LoadingState /> : settings.isError ? <ErrorState error={settings.error} onRetry={() => settings.refetch()} /> : <SettingsTab key={`${settings.data.phone_number_id}:${settings.data.connected_at ?? ""}`} s={settings.data} />)}
        {tab === "log" && <LogTab />}
      </div>
    </>
  );
}

interface NavItem {
  key: Tab;
  label: string;
  icon: typeof Megaphone;
  badge?: string;
  accent?: boolean;
}

function NavButton({ item, active, onClick }: { item: NavItem; active: boolean; onClick: () => void }) {
  const Icon = item.icon;
  return (
    <button role="tab" type="button" aria-selected={active} onClick={onClick}
      className={cn(
        "inline-flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-[13.5px] font-medium whitespace-nowrap transition-colors",
        active ? "bg-[#e7f8ee] text-[#0b6b4f]" : "text-muted hover:bg-surface hover:text-ink",
      )}>
      <Icon className="size-4" />
      {item.label}
      {item.badge && (
        <span className={cn("rounded-full px-1.5 py-px text-[11px] font-bold tabular", item.accent ? "bg-[#25D366] text-white" : "bg-surface text-muted ring-1 ring-line")}>
          {item.badge}
        </span>
      )}
    </button>
  );
}

const QUALITY: Record<string, { tone: "success" | "warning" | "danger"; key: string }> = {
  GREEN: { tone: "success", key: "high" },
  YELLOW: { tone: "warning", key: "medium" },
  RED: { tone: "danger", key: "low" },
};

/** Which number is live, at a glance (like Interakt's top bar). */
function ConnectionPill({ s, onSettings, onConnect }: { s: WaSettings; onSettings: () => void; onConnect: () => void }) {
  const { t } = useTranslation();
  if (!s.api_ready) {
    return (
      <div className="flex items-center gap-2 rounded-full border border-warning-700/25 bg-warning-50 py-1.5 pr-1.5 pl-3 text-[13px]">
        <span className="size-2 rounded-full bg-warning-700" />
        <span className="font-medium text-ink">{s.mode === "manual" ? t("whatsapp.pill.tapToSend") : t("whatsapp.pill.notConnected")}</span>
        <Button size="sm" onClick={onConnect} className="rounded-full">{t("whatsapp.connectButton")}</Button>
      </div>
    );
  }
  const q = QUALITY[s.quality_rating?.toUpperCase()];
  return (
    <button type="button" onClick={onSettings} title={t("whatsapp.tabs.settings")}
      className="flex max-w-full items-center gap-2.5 rounded-full border border-line bg-white py-1.5 pr-3 pl-2.5 text-left text-[13px] shadow-card hover:bg-surface">
      <span className="relative flex size-2.5">
        <span className="absolute inline-flex size-full animate-ping rounded-full bg-[#25D366] opacity-60" />
        <span className="relative inline-flex size-2.5 rounded-full bg-[#25D366]" />
      </span>
      <span className="min-w-0">
        <span className="block truncate font-semibold text-ink tabular">{s.display_phone_number || s.phone_number_id}</span>
        {s.verified_name && <span className="block truncate text-[11px] text-muted">{s.verified_name}</span>}
      </span>
      {q && <Badge tone={q.tone}>{t(`whatsapp.pill.quality.${q.key}`)}</Badge>}
      <Settings2 className="size-4 shrink-0 text-muted" />
    </button>
  );
}

/* ------------------------------------------------------------ campaigns */

function CampaignsTab({ apiReady, onTemplates, startNew, onStarted }: { apiReady: boolean; onTemplates: () => void; startNew?: boolean; onStarted?: () => void }) {
  const { t, i18n } = useTranslation();
  const session = useSession();
  const [creating, setCreating] = useState(!!startNew);
  useEffect(() => {
    if (startNew) onStarted?.();
  }, [startNew]); // eslint-disable-line react-hooks/exhaustive-deps
  const [open, setOpen] = useState<Campaign | null>(null);
  const list = useList<Campaign>(session.key("whatsapp", "campaigns"), "/whatsapp/campaigns/");
  const data = list.query.data;
  const columns: Column<Campaign>[] = [
    { key: "name", header: t("whatsapp.campaign"), cell: (c) => <div><p className="font-medium">{c.name}</p><p className="max-w-md truncate text-xs text-muted">{c.template_title && <span className="mr-1 font-medium text-ink">[{c.template_title}]</span>}{c.message}</p></div> },
    { key: "aud", header: t("whatsapp.audience"), cell: (c) => <span className="text-[13px]">{t(`whatsapp.audiences.${c.audience}`, { days: c.audience_days })}</span> },
    { key: "prog", header: t("whatsapp.progress"), cell: (c) => <Progress c={c} /> },
    { key: "status", header: t("common.status"), cell: (c) => <Badge tone={c.status === "done" ? "success" : c.status === "sending" ? "warning" : "neutral"}>{t(`whatsapp.status.${c.status}`)}</Badge> },
    { key: "date", header: t("whatsapp.created"), cell: (c) => <span className="text-[13px] text-muted">{formatDateTime(c.created_at, i18n.language)}</span> },
  ];
  return (
    <>
      <Card>
        <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
          <p className="text-[13px] text-muted">{t("whatsapp.consentNote")}</p>
          <Button icon={<Plus className="size-4" />} onClick={() => setCreating(true)}>{t("whatsapp.newCampaign")}</Button>
        </div>
        <DataTable
          caption={t("whatsapp.tabs.campaigns")}
          columns={columns}
          rows={data?.results}
          rowKey={(c) => c.id}
          loading={list.query.isFetching}
          error={list.query.error}
          onRetry={() => list.query.refetch()}
          onRowClick={setOpen}
          empty={<EmptyState title={t("whatsapp.noCampaigns")} hint={t("whatsapp.noCampaignsHint")} />}
          footer={data && <Pagination page={list.page} pageSize={list.pageSize} count={data.count} onPageChange={list.setPage} />}
        />
      </Card>
      {creating && <NewCampaignModal apiReady={apiReady} onTemplates={() => { setCreating(false); onTemplates(); }} onClose={() => setCreating(false)} onCreated={(c) => { setCreating(false); setOpen(c); }} />}
      {open && <CampaignModal campaign={open} apiReady={apiReady} onClose={() => setOpen(null)} />}
    </>
  );
}

function Progress({ c }: { c: Campaign }) {
  const done = c.sent + c.failed + c.skipped;
  const pct = c.total ? (done / c.total) * 100 : 0;
  return (
    <div className="w-44 text-xs">
      <div className="flex justify-between gap-2 text-muted">
        <span>{c.sent}/{c.total}</span>
        {c.delivered > 0 && <span className="tabular">✓✓ {c.delivered} · <span className="text-[#34B7F1]">{c.read}</span> · ↩ {c.replied}</span>}
        {c.failed > 0 && <span className="text-danger-700">{c.failed} ✗</span>}
      </div>
      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-surface"><div className="h-full rounded-full bg-[#25D366]" style={{ width: `${pct}%` }} /></div>
    </div>
  );
}

function NewCampaignModal({ apiReady, onClose, onCreated, onTemplates }: { apiReady: boolean; onClose: () => void; onCreated: (c: Campaign) => void; onTemplates: () => void }) {
  const { t } = useTranslation();
  const session = useSession();
  const qc = useQueryClient();
  const [name, setName] = useState("");
  const [audience, setAudience] = useState<(typeof AUDIENCES)[number]>("all");
  const [days, setDays] = useState("30");
  const [message, setMessage] = useState(t("whatsapp.sampleMessage"));
  const [savedId, setSavedId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [contacts, setContacts] = useState<ImportedContact[]>([]);
  const [consent, setConsent] = useState(false);
  const imported = audience === "upload";
  const saved = useTemplates();
  // API mode sends exactly what Meta approved, so only approved templates can be used.
  const choices = (saved.data ?? []).filter((x) => !apiReady || x.meta_status === "APPROVED");
  const tpl = choices.find((x) => x.id === savedId);
  const banner = useBannerUrl(tpl);
  const pickSaved = (id: string) => {
    setSavedId(id);
    const x = choices.find((y) => y.id === id);
    if (x) {
      setMessage(x.message);
      if (!name.trim()) setName(x.name);
    }
  };
  const needsDays = audience === "inactive" || audience === "recent";
  const preview = useQuery({
    enabled: !imported,
    queryKey: session.key("whatsapp", "preview", audience, needsDays ? days : ""),
    queryFn: () => api<{ matching: number; with_consent: number }>("/whatsapp/campaigns/preview/", { query: { audience, days } }),
  });
  const create = useMutation({
    mutationFn: () =>
      api<Campaign>("/whatsapp/campaigns/", {
        method: "POST",
        body: {
          name, audience, audience_days: Number(days) || 30, message, template_name: tpl?.template_name ?? "", template: savedId || null,
          ...(imported ? { contacts, consent_confirmed: consent } : {}),
        },
      }),
    onSuccess: async (c) => {
      await qc.invalidateQueries({ queryKey: session.key("whatsapp") });
      onCreated(c);
    },
    onError: (e) => setError(e instanceof ApiError ? (Object.values(e.fieldErrors())[0] ?? e.message) : errorMessage(e, t)),
  });
  const insert = (ph: string) => setMessage((m) => `${m}${m.endsWith(" ") || !m ? "" : " "}${ph}`);
  const samples = { name: t("whatsapp.sampleName"), shop: session.membership?.organization.name ?? "", due: "450.00", phone: "+91 98765 43210" };
  const reach = imported ? contacts.length : (preview.data?.with_consent ?? 0);
  const ready = name.trim() && reach > 0 && (!imported || consent) && (apiReady ? !!tpl : message.trim().length >= 5);
  return (
    <Modal open onClose={onClose} size="xl" title={t("whatsapp.newCampaign")}
      footer={<div className="flex w-full justify-end gap-2"><Button variant="secondary" onClick={onClose}>{t("common.cancel")}</Button><Button icon={<Send className="size-4" />} loading={create.isPending} disabled={!ready} onClick={() => { setError(null); create.mutate(); }}>{t("whatsapp.createFor", { count: reach })}</Button></div>}>
      <div className="grid gap-5 lg:grid-cols-[1fr_19rem]">
        <div className="space-y-4">
          {error && <InlineAlert>{error}</InlineAlert>}
          <div className="space-y-1">
            <p className="text-[11px] font-semibold tracking-wide text-muted uppercase">1 · {t("whatsapp.steps.details")}</p>
            <Field label={t("whatsapp.campaignName")} required>{(p) => <Input {...p} value={name} onChange={(e) => setName(e.target.value)} placeholder={t("whatsapp.campaignNamePh")} />}</Field>
          </div>
          <div className="space-y-2">
            <p className="text-[11px] font-semibold tracking-wide text-muted uppercase">2 · {t("whatsapp.steps.audience")}</p>
            <div className="grid gap-4 sm:grid-cols-[1fr_10rem]">
              <Field label={t("whatsapp.audience")}>{(p) => <Select {...p} value={audience} onChange={(e) => setAudience(e.target.value as typeof audience)}>{AUDIENCES.map((a) => <option key={a} value={a}>{t(`whatsapp.audiences.${a}`, { days })}</option>)}</Select>}</Field>
              {needsDays && <Field label={t("whatsapp.days")}>{(p) => <Input {...p} inputMode="numeric" value={days} onChange={(e) => setDays(e.target.value.replace(/\D/g, ""))} />}</Field>}
            </div>
            {imported && <ContactImport onChange={setContacts} consent={consent} onConsent={setConsent} />}
            {!imported && preview.data && (
              <div className="flex items-center gap-3 rounded-md bg-surface px-3 py-2.5 text-[13px]">
                <CheckCircle2 className="size-4 text-success-700" />
                <span>{t("whatsapp.reach", { count: preview.data.with_consent, matching: preview.data.matching })}</span>
              </div>
            )}
          </div>
          <div className="space-y-2">
            <p className="text-[11px] font-semibold tracking-wide text-muted uppercase">3 · {t("whatsapp.steps.message")}</p>
            {apiReady && !saved.isPending && choices.length === 0 ? (
              <InlineAlert tone="warning">
                {t("whatsapp.noApprovedTemplates")}{" "}
                <button type="button" className="font-semibold underline" onClick={onTemplates}>{t("whatsapp.goTemplates")}</button>
              </InlineAlert>
            ) : (
              <Field label={apiReady ? t("whatsapp.approvedTemplate") : t("whatsapp.useTemplate")} required={apiReady}
                hint={apiReady ? t("whatsapp.approvedTemplateHint") : saved.data?.length === 0 ? t("whatsapp.noTemplatesHint") : t("whatsapp.useTemplateHint")}>
                {(p) => (
                  <Select {...p} value={savedId} onChange={(e) => pickSaved(e.target.value)}>
                    <option value="">{apiReady ? t("whatsapp.pickTemplate") : t("whatsapp.writeOwn")}</option>
                    {choices.map((x) => <option key={x.id} value={x.id}>{x.name}{apiReady ? ` · ${x.language}` : ""}</option>)}
                  </Select>
                )}
              </Field>
            )}
            {!apiReady && (
              <>
                <Field label={t("whatsapp.message")} hint={t("whatsapp.messageHint")}>{(p) => <Textarea {...p} rows={4} value={message} onChange={(e) => setMessage(e.target.value)} />}</Field>
                <div className="flex flex-wrap gap-2">{["{name}", "{shop}", "{due}"].map((ph) => <button key={ph} type="button" onClick={() => insert(ph)} className="rounded-full border border-line px-2.5 py-0.5 font-mono text-xs hover:bg-surface">{ph}</button>)}</div>
              </>
            )}
          </div>
        </div>
        <div className="lg:sticky lg:top-0 lg:self-start">
          {tpl || !apiReady ? (
            <WhatsAppBubble
              header={tpl?.header_type === "TEXT" ? tpl.header_text : undefined}
              banner={banner}
              body={fillSample(apiReady && tpl ? tpl.message : message, tpl?.variables ?? [], samples)}
              footer={tpl?.footer}
              buttons={tpl?.buttons}
            />
          ) : (
            <div className="grid h-40 place-items-center rounded-2xl bg-surface p-4 text-center text-xs text-muted">{t("whatsapp.pickTemplateToPreview")}</div>
          )}
        </div>
      </div>
    </Modal>
  );
}

function CampaignModal({ campaign, apiReady, onClose }: { campaign: Campaign; apiReady: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const [page, setPage] = useState(1);
  const [running, setRunning] = useState(false);
  const live = useQuery({ queryKey: session.key("whatsapp", "campaigns", campaign.id), queryFn: () => api<Campaign>(`/whatsapp/campaigns/${campaign.id}/`), initialData: campaign });
  const recipients = useQuery({
    queryKey: session.key("whatsapp", "campaigns", campaign.id, "recipients", page),
    queryFn: () => api<{ count: number; results: Recipient[] }>(`/whatsapp/campaigns/${campaign.id}/recipients/`, { query: { page, page_size: 50 } }),
  });
  const refresh = () => qc.invalidateQueries({ queryKey: session.key("whatsapp") });
  const mark = useMutation({
    mutationFn: ({ id, status }: { id: number; status: "sent" | "skipped" }) => api(`/whatsapp/campaigns/${campaign.id}/recipients/${id}/mark/`, { method: "POST", body: { status } }),
    onSuccess: () => {
      // last customer in the tap queue
      if (c && c.total - c.sent - c.failed - c.skipped <= 1) toast.success(t("whatsapp.campaignDone"));
      refresh();
    },
  });
  const c = live.data;
  const auto = apiReady && !!c.template_name;

  const sendAll = async () => {
    setRunning(true);
    try {
      for (;;) {
        const r = await api<{ sent: number; failed: number; remaining: number }>(`/whatsapp/campaigns/${campaign.id}/send-batch/`, { method: "POST" });
        await refresh();
        if (r.remaining === 0 || (r.sent === 0 && r.failed === 0)) break;
      }
      toast.success(t("whatsapp.campaignDone"));
    } catch (e) {
      toast.error(errorMessage(e, t));
    }
    setRunning(false);
  };
  const tapSend = (r: Recipient) => {
    window.open(r.url, "_blank", "noopener");
    mark.mutate({ id: r.id, status: "sent" });
  };
  useEffect(() => { void recipients.refetch(); }, [c.sent, c.skipped, c.failed]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Modal open onClose={onClose} size="lg" title={c.name} description={t(`whatsapp.audiences.${c.audience}`, { days: c.audience_days })}
      footer={<div className="flex w-full justify-between gap-2"><Button variant="secondary" onClick={onClose}>{t("common.close")}</Button>{auto && c.status !== "done" && <Button icon={<Zap className="size-4" />} loading={running} onClick={() => void sendAll()}>{t("whatsapp.sendAllAuto")}</Button>}</div>}>
      <div className="space-y-4">
        <div className={cn("grid gap-2 text-center text-[13px]", auto ? "grid-cols-3 sm:grid-cols-6" : "grid-cols-4")}>
          {(auto
            ? [["total", c.total], ["sent", c.sent], ["delivered", c.delivered], ["read", c.read], ["replied", c.replied], ["failed", c.failed]]
            : [["total", c.total], ["sent", c.sent], ["skipped", c.skipped], ["failed", c.failed]]
          ).map(([k, v]) => (
            <div key={k as string} className="rounded-lg border border-line p-2">
              <p className="text-xl font-bold tabular">{v as number}</p>
              <p className="text-xs text-muted">{t(`whatsapp.counts.${k}`)}{auto && k !== "total" && c.total > 0 ? ` · ${Math.round(((v as number) / c.total) * 100)}%` : ""}</p>
            </div>
          ))}
        </div>
        {!auto && c.status !== "done" && <InlineAlert tone="info">{t("whatsapp.tapQueueHelp")}</InlineAlert>}
        {recipients.isPending ? <LoadingState /> : (
          <ul className="max-h-[22rem] divide-y divide-line overflow-y-auto rounded-lg border border-line">
            {recipients.data?.results.map((r) => (
              <li key={r.id} className="flex items-center gap-3 px-3 py-2 text-[13px]">
                <div className="min-w-0 flex-1"><p className="font-medium">{r.name}</p><p className="text-xs text-muted">{r.phone}{r.error && <span className="text-danger-700"> · {r.error}</span>}</p></div>
                {r.status === "pending" && !auto ? (
                  <div className="flex gap-1.5">
                    <Button size="sm" icon={<Send className="size-3.5" />} onClick={() => tapSend(r)} className="bg-[#25D366] hover:bg-[#1ebe5b]">{t("whatsapp.send")}</Button>
                    <Button size="sm" variant="ghost" icon={<SkipForward className="size-3.5" />} onClick={() => mark.mutate({ id: r.id, status: "skipped" })} aria-label={t("whatsapp.skip")} />
                  </div>
                ) : r.status === "sent" && auto ? (
                  <DeliveryTicks r={r} />
                ) : (
                  <Badge tone={r.status === "sent" ? "success" : r.status === "failed" ? "danger" : "neutral"}>{t(`whatsapp.rstatus.${r.status}`)}</Badge>
                )}
              </li>
            ))}
          </ul>
        )}
        {recipients.data && recipients.data.count > 50 && <Pagination page={page} pageSize={50} count={recipients.data.count} onPageChange={setPage} />}
      </div>
    </Modal>
  );
}

function DeliveryTicks({ r }: { r: Recipient }) {
  const { t } = useTranslation();
  return (
    <span className="flex items-center gap-2 text-xs text-muted">
      {r.replied_at && <span className="inline-flex items-center gap-1 rounded-full bg-success-50 px-2 py-0.5 font-medium text-success-700"><Reply className="size-3" />{t("whatsapp.counts.replied")}</span>}
      {r.read_at ? (
        <span className="inline-flex items-center gap-1 text-[#34B7F1]"><CheckCheck className="size-4" />{t("whatsapp.counts.read")}</span>
      ) : r.delivered_at ? (
        <span className="inline-flex items-center gap-1"><CheckCheck className="size-4" />{t("whatsapp.counts.delivered")}</span>
      ) : (
        <span className="inline-flex items-center gap-1"><Check className="size-4" />{t("whatsapp.counts.sent")}</span>
      )}
    </span>
  );
}

/* ------------------------------------------------------------ settings */

function SettingsTab({ s }: { s: WaSettings }) {
  const { t } = useTranslation();
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const [f, setF] = useState({ ...s, access_token: "", app_secret: "", bill_message: s.bill_message || s.default_bill_message });
  const [testPhone, setTestPhone] = useState("");
  const tpls = useTemplates();
  const oneClick = !!s.embedded_signup;
  const [manualOpen, setManualOpen] = useState(!oneClick || (s.api_ready && s.connected_via !== "embedded"));
  const set =<K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((p) => ({ ...p, [k]: v }));
  const save = useMutation({
    mutationFn: () => api<WaSettings>("/whatsapp/settings/", { method: "PATCH", body: {
      mode: f.mode, bill_message: f.bill_message === s.default_bill_message ? "" : f.bill_message, auto_send_bills: f.auto_send_bills,
      phone_number_id: f.phone_number_id, business_account_id: f.business_account_id, access_token: f.access_token,
      bill_template: f.bill_template, template_language: f.template_language, app_secret: f.app_secret,
    } }),
    onSuccess: async () => { toast.success(t("whatsapp.saved")); await qc.invalidateQueries({ queryKey: session.key("whatsapp") }); },
    onError: (e) => toast.error(errorMessage(e, t)),
  });
  const test = useMutation({
    mutationFn: () => api<{ status: string; error: string }>("/whatsapp/test/", { method: "POST", body: { phone: testPhone } }),
    onSuccess: (r) => (r.status === "sent" ? toast.success(t("whatsapp.testSent")) : toast.error(r.error)),
    onError: (e) => toast.error(errorMessage(e, t)),
  });
  const sample = f.bill_message.replace("{name}", t("whatsapp.sampleName")).replace("{shop}", session.membership?.organization.name ?? "").replace("{bill_no}", "MAIN-1-2627-000123").replace("{amount}", "1,003.00").replace("{date}", "07 Nov 2026").replace("{link}", `${window.location.origin}/b/…`);

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_22rem]">
      <div className="space-y-4">
        <ConnectCard s={s} />
        <Card>
          <CardHeader title={t("whatsapp.howToSend")} />
          <CardBody className="grid gap-3 sm:grid-cols-2">
            {(["manual", "cloud_api"] as const).map((m) => (
              <button key={m} type="button" onClick={() => set("mode", m)} className={cn("rounded-xl border p-4 text-left transition-colors", f.mode === m ? "border-brand-500 bg-brand-50/50 ring-1 ring-brand-500" : "border-line hover:bg-surface")}>
                <p className="flex items-center gap-2 font-semibold">{m === "manual" ? <MessageCircle className="size-4 text-[#128C7E]" /> : <Zap className="size-4 text-brand-700" />}{t(`whatsapp.modes.${m}`)}</p>
                <p className="mt-1 text-xs text-muted">{t(`whatsapp.modes.${m}Help`)}</p>
              </button>
            ))}
          </CardBody>
        </Card>

        <Card>
          <CardHeader title={t("whatsapp.billMessage")} />
          <CardBody className="space-y-3">
            <Field label={t("whatsapp.billMessageLabel")} hint={t("whatsapp.billMessageHint")}>{(p) => <Textarea {...p} rows={4} value={f.bill_message} onChange={(e) => set("bill_message", e.target.value)} />}</Field>
            <div className="rounded-xl bg-[#e7ffdb] p-3 text-[13px] whitespace-pre-wrap shadow-card"><p className="mb-1 text-[11px] font-semibold text-[#128C7E]">{t("whatsapp.preview")}</p>{sample}</div>
          </CardBody>
        </Card>

        {f.mode === "cloud_api" && (
          <Card>
            <CardHeader title={t("whatsapp.apiTitle")} />
            <CardBody className="space-y-4">
              {s.last_error && <InlineAlert>{s.last_error}</InlineAlert>}
              {oneClick && (
                <button type="button" className="text-[13px] font-semibold text-brand-700 hover:underline" onClick={() => setManualOpen((v) => !v)}>
                  {manualOpen ? t("whatsapp.hideManual") : t("whatsapp.showManual")}
                </button>
              )}
              {manualOpen && (<>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Phone number ID">{(p) => <Input {...p} className="font-mono" value={f.phone_number_id} onChange={(e) => set("phone_number_id", e.target.value.trim())} />}</Field>
                <Field label="WhatsApp Business Account ID">{(p) => <Input {...p} className="font-mono" value={f.business_account_id} onChange={(e) => set("business_account_id", e.target.value.trim())} />}</Field>
              </div>
              <Field label={t("whatsapp.token")} hint={s.has_token ? t("whatsapp.tokenSaved") : t("whatsapp.tokenHint")}>{(p) => <PasswordInput {...p} autoComplete="off" value={f.access_token} onChange={(e) => set("access_token", e.target.value)} placeholder={s.has_token ? "••••••••••••" : ""} />}</Field>
              </>)}
              <div className="grid gap-4 sm:grid-cols-[1fr_8rem]">
                <Field label={t("whatsapp.billTemplate")} hint={t("whatsapp.billTemplatePick")}>
                  {(p) => {
                    const approved = (tpls.data ?? []).filter((x) => x.meta_status === "APPROVED");
                    const known = approved.some((x) => x.template_name === f.bill_template);
                    return approved.length === 0 ? (
                      <Input {...p} className="font-mono" value={f.bill_template} onChange={(e) => set("bill_template", e.target.value.trim())} placeholder="bill_receipt_en" />
                    ) : (
                      <Select {...p} value={known ? f.bill_template : ""} onChange={(e) => {
                        const x = approved.find((y) => y.template_name === e.target.value);
                        setF((prev) => ({ ...prev, bill_template: e.target.value, template_language: x?.language ?? prev.template_language }));
                      }}>
                        <option value="">{f.bill_template && !known ? `${f.bill_template} (${t("whatsapp.notApprovedName")})` : t("whatsapp.pickTemplate")}</option>
                        {approved.map((x) => <option key={x.id} value={x.template_name}>{x.name} · {x.template_name} · {x.language}</option>)}
                      </Select>
                    );
                  }}
                </Field>
                <Field label={t("whatsapp.language")}>{(p) => <Select {...p} value={f.template_language} onChange={(e) => set("template_language", e.target.value)}>{["en", "hi", "mr", "en_US"].map((l) => <option key={l} value={l}>{l}</option>)}</Select>}</Field>
              </div>
              <Switch checked={f.auto_send_bills} onChange={(v) => set("auto_send_bills", v)} label={t("whatsapp.autoSend")} description={t("whatsapp.autoSendHelp")} />
              <div className="flex flex-wrap items-end gap-2 border-t border-line pt-4">
                <Field label={t("whatsapp.testTo")} className="w-56">{(p) => <Input {...p} type="tel" value={testPhone} onChange={(e) => setTestPhone(e.target.value)} placeholder="98765 43210" />}</Field>
                <Button variant="secondary" loading={test.isPending} disabled={!s.api_ready || testPhone.replace(/\D/g, "").length < 10} onClick={() => test.mutate()}>{t("whatsapp.sendTest")}</Button>
                {!s.api_ready && <p className="pb-2 text-xs text-muted">{t("whatsapp.saveFirst")}</p>}
              </div>
            </CardBody>
          </Card>
        )}
        {f.mode === "cloud_api" && <WebhookCard s={s} appSecret={f.app_secret} onAppSecret={(v) => set("app_secret", v)} />}
        <div className="flex justify-end"><Button loading={save.isPending} onClick={() => save.mutate()}>{t("common.save")}</Button></div>
      </div>

      <Card className="self-start">
        <CardHeader title={t("whatsapp.guideTitle")} />
        <CardBody className="space-y-3 text-[13px]">
          <ol className="list-decimal space-y-2 pl-5 text-muted">
            {[1, 2, 3, 4, 5].map((n) => <li key={n}>{t(`whatsapp.guide.${n}`)}</li>)}
          </ol>
          <div className="rounded-md bg-surface p-3">
            <p className="text-xs font-semibold">{t("whatsapp.suggestedTemplate")}</p>
            <p className="mt-1 font-mono text-xs whitespace-pre-wrap">{"Hello {{1}}, thank you for shopping with us!\nBill {{2}} · ₹{{3}}\nView your bill: {{4}}"}</p>
          </div>
          <a href="https://business.facebook.com/" target="_blank" rel="noreferrer" className="inline-block font-semibold text-brand-700 hover:underline">business.facebook.com →</a>
        </CardBody>
      </Card>
    </div>
  );
}

/** Where Meta sends delivery reports, replies and template reviews. One-click connections use ours automatically. */
function WebhookCard({ s, appSecret, onAppSecret }: { s: WaSettings; appSecret: string; onAppSecret: (v: string) => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const copy = async (v: string) => {
    try {
      await navigator.clipboard.writeText(v);
      toast.success(t("whatsapp.webhook.copied"));
    } catch {
      window.prompt("", v);
    }
  };
  if (s.connected_via === "embedded") {
    return <InlineAlert tone="success">{t("whatsapp.webhook.automatic")}</InlineAlert>;
  }
  return (
    <Card>
      <CardHeader title={t("whatsapp.webhook.title")} description={t("whatsapp.webhook.help")} />
      <CardBody className="space-y-3">
        {[["url", s.webhook_url], ["token", s.webhook_verify_token]].map(([k, v]) => (
          <div key={k}>
            <p className="mb-1 text-[13px] font-medium">{t(`whatsapp.webhook.${k}`)}</p>
            <div className="flex gap-2">
              <code className="min-w-0 flex-1 truncate rounded-md border border-line bg-surface px-3 py-2 text-xs">{v}</code>
              <Button variant="secondary" size="sm" icon={<Copy className="size-3.5" />} onClick={() => void copy(v)} aria-label={t("whatsapp.webhook.copy")} />
            </div>
          </div>
        ))}
        <p className="text-xs text-muted">{t("whatsapp.webhook.fields")}</p>
        <Field label={t("whatsapp.webhook.appSecret")} hint={s.has_app_secret ? t("whatsapp.tokenSaved") : t("whatsapp.webhook.appSecretHint")}>
          {(p) => <PasswordInput {...p} autoComplete="off" value={appSecret} onChange={(e) => onAppSecret(e.target.value)} placeholder={s.has_app_secret ? "••••••••" : ""} />}
        </Field>
      </CardBody>
    </Card>
  );
}

/* ------------------------------------------------------------ log */

function LogTab() {
  const { t, i18n } = useTranslation();
  const session = useSession();
  const list = useList<LogRow>(session.key("whatsapp", "messages"), "/whatsapp/messages/");
  const data = list.query.data;
  const columns: Column<LogRow>[] = [
    { key: "when", header: t("whatsapp.when"), cell: (r) => <span className="text-[13px] text-muted">{formatDateTime(r.created_at, i18n.language)}</span> },
    { key: "kind", header: t("whatsapp.type"), cell: (r) => <span className="text-[13px]">{t(`whatsapp.kinds.${r.kind}`)}{r.invoice_number && <span className="ml-1 font-mono text-xs text-muted">{r.invoice_number}</span>}</span> },
    { key: "phone", header: t("whatsapp.to"), cell: (r) => <span className="font-mono text-[13px]">{r.phone}</span> },
    { key: "status", header: t("common.status"), cell: (r) => <div><Badge tone={r.status === "sent" ? "success" : r.status === "failed" ? "danger" : "info"}>{t(`whatsapp.lstatus.${r.status}`)}</Badge>{r.error && <p className="mt-0.5 max-w-xs truncate text-xs text-danger-700">{r.error}</p>}</div> },
  ];
  return (
    <Card>
      <DataTable caption={t("whatsapp.tabs.log")} columns={columns} rows={data?.results} rowKey={(r) => r.id} loading={list.query.isFetching} error={list.query.error}
        onRetry={() => list.query.refetch()} empty={<EmptyState title={t("whatsapp.noMessages")} />}
        footer={data && <Pagination page={list.page} pageSize={list.pageSize} count={data.count} onPageChange={list.setPage} />} />
    </Card>
  );
}
