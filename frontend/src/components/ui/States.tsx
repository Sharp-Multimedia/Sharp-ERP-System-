import { AlertTriangle, Inbox, Loader2 } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { ApiError, NetworkError } from "@/lib/api";
import { cn } from "@/lib/cn";

export function Spinner({ className }: { className?: string }) {
  return <Loader2 aria-hidden className={cn("size-5 animate-spin", className)} />;
}

export function LoadingState({ label, className }: { label?: string; className?: string }) {
  const { t } = useTranslation();
  return (
    <div
      role="status"
      className={cn("flex items-center justify-center gap-2 py-16 text-muted", className)}
    >
      <Spinner />
      <span>{label ?? t("common.loading")}</span>
    </div>
  );
}

export function EmptyState({
  title,
  hint,
  action,
  icon,
}: {
  title: string;
  hint?: string;
  action?: ReactNode;
  icon?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
      <div className="mb-3 flex size-11 items-center justify-center rounded-full bg-surface text-subtle">
        {icon ?? <Inbox className="size-5" aria-hidden />}
      </div>
      <p className="font-semibold">{title}</p>
      {hint && <p className="mt-1 max-w-sm text-muted">{hint}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function errorMessage(error: unknown, t: (k: string) => string) {
  if (error instanceof NetworkError) return t("errors.network");
  if (error instanceof ApiError) {
    if (error.status === 404) return t("errors.notFound");
    if (error.status === 403 && error.code === "permission_denied") return error.message;
    return error.message || t("errors.generic");
  }
  return t("errors.generic");
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const { t } = useTranslation();
  return (
    <div role="alert" className="flex flex-col items-center justify-center px-6 py-14 text-center">
      <div className="mb-3 flex size-11 items-center justify-center rounded-full bg-danger-50 text-danger-700">
        <AlertTriangle className="size-5" aria-hidden />
      </div>
      <p className="font-semibold">{error instanceof ApiError && error.status === 403 ? t("errors.noAccess") : t("errors.loadFailed")}</p>
      <p className="mt-1 max-w-sm text-muted">{errorMessage(error, t)}</p>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="mt-4 font-semibold text-brand-700 hover:text-brand-800"
        >
          {t("common.retry")}
        </button>
      )}
    </div>
  );
}

export function InlineAlert({
  tone = "danger",
  children,
}: {
  tone?: "danger" | "warning" | "info" | "success";
  children: ReactNode;
}) {
  const tones = {
    danger: "bg-danger-50 text-danger-700 border-danger-700/20",
    warning: "bg-warning-50 text-warning-700 border-warning-700/20",
    info: "bg-info-50 text-info-700 border-info-700/20",
    success: "bg-success-50 text-success-700 border-success-700/20",
  };
  return (
    <div
      role={tone === "danger" ? "alert" : "status"}
      className={cn("rounded-md border px-3 py-2.5 text-[13px]", tones[tone])}
    >
      {children}
    </div>
  );
}
