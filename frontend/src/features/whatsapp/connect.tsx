import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, MessageCircle, Zap } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { Badge, Card, CardBody } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/Modal";
import { InlineAlert, errorMessage } from "@/components/ui/States";
import { useToast } from "@/components/ui/Toast";
import { useSession } from "@/features/auth/session";
import { api } from "@/lib/api";
import { SignupCancelled, launchWhatsAppSignup, type EmbeddedSignupConfig } from "@/lib/facebook";
import { formatDateTime } from "@/lib/format";

export interface WaSettings {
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
  connected_via: "" | "embedded" | "manual";
  connected_at: string | null;
  display_phone_number: string;
  verified_name: string;
  quality_rating: string;
  embedded_signup: EmbeddedSignupConfig | null;
  has_app_secret: boolean;
  webhook_url: string;
  webhook_verify_token: string;
}

/** Interakt-style one-click connect: Meta's popup does the account and number setup, we save the result. */
export function ConnectCard({ s }: { s: WaSettings }) {
  const { t, i18n } = useTranslation();
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const [error, setError] = useState<string | null>(null);
  const [confirmOff, setConfirmOff] = useState(false);
  const refresh = () => qc.invalidateQueries({ queryKey: session.key("whatsapp") });
  const connect = useMutation({
    mutationFn: async () => {
      const r = await launchWhatsAppSignup(s.embedded_signup!);
      return api<WaSettings>("/whatsapp/connect/", { method: "POST", body: r });
    },
    onSuccess: async (cfg) => {
      setError(null);
      toast.success(t("whatsapp.connected", { number: cfg.display_phone_number || cfg.phone_number_id }));
      await refresh();
    },
    onError: (e) => setError(e instanceof SignupCancelled ? t("whatsapp.signupCancelled") : errorMessage(e, t)),
  });
  const disconnect = useMutation({
    mutationFn: () => api<WaSettings>("/whatsapp/disconnect/", { method: "POST" }),
    onSuccess: async () => {
      setConfirmOff(false);
      toast.success(t("whatsapp.disconnected"));
      await refresh();
    },
    onError: (e) => toast.error(errorMessage(e, t)),
  });

  if (!s.embedded_signup && !s.api_ready) return null;
  const quality = s.quality_rating.toUpperCase();
  return (
    <Card>
      <CardBody className="space-y-3">
        {error && <InlineAlert>{error}</InlineAlert>}
        {s.api_ready ? (
          <div className="flex flex-wrap items-center gap-4">
            <div className="grid size-12 place-items-center rounded-full bg-[#25D366]/15"><CheckCircle2 className="size-6 text-[#128C7E]" /></div>
            <div className="min-w-0 flex-1">
              <p className="font-semibold">{t("whatsapp.connectedTitle")}</p>
              <p className="text-[13px] text-muted">
                {s.display_phone_number || s.phone_number_id}
                {s.verified_name && ` · ${s.verified_name}`}
                {s.connected_at && ` · ${formatDateTime(s.connected_at, i18n.language)}`}
              </p>
            </div>
            {quality && <Badge tone={quality === "GREEN" ? "success" : quality === "YELLOW" ? "warning" : "danger"}>{t("whatsapp.quality", { q: quality })}</Badge>}
            {s.embedded_signup && <Button variant="secondary" loading={connect.isPending} onClick={() => connect.mutate()}>{t("whatsapp.reconnect")}</Button>}
            <Button variant="ghost" onClick={() => setConfirmOff(true)}>{t("whatsapp.disconnect")}</Button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-4">
            <div className="grid size-12 place-items-center rounded-full bg-[#25D366]/15"><MessageCircle className="size-6 text-[#128C7E]" /></div>
            <div className="min-w-0 flex-1">
              <p className="font-semibold">{t("whatsapp.connectTitle")}</p>
              <p className="text-[13px] text-muted">{t("whatsapp.connectHelp")}</p>
            </div>
            <Button className="bg-[#25D366] text-white hover:bg-[#1ebe5b] active:bg-[#1ebe5b]" icon={<Zap className="size-4" />} loading={connect.isPending} onClick={() => connect.mutate()}>
              {t("whatsapp.connectButton")}
            </Button>
          </div>
        )}
        {!s.api_ready && (
          <ol className="grid gap-2 border-t border-line pt-3 text-xs text-muted sm:grid-cols-3">
            {[1, 2, 3].map((n) => <li key={n}><span className="mr-1 font-semibold text-ink">{n}.</span>{t(`whatsapp.connectStep.${n}`)}</li>)}
          </ol>
        )}
      </CardBody>
      <ConfirmDialog open={confirmOff} onClose={() => setConfirmOff(false)} danger loading={disconnect.isPending}
        title={t("whatsapp.disconnectTitle")} body={t("whatsapp.disconnectBody")} confirmLabel={t("whatsapp.disconnect")}
        onConfirm={() => disconnect.mutate()} />
    </Card>
  );
}
