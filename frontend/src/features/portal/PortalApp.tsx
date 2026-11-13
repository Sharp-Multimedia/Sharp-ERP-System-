import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Eye, EyeOff, Home, Languages, Loader2, LockKeyhole, Phone, ReceiptText, ShoppingBag, Store, User } from "lucide-react";
import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { NavLink, Route, Routes, useParams } from "react-router-dom";

import { errorMessage } from "@/components/ui/States";
import { ApiError } from "@/lib/api";
import { cn } from "@/lib/cn";

import { PortalContext, pkey, useMe, usePortal, usePortalApi, useShop, type Me } from "./api";
import { CartProvider, useCart } from "./cart";
import { BillDetailPage, BillsPage, CartPage, HomePage, OrderDetailPage, OrdersPage, ProfilePage, ShopPage } from "./pages";

/** Customer app: /shop/<shop-slug>/… Mobile-first, separate from the staff app. */
export function PortalApp() {
  const { slug = "" } = useParams();
  return (
    <PortalContext.Provider value={{ slug }}>
      <CartProvider slug={slug}>
        <Gate />
      </CartProvider>
    </PortalContext.Provider>
  );
}

function Gate() {
  const shop = useShop();
  const me = useMe();
  if (shop.isError) return <Splash><p className="text-center text-muted">This shop link is not valid.</p></Splash>;
  if (shop.isPending || me.isPending) return <Splash><Loader2 className="size-8 animate-spin text-brand-600" /></Splash>;
  if (me.isError || !me.data) return <LoginPage />;
  if (me.data.must_change_password) return <FirstPasswordPage me={me.data} />;
  return <Shell />;
}

function Splash({ children }: { children: ReactNode }) {
  return <div className="flex min-h-dvh items-center justify-center bg-surface p-6">{children}</div>;
}

