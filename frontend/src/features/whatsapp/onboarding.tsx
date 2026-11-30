import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, CreditCard, FileText, Link2, Receipt, Send, Users } from "lucide-react";
import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";

import { Badge, Card, CardBody } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Input, Switch } from "@/components/ui/Form";
import { InlineAlert, LoadingState, errorMessage } from "@/components/ui/States";
import { useToast } from "@/components/ui/Toast";
import { useSession } from "@/features/auth/session";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";

import { ConnectCard, type WaSettings } from "./connect";
import { statusTone, type MetaStatus } from "./templates";

export interface Onboarding {
  steps: {
    connect: { done: boolean; number: string; name: string };
    test: { done: boolean };
    bill: { done: boolean; state: "" | MetaStatus; reason: string };
    templates: { done: boolean; approved: number; pending: number };
    customers: { done: boolean; agreed: number; total: number };
    payment: { done: boolean };
  };
  done: number;
  total: number;
  complete: boolean;
  waba_id: string;
}

export function useOnboarding() {
  const session = useSession();
  return useQuery({
    queryKey: session.key("whatsapp", "onboarding"),
    queryFn: () => api<Onboarding>("/whatsapp/onboarding/"),
    // While Meta reviews a template, check again every 15s so the step turns green by itself.
    refetchInterval: (q) => {
      const st = q.state.data?.steps;
      return st && (st.bill.state === "PENDING" || (st.templates.pending > 0 && !st.templates.done)) ? 15_000 : false;
    },
  });
}

