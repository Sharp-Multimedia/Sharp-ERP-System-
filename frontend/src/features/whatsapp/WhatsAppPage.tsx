import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Megaphone, MessageCircle, Plus, Send, Settings2, SkipForward, Zap } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import { Badge, Card, CardBody, CardHeader } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { DataTable, Pagination, type Column } from "@/components/ui/DataTable";
import { Field, Input, Select, Switch, Textarea } from "@/components/ui/Form";
import { Modal } from "@/components/ui/Modal";
import { PageHeader } from "@/components/ui/PageHeader";
import { EmptyState, ErrorState, InlineAlert, LoadingState, errorMessage } from "@/components/ui/States";
import { useToast } from "@/components/ui/Toast";
import { useSession } from "@/features/auth/session";
import { ApiError, api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { formatDateTime } from "@/lib/format";
import { useList } from "@/lib/useList";

interface WaSettings {
  mode: "manual" | "cloud_api";
  bill_message: string;
  default_bill_message: string;
  auto_send_bills: boolean;
  phone_number_id: string;
  business_account_id: string;
  has_token: boolean;
  bill_template: string;
  template_language: string;
  api_ready: boolean;
  last_error: string;
}
interface Campaign {
  id: string;
  name: string;
  audience: "all" | "due" | "inactive" | "recent";
  audience_days: number;
  message: string;
  template_name: string;
  status: "draft" | "sending" | "done";
  total: number;
  sent: number;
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

type Tab = "campaigns" | "settings" | "log";
const AUDIENCES = ["all", "due", "inactive", "recent"] as const;

export function WhatsAppPage() {
  const { t } = useTranslation();
  const session = useSession();
  const [tab, setTab] = useState<Tab>("campaigns");
  const settings = useQuery({ queryKey: session.key("whatsapp", "settings"), queryFn: () => api<WaSettings>("/whatsapp/settings/") });
  const tabs: { key: Tab; label: string; icon: typeof Megaphone }[] = [
    { key: "campaigns", label: t("whatsapp.tabs.campaigns"), icon: Megaphone },
    { key: "settings", label: t("whatsapp.tabs.settings"), icon: Settings2 },
    { key: "log", label: t("whatsapp.tabs.log"), icon: MessageCircle },
  ];
  return (
    <>
      <PageHeader title={t("whatsapp.title")} description={t("whatsapp.subtitle")} />
      {settings.data && (
        <div className={cn("mb-4 flex items-center gap-3 rounded-lg border px-4 py-3 text-[13px]", settings.data.api_ready ? "border-success-700/20 bg-success-50" : "border-line bg-white")}>
          {settings.data.api_ready ? <Zap className="size-5 text-success-700" /> : <MessageCircle className="size-5 text-[#128C7E]" />}
          <span className="flex-1">{settings.data.api_ready ? t("whatsapp.modeApiOn") : t("whatsapp.modeManualOn")}</span>
          <button type="button" className="font-semibold text-brand-700 hover:underline" onClick={() => setTab("settings")}>{t("whatsapp.change")}</button>
        </div>
      )}
      <div role="tablist" className="mb-4 flex gap-1 overflow-x-auto border-b border-line">
        {tabs.map(({ key, label, icon: Icon }) => (
          <button key={key} role="tab" type="button" aria-selected={tab === key} onClick={() => setTab(key)}
            className={cn("-mb-px inline-flex shrink-0 items-center gap-2 border-b-2 px-3 py-2.5 text-[13.5px] font-medium whitespace-nowrap sm:px-4", tab === key ? "border-brand-500 text-ink" : "border-transparent text-muted hover:text-ink")}>
            <Icon className="size-4" /> {label}
          </button>
        ))}
      </div>
      {tab === "campaigns" && <CampaignsTab apiReady={!!settings.data?.api_ready} />}
      {tab === "settings" && (settings.isPending ? <LoadingState /> : settings.isError ? <ErrorState error={settings.error} onRetry={() => settings.refetch()} /> : <SettingsTab s={settings.data} />)}
      {tab === "log" && <LogTab />}
    </>
  );
}

/* ------------------------------------------------------------ campaigns */

function CampaignsTab({ apiReady }: { apiReady: boolean }) {
  const { t, i18n } = useTranslation();
  const session = useSession();
  const [creating, setCreating] = useState(false);
  const [open, setOpen] = useState<Campaign | null>(null);
  const list = useList<Campaign>(session.key("whatsapp", "campaigns"), "/whatsapp/campaigns/");
  const data = list.query.data;
  const columns: Column<Campaign>[] = [
    { key: "name", header: t("whatsapp.campaign"), cell: (c) => <div><p className="font-medium">{c.name}</p><p className="max-w-md truncate text-xs text-muted">{c.message}</p></div> },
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
      {creating && <NewCampaignModal apiReady={apiReady} onClose={() => setCreating(false)} onCreated={(c) => { setCreating(false); setOpen(c); }} />}
      {open && <CampaignModal campaign={open} apiReady={apiReady} onClose={() => setOpen(null)} />}
    </>
  );
}

function Progress({ c }: { c: Campaign }) {
  const done = c.sent + c.failed + c.skipped;
  const pct = c.total ? (done / c.total) * 100 : 0;
  return (
    <div className="w-40 text-xs">
      <div className="flex justify-between text-muted"><span>{c.sent}/{c.total}</span>{c.failed > 0 && <span className="text-danger-700">{c.failed} ✗</span>}</div>
      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-surface"><div className="h-full rounded-full bg-[#25D366]" style={{ width: `${pct}%` }} /></div>
    </div>
  );
}

function NewCampaignModal({ apiReady, onClose, onCreated }: { apiReady: boolean; onClose: () => void; onCreated: (c: Campaign) => void }) {
  const { t } = useTranslation();
  const session = useSession();
  const qc = useQueryClient();
  const [name, setName] = useState("");
  const [audience, setAudience] = useState<(typeof AUDIENCES)[number]>("all");
  const [days, setDays] = useState("30");
  const [message, setMessage] = useState(t("whatsapp.sampleMessage"));
  const [template, setTemplate] = useState("");
  const [error, setError] = useState<string | null>(null);
  const needsDays = audience === "inactive" || audience === "recent";
  const preview = useQuery({
    queryKey: session.key("whatsapp", "preview", audience, needsDays ? days : ""),
    queryFn: () => api<{ matching: number; with_consent: number }>("/whatsapp/campaigns/preview/", { query: { audience, days } }),
  });
  const create = useMutation({
    mutationFn: () => api<Campaign>("/whatsapp/campaigns/", { method: "POST", body: { name, audience, audience_days: Number(days) || 30, message, template_name: template } }),
    onSuccess: async (c) => {
      await qc.invalidateQueries({ queryKey: session.key("whatsapp") });
      onCreated(c);
    },
    onError: (e) => setError(e instanceof ApiError ? (Object.values(e.fieldErrors())[0] ?? e.message) : errorMessage(e, t)),
  });
  const insert = (ph: string) => setMessage((m) => `${m}${m.endsWith(" ") || !m ? "" : " "}${ph}`);
  const sample = message.replace(/\{name\}/g, t("whatsapp.sampleName")).replace(/\{shop\}/g, session.membership?.organization.name ?? "").replace(/\{due\}/g, "450.00");
  const reach = preview.data?.with_consent ?? 0;
  return (
    <Modal open onClose={onClose} size="lg" title={t("whatsapp.newCampaign")}
      footer={<div className="flex w-full justify-end gap-2"><Button variant="secondary" onClick={onClose}>{t("common.cancel")}</Button><Button loading={create.isPending} disabled={!name.trim() || message.trim().length < 5 || reach === 0} onClick={() => { setError(null); create.mutate(); }}>{t("whatsapp.createFor", { count: reach })}</Button></div>}>
      <div className="space-y-4">
        {error && <InlineAlert>{error}</InlineAlert>}
        <Field label={t("whatsapp.campaignName")} required>{(p) => <Input {...p} value={name} onChange={(e) => setName(e.target.value)} placeholder={t("whatsapp.campaignNamePh")} />}</Field>
        <div className="grid gap-4 sm:grid-cols-[1fr_10rem]">
          <Field label={t("whatsapp.audience")}>{(p) => <Select {...p} value={audience} onChange={(e) => setAudience(e.target.value as typeof audience)}>{AUDIENCES.map((a) => <option key={a} value={a}>{t(`whatsapp.audiences.${a}`, { days })}</option>)}</Select>}</Field>
          {needsDays && <Field label={t("whatsapp.days")}>{(p) => <Input {...p} inputMode="numeric" value={days} onChange={(e) => setDays(e.target.value.replace(/\D/g, ""))} />}</Field>}
        </div>
        {preview.data && (
          <div className="flex items-center gap-3 rounded-md bg-surface px-3 py-2.5 text-[13px]">
            <CheckCircle2 className="size-4 text-success-700" />
            <span>{t("whatsapp.reach", { count: preview.data.with_consent, matching: preview.data.matching })}</span>
          </div>
        )}
        <Field label={t("whatsapp.message")} hint={t("whatsapp.messageHint")}>{(p) => <Textarea {...p} rows={4} value={message} onChange={(e) => setMessage(e.target.value)} />}</Field>
        <div className="flex flex-wrap gap-2">{["{name}", "{shop}", "{due}"].map((ph) => <button key={ph} type="button" onClick={() => insert(ph)} className="rounded-full border border-line px-2.5 py-0.5 font-mono text-xs hover:bg-surface">{ph}</button>)}</div>
        <div className="rounded-xl bg-[#e7ffdb] p-3 text-[13px] whitespace-pre-wrap shadow-card"><p className="mb-1 text-[11px] font-semibold text-[#128C7E]">{t("whatsapp.preview")}</p>{sample}</div>
        {apiReady && <Field label={t("whatsapp.templateName")} hint={t("whatsapp.templateNameHint")}>{(p) => <Input {...p} className="font-mono" value={template} onChange={(e) => setTemplate(e.target.value)} placeholder="festival_offer" />}</Field>}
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
        <div className="grid grid-cols-4 gap-2 text-center text-[13px]">
          {[["total", c.total], ["sent", c.sent], ["skipped", c.skipped], ["failed", c.failed]].map(([k, v]) => (
            <div key={k as string} className="rounded-lg border border-line p-2"><p className="text-xl font-bold tabular">{v as number}</p><p className="text-xs text-muted">{t(`whatsapp.counts.${k}`)}</p></div>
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

/* ------------------------------------------------------------ settings */

function SettingsTab({ s }: { s: WaSettings }) {
  const { t } = useTranslation();
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const [f, setF] = useState({ ...s, access_token: "", bill_message: s.bill_message || s.default_bill_message });
  const [testPhone, setTestPhone] = useState("");
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((p) => ({ ...p, [k]: v }));
  const save = useMutation({
    mutationFn: () => api<WaSettings>("/whatsapp/settings/", { method: "PATCH", body: {
      mode: f.mode, bill_message: f.bill_message === s.default_bill_message ? "" : f.bill_message, auto_send_bills: f.auto_send_bills,
      phone_number_id: f.phone_number_id, business_account_id: f.business_account_id, access_token: f.access_token,
      bill_template: f.bill_template, template_language: f.template_language,
    } }),
    onSuccess: async () => { toast.success(t("whatsapp.saved")); await qc.invalidateQueries({ queryKey: session.key("whatsapp") }); },
    onError: (e) => toast.error(errorMessage(e, t)),
  });
  const test = useMutation({
    mutationFn: () => api<{ status: string; error: string }>("/whatsapp/test/", { method: "POST", body: { phone: testPhone } }),
    onSuccess: (r) => (r.status === "sent" ? toast.success(t("whatsapp.testSent")) : toast.error(r.error)),
    onError: (e) => toast.error(errorMessage(e, t)),
  });
  const sample = f.bill_message.replace("{name}", t("whatsapp.sampleName")).replace("{shop}", session.membership?.organization.name ?? "").replace("{bill_no}", "MAIN-1-2627-000123").replace("{amount}", "1,003.00").replace("{date}", "07 Nov 2026").replace("{link}", "https://erp.xspert.in/b/…");

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_22rem]">
      <div className="space-y-4">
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
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Phone number ID">{(p) => <Input {...p} className="font-mono" value={f.phone_number_id} onChange={(e) => set("phone_number_id", e.target.value.trim())} />}</Field>
                <Field label="WhatsApp Business Account ID">{(p) => <Input {...p} className="font-mono" value={f.business_account_id} onChange={(e) => set("business_account_id", e.target.value.trim())} />}</Field>
              </div>
              <Field label={t("whatsapp.token")} hint={s.has_token ? t("whatsapp.tokenSaved") : t("whatsapp.tokenHint")}>{(p) => <Input {...p} type="password" autoComplete="off" value={f.access_token} onChange={(e) => set("access_token", e.target.value)} placeholder={s.has_token ? "••••••••••••" : ""} />}</Field>
              <div className="grid gap-4 sm:grid-cols-[1fr_8rem]">
                <Field label={t("whatsapp.billTemplate")} hint={t("whatsapp.billTemplateHint")}>{(p) => <Input {...p} className="font-mono" value={f.bill_template} onChange={(e) => set("bill_template", e.target.value.trim())} placeholder="bill_ready" />}</Field>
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
