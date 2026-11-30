import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, CheckCircle2, Clock, ExternalLink, PackageCheck, RefreshCw, ShoppingBag, ShoppingCart, Sparkles, Truck, Unplug } from "lucide-react";
import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { Badge, Card, CardBody, CardHeader } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Field, Input, PasswordInput, Select, Switch } from "@/components/ui/Form";
import { ConfirmDialog } from "@/components/ui/Modal";
import { ErrorState, InlineAlert, LoadingState, errorMessage } from "@/components/ui/States";
import { useToast } from "@/components/ui/Toast";
import { useSession } from "@/features/auth/session";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { formatCurrency, formatDateTime } from "@/lib/format";

import { statusTone, useTemplates, type MetaStatus } from "./templates";

interface TplRef {
  id: string;
  name: string;
  meta_status: MetaStatus;
}
interface ShopifyState {
  connected: boolean;
  shop_domain: string;
  shop_name: string;
  store: string | null;
  connected_at: string | null;
  last_webhook_at: string | null;
  last_error: string;
  webhook_url: string;
  public_url_ok: boolean;
  cart_enabled: boolean;
  cart_delay_minutes: number;
  cart_marketing_only: boolean;
  cart_template: TplRef | null;
  order_enabled: boolean;
  order_template: TplRef | null;
  shipped_enabled: boolean;
  shipped_template: TplRef | null;
  gokwik: { enabled: boolean; url: string; header: string; key: string; last_at: string | null; last_payload: unknown };
  stats: { days: number; abandoned: number; reminded: number; recovered: number; recovered_value: string; orders: number; orders_value: string; orders_unmatched: number; waiting: number };
  checkouts: { id: string; name: string; phone: string; total: string; items: string; updated_at: string | null; completed: boolean; reminder_status: string; reminder_sent_at: string | null; reminder_error: string; accepts_marketing: boolean }[];
  orders: { id: string; name: string; customer_name: string; phone: string; total: string; financial_status: string; created_at: string; matched_items: number; unmatched_items: { title: string; sku: string; quantity: number }[]; confirmation_status: string; shipped_status: string; error: string; online_order: string }[];
}

const DELAYS = [1, 5, 10, 15, 30, 60, 120, 180, 360, 720, 1440];

/** Interakt-style Shopify integration: abandoned-checkout reminders, order + shipped messages, orders into Online orders. */
export function ShopifyTab({ apiReady }: { apiReady: boolean }) {
  const session = useSession();
  const key = session.key("whatsapp", "shopify");
  const q = useQuery({ queryKey: key, queryFn: () => api<ShopifyState>("/shopify/"), refetchInterval: 20_000 });
  if (q.isPending) return <LoadingState />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  return q.data.connected ? <Connected s={q.data} apiReady={apiReady} /> : <Connect s={q.data} />;
}

function ShopifyMark({ className }: { className?: string }) {
  return (
    <span className={cn("grid shrink-0 place-items-center rounded-2xl bg-[#95BF47] text-white shadow-[0_6px_16px_-6px_rgba(149,191,71,0.8)]", className)}>
      <ShoppingBag className="size-1/2" strokeWidth={2.2} />
    </span>
  );
}

