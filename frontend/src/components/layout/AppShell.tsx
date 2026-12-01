import { useMutation } from "@tanstack/react-query";
import {
  ChevronDown,
  LogOut,
  Maximize,
  Menu,
  Mic,
  PanelLeftClose,
  PanelLeftOpen,
  Sparkles,
  UserRound,
  Wifi,
  WifiOff,
  X,
} from "lucide-react";
import { Suspense, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";

import { BrandLogo } from "@/components/brand/BrandLogo";
import { IconButton } from "@/components/ui/Button";
import { ErrorBoundary } from "@/components/ui/ErrorBoundary";
import { LoadingState } from "@/components/ui/States";
import { AiAssistantDrawer } from "@/features/assistant/AiAssistantDrawer";
import { useAuth, useSession } from "@/features/auth/session";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { useOnline } from "@/lib/useOnline";

import { InstallAppButton } from "./InstallAppButton";
import { LanguageSelect } from "./LanguageSelect";
import { TrialBanner } from "./TrialBanner";
import { useCounterFullscreen, useIsCounterUser } from "./counterMode";
import { COUNTER_LOGIN, PLATFORM_ADMIN, visibleNav } from "./nav";

const COLLAPSE_KEY = "sharp.sidebar.collapsed";

export function AppShell() {
  const { t } = useTranslation();
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem(COLLAPSE_KEY) === "1";
    } catch {
      return false;
    }
  });
  const [mobileOpen, setMobileOpen] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [voiceSeq, setVoiceSeq] = useState(0);
  const location = useLocation();

  useEffect(() => setMobileOpen(false), [location.pathname]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.altKey && e.key.toLowerCase() === "a") || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k")) {
        e.preventDefault();
        setAiOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const toggleCollapsed = () => {
    setCollapsed((c) => {
      try {
        localStorage.setItem(COLLAPSE_KEY, c ? "0" : "1");
      } catch {
        /* ignore */
      }
      return !c;
    });
  };

  return (
    <div className="min-h-screen bg-surface">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-white focus:px-3 focus:py-2 focus:shadow-pop"
      >
        {t("shell.skipToContent")}
      </a>

      {/* Mobile drawer backdrop */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-30 bg-ink/40 lg:hidden"
          onClick={() => setMobileOpen(false)}
          aria-hidden
        />
      )}

      <Sidebar
        collapsed={collapsed}
        mobileOpen={mobileOpen}
        onToggle={toggleCollapsed}
        onCloseMobile={() => setMobileOpen(false)}
      />

      <div className={cn("flex min-h-screen flex-col transition-[padding]", collapsed ? "lg:pl-16" : "lg:pl-60")}>
        <Topbar
          onOpenMenu={() => setMobileOpen(true)}
          onOpenAi={() => setAiOpen(true)}
          onStartVoiceAi={() => {
            setAiOpen(true);
            setVoiceSeq((n) => n + 1);
          }}
        />
        <TrialBanner />
        <OfflineBanner />
        <main id="main" tabIndex={-1} className="flex-1 px-4 py-6 focus:outline-none sm:px-6 lg:px-8">
          <div className="mx-auto max-w-7xl">
            <ErrorBoundary resetKey={location.pathname}>
              <Suspense fallback={<LoadingState />}>
                <Outlet />
              </Suspense>
            </ErrorBoundary>
          </div>
        </main>
      </div>

      {!aiOpen && (
        <div className="fixed right-5 bottom-5 z-30 flex items-center gap-1.5 print:hidden">
          <button
            type="button"
            onClick={() => {
              setAiOpen(true);
              setVoiceSeq((n) => n + 1);
            }}
            title={t("assistant.tapToSpeak")}
            aria-label={t("assistant.tapToSpeak")}
            className="grid size-11 place-items-center rounded-full border border-line bg-white text-brand-700 shadow-lg transition hover:scale-105 hover:bg-brand-50"
          >
            <Mic className="size-5" />
          </button>
          <button
            type="button"
            onClick={() => setAiOpen(true)}
            className="inline-flex h-11 items-center gap-2 rounded-full bg-brand-700 px-4 text-sm font-semibold text-white shadow-lg transition hover:scale-[1.03] hover:bg-brand-800"
          >
            <Sparkles className="size-4" />
            <span>{t("assistant.askAi")}</span>
          </button>
        </div>
      )}

      <AiAssistantDrawer open={aiOpen} onClose={() => setAiOpen(false)} autoListenKey={voiceSeq} />
    </div>
  );
}

