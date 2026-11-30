import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Circle, Copy, RefreshCw, ShieldCheck } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/Button";
import { Card, CardBody, CardHeader } from "@/components/ui/Card";
import { Field, Input, PasswordInput } from "@/components/ui/Form";
import { ErrorState, InlineAlert, LoadingState, errorMessage } from "@/components/ui/States";
import { useToast } from "@/components/ui/Toast";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { formatDateTime } from "@/lib/format";

interface MetaApp {
  app_id: string;
  config_id: string;
  graph_version: string;
  has_app_secret: boolean;
  effective: { app_id: string; config_id: string; graph_version: string; has_app_secret: boolean };
  one_click_ready: boolean;
  webhook_url: string;
  webhook_verify_token: string;
  webhook_verified_at: string | null;
  last_webhook_at: string | null;
  connected_businesses: number;
}

/** Platform admin: our Meta app for WhatsApp one-click connect + webhook, entered here instead of server files. */
export function PlatformWhatsApp() {
  const { t, i18n } = useTranslation();
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ["platform", "whatsapp"], queryFn: () => api<MetaApp>("/platform/whatsapp/") });
  if (q.isPending) return <LoadingState />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  return <Form key={q.data.app_id + q.data.config_id} m={q.data} lang={i18n.language} t={t} qc={qc} toast={toast} />;
}

