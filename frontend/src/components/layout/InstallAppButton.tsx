import { MonitorDown } from "lucide-react";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/cn";
import { useInstallPrompt } from "@/lib/installPrompt";

/** Shown only when the browser reports the app as installable (Chrome/Edge, not yet installed). */
export function InstallAppButton({ className }: { className?: string }) {
  const { t } = useTranslation();
  const install = useInstallPrompt();
  if (!install) return null;
  return (
    <button
      type="button"
      onClick={() => void install()}
      className={cn(
        "inline-flex h-9 items-center gap-1.5 rounded-md border border-line bg-white px-3 text-[13px] font-semibold text-ink hover:bg-surface",
        className,
      )}
      title={t("shell.installAppHint")}
    >
      <MonitorDown className="size-4" /> <span className="hidden sm:inline">{t("shell.installApp")}</span>
    </button>
  );
}
