import { useTranslation } from "react-i18next";

import { Badge } from "./Card";

type Tone = "neutral" | "brand" | "success" | "warning" | "danger" | "info";

const TONES: Record<string, Tone> = {
  draft: "neutral",
  pending_approval: "warning",
  submitted: "warning",
  approved: "info",
  partially_received: "brand",
  dispatched: "brand",
  received: "success",
  posted: "success",
  closed: "neutral",
  cancelled: "danger",
  rejected: "danger",
  unpaid: "danger",
  partial: "warning",
  paid: "success",
  ok: "success",
  low: "warning",
  out: "danger",
};

/** Document/workflow status with a consistent colour across modules. */
export function StatusBadge({ status }: { status: string }) {
  const { t } = useTranslation();
  return <Badge tone={TONES[status] ?? "neutral"}>{t(`status.${status}`, { defaultValue: status })}</Badge>;
}
