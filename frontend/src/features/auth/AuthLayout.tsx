import { useEffect, type ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { BrandLogo } from "@/components/brand/BrandLogo";
import { LanguageSelect } from "@/components/layout/LanguageSelect";

export function AuthLayout({
  title,
  subtitle,
  children,
  footer,
}: {
  title: string;
  subtitle?: string;
  children: ReactNode;
  footer?: ReactNode;
}) {
  const { t } = useTranslation();
  useEffect(() => {
    document.title = `${title} · ${t("app.name")}`;
  }, [title, t]);

  return (
    <div className="flex min-h-screen bg-white">
      <aside className="relative hidden w-[42%] max-w-xl flex-col justify-between overflow-hidden border-r border-line bg-surface px-12 py-10 lg:flex">
        <div className="absolute inset-x-0 top-0 h-1 bg-brand-500" aria-hidden />
        <BrandLogo className="h-11 max-w-[200px]" />
        <div>
          <p className="text-3xl leading-tight font-semibold tracking-tight">{t("app.name")}</p>
          <p className="mt-3 max-w-sm text-[15px] text-muted">{t("app.tagline")}</p>
        </div>
        <p className="text-xs text-subtle">
          © {new Date().getFullYear()} Sharp ERP System
        </p>
      </aside>

      <main className="flex flex-1 flex-col px-4 py-6 sm:px-8">
        <div className="flex items-center justify-between lg:justify-end">
          <BrandLogo className="lg:hidden" />
          <LanguageSelect />
        </div>
        <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-10">
          <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
          {subtitle && <p className="mt-1.5 text-muted">{subtitle}</p>}
          <div className="mt-7">{children}</div>
          {footer && <div className="mt-6 text-center text-[13px] text-muted">{footer}</div>}
        </div>
      </main>
    </div>
  );
}