function Form({ m, lang, t, qc, toast }: { m: MetaApp; lang: string; t: ReturnType<typeof useTranslation>["t"]; qc: ReturnType<typeof useQueryClient>; toast: ReturnType<typeof useToast> }) {
  const [f, setF] = useState({ app_id: m.app_id || m.effective.app_id, app_secret: "", config_id: m.config_id || m.effective.config_id, graph_version: m.graph_version });
  const [check, setCheck] = useState<{ ok: boolean; app_name?: string; error?: string } | null>(null);
  const save = useMutation({
    mutationFn: (body: object) => api<MetaApp>("/platform/whatsapp/", { method: "PATCH", body }),
    onSuccess: (d) => {
      qc.setQueryData(["platform", "whatsapp"], d);
      toast.success(t("platform.whatsapp.saved"));
    },
    onError: (e) => toast.error(errorMessage(e, t)),
  });
  const verify = useMutation({
    mutationFn: () => api<{ ok: boolean; app_name?: string; error?: string }>("/platform/whatsapp/", { method: "POST" }),
    onSuccess: setCheck,
    onError: (e) => setCheck({ ok: false, error: errorMessage(e, t) }),
  });
  const copy = async (v: string) => {
    try {
      await navigator.clipboard.writeText(v);
      toast.success(t("whatsapp.webhook.copied"));
    } catch {
      window.prompt("", v);
    }
  };
  const checks = [
    { ok: !!m.effective.app_id && m.effective.has_app_secret, label: t("platform.whatsapp.checks.app") },
    { ok: m.one_click_ready, label: t("platform.whatsapp.checks.oneClick") },
    { ok: !!m.webhook_verified_at, label: t("platform.whatsapp.checks.webhook"), sub: m.webhook_verified_at ? formatDateTime(m.webhook_verified_at, lang) : "" },
    { ok: !!m.last_webhook_at, label: t("platform.whatsapp.checks.events"), sub: m.last_webhook_at ? formatDateTime(m.last_webhook_at, lang) : "" },
  ];

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_24rem]">
      <div className="space-y-4">
        <Card>
          <CardBody className="grid gap-3 sm:grid-cols-2">
            {checks.map((c) => (
              <div key={c.label} className="flex items-start gap-2.5">
                {c.ok ? <CheckCircle2 className="mt-0.5 size-5 text-success-700" /> : <Circle className="mt-0.5 size-5 text-subtle" />}
                <div>
                  <p className={cn("text-sm font-medium", !c.ok && "text-muted")}>{c.label}</p>
                  {c.sub && <p className="text-xs text-muted">{c.sub}</p>}
                </div>
              </div>
            ))}
            <p className="text-xs text-muted sm:col-span-2">{t("platform.whatsapp.connected", { count: m.connected_businesses })}</p>
          </CardBody>
        </Card>

        <Card>
          <CardHeader title={t("platform.whatsapp.appTitle")} description={t("platform.whatsapp.appHelp")} />
          <CardBody className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="App ID" required>{(p) => <Input {...p} className="font-mono" value={f.app_id} onChange={(e) => setF({ ...f, app_id: e.target.value })} />}</Field>
              <Field label="App secret" required hint={m.has_app_secret ? t("whatsapp.tokenSaved") : t("platform.whatsapp.secretHint")}>
                {(p) => <PasswordInput {...p} autoComplete="off" value={f.app_secret} onChange={(e) => setF({ ...f, app_secret: e.target.value })} placeholder={m.has_app_secret ? "••••••••" : ""} />}
              </Field>
              <Field label={t("platform.whatsapp.configId")} required hint={t("platform.whatsapp.configIdHint")}>
                {(p) => <Input {...p} className="font-mono" value={f.config_id} onChange={(e) => setF({ ...f, config_id: e.target.value })} />}
              </Field>
              <Field label={t("platform.whatsapp.version")} hint={t("platform.whatsapp.versionHint")}>
                {(p) => <Input {...p} className="font-mono" value={f.graph_version} onChange={(e) => setF({ ...f, graph_version: e.target.value })} placeholder={m.effective.graph_version} />}
              </Field>
            </div>
            {check && (
              <InlineAlert tone={check.ok ? "success" : "danger"}>
                {check.ok ? t("platform.whatsapp.checkOk", { name: check.app_name }) : check.error}
              </InlineAlert>
            )}
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="secondary" icon={<ShieldCheck className="size-4" />} loading={verify.isPending} onClick={() => verify.mutate()}>{t("platform.whatsapp.check")}</Button>
              <Button loading={save.isPending} onClick={() => save.mutate({ ...f, app_secret: f.app_secret || undefined })}>{t("common.save")}</Button>
            </div>
          </CardBody>
        </Card>

        <Card>
          <CardHeader title={t("whatsapp.webhook.title")} description={t("platform.whatsapp.webhookHelp")} />
          <CardBody className="space-y-3">
            {[["url", m.webhook_url], ["token", m.webhook_verify_token]].map(([k, v]) => (
              <div key={k}>
                <p className="mb-1 text-[13px] font-medium">{t(`whatsapp.webhook.${k}`)}</p>
                <div className="flex gap-2">
                  <code className="min-w-0 flex-1 truncate rounded-md border border-line bg-surface px-3 py-2 text-xs">{v}</code>
                  <Button variant="secondary" size="sm" icon={<Copy className="size-3.5" />} onClick={() => void copy(v)} aria-label={t("whatsapp.webhook.copy")} />
                </div>
              </div>
            ))}
            <p className="text-xs text-muted">{t("whatsapp.webhook.fields")}</p>
            <Button variant="ghost" size="sm" icon={<RefreshCw className="size-3.5" />} loading={save.isPending} onClick={() => save.mutate({ regenerate_token: true })}>{t("platform.whatsapp.newToken")}</Button>
          </CardBody>
        </Card>
      </div>

      <Card className="self-start">
        <CardHeader title={t("platform.whatsapp.guideTitle")} description={t("platform.whatsapp.guideHelp")} />
        <CardBody>
          <ol className="list-decimal space-y-2.5 pl-5 text-[13px] text-muted">
            {[1, 2, 3, 4, 5, 6].map((n) => (
              <li key={n}>{t(`platform.whatsapp.guide.${n}`, { domain: window.location.host })}</li>
            ))}
          </ol>
          <a href="https://developers.facebook.com/apps/" target="_blank" rel="noreferrer" className="mt-3 inline-block text-[13px] font-semibold text-brand-700 hover:underline">developers.facebook.com ↗</a>
        </CardBody>
      </Card>
    </div>
  );
}