function Sidebar({
  collapsed,
  mobileOpen,
  onToggle,
  onCloseMobile,
}: {
  collapsed: boolean;
  mobileOpen: boolean;
  onToggle: () => void;
  onCloseMobile: () => void;
}) {
  const { t } = useTranslation();
  const session = useSession();
  const counterUser = useIsCounterUser();
  const sections = visibleNav((p) =>
    p === PLATFORM_ADMIN ? session.me.user.is_platform_admin : p === COUNTER_LOGIN ? counterUser : session.can(p),
  );

  return (
    <aside
      className={cn(
        "fixed inset-y-0 left-0 z-40 flex flex-col border-r border-line bg-white transition-[width,transform]",
        collapsed ? "lg:w-16" : "lg:w-60",
        "w-64",
        mobileOpen ? "translate-x-0" : "-translate-x-full lg:translate-x-0",
      )}
      aria-label="Main navigation"
    >
      <div className={cn("flex h-16 items-center border-b border-line px-4", collapsed && "lg:justify-center lg:px-0")}>
        <Link to="/" className="flex min-w-0 items-center" aria-label={t("shell.home")}>
          <BrandLogo compact={collapsed} className={cn(collapsed && "hidden lg:block")} />
          {collapsed && <BrandLogo className="lg:hidden" />}
        </Link>
        <IconButton label={t("common.close")} onClick={onCloseMobile} className="ml-auto lg:hidden">
          <X className="size-4" />
        </IconButton>
      </div>

      <nav className="flex-1 overflow-y-auto px-2 py-4">
        {sections.map((section) => (
          <div key={section.labelKey} className="mb-5">
            <p
              className={cn(
                "mb-2 px-3 text-xs font-semibold tracking-wider text-subtle uppercase",
                collapsed && "lg:sr-only",
              )}
            >
              {t(section.labelKey)}
            </p>
            <ul className="space-y-1">
              {section.items.map((item) => (
                <li key={item.to}>
                  <NavLink
                    to={item.to}
                    end={item.end}
                    title={collapsed ? t(item.labelKey) : undefined}
                    className={({ isActive }) =>
                      cn(
                        "group relative flex h-10 items-center gap-3 rounded-md px-3 text-[14.5px] font-medium transition-colors",
                        collapsed && "lg:justify-center lg:px-0",
                        isActive
                          ? "bg-brand-50 text-brand-800"
                          : "text-muted hover:bg-surface hover:text-ink",
                      )
                    }
                  >
                    {({ isActive }) => (
                      <>
                        {isActive && (
                          <span className="absolute top-1.5 bottom-1.5 left-0 w-0.5 rounded-full bg-brand-500" aria-hidden />
                        )}
                        <item.icon className={cn("size-5 shrink-0", isActive && "text-brand-600")} aria-hidden />
                        <span className={cn("truncate", collapsed && "lg:sr-only")}>{t(item.labelKey)}</span>
                      </>
                    )}
                  </NavLink>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </nav>

      <div className="hidden border-t border-line p-2 lg:block">
        <button
          type="button"
          onClick={onToggle}
          className={cn(
            "flex h-10 w-full items-center gap-3 rounded-md px-3 text-sm font-medium text-muted hover:bg-surface hover:text-ink",
            collapsed && "justify-center px-0",
          )}
          aria-label={collapsed ? t("shell.expand") : t("shell.collapse")}
        >
          {collapsed ? <PanelLeftOpen className="size-5" /> : <PanelLeftClose className="size-5" />}
          {!collapsed && <span>{t("shell.collapse")}</span>}
        </button>
      </div>
    </aside>
  );
}

function Topbar({
  onOpenMenu,
  onOpenAi,
  onStartVoiceAi,
}: {
  onOpenMenu: () => void;
  onOpenAi: () => void;
  onStartVoiceAi: () => void;
}) {
  const { t } = useTranslation();
  const counterUser = useIsCounterUser();
  const fullscreen = useCounterFullscreen(counterUser);
  return (
    <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b border-line bg-white/95 px-4 backdrop-blur sm:px-6 lg:px-8">
      <IconButton label={t("shell.openMenu")} onClick={onOpenMenu} className="-ml-2 lg:hidden">
        <Menu className="size-5" />
      </IconButton>
      <TenantSelector />
      <div className="ml-auto flex items-center gap-2">
        <div className="inline-flex items-center overflow-hidden rounded-full border border-brand-200 bg-brand-50/80 shadow-xs">
          <button
            type="button"
            onClick={onOpenAi}
            className="inline-flex h-8 items-center gap-1.5 px-3 text-xs font-semibold text-brand-800 hover:bg-brand-100/70 sm:text-[13px]"
          >
            <Sparkles className="size-3.5" aria-hidden />
            <span className="hidden sm:inline">{t("assistant.askAi")}</span>
          </button>
          <button
            type="button"
            onClick={onStartVoiceAi}
            title={t("assistant.tapToSpeak")}
            aria-label={t("assistant.tapToSpeak")}
            className="grid h-8 w-8 place-items-center border-l border-brand-200 text-brand-700 hover:bg-brand-100"
          >
            <Mic className="size-3.5" />
          </button>
        </div>
        {counterUser && fullscreen.supported && !fullscreen.isFull && (
          <button
            type="button"
            onClick={fullscreen.enter}
            className="inline-flex h-9 animate-fade-up items-center gap-1.5 rounded-md border border-brand-200 bg-brand-50 px-3 text-[13px] font-semibold text-brand-800 hover:bg-brand-100"
            title={t("shell.fullscreenHint")}
          >
            <Maximize className="size-4" /> <span className="hidden sm:inline">{t("shell.fullscreen")}</span>
          </button>
        )}
        <ConnectivityBadge />
        <InstallAppButton />
        <LanguageSelect className="hidden sm:inline-flex" />
        <UserMenu />
      </div>
    </header>
  );
}

function TenantSelector() {
  const { t } = useTranslation();
  const session = useSession();
  const { me, membership, store } = session;
  if (!membership) return null;

  const canPickAll = membership.all_stores || membership.stores.length > 1;
  const selectCls =
    "h-10 max-w-[12rem] truncate rounded-md border border-line bg-white px-3 text-sm font-medium hover:border-line-strong focus:border-brand-500 focus:outline-none sm:max-w-[15rem]";

  return (
    <div className="flex min-w-0 items-center gap-2">
      {me.memberships.length > 1 ? (
        <label className="min-w-0">
          <span className="sr-only">{t("shell.organization")}</span>
          <select
            className={selectCls}
            value={membership.organization.id}
            onChange={(e) => session.selectOrganization(e.target.value)}
          >
            {me.memberships.map((m) => (
              <option key={m.id} value={m.organization.id}>
                {m.organization.name}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <span className="hidden truncate text-sm font-semibold sm:block">{membership.organization.name}</span>
      )}
      {membership.stores.length > 0 && (
        <label className="min-w-0">
          <span className="sr-only">{t("shell.store")}</span>
          <select
            className={selectCls}
            value={store?.id ?? ""}
            onChange={(e) => session.selectStore(e.target.value || null)}
          >
            {canPickAll && <option value="">{t("shell.allStores")}</option>}
            {membership.stores.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
      )}
    </div>
  );
}

function ConnectivityBadge() {
  const { t } = useTranslation();
  const online = useOnline();
  return (
    <span
      role="status"
      className={cn(
        "inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-xs sm:text-[13px] font-medium",
        online ? "border-success-700/20 bg-success-50 text-success-700" : "border-danger-700/20 bg-danger-50 text-danger-700",
      )}
    >
      {online ? <Wifi className="size-3.5" aria-hidden /> : <WifiOff className="size-3.5" aria-hidden />}
      <span className="hidden md:inline">{online ? t("shell.online") : t("shell.offline")}</span>
    </span>
  );
}

function OfflineBanner() {
  const { t } = useTranslation();
  const online = useOnline();
  if (online) return null;
  return (
    <div role="alert" className="border-b border-warning-700/20 bg-warning-50 px-4 py-2 text-center text-[13px] text-warning-700">
      {t("shell.offlineHint")}
    </div>
  );
}

function UserMenu() {
  const { t } = useTranslation();
  const session = useSession();
  const { setMe } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const user = session.me.user;

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const logout = useMutation({
    mutationFn: () => api("/auth/logout/", { method: "POST" }),
    onSettled: () => {
      setMe(null);
      navigate("/login", { replace: true });
    },
  });

  const initials = user.full_name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join("");

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        className="flex h-9 items-center gap-2 rounded-md pr-1.5 pl-1 hover:bg-surface"
      >
        <span className="flex size-7 items-center justify-center rounded-full bg-ink text-[11px] font-semibold text-white">
          {initials || <UserRound className="size-4" />}
        </span>
        <span className="hidden max-w-[9rem] truncate text-[13px] font-medium md:block">{user.full_name}</span>
        <ChevronDown className="size-4 text-muted" aria-hidden />
      </button>
      {open && (
        <div role="menu" className="absolute right-0 mt-1.5 w-64 rounded-lg border border-line bg-white p-1.5 shadow-pop">
          <div className="border-b border-line px-2.5 pt-1.5 pb-2.5">
            <p className="truncate text-sm font-semibold">{user.full_name}</p>
            <p className="truncate text-xs text-muted">{user.email}</p>
            {session.membership && (
              <p className="mt-1 text-xs text-brand-800">{session.membership.role.name}</p>
            )}
          </div>
          <div className="px-1 pt-1.5 sm:hidden">
            <LanguageSelect className="w-full [&_select]:w-full" />
          </div>
          <Link
            role="menuitem"
            to="/profile"
            onClick={() => setOpen(false)}
            className="mt-1 flex h-9 items-center gap-2.5 rounded-md px-2.5 text-[13px] hover:bg-surface"
          >
            <UserRound className="size-4 text-muted" aria-hidden />
            {t("nav.profile")}
          </Link>
          <button
            role="menuitem"
            type="button"
            onClick={() => logout.mutate()}
            disabled={logout.isPending}
            className="flex h-9 w-full items-center gap-2.5 rounded-md px-2.5 text-[13px] text-danger-700 hover:bg-danger-50"
          >
            <LogOut className="size-4" aria-hidden />
            {t("shell.signOut")}
          </button>
        </div>
      )}
    </div>
  );
}