function LangSwitch({ light }: { light?: boolean }) {
  const { i18n } = useTranslation();
  const langs = [["en", "EN"], ["mr", "मरा"], ["hi", "हिं"]] as const;
  return (
    <div className={cn("flex items-center gap-0.5 rounded-full p-0.5 text-xs", light ? "bg-white/15" : "bg-surface")}>
      <Languages className={cn("mx-1 size-3.5", light ? "text-white/80" : "text-muted")} aria-hidden />
      {langs.map(([code, label]) => (
        <button
          key={code}
          type="button"
          onClick={() => void i18n.changeLanguage(code)}
          className={cn(
            "rounded-full px-2 py-0.5 font-semibold transition",
            i18n.language === code ? (light ? "bg-white text-brand-800" : "bg-white text-ink shadow-sm") : light ? "text-white/85" : "text-muted",
          )}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- sign in

function LoginPage() {
  const { t } = useTranslation();
  const { slug } = usePortal();
  const papi = usePortalApi();
  const qc = useQueryClient();
  const shop = useShop();
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const login = useMutation({
    mutationFn: () => papi<Me>("/login/", { method: "POST", body: { phone, password } }),
    onSuccess: (me) => qc.setQueryData(pkey(slug, "me"), me),
    onError: (e) => setError(e instanceof ApiError ? e.message : errorMessage(e, t)),
  });
  const valid = phone.replace(/\D/g, "").length >= 10 && password.length > 0;

  return (
    <div className="flex min-h-dvh flex-col bg-white">
      <div className="relative overflow-hidden bg-gradient-to-br from-brand-800 via-brand-700 to-brand-500 px-6 pt-10 pb-24 text-white">
        <div className="pointer-events-none absolute -top-10 -right-10 size-48 animate-float rounded-full bg-white/10" />
        <div className="pointer-events-none absolute bottom-6 left-6 size-20 animate-float rounded-full bg-white/10" style={{ "--delay": "2s" } as React.CSSProperties} />
        <div className="relative mx-auto max-w-md">
          <div className="flex items-center justify-between">
            <span className="flex size-12 items-center justify-center rounded-2xl bg-white/15 backdrop-blur"><Store className="size-6" /></span>
            <LangSwitch light />
          </div>
          <h1 className="mt-6 animate-fade-up text-3xl font-bold tracking-tight">{shop.data?.name}</h1>
          <p className="mt-1 animate-fade-up text-white/85" style={{ "--delay": "80ms" } as React.CSSProperties}>{t("portal.login.tagline")}</p>
        </div>
      </div>
      <form
        className="relative mx-auto -mt-16 w-[calc(100%-2rem)] max-w-md animate-fade-up rounded-3xl bg-white p-6 shadow-pop"
        style={{ "--delay": "120ms" } as React.CSSProperties}
        onSubmit={(e) => {
          e.preventDefault();
          setError(null);
          if (valid) login.mutate();
        }}
      >
        <h2 className="text-xl font-bold">{t("portal.login.title")}</h2>
        <p className="mt-1 text-sm text-muted">{t("portal.login.subtitle")}</p>
        {error && <p className="mt-4 animate-fade-up rounded-xl bg-danger-50 px-3 py-2 text-sm font-medium text-danger-700">{error}</p>}
        <label className="mt-5 block text-sm font-semibold">{t("portal.login.mobile")}</label>
        <div className="mt-1.5 flex h-14 items-center gap-2 rounded-2xl border-2 border-line px-4 transition focus-within:border-brand-500 focus-within:ring-4 focus-within:ring-brand-500/10">
          <Phone className="size-5 text-muted" />
          <span className="font-semibold text-muted">+91</span>
          <input
            type="tel"
            inputMode="numeric"
            autoComplete="tel-national"
            autoFocus
            maxLength={14}
            value={phone}
            onChange={(e) => setPhone(e.target.value.replace(/[^\d ]/g, ""))}
            placeholder="98765 43210"
            className="h-full flex-1 bg-transparent text-lg font-semibold tracking-wide outline-none"
          />
        </div>
        <label className="mt-4 block text-sm font-semibold">{t("portal.login.password")}</label>
        <div className="mt-1.5 flex h-14 items-center gap-2 rounded-2xl border-2 border-line px-4 transition focus-within:border-brand-500 focus-within:ring-4 focus-within:ring-brand-500/10">
          <LockKeyhole className="size-5 text-muted" />
          <input
            type={show ? "text" : "password"}
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="h-full flex-1 bg-transparent text-lg outline-none"
          />
          <button type="button" onClick={() => setShow((s) => !s)} aria-label={show ? t("portal.login.hide") : t("portal.login.show")} className="p-1 text-muted">
            {show ? <EyeOff className="size-5" /> : <Eye className="size-5" />}
          </button>
        </div>
        <p className="mt-2 text-xs text-muted">{t("portal.login.firstTime")}</p>
        <button
          type="submit"
          disabled={!valid || login.isPending}
          className="mt-6 flex h-14 w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-brand-700 to-brand-500 text-lg font-bold text-white shadow-lg shadow-brand-500/30 transition active:scale-[0.98] disabled:opacity-50"
        >
          {login.isPending && <Loader2 className="size-5 animate-spin" />} {t("portal.login.submit")}
        </button>
        {shop.data?.phone && (
          <a href={`tel:${shop.data.phone}`} className="mt-4 block text-center text-sm font-medium text-brand-700">
            {t("portal.login.help", { phone: shop.data.phone })}
          </a>
        )}
      </form>
    </div>
  );
}

function FirstPasswordPage({ me }: { me: Me }) {
  const { t } = useTranslation();
  const { slug } = usePortal();
  const papi = usePortalApi();
  const qc = useQueryClient();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: () => papi<Me>("/password/", { method: "POST", body: { current, new: next } }),
    onSuccess: (m) => qc.setQueryData(pkey(slug, "me"), m),
    onError: (e) => setError(e instanceof ApiError ? e.message : errorMessage(e, t)),
  });
  const mismatch = again.length > 0 && again !== next;
  return (
    <Splash>
      <form
        className="w-full max-w-md animate-fade-up rounded-3xl bg-white p-6 shadow-pop"
        onSubmit={(e) => {
          e.preventDefault();
          setError(null);
          if (next === again) save.mutate();
        }}
      >
        <span className="flex size-12 items-center justify-center rounded-2xl bg-brand-50 text-brand-700"><LockKeyhole className="size-6" /></span>
        <h1 className="mt-4 text-xl font-bold">{t("portal.firstPassword.title", { name: me.name.split(" ")[0] })}</h1>
        <p className="mt-1 text-sm text-muted">{t("portal.firstPassword.subtitle")}</p>
        {error && <p className="mt-4 rounded-xl bg-danger-50 px-3 py-2 text-sm font-medium text-danger-700">{error}</p>}
        <PassField label={t("portal.firstPassword.current")} value={current} onChange={setCurrent} autoComplete="current-password" />
        <PassField label={t("portal.firstPassword.new")} value={next} onChange={setNext} autoComplete="new-password" hint={t("portal.firstPassword.rules")} />
        <PassField label={t("portal.firstPassword.again")} value={again} onChange={setAgain} autoComplete="new-password" error={mismatch ? t("portal.firstPassword.mismatch") : undefined} />
        <button
          type="submit"
          disabled={!current || next.length < 8 || next !== again || save.isPending}
          className="mt-6 flex w-full items-center justify-center gap-2 rounded-2xl bg-brand-700 py-3.5 text-lg font-bold text-white transition active:scale-[0.98] disabled:opacity-50"
        >
          {save.isPending && <Loader2 className="size-5 animate-spin" />} {t("portal.firstPassword.save")}
        </button>
      </form>
    </Splash>
  );
}

export function PassField({ label, value, onChange, autoComplete, hint, error }: { label: string; value: string; onChange: (v: string) => void; autoComplete: string; hint?: string; error?: string }) {
  const [show, setShow] = useState(false);
  return (
    <div className="mt-4">
      <label className="block text-sm font-semibold">{label}</label>
      <div className={cn("mt-1.5 flex h-12 items-center rounded-xl border-2 px-3 transition focus-within:border-brand-500", error ? "border-danger-600" : "border-line")}>
        <input type={show ? "text" : "password"} autoComplete={autoComplete} value={value} onChange={(e) => onChange(e.target.value)} className="h-full flex-1 bg-transparent outline-none" />
        <button type="button" onClick={() => setShow((s) => !s)} className="p-1 text-muted" aria-label="toggle">
          {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
        </button>
      </div>
      {error ? <p className="mt-1 text-xs text-danger-700">{error}</p> : hint && <p className="mt-1 text-xs text-muted">{hint}</p>}
    </div>
  );
}

// ---------------------------------------------------------------- signed-in shell

function Shell() {
  const { t } = useTranslation();
  const { slug } = usePortal();
  const shop = useShop();
  const cart = useCart();
  const tabs = [
    { to: "", icon: Home, label: t("portal.nav.home"), end: true },
    { to: "shop", icon: Store, label: t("portal.nav.shop") },
    { to: "orders", icon: ShoppingBag, label: t("portal.nav.orders") },
    { to: "bills", icon: ReceiptText, label: t("portal.nav.bills") },
    { to: "profile", icon: User, label: t("portal.nav.profile") },
  ];
  const base = `/shop/${slug}`;

  return (
    <div className="min-h-dvh bg-surface pb-24 md:pb-8">
      <header className="sticky top-0 z-30 border-b border-line bg-white/90 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-3 px-4">
          <NavLink to={base} className="flex min-w-0 items-center gap-2">
            <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-brand-700 to-brand-500 text-white"><Store className="size-4" /></span>
            <span className="truncate font-bold">{shop.data?.name}</span>
          </NavLink>
          <nav className="hidden items-center gap-1 md:flex">
            {tabs.map((tab) => (
              <NavLink
                key={tab.to}
                to={tab.to ? `${base}/${tab.to}` : base}
                end={tab.end}
                className={({ isActive }) => cn("flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition", isActive ? "bg-brand-50 text-brand-800" : "text-muted hover:text-ink")}
              >
                <tab.icon className="size-4" /> {tab.label}
              </NavLink>
            ))}
          </nav>
          <LangSwitch />
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 pt-4">
        <Routes>
          <Route index element={<HomePage />} />
          <Route path="shop" element={<ShopPage />} />
          <Route path="cart" element={<CartPage />} />
          <Route path="orders" element={<OrdersPage />} />
          <Route path="orders/:id" element={<OrderDetailPage />} />
          <Route path="bills" element={<BillsPage />} />
          <Route path="bills/:id" element={<BillDetailPage />} />
          <Route path="profile" element={<ProfilePage />} />
        </Routes>
      </main>

      {/* Bottom tab bar (phones) */}
      <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden">
        <div className="mx-auto grid max-w-lg grid-cols-5">
          {tabs.map((tab) => (
            <NavLink
              key={tab.to}
              to={tab.to ? `${base}/${tab.to}` : base}
              end={tab.end}
              className={({ isActive }) => cn("relative flex flex-col items-center gap-0.5 py-2 text-[11px] font-medium transition", isActive ? "text-brand-700" : "text-muted")}
            >
              {({ isActive }) => (
                <>
                  <span className={cn("flex h-7 w-12 items-center justify-center rounded-full transition-all", isActive && "bg-brand-50")}>
                    <tab.icon className={cn("size-5 transition-transform", isActive && "scale-110")} />
                  </span>
                  {tab.label}
                  {tab.to === "shop" && cart.count > 0 && (
                    <span key={cart.pulse} className="absolute top-1 right-[22%] flex min-w-4 animate-pop items-center justify-center rounded-full bg-brand-600 px-1 text-[10px] font-bold text-white">
                      {cart.count}
                    </span>
                  )}
                </>
              )}
            </NavLink>
          ))}
        </div>
      </nav>
    </div>
  );
}