/** Interakt-style 'Get started': every step is done right here, nothing to set up on other websites. */
export function GetStarted({ s, onGo }: { s: WaSettings; onGo: (tab: "templates" | "settings" | "campaigns") => void }) {
  const { t } = useTranslation();
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const navigate = useNavigate();
  const ob = useOnboarding();
  const [phone, setPhone] = useState("");
  const refresh = () => qc.invalidateQueries({ queryKey: session.key("whatsapp") });
  const step = useMutation({
    mutationFn: (p: { step: string; body?: object }) => api<Onboarding & { result?: { created: number; errors: string[] } }>(`/whatsapp/onboarding/${p.step}/`, { method: "POST", body: p.body }),
    onSuccess: async (r, p) => {
      await refresh();
      if (r.result?.errors.length) toast.error(r.result.errors[0]);
      else if (p.step !== "payment") toast.success(t("whatsapp.tpl.submitted"));
    },
    onError: (e) => toast.error(errorMessage(e, t)),
  });
  const test = useMutation({
    mutationFn: () => api<{ status: string; error: string }>("/whatsapp/test/", { method: "POST", body: { phone } }),
    onSuccess: async (r) => {
      await refresh();
      if (r.status === "sent") toast.success(t("whatsapp.testSent"));
      else toast.error(r.error);
    },
    onError: (e) => toast.error(errorMessage(e, t)),
  });

  if (ob.isPending || !ob.data) return <LoadingState />;
  const o = ob.data;
  const st = o.steps;
  const connected = st.connect.done;
  const pct = Math.round((o.done / o.total) * 100);
  const running = (k: string) => step.isPending && step.variables?.step === k;

  return (
    <div className="space-y-4">
      <Card>
        <CardBody className="space-y-3">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <p className="text-lg font-bold">{o.complete ? t("whatsapp.ob.allDone") : t("whatsapp.ob.title")}</p>
              <p className="text-[13px] text-muted">{o.complete ? t("whatsapp.ob.allDoneHelp") : t("whatsapp.ob.subtitle")}</p>
            </div>
            <p className="text-sm font-semibold tabular">{t("whatsapp.ob.progress", { done: o.done, total: o.total })}</p>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-surface"><div className="h-full rounded-full bg-[#25D366] transition-all" style={{ width: `${pct}%` }} /></div>
          {o.complete && <Button onClick={() => onGo("campaigns")}>{t("whatsapp.ob.firstCampaign")}</Button>}
        </CardBody>
      </Card>

      <ol className="space-y-3">
        <Step n={1} done={connected} icon={<Link2 className="size-4" />} title={t("whatsapp.ob.connect.title")} help={t("whatsapp.ob.connect.help")}>
          {connected ? (
            <p className="text-[13px]"><strong>{st.connect.number}</strong>{st.connect.name && ` · ${st.connect.name}`}</p>
          ) : s.embedded_signup ? (
            <ConnectCard s={s} />
          ) : (
            <InlineAlert tone="warning">
              {session.me.user.is_platform_admin ? t("whatsapp.ob.connect.notReadyAdmin") : t("whatsapp.ob.connect.notReady")}{" "}
              {session.me.user.is_platform_admin && <button type="button" className="font-semibold underline" onClick={() => navigate("/platform")}>{t("whatsapp.ob.connect.openPlatform")}</button>}
              <button type="button" className="ml-2 font-semibold underline" onClick={() => onGo("settings")}>{t("whatsapp.ob.connect.manual")}</button>
            </InlineAlert>
          )}
        </Step>

        <Step n={2} done={st.test.done} locked={!connected} icon={<Send className="size-4" />} title={t("whatsapp.ob.test.title")} help={t("whatsapp.ob.test.help")}>
          {!st.test.done && connected && (
            <div className="flex flex-wrap gap-2">
              <Input className="w-56" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="98765 43210" aria-label={t("whatsapp.testTo")} />
              <Button loading={test.isPending} disabled={phone.replace(/\D/g, "").length < 10} onClick={() => test.mutate()}>{t("whatsapp.sendTest")}</Button>
            </div>
          )}
        </Step>

        <Step n={3} done={st.bill.done} locked={!connected} icon={<Receipt className="size-4" />} title={t("whatsapp.ob.bill.title")} help={t("whatsapp.ob.bill.help")}>
          {connected && !st.bill.done && (
            <div className="flex flex-wrap items-center gap-3">
              {st.bill.state && <Badge tone={statusTone(st.bill.state)}>{t(`whatsapp.tpl.status.${st.bill.state}`)}</Badge>}
              {st.bill.reason && <span className="text-xs text-danger-700">{st.bill.reason}</span>}
              {st.bill.state === "PENDING" ? (
                <span className="text-xs text-muted">{t("whatsapp.ob.waiting")}</span>
              ) : (
                <Button loading={running("bill-template")} onClick={() => step.mutate({ step: "bill-template" })}>
                  {st.bill.state ? t("whatsapp.ob.tryAgain") : t("whatsapp.ob.bill.action")}
                </Button>
              )}
            </div>
          )}
        </Step>

        <Step n={4} done={st.templates.done} locked={!connected} icon={<FileText className="size-4" />} title={t("whatsapp.ob.templates.title")} help={t("whatsapp.ob.templates.help")}>
          {connected && (
            <div className="flex flex-wrap items-center gap-3">
              {(st.templates.approved > 0 || st.templates.pending > 0) && (
                <span className="text-[13px] text-muted">{t("whatsapp.ob.templates.count", { approved: st.templates.approved, pending: st.templates.pending })}</span>
              )}
              {!st.templates.done && st.templates.pending === 0 && (
                <Button loading={running("starter-templates")} onClick={() => step.mutate({ step: "starter-templates" })}>{t("whatsapp.ob.templates.action")}</Button>
              )}
              {st.templates.pending > 0 && !st.templates.done && <span className="text-xs text-muted">{t("whatsapp.ob.waiting")}</span>}
              <Button variant="ghost" onClick={() => onGo("templates")}>{t("whatsapp.ob.templates.own")}</Button>
            </div>
          )}
        </Step>

        <Step n={5} done={st.customers.done} icon={<Users className="size-4" />} title={t("whatsapp.ob.customers.title")} help={t("whatsapp.ob.customers.help")}>
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-[13px] text-muted">{t("whatsapp.ob.customers.count", { agreed: st.customers.agreed, total: st.customers.total })}</span>
            <Button variant="secondary" onClick={() => navigate("/customers")}>{t("whatsapp.ob.customers.action")}</Button>
          </div>
        </Step>

        <Step n={6} done={st.payment.done} locked={!connected} icon={<CreditCard className="size-4" />} title={t("whatsapp.ob.payment.title")} help={t("whatsapp.ob.payment.help")}>
          {connected && (
            <div className="space-y-3">
              {!st.payment.done && (
                <a href={`https://business.facebook.com/billing_hub/accounts/details?asset_id=${encodeURIComponent(o.waba_id)}`} target="_blank" rel="noreferrer"
                  className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-brand-700 hover:underline">
                  {t("whatsapp.ob.payment.open")} ↗
                </a>
              )}
              <Switch checked={st.payment.done} onChange={(v) => step.mutate({ step: "payment", body: { confirmed: v } })} label={t("whatsapp.ob.payment.confirm")} />
            </div>
          )}
        </Step>
      </ol>
    </div>
  );
}

function Step({ n, done, locked, icon, title, help, children }: { n: number; done: boolean; locked?: boolean; icon: ReactNode; title: string; help: string; children?: ReactNode }) {
  return (
    <li className={cn("flex gap-4 rounded-xl border bg-white p-4", done ? "border-success-700/20" : "border-line", locked && "opacity-60")}>
      <span className={cn("grid size-9 shrink-0 place-items-center rounded-full text-sm font-bold", done ? "bg-[#25D366] text-white" : "bg-surface text-muted")}>
        {done ? <Check className="size-5" /> : n}
      </span>
      <div className="min-w-0 flex-1 space-y-2">
        <div>
          <p className="flex items-center gap-2 font-semibold"><span className="text-muted">{icon}</span>{title}</p>
          <p className="text-[13px] text-muted">{help}</p>
        </div>
        {!locked && children}
      </div>
    </li>
  );
}
