import { Clock, MessageCircle, TriangleAlert, X } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { useSession } from "@/features/auth/session";
import { CONTACT } from "@/features/website/siteConfig";
import { cn } from "@/lib/cn";
import { formatDate } from "@/lib/format";

import { useIsCounterUser } from "./counterMode";

const HIDE_KEY = "xspert.trialBanner.hidden";

/**
 * Free-trial countdown shown above every screen for owners and managers.
 * Calm while there is time, amber in the last 3 days (not hideable), red once it has ended.
 */
export function TrialBanner() {
  const { t, i18n } = useTranslation();
  const session = useSession();
  const isCounter = useIsCounterUser();
  const org = session.membership?.organization;
  const sub = org?.subscription;
  const [hidden, setHidden] = useState(() => {
    try {
      return sessionStorage.getItem(HIDE_KEY) === org?.id;
    } catch {
      return false;
    }
  });

  if (!org || !sub || sub.status !== "trialing" || sub.trial_days_left === null || isCounter) return null;

  const left = sub.trial_days_left;
  const expired = sub.trial_expired;
  const urgent = !expired && left <= 3;
  if (hidden && !urgent && !expired) return null;

  const total = Math.max(sub.trial_days, left, 1);
  const usedPct = Math.min(100, Math.max(4, ((total - left) / total) * 100));
  const message = `Hi, I'm using the Sharp ERP free trial for "${org.name}" and would like to choose a plan.`;
  const upgradeHref = `https://wa.me/${CONTACT.whatsapp}?text=${encodeURIComponent(message)}`;

  const title = expired ? t("trial.expired") : left <= 1 ? t("trial.lastDay") : t("trial.daysLeft", { count: left });
  const hint = expired
    ? t("trial.expiredHint")
    : t("trial.hint", { plan: sub.plan, date: sub.trial_ends_at ? formatDate(sub.trial_ends_at, i18n.language) : "" });

  const hide = () => {
    try {
      sessionStorage.setItem(HIDE_KEY, org.id);
    } catch {
      /* ignore */
    }
    setHidden(true);
  };

  return (
    <div
      role="status"
      className={cn(
        "animate-fade-up border-b px-4 py-2.5 sm:px-6 lg:px-8",
        expired ? "border-danger-600/20 bg-danger-50" : urgent ? "border-warning-700/20 bg-warning-50" : "border-brand-100 bg-brand-50",
      )}
    >
      <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-4 gap-y-2">
        <span
          className={cn(
            "inline-flex size-8 shrink-0 items-center justify-center rounded-full",
            expired ? "bg-danger-600 text-white" : urgent ? "bg-warning-700 text-white" : "bg-brand-700 text-white",
          )}
          aria-hidden
        >
          {expired || urgent ? <TriangleAlert className="size-4" /> : <Clock className="size-4" />}
        </span>

        <div className="min-w-0 flex-1">
          <p className={cn("text-sm font-semibold", expired ? "text-danger-700" : urgent ? "text-warning-700" : "text-brand-800")}>{title}</p>
          <p className="text-xs text-muted">{hint}</p>
        </div>

        {!expired && (
          <div className="hidden w-40 sm:block" aria-hidden>
            <div className="flex justify-between text-[11px] text-muted">
              <span>{t("trial.dayOf", { day: Math.min(total, total - left + 1), total })}</span>
            </div>
            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-white">
              <div
                className={cn("h-full rounded-full transition-[width] duration-700", urgent ? "bg-warning-700" : "bg-brand-700")}
                style={{ width: `${usedPct}%` }}
              />
            </div>
          </div>
        )}

        <a
          href={upgradeHref}
          target="_blank"
          rel="noreferrer"
          className={cn(
            "inline-flex h-9 shrink-0 items-center gap-1.5 rounded-md px-3.5 text-[13px] font-semibold text-white transition-colors",
            expired ? "bg-danger-700 hover:bg-danger-600" : "bg-brand-700 hover:bg-brand-800",
          )}
        >
          <MessageCircle className="size-4" /> {t("trial.upgrade")}
        </a>

        {!urgent && !expired && (
          <button type="button" onClick={hide} className="inline-flex size-8 shrink-0 items-center justify-center rounded-md text-muted hover:bg-white/70 hover:text-ink" aria-label={t("trial.hide")}>
            <X className="size-4" />
          </button>
        )}
      </div>
    </div>
  );
}