function Connect({ s }: { s: ShopifyState }) {
  const { t } = useTranslation();
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const stores = session.membership?.stores ?? [];
  const [f, setF] = useState({ shop: s.shop_domain, client_id: "", access_token: "", api_secret: "", store: s.store ?? stores[0]?.id ?? "" });
  // Dev Dashboard apps (Client ID + secret) are the default; older admin custom apps give an shpat_ token.
  const [legacy, setLegacy] = useState(false);
  const domainOk = /\.myshopify\.com\/?$|^admin\.shopify\.com\/store\/|^[a-z0-9-]+$/i.test(f.shop.trim().replace(/^https?:\/\//, ""));
  const [error, setError] = useState<string | null>(null);
  const connect = useMutation({
    mutationFn: () => api<ShopifyState>("/shopify/", {
      method: "POST",
      body: legacy ? { shop: f.shop, access_token: f.access_token, api_secret: f.api_secret, store: f.store }
        : { shop: f.shop, client_id: f.client_id, api_secret: f.api_secret, store: f.store },
    }),
    onSuccess: async () => {
      toast.success(t("whatsapp.shop.connected"));
      await qc.invalidateQueries({ queryKey: session.key("whatsapp", "shopify") });
    },
    onError: (e) => setError(errorMessage(e, t)),
  });
  const features = [
    { icon: ShoppingCart, title: t("whatsapp.shop.f.cart"), text: t("whatsapp.shop.f.cartText") },
    { icon: PackageCheck, title: t("whatsapp.shop.f.order"), text: t("whatsapp.shop.f.orderText") },
    { icon: Truck, title: t("whatsapp.shop.f.shipped"), text: t("whatsapp.shop.f.shippedText") },
  ];
  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_24rem]">
      <div className="space-y-4">
        <Card className="overflow-hidden">
          <div className="flex flex-wrap items-center gap-4 border-b border-line bg-gradient-to-r from-[#f3f9e8] to-white px-5 py-5">
            <ShopifyMark className="size-14" />
            <div className="min-w-0 flex-1">
              <h2 className="text-lg font-bold text-ink">{t("whatsapp.shop.title")}</h2>
              <p className="text-[13px] text-muted">{t("whatsapp.shop.subtitle")}</p>
            </div>
          </div>
          <div className="grid gap-px bg-line sm:grid-cols-3">
            {features.map(({ icon: Icon, title, text }) => (
              <div key={title} className="bg-white p-4">
                <span className="mb-2 grid size-8 place-items-center rounded-full bg-[#e7f8ee] text-[#0b6b4f]"><Icon className="size-4" /></span>
                <p className="text-[13px] font-semibold text-ink">{title}</p>
                <p className="mt-0.5 text-xs text-muted">{text}</p>
              </div>
            ))}
          </div>
        </Card>
        <Card>
          <CardHeader title={t("whatsapp.shop.connectTitle")} description={t("whatsapp.shop.connectHelp")} />
          <CardBody className="space-y-4">
            {error && <InlineAlert>{error}</InlineAlert>}
            {!s.public_url_ok && <InlineAlert tone="warning">{t("whatsapp.shop.needPublic", { url: s.webhook_url })}</InlineAlert>}
            <Field label={t("whatsapp.shop.domain")} required hint={t("whatsapp.shop.domainHint")}
              error={f.shop.trim() && !domainOk ? t("whatsapp.shop.domainWrong") : undefined}>
              {(p) => <Input {...p} value={f.shop} onChange={(e) => setF({ ...f, shop: e.target.value })} placeholder="your-store.myshopify.com" />}
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              {legacy ? (
                <Field label={t("whatsapp.shop.token")} required hint="shpat_…">
                  {(p) => <PasswordInput {...p} autoComplete="off" value={f.access_token} onChange={(e) => setF({ ...f, access_token: e.target.value })} />}
                </Field>
              ) : (
                <Field label={t("whatsapp.shop.clientId")} required hint={t("whatsapp.shop.clientIdHint")}
                  error={f.client_id.trim().startsWith("shpss_") ? t("whatsapp.shop.swapped") : undefined}>
                  {(p) => <Input {...p} className="font-mono" autoComplete="off" value={f.client_id} onChange={(e) => setF({ ...f, client_id: e.target.value })} />}
                </Field>
              )}
              <Field label={legacy ? t("whatsapp.shop.secret") : t("whatsapp.shop.clientSecret")} required hint={legacy ? t("whatsapp.shop.secretHint") : "shpss_…"}
                error={!legacy && f.api_secret.trim() && !f.api_secret.trim().startsWith("shpss_") ? t("whatsapp.shop.secretFormat") : undefined}>
                {(p) => <PasswordInput {...p} autoComplete="off" value={f.api_secret} onChange={(e) => setF({ ...f, api_secret: e.target.value })} />}
              </Field>
            </div>
            <button type="button" className="text-xs font-semibold text-brand-700 hover:underline" onClick={() => setLegacy((v) => !v)}>
              {legacy ? t("whatsapp.shop.useClient") : t("whatsapp.shop.useToken")}
            </button>
            {stores.length > 1 && (
              <Field label={t("whatsapp.shop.store")} hint={t("whatsapp.shop.storeHint")}>
                {(p) => <Select {...p} value={f.store} onChange={(e) => setF({ ...f, store: e.target.value })}>{stores.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select>}
              </Field>
            )}
            <div className="flex justify-end">
              <Button className="bg-[#5e8e3e] hover:bg-[#4f7a33] active:bg-[#4f7a33]" icon={<ShoppingBag className="size-4" />} loading={connect.isPending}
                disabled={!f.shop.trim() || !domainOk || !f.api_secret.trim() || !(legacy ? f.access_token.trim() : f.client_id.trim())} onClick={() => { setError(null); connect.mutate(); }}>
                {t("whatsapp.shop.connect")}
              </Button>
            </div>
          </CardBody>
        </Card>
      </div>
      <Card className="self-start">
        <CardHeader title={t("whatsapp.shop.guideTitle")} description={t("whatsapp.shop.guideHelp")} />
        <CardBody>
          <ol className="space-y-3 text-[13px] text-muted">
            {[1, 2, 3, 4, 5, 6].map((n) => (
              <li key={n} className="flex gap-2.5">
                <span className="grid size-6 shrink-0 place-items-center rounded-full bg-surface text-xs font-bold text-ink">{n}</span>
                <span>{t(`whatsapp.shop.guide.${n}`)}</span>
              </li>
            ))}
          </ol>
          <p className="mt-3 rounded-md bg-surface p-2.5 font-mono text-[11px] break-words text-ink">read_orders, read_customers, read_checkouts, read_fulfillments</p>
          <a href="https://dev.shopify.com/dashboard" target="_blank" rel="noreferrer" className="mt-3 inline-flex items-center gap-1 text-[13px] font-semibold text-brand-700 hover:underline">
            dev.shopify.com <ExternalLink className="size-3.5" />
          </a>
        </CardBody>
      </Card>
    </div>
  );
}

function Connected({ s, apiReady }: { s: ShopifyState; apiReady: boolean }) {
  const { t, i18n } = useTranslation();
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const tpls = useTemplates();
  const [confirmOff, setConfirmOff] = useState(false);
  const refresh = () => qc.invalidateQueries({ queryKey: session.key("whatsapp") });
  const save = useMutation({
    mutationFn: (body: Partial<Record<string, unknown>>) => api<ShopifyState>("/shopify/", { method: "PATCH", body }),
    onSuccess: refresh,
    onError: (e) => toast.error(errorMessage(e, t)),
  });
  const makeTemplates = useMutation({
    mutationFn: () => api<ShopifyState & { errors: string[] }>("/shopify/", { method: "POST", body: { action: "templates" } }),
    onSuccess: async (r) => {
      if (r.errors.length) toast.error(r.errors[0]);
      else toast.success(t("whatsapp.tpl.submitted"));
      await refresh();
    },
    onError: (e) => toast.error(errorMessage(e, t)),
  });
  const recheck = useMutation({
    mutationFn: () => api<ShopifyState>("/shopify/", { method: "POST", body: { action: "recheck" } }),
    onSuccess: async (r) => {
      if (!r.last_error) toast.success(t("whatsapp.shop.recheckOk"));
      await refresh();
    },
    onError: (e) => toast.error(errorMessage(e, t)),
  });
  const disconnect = useMutation({
    mutationFn: () => api<ShopifyState>("/shopify/", { method: "DELETE" }),
    onSuccess: async () => {
      setConfirmOff(false);
      await refresh();
    },
    onError: (e) => toast.error(errorMessage(e, t)),
  });
  const approved = (tpls.data ?? []).filter((x) => x.meta_status === "APPROVED" || x.meta_status === "PENDING");
  const st = s.stats;
  const money = (v: string) => formatCurrency(v, i18n.language);
  const noTemplates = !s.cart_template && !s.order_template && !s.shipped_template;

  return (
    <div className="space-y-4">
      <Card>
        <CardBody className="flex flex-wrap items-center gap-4">
          <ShopifyMark className="size-12" />
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-2 font-semibold text-ink">{s.shop_name || s.shop_domain}<Badge tone="success">{t("whatsapp.shop.live")}</Badge></p>
            <p className="truncate text-xs text-muted">
              {s.shop_domain} · {s.last_webhook_at ? t("whatsapp.shop.lastEvent", { when: formatDateTime(s.last_webhook_at, i18n.language) }) : t("whatsapp.shop.noEvents")}
            </p>
          </div>
          <a href={`https://${s.shop_domain}/admin`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[13px] font-semibold text-brand-700 hover:underline">
            {t("whatsapp.shop.openAdmin")}<ExternalLink className="size-3.5" />
          </a>
          <Button variant="ghost" icon={<Unplug className="size-4" />} onClick={() => setConfirmOff(true)}>{t("whatsapp.disconnect")}</Button>
        </CardBody>
        {s.last_error && (
          <div className="flex flex-wrap items-start gap-3 border-t border-line px-4 py-2.5">
            <div className="min-w-0 flex-1"><InlineAlert>{s.last_error}</InlineAlert></div>
            <Button variant="secondary" icon={<RefreshCw className="size-4" />} loading={recheck.isPending} onClick={() => recheck.mutate()}>{t("whatsapp.shop.recheck")}</Button>
          </div>
        )}
        {!apiReady && <div className="border-t border-line px-4 py-2.5"><InlineAlert tone="warning">{t("whatsapp.shop.needWhatsApp")}</InlineAlert></div>}
      </Card>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat icon={<ShoppingCart className="size-4" />} label={t("whatsapp.shop.st.abandoned")} value={String(st.abandoned)} sub={t("whatsapp.shop.st.waiting", { count: st.waiting })} />
        <Stat icon={<Clock className="size-4" />} label={t("whatsapp.shop.st.reminded")} value={String(st.reminded)} sub={t("whatsapp.shop.st.lastDays", { count: st.days })} />
        <Stat icon={<Sparkles className="size-4" />} label={t("whatsapp.shop.st.recovered")} value={String(st.recovered)} sub={money(st.recovered_value)} highlight />
        <Stat icon={<PackageCheck className="size-4" />} label={t("whatsapp.shop.st.orders")} value={String(st.orders)} sub={money(st.orders_value)} />
      </div>

      {noTemplates && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-[#25D366]/30 bg-[#f0faf4] px-4 py-3">
          <Sparkles className="size-5 text-[#0b6b4f]" />
          <p className="min-w-0 flex-1 text-[13px] text-ink">{t("whatsapp.shop.templatesPrompt")}</p>
          <Button size="sm" loading={makeTemplates.isPending} onClick={() => makeTemplates.mutate()}>{t("whatsapp.shop.makeTemplates")}</Button>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        <Automation icon={<ShoppingCart className="size-4" />} title={t("whatsapp.shop.f.cart")} text={t("whatsapp.shop.cartHelp")}
          enabled={s.cart_enabled} onToggle={(v) => save.mutate({ cart_enabled: v })} template={s.cart_template} choices={approved}
          onTemplate={(id) => save.mutate({ cart_template: id || null })}>
          <Field label={t("whatsapp.shop.delay")}>
            {(p) => (
              <Select {...p} value={String(s.cart_delay_minutes)} onChange={(e) => save.mutate({ cart_delay_minutes: Number(e.target.value) })}>
                {[...new Set([...DELAYS, s.cart_delay_minutes])].sort((a, b) => a - b).map((m) => <option key={m} value={m}>{m < 60 ? t("whatsapp.shop.minutes", { count: m }) : t("whatsapp.shop.hours", { count: m / 60 })}</option>)}
              </Select>
            )}
          </Field>
          <Switch checked={s.cart_marketing_only} onChange={(v) => save.mutate({ cart_marketing_only: v })} label={t("whatsapp.shop.marketingOnly")} description={t("whatsapp.shop.marketingOnlyHelp")} />
        </Automation>
        <Automation icon={<PackageCheck className="size-4" />} title={t("whatsapp.shop.f.order")} text={t("whatsapp.shop.orderHelp")}
          enabled={s.order_enabled} onToggle={(v) => save.mutate({ order_enabled: v })} template={s.order_template} choices={approved}
          onTemplate={(id) => save.mutate({ order_template: id || null })} />
        <Automation icon={<Truck className="size-4" />} title={t("whatsapp.shop.f.shipped")} text={t("whatsapp.shop.shippedHelp")}
          enabled={s.shipped_enabled} onToggle={(v) => save.mutate({ shipped_enabled: v })} template={s.shipped_template} choices={approved}
          onTemplate={(id) => save.mutate({ shipped_template: id || null })} />
      </div>

      {s.gokwik && <GoKwikCard g={s.gokwik} publicOk={s.public_url_ok} />}

      <div className="grid gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader title={t("whatsapp.shop.recentCheckouts")} description={t("whatsapp.shop.recentCheckoutsHelp")} />
          {s.checkouts.length === 0 ? (
            <p className="px-4 pb-6 text-center text-[13px] text-muted">{t("whatsapp.shop.noCheckouts")}</p>
          ) : (
            <ul className="divide-y divide-line">
              {s.checkouts.map((c) => (
                <li key={c.id} className="flex items-center gap-3 px-4 py-2.5 text-[13px]">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium text-ink">{c.name || c.phone || t("whatsapp.shop.guest")}</p>
                    <p className="truncate text-xs text-muted">{c.items}{c.phone && ` · ${c.phone}`}</p>
                  </div>
                  <span className="shrink-0 font-semibold tabular text-ink">{money(c.total)}</span>
                  <CheckoutBadge c={c} />
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card>
          <CardHeader title={t("whatsapp.shop.recentOrders")} description={t("whatsapp.shop.recentOrdersHelp")} />
          {s.orders.length === 0 ? (
            <p className="px-4 pb-6 text-center text-[13px] text-muted">{t("whatsapp.shop.noOrders")}</p>
          ) : (
            <ul className="divide-y divide-line">
              {s.orders.map((o) => (
                <li key={o.id} className="px-4 py-2.5 text-[13px]">
                  <div className="flex items-center gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium text-ink">{o.name} · {o.customer_name || o.phone || t("whatsapp.shop.guest")}</p>
                      <p className="truncate text-xs text-muted">{formatDateTime(o.created_at, i18n.language)}{o.online_order && ` · ${o.online_order}`}</p>
                    </div>
                    <span className="shrink-0 font-semibold tabular text-ink">{money(o.total)}</span>
                    <MsgBadge status={o.confirmation_status} label={t("whatsapp.shop.confirmation")} />
                    {o.shipped_status && <MsgBadge status={o.shipped_status} label={t("whatsapp.shop.shippedMsg")} />}
                  </div>
                  {o.unmatched_items.length > 0 && (
                    <p className="mt-1 flex items-start gap-1 text-xs text-warning-700">
                      <AlertCircle className="mt-px size-3.5 shrink-0" />
                      {t("whatsapp.shop.unmatched", { items: o.unmatched_items.map((u) => `${u.title}${u.sku ? ` (${u.sku})` : ""}`).join(", ") })}
                    </p>
                  )}
                  {o.error && o.confirmation_status !== "sent" && <p className="mt-1 text-xs text-danger-700">{o.error}</p>}
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
      <p className="flex items-center gap-1.5 text-xs text-muted"><RefreshCw className="size-3.5" />{t("whatsapp.shop.jobsNote")}</p>
      <ConfirmDialog open={confirmOff} onClose={() => setConfirmOff(false)} danger loading={disconnect.isPending}
        title={t("whatsapp.shop.disconnectTitle")} body={t("whatsapp.shop.disconnectBody")} confirmLabel={t("whatsapp.disconnect")}
        onConfirm={() => disconnect.mutate()} />
    </div>
  );
}

/** GoKwik replaces Shopify's checkout: its abandoned carts come to us through GoKwik's own webhook. */
function GoKwikCard({ g, publicOk }: { g: ShopifyState["gokwik"]; publicOk: boolean }) {
  const { t, i18n } = useTranslation();
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const [confirmOff, setConfirmOff] = useState(false);
  const act = useMutation({
    mutationFn: (action: "gokwik_on" | "gokwik_off") => api<ShopifyState>("/shopify/", { method: "POST", body: { action } }),
    onSuccess: async () => {
      setConfirmOff(false);
      await qc.invalidateQueries({ queryKey: session.key("whatsapp", "shopify") });
    },
    onError: (e) => toast.error(errorMessage(e, t)),
  });
  const copy = async (v: string) => {
    try {
      await navigator.clipboard.writeText(v);
      toast.success(t("whatsapp.webhook.copied"));
    } catch {
      window.prompt("", v);
    }
  };
  return (
    <Card>
      <div className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-3.5">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-[#0b2a4a] text-sm font-black text-[#f5b800]">GK</span>
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-2 font-semibold text-ink">
            {t("whatsapp.gk.title")}
            {g.enabled && <Badge tone={g.last_at ? "success" : "warning"}>{g.last_at ? t("whatsapp.gk.receiving") : t("whatsapp.gk.waiting")}</Badge>}
          </p>
          <p className="text-xs text-muted">{t("whatsapp.gk.help")}</p>
        </div>
        {g.enabled ? (
          <Button variant="ghost" onClick={() => setConfirmOff(true)}>{t("whatsapp.gk.off")}</Button>
        ) : (
          <Button loading={act.isPending} onClick={() => act.mutate("gokwik_on")}>{t("whatsapp.gk.on")}</Button>
        )}
      </div>
      {g.enabled && (
        <div className="grid gap-5 px-4 py-4 lg:grid-cols-[1fr_20rem]">
          <div className="space-y-3">
            {!publicOk && <InlineAlert tone="warning">{t("whatsapp.gk.needPublic")}</InlineAlert>}
            {([["url", t("whatsapp.gk.url"), g.url], ["header", t("whatsapp.gk.headerName"), g.header], ["key", t("whatsapp.gk.headerValue"), g.key]] as const).map(([k, label, v]) => (
              <div key={k}>
                <p className="mb-1 text-[13px] font-medium text-ink">{label}</p>
                <div className="flex gap-2">
                  <code className="min-w-0 flex-1 truncate rounded-md border border-line bg-surface px-3 py-2 text-xs">{v}</code>
                  <Button variant="secondary" size="sm" onClick={() => void copy(v)}>{t("whatsapp.webhook.copy")}</Button>
                </div>
              </div>
            ))}
            <p className="text-xs text-muted">
              {g.last_at ? t("whatsapp.gk.lastEvent", { when: formatDateTime(g.last_at, i18n.language) }) : t("whatsapp.gk.noEvent")}
            </p>
            {g.last_payload != null && (
              <details className="rounded-md border border-line text-xs">
                <summary className="cursor-pointer px-3 py-2 font-medium text-muted">{t("whatsapp.gk.lastData")}</summary>
                <pre className="max-h-64 overflow-auto border-t border-line bg-surface p-3 text-[11px] leading-relaxed">{JSON.stringify(g.last_payload, null, 2)}</pre>
              </details>
            )}
          </div>
          <ol className="space-y-2.5 text-[13px] text-muted">
            {[1, 2, 3, 4, 5].map((n) => (
              <li key={n} className="flex gap-2.5">
                <span className="grid size-6 shrink-0 place-items-center rounded-full bg-surface text-xs font-bold text-ink">{n}</span>
                <span>{t(`whatsapp.gk.step.${n}`)}</span>
              </li>
            ))}
          </ol>
        </div>
      )}
      <ConfirmDialog open={confirmOff} onClose={() => setConfirmOff(false)} danger loading={act.isPending}
        title={t("whatsapp.gk.offTitle")} body={t("whatsapp.gk.offBody")} confirmLabel={t("whatsapp.gk.off")}
        onConfirm={() => act.mutate("gokwik_off")} />
    </Card>
  );
}

function Stat({ icon, label, value, sub, highlight }: { icon: ReactNode; label: string; value: string; sub: string; highlight?: boolean }) {
  return (
    <Card className={cn("px-4 py-4", highlight && "ring-1 ring-[#25D366]/40")}>
      <div className="flex items-start justify-between gap-2">
        <p className="text-[13px] font-medium text-muted">{label}</p>
        <span className="grid size-7 place-items-center rounded-full bg-[#25D366]/12 text-[#128C7E]">{icon}</span>
      </div>
      <p className="mt-2 text-2xl font-semibold tracking-tight text-ink tabular">{value}</p>
      <p className="mt-0.5 text-xs text-muted">{sub}</p>
    </Card>
  );
}

function Automation({ icon, title, text, enabled, onToggle, template, choices, onTemplate, children }: {
  icon: ReactNode; title: string; text: string; enabled: boolean; onToggle: (v: boolean) => void; template: TplRef | null;
  choices: { id: string; name: string; meta_status: MetaStatus }[]; onTemplate: (id: string) => void; children?: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <Card className={cn("flex flex-col", !enabled && "opacity-70")}>
      <div className="flex items-start gap-3 border-b border-line px-4 py-3.5">
        <span className="grid size-9 shrink-0 place-items-center rounded-full bg-[#e7f8ee] text-[#0b6b4f]">{icon}</span>
        <div className="min-w-0 flex-1">
          <p className="font-semibold text-ink">{title}</p>
          <p className="text-xs text-muted">{text}</p>
        </div>
        <Switch checked={enabled} onChange={onToggle} label={<span className="sr-only">{title}</span>} />
      </div>
      <div className="space-y-3 px-4 py-3.5">
        <Field label={t("whatsapp.shop.template")} hint={template && template.meta_status !== "APPROVED" ? t("whatsapp.shop.waitApproval") : undefined}>
          {(p) => (
            <Select {...p} value={template?.id ?? ""} onChange={(e) => onTemplate(e.target.value)}>
              <option value="">{t("whatsapp.pickTemplate")}</option>
              {[...choices, ...(template && !choices.some((c) => c.id === template.id) ? [template] : [])].map((x) => (
                <option key={x.id} value={x.id}>{x.name}{x.meta_status !== "APPROVED" ? ` (${t(`whatsapp.tpl.status.${x.meta_status}`)})` : ""}</option>
              ))}
            </Select>
          )}
        </Field>
        {template && <Badge tone={statusTone(template.meta_status)}>{t(`whatsapp.tpl.status.${template.meta_status}`)}</Badge>}
        {children}
      </div>
    </Card>
  );
}

function CheckoutBadge({ c }: { c: ShopifyState["checkouts"][number] }) {
  const { t } = useTranslation();
  if (c.completed && c.reminder_status === "sent") return <Badge tone="success">{t("whatsapp.shop.cb.recovered")}</Badge>;
  if (c.completed) return <Badge tone="neutral">{t("whatsapp.shop.cb.bought")}</Badge>;
  if (c.reminder_status === "sent") return <Badge tone="info">{t("whatsapp.shop.cb.reminded")}</Badge>;
  if (c.reminder_status === "failed") return <span title={c.reminder_error}><Badge tone="danger">{t("whatsapp.shop.cb.failed")}</Badge></span>;
  if (c.reminder_status === "skipped") return <span title={c.reminder_error}><Badge tone="neutral">{t("whatsapp.shop.cb.skipped")}</Badge></span>;
  if (!c.phone) return <Badge tone="neutral">{t("whatsapp.shop.cb.noPhone")}</Badge>;
  return <Badge tone="warning">{t("whatsapp.shop.cb.waiting")}</Badge>;
}

function MsgBadge({ status, label }: { status: string; label: string }) {
  const { t } = useTranslation();
  if (!status) return null;
  return (
    <span className={cn("hidden shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold sm:inline-flex",
      status === "sent" ? "bg-[#e7f8ee] text-[#0b6b4f]" : status === "failed" ? "bg-danger-50 text-danger-700" : "bg-surface text-muted")}>
      {status === "sent" ? <CheckCircle2 className="size-3" /> : <AlertCircle className="size-3" />}
      {label}: {t(`whatsapp.shop.ms.${status}`)}
    </span>
  );
}
