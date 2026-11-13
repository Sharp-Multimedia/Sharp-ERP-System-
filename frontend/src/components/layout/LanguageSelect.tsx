import { Languages } from "lucide-react";
import { useTranslation } from "react-i18next";

import { useAuth } from "@/features/auth/session";
import { LANGUAGES, type Lang } from "@/i18n";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";

export function LanguageSelect({ className }: { className?: string }) {
  const { t, i18n } = useTranslation();
  const { session } = useAuth();

  const change = (lang: Lang) => {
    void i18n.changeLanguage(lang);
    if (session && session.me.user.preferred_language !== lang) {
      // Persist the preference; a failure only means it is not remembered server-side.
      api("/auth/me/", { method: "PATCH", body: { preferred_language: lang } })
        .then(() => session.refresh())
        .catch(() => undefined);
    }
  };

  return (
    <label className={cn("relative inline-flex items-center", className)}>
      <span className="sr-only">{t("shell.language")}</span>
      <Languages className="pointer-events-none absolute left-2.5 size-4 text-muted" aria-hidden />
      <select
        value={i18n.language}
        onChange={(e) => change(e.target.value as Lang)}
        className="h-9 appearance-none rounded-md border border-line bg-white pr-3 pl-8 text-[13px] font-medium hover:border-line-strong focus:border-brand-500 focus:outline-none"
      >
        {LANGUAGES.map((l) => (
          <option key={l} value={l}>
            {t(`languages.${l}`)}
          </option>
        ))}
      </select>
    </label>
  );
}
