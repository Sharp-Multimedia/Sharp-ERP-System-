import { useMutation } from "@tanstack/react-query";
import { MessageCircle } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/Button";
import { errorMessage } from "@/components/ui/States";
import { useToast } from "@/components/ui/Toast";
import { api } from "@/lib/api";

interface ShareResult {
  mode: "manual" | "cloud_api";
  status: "opened" | "sent" | "failed";
  error: string;
  message: string;
  url: string;
}

/**
 * Send this bill to the customer on WhatsApp.
 * Tap-to-send: opens WhatsApp with the message ready. API mode: sends it, and falls back to tap-to-send if it fails.
 */
export function WhatsAppBillButton({ invoiceId, phone, size = "md" }: { invoiceId: string; phone?: string | null; size?: "sm" | "md" }) {
  const { t } = useTranslation();
  const toast = useToast();
  const share = useMutation({
    mutationFn: () => api<ShareResult>(`/whatsapp/bills/${invoiceId}/send/`, { method: "POST" }),
    onSuccess: (r) => {
      if (r.status === "sent") toast.success(t("whatsapp.billSent"));
      else if (r.status === "failed") {
        toast.error(t("whatsapp.billFailed", { error: r.error }));
        window.open(r.url, "_blank", "noopener");
      } else window.open(r.url, "_blank", "noopener");
    },
    onError: (e) => toast.error(errorMessage(e, t)),
  });
  if (!phone) return null;
  return (
    <Button
      variant="secondary"
      size={size}
      loading={share.isPending}
      onClick={() => share.mutate()}
      icon={<MessageCircle className="size-4 text-[#128C7E]" />}
      title={t("whatsapp.sendBillHint")}
    >
      WhatsApp
    </Button>
  );
}
