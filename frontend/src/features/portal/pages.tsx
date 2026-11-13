import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowRight,
  Bike,
  Check,
  ChevronRight,
  CircleCheckBig,
  Clock,
  Gift,
  HandCoins,
  Loader2,
  LogOut,
  MapPin,
  Minus,
  Package,
  PackageCheck,
  Plus,
  ReceiptText,
  Search,
  ShoppingBag,
  ShoppingCart,
  Store,
  Trash2,
  XCircle,
} from "lucide-react";
import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate, useParams } from "react-router-dom";

import { errorMessage } from "@/components/ui/States";
import { AnimatedMoney } from "@/features/analytics/charts";
import { ApiError } from "@/lib/api";
import { cn } from "@/lib/cn";
import { formatCurrency } from "@/lib/format";
import { useDebounced } from "@/lib/useList";

import { pkey, pname, useMe, usePortal, usePortalApi, useShop, type BillDetail, type BillRow, type Me, type OrderDetail, type OrderRow, type OrderStatus, type PortalProduct } from "./api";
import { useCart, stepFor } from "./cart";
import { PassField } from "./PortalApp";

const delay = (ms: number) => ({ "--delay": `${ms}ms` }) as CSSProperties;

function useMoney() {
  const { i18n } = useTranslation();
  return (v: number | string) => formatCurrency(Number(v), i18n.language);
}

function useBase() {
  const { slug } = usePortal();
  return `/shop/${slug}`;
}

function Skeleton({ className }: { className?: string }) {
  return <div className={cn("animate-shimmer rounded-xl bg-gradient-to-r from-line/60 via-white to-line/60", className)} />;
}

function SectionTitle({ children, to, link }: { children: ReactNode; to?: string; link?: string }) {
  return (
    <div className="mb-2 mt-6 flex items-center justify-between">
      <h2 className="text-base font-bold">{children}</h2>
      {to && link && (
        <Link to={to} className="flex items-center gap-0.5 text-sm font-semibold text-brand-700">
          {link} <ChevronRight className="size-4" />
        </Link>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- home

export function HomePage() {
  const { t } = useTranslation();
  const money = useMoney();
  const base = useBase();
  const me = useMe();
  const { slug } = usePortal();
  const papi = usePortalApi();
  const bills = useQuery({ queryKey: pkey(slug, "bills", 1), queryFn: () => papi<{ results: BillRow[] }>("/bills/") });
  const orders = useQuery({ queryKey: pkey(slug, "orders"), queryFn: () => papi<OrderRow[]>("/orders/") });
  const m = me.data;
  if (!m) return null;
  const active = orders.data?.filter((o) => !["completed", "cancelled"].includes(o.status)) ?? [];
  const hour = new Date().getHours();

  return (
    <div className="space-y-4">
      {/* Hero */}
      <section className="relative animate-fade-up overflow-hidden rounded-3xl bg-gradient-to-br from-brand-800 via-brand-700 to-brand-500 p-5 text-white shadow-pop">
        <div className="pointer-events-none absolute -top-12 -right-12 size-44 animate-float rounded-full bg-white/10" />
        <div className="pointer-events-none absolute right-16 bottom-2 size-14 animate-float rounded-full bg-white/10" style={delay(1800)} />
        <p className="relative text-sm text-white/85">{t(hour < 12 ? "dashboard.goodMorning" : hour < 17 ? "dashboard.goodAfternoon" : "dashboard.goodEvening")},</p>
        <h1 className="relative text-2xl font-bold">{m.name}</h1>
        <div className="relative mt-4 grid grid-cols-2 gap-3">
          <div className={cn("rounded-2xl p-3 backdrop-blur", Number(m.balance) > 0 ? "bg-white text-ink" : "bg-white/15")}>
            <p className={cn("flex items-center gap-1 text-xs font-semibold", Number(m.balance) > 0 ? "text-danger-700" : "text-white/85")}>
              <HandCoins className="size-3.5" /> {Number(m.balance) > 0 ? t("portal.home.due") : t("portal.home.noDue")}
            </p>
            <AnimatedMoney value={Math.max(0, Number(m.balance))} className={cn("mt-0.5 block text-xl font-bold", Number(m.balance) > 0 && "text-danger-700")} />
          </div>
          <div className="rounded-2xl bg-white/15 p-3 backdrop-blur">
            <p className="flex items-center gap-1 text-xs font-semibold text-white/85"><Gift className="size-3.5" /> {t("portal.home.points")}</p>
            <p className="mt-0.5 text-xl font-bold">{Number(m.loyalty_points)}</p>
          </div>
        </div>
        <Link
          to={`${base}/shop`}
          className="relative mt-4 flex h-12 items-center justify-center gap-2 rounded-2xl bg-white font-bold text-brand-800 shadow-lg transition active:scale-[0.98]"
        >
          <ShoppingCart className="size-5" /> {t("portal.home.orderNow")}
        </Link>
      </section>

      {/* Quick stats */}
      <div className="grid animate-fade-up grid-cols-2 gap-3" style={delay(80)}>
        <Stat icon={<ReceiptText className="size-4" />} label={t("portal.home.bills")} value={String(m.bills)} />
        <Stat icon={<ShoppingBag className="size-4" />} label={t("portal.home.spent")} value={money(m.total_spent)} />
      </div>

      {active.length > 0 && (
        <>
          <SectionTitle to={`${base}/orders`} link={t("portal.viewAll")}>{t("portal.home.activeOrders")}</SectionTitle>
          <div className="space-y-2">
            {active.slice(0, 3).map((o, i) => <OrderCard key={o.id} o={o} i={i} />)}
          </div>
        </>
      )}

      <SectionTitle to={`${base}/bills`} link={t("portal.viewAll")}>{t("portal.home.recentBills")}</SectionTitle>
      {bills.isPending ? (
        <div className="space-y-2"><Skeleton className="h-16" /><Skeleton className="h-16" /></div>
      ) : bills.data?.results.length ? (
        <div className="space-y-2">{bills.data.results.slice(0, 4).map((b, i) => <BillCard key={b.id} b={b} i={i} />)}</div>
      ) : (
        <Empty icon={<ReceiptText className="size-8" />} text={t("portal.bills.empty")} />
      )}
    </div>
  );
}

function Stat({ icon, label, value }: { icon: ReactNode; label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-line bg-white p-3 shadow-card">
      <p className="flex items-center gap-1.5 text-xs font-semibold text-muted"><span className="text-brand-700">{icon}</span>{label}</p>
      <p className="mt-0.5 text-lg font-bold">{value}</p>
    </div>
  );
}

function Empty({ icon, text, action }: { icon: ReactNode; text: string; action?: ReactNode }) {
  return (
    <div className="flex animate-fade-up flex-col items-center rounded-3xl border border-dashed border-line bg-white px-6 py-10 text-center">
      <span className="flex size-16 items-center justify-center rounded-full bg-brand-50 text-brand-600">{icon}</span>
      <p className="mt-3 text-sm text-muted">{text}</p>
      {action}
    </div>
  );
}

// ---------------------------------------------------------------- shop

export function ShopPage() {
  const { t, i18n } = useTranslation();
  const money = useMoney();
  const base = useBase();
  const { slug } = usePortal();
  const papi = usePortalApi();
  const cart = useCart();
  const shop = useShop();
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const q = useDebounced(search, 300);
  const store = shop.data?.stores[0]?.id;
  const cats = useQuery({ queryKey: pkey(slug, "categories"), queryFn: () => papi<{ id: string; name: string; count: number }[]>("/categories/"), staleTime: 300_000 });
  const products = useInfiniteQuery({
    queryKey: pkey(slug, "products", q, category, store),
    queryFn: ({ pageParam }) =>
      papi<{ results: PortalProduct[]; next: number | null }>("/products/", { query: { search: q || undefined, category: category || undefined, store, page: pageParam } }),
    initialPageParam: 1,
    getNextPageParam: (last) => last.next ?? undefined,
  });
  const items = products.data?.pages.flatMap((p) => p.results) ?? [];

  return (
    <div className="pb-20">
      <div className="sticky top-14 z-20 -mx-4 bg-surface/95 px-4 pt-1 pb-2 backdrop-blur">
        <div className="flex h-12 items-center gap-2 rounded-2xl border-2 border-line bg-white px-3 shadow-card transition focus-within:border-brand-500">
          <Search className="size-5 text-muted" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t("portal.shop.search")} className="h-full flex-1 bg-transparent outline-none" type="search" />
        </div>
        <div className="-mx-4 mt-2 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none]">
          {[{ id: "", name: t("portal.shop.all") }, ...(cats.data ?? [])].map((c) => (
            <button
              key={c.id || "all"}
              type="button"
              onClick={() => setCategory(c.id)}
              className={cn(
                "shrink-0 rounded-full border px-3.5 py-1.5 text-sm font-medium transition active:scale-95",
                category === c.id ? "border-brand-600 bg-brand-600 text-white shadow-sm" : "border-line bg-white text-ink",
              )}
            >
              {c.name}
            </button>
          ))}
        </div>
      </div>

      {products.isPending ? (
        <div className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-56" />)}</div>
      ) : items.length === 0 ? (
        <Empty icon={<Search className="size-8" />} text={t("portal.shop.noResults")} />
      ) : (
        <div className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {items.map((p, i) => {
            const inCart = cart.qtyOf(p.id);
            const off = Number(p.mrp) > Number(p.price) ? Math.round((1 - Number(p.price) / Number(p.mrp)) * 100) : 0;
            return (
              <article key={p.id} className="flex animate-fade-up flex-col overflow-hidden rounded-2xl border border-line bg-white shadow-card" style={delay(Math.min(i, 12) * 40)}>
                <div className="relative flex aspect-[4/3] items-center justify-center bg-gradient-to-br from-brand-50 to-surface">
                  {p.image ? <img src={p.image} alt="" loading="lazy" className="size-full object-cover" /> : <Package className="size-10 text-brand-200" />}
                  {off > 0 && <span className="absolute top-2 left-2 rounded-full bg-success-700 px-2 py-0.5 text-[10px] font-bold text-white">{t("portal.shop.off", { pct: off })}</span>}
                  {!p.in_stock && <span className="absolute inset-0 flex items-center justify-center bg-white/70 text-xs font-bold text-muted">{t("portal.shop.outOfStock")}</span>}
                </div>
                <div className="flex flex-1 flex-col p-3">
                  <p className="line-clamp-2 text-sm leading-snug font-semibold">{pname(p, i18n.language)}</p>
                  <p className="mt-0.5 text-[11px] text-muted">{t("portal.shop.per", { unit: p.unit })}</p>
                  <div className="mt-auto flex items-end justify-between gap-2 pt-2">
                    <div>
                      <p className="font-bold text-ink">{money(p.price)}</p>
                      {off > 0 && <p className="text-[11px] text-muted line-through">{money(p.mrp)}</p>}
                    </div>
                    {inCart > 0 ? (
                      <div className="flex animate-pop items-center rounded-xl bg-brand-600 text-white shadow-sm">
                        <button type="button" aria-label="−" onClick={() => cart.remove(p)} className="flex size-8 items-center justify-center active:scale-90"><Minus className="size-4" /></button>
                        <span key={inCart} className="min-w-6 animate-pop text-center text-sm font-bold">{inCart}</span>
                        <button type="button" aria-label="+" onClick={() => cart.add(p)} className="flex size-8 items-center justify-center active:scale-90"><Plus className="size-4" /></button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={!p.in_stock}
                        onClick={() => cart.add(p)}
                        className="flex h-8 items-center gap-1 rounded-xl border-2 border-brand-600 px-3 text-sm font-bold text-brand-700 transition active:scale-90 disabled:border-line disabled:text-muted"
                      >
                        <Plus className="size-4" /> {t("portal.shop.add")}
                      </button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
      {products.hasNextPage && (
        <button type="button" onClick={() => void products.fetchNextPage()} className="mx-auto mt-4 flex items-center gap-2 rounded-full border border-line bg-white px-5 py-2 text-sm font-semibold shadow-card">
          {products.isFetchingNextPage && <Loader2 className="size-4 animate-spin" />} {t("portal.shop.more")}
        </button>
      )}

      {/* Floating cart bar */}
      {cart.count > 0 && (
        <Link
          key={cart.pulse}
          to={`${base}/cart`}
          className="fixed inset-x-4 bottom-20 z-30 mx-auto flex max-w-lg animate-pop items-center justify-between rounded-2xl bg-gradient-to-r from-brand-800 to-brand-600 px-4 py-3 text-white shadow-pop md:bottom-6"
        >
          <span className="flex items-center gap-2">
            <span className="flex size-9 items-center justify-center rounded-xl bg-white/15"><ShoppingCart className="size-5" /></span>
            <span>
              <span className="block text-xs text-white/80">{t("portal.shop.items", { count: cart.count })}</span>
              <span className="font-bold">{money(cart.total)}</span>
            </span>
          </span>
          <span className="flex items-center gap-1 font-bold">{t("portal.shop.viewCart")} <ArrowRight className="size-4" /></span>
        </Link>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- cart & checkout

export function CartPage() {
  const { t, i18n } = useTranslation();
  const money = useMoney();
  const base = useBase();
  const navigate = useNavigate();
  const { slug } = usePortal();
  const papi = usePortalApi();
  const qc = useQueryClient();
  const cart = useCart();
  const shop = useShop();
  const me = useMe();
  const [fulfilment, setFulfilment] = useState<"pickup" | "delivery">("pickup");
  const [address, setAddress] = useState("");
  const [note, setNote] = useState("");
  const [store, setStore] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [placed, setPlaced] = useState<OrderDetail | null>(null);
  useEffect(() => {
    if (!address && me.data?.address) setAddress(me.data.address);
  }, [me.data, address]);
  const storeId = store || shop.data?.stores[0]?.id || "";

  const place = useMutation({
    mutationFn: () =>
      papi<OrderDetail>("/orders/", {
        method: "POST",
        body: { store: storeId, fulfilment, address: fulfilment === "delivery" ? address : "", note, items: cart.lines.map((l) => ({ product: l.product.id, quantity: String(l.quantity) })) },
      }),
    onSuccess: async (o) => {
      cart.clear();
      setPlaced(o);
      await qc.invalidateQueries({ queryKey: pkey(slug, "orders") });
    },
    onError: (e) => setError(e instanceof ApiError ? e.message : errorMessage(e, t)),
  });

  if (placed) {
    return (
      <div className="flex min-h-[70dvh] flex-col items-center justify-center text-center">
        <div className="relative">
          <span className="absolute inset-0 animate-ping rounded-full bg-success-700/30" />
          <span className="relative flex size-24 animate-pop items-center justify-center rounded-full bg-success-700 text-white shadow-pop"><Check className="size-12" strokeWidth={3} /></span>
        </div>
        <h1 className="mt-6 animate-fade-up text-2xl font-bold">{t("portal.cart.placedTitle")}</h1>
        <p className="mt-1 animate-fade-up text-muted" style={delay(80)}>{t("portal.cart.placedBody", { number: placed.number })}</p>
        <div className="mt-6 flex w-full max-w-xs animate-fade-up flex-col gap-2" style={delay(160)}>
          <button type="button" onClick={() => navigate(`${base}/orders/${placed.id}`)} className="h-12 rounded-2xl bg-brand-700 font-bold text-white">{t("portal.cart.track")}</button>
          <button type="button" onClick={() => navigate(`${base}/shop`)} className="h-12 rounded-2xl border border-line bg-white font-semibold">{t("portal.cart.continue")}</button>
        </div>
      </div>
    );
  }

  if (cart.count === 0) {
    return <Empty icon={<ShoppingCart className="size-8" />} text={t("portal.cart.empty")} action={<Link to={`${base}/shop`} className="mt-4 rounded-xl bg-brand-700 px-5 py-2.5 text-sm font-bold text-white">{t("portal.home.orderNow")}</Link>} />;
  }

  return (
    <div className="grid gap-4 pb-28 lg:grid-cols-[1fr_360px] lg:pb-4">
      <section className="space-y-2">
        <h1 className="text-xl font-bold">{t("portal.cart.title")}</h1>
        {cart.lines.map((l, i) => (
          <div key={l.product.id} className="flex animate-fade-up items-center gap-3 rounded-2xl border border-line bg-white p-3 shadow-card" style={delay(i * 40)}>
            <span className="flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-brand-50">
              {l.product.image ? <img src={l.product.image} alt="" className="size-full object-cover" /> : <Package className="size-6 text-brand-200" />}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold">{pname(l.product, i18n.language)}</p>
              <p className="text-xs text-muted">{money(l.product.price)} / {l.product.unit}</p>
            </div>
            <div className="flex items-center rounded-xl border border-line">
              <button type="button" aria-label="−" onClick={() => cart.remove(l.product)} className="flex size-8 items-center justify-center">{l.quantity <= stepFor(l.product) ? <Trash2 className="size-4 text-danger-700" /> : <Minus className="size-4" />}</button>
              <span key={l.quantity} className="min-w-7 animate-pop text-center text-sm font-bold">{l.quantity}</span>
              <button type="button" aria-label="+" onClick={() => cart.add(l.product)} className="flex size-8 items-center justify-center"><Plus className="size-4" /></button>
            </div>
            <p className="w-16 text-right text-sm font-bold">{money(l.quantity * Number(l.product.price))}</p>
          </div>
        ))}
      </section>

      <aside className="space-y-3 lg:sticky lg:top-20 lg:self-start">
        <div className="rounded-2xl border border-line bg-white p-4 shadow-card">
          <p className="mb-2 text-sm font-bold">{t("portal.cart.how")}</p>
          <div className="grid grid-cols-2 gap-2">
            {([["pickup", Store, t("portal.cart.pickup")], ["delivery", Bike, t("portal.cart.delivery")]] as const).map(([k, Icon, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setFulfilment(k)}
                className={cn("flex flex-col items-center gap-1 rounded-xl border-2 py-3 text-sm font-semibold transition active:scale-95", fulfilment === k ? "border-brand-600 bg-brand-50 text-brand-800" : "border-line")}
              >
                <Icon className="size-5" /> {label}
              </button>
            ))}
          </div>
          {(shop.data?.stores.length ?? 0) > 1 && (
            <select value={storeId} onChange={(e) => setStore(e.target.value)} className="mt-3 h-11 w-full rounded-xl border border-line bg-white px-3 text-sm">
              {shop.data!.stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          )}
          {fulfilment === "delivery" ? (
            <div className="mt-3 animate-fade-up">
              <label className="flex items-center gap-1 text-xs font-semibold text-muted"><MapPin className="size-3.5" /> {t("portal.cart.address")}</label>
              <textarea value={address} onChange={(e) => setAddress(e.target.value)} rows={3} className="mt-1 w-full rounded-xl border border-line p-3 text-sm outline-none focus:border-brand-500" />
            </div>
          ) : (
            <p className="mt-3 flex items-start gap-1.5 text-xs text-muted"><MapPin className="mt-0.5 size-3.5 shrink-0" /> {shop.data?.stores.find((s) => s.id === storeId)?.address || shop.data?.name}</p>
          )}
          <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder={t("portal.cart.note")} className="mt-3 h-11 w-full rounded-xl border border-line px-3 text-sm outline-none focus:border-brand-500" />
        </div>
        {error && <p className="animate-fade-up rounded-xl bg-danger-50 px-3 py-2 text-sm font-medium text-danger-700">{error}</p>}
        <div className="fixed inset-x-0 bottom-16 z-20 border-t border-line bg-white p-4 md:static md:rounded-2xl md:border md:shadow-card">
          <div className="mx-auto flex max-w-lg items-center justify-between gap-3">
            <div>
              <p className="text-xs text-muted">{t("portal.cart.estimate")}</p>
              <AnimatedMoney value={cart.total} className="text-xl font-bold" />
            </div>
            <button
              type="button"
              disabled={place.isPending || (fulfilment === "delivery" && !address.trim())}
              onClick={() => { setError(null); place.mutate(); }}
              className="flex h-12 flex-1 items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-brand-700 to-brand-500 font-bold text-white shadow-lg shadow-brand-500/30 transition active:scale-[0.98] disabled:opacity-50"
            >
              {place.isPending && <Loader2 className="size-5 animate-spin" />} {t("portal.cart.place")}
            </button>
          </div>
          <p className="mx-auto mt-2 max-w-lg text-[11px] text-muted">{t("portal.cart.priceNote")}</p>
        </div>
      </aside>
    </div>
  );
}

// ---------------------------------------------------------------- orders

const ORDER_STEPS: OrderStatus[] = ["placed", "confirmed", "ready", "out_for_delivery", "completed"];
const STATUS_TONE: Record<OrderStatus, string> = {
  placed: "bg-sky-50 text-sky-700",
  confirmed: "bg-indigo-50 text-indigo-700",
  ready: "bg-amber-50 text-amber-800",
  out_for_delivery: "bg-brand-50 text-brand-800",
  completed: "bg-success-50 text-success-700",
  cancelled: "bg-danger-50 text-danger-700",
};

function OrderStatusPill({ s }: { s: OrderStatus }) {
  const { t } = useTranslation();
  return <span className={cn("rounded-full px-2.5 py-0.5 text-[11px] font-bold", STATUS_TONE[s])}>{t(`portal.status.${s}`)}</span>;
}

function OrderCard({ o, i }: { o: OrderRow; i: number }) {
  const { t, i18n } = useTranslation();
  const money = useMoney();
  const base = useBase();
  return (
    <Link to={`${base}/orders/${o.id}`} className="flex animate-fade-up items-center gap-3 rounded-2xl border border-line bg-white p-3 shadow-card transition active:scale-[0.99]" style={delay(i * 50)}>
      <span className={cn("flex size-11 shrink-0 items-center justify-center rounded-xl", STATUS_TONE[o.status])}>
        {o.status === "completed" ? <PackageCheck className="size-5" /> : o.status === "cancelled" ? <XCircle className="size-5" /> : <Clock className="size-5" />}
      </span>
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-2 text-sm font-semibold"><span className="font-mono">{o.number}</span> <OrderStatusPill s={o.status} /></p>
        <p className="text-xs text-muted">{new Date(o.created_at).toLocaleString(i18n.language, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })} · {t("portal.shop.items", { count: o.items_count })}</p>
      </div>
      <p className="font-bold">{money(o.total)}</p>
    </Link>
  );
}

export function OrdersPage() {
  const { t } = useTranslation();
  const base = useBase();
  const { slug } = usePortal();
  const papi = usePortalApi();
  const orders = useQuery({ queryKey: pkey(slug, "orders"), queryFn: () => papi<OrderRow[]>("/orders/"), refetchInterval: 30_000 });
  return (
    <div className="space-y-2">
      <h1 className="text-xl font-bold">{t("portal.orders.title")}</h1>
      {orders.isPending ? (
        <><Skeleton className="h-16" /><Skeleton className="h-16" /></>
      ) : orders.data?.length ? (
        orders.data.map((o, i) => <OrderCard key={o.id} o={o} i={i} />)
      ) : (
        <Empty icon={<ShoppingBag className="size-8" />} text={t("portal.orders.empty")} action={<Link to={`${base}/shop`} className="mt-4 rounded-xl bg-brand-700 px-5 py-2.5 text-sm font-bold text-white">{t("portal.home.orderNow")}</Link>} />
      )}
    </div>
  );
}

export function OrderDetailPage() {
  const { t, i18n } = useTranslation();
  const money = useMoney();
  const { id = "" } = useParams();
  const { slug } = usePortal();
  const papi = usePortalApi();
  const qc = useQueryClient();
  const cart = useCart();
  const navigate = useNavigate();
  const base = useBase();
  const order = useQuery({ queryKey: pkey(slug, "orders", id), queryFn: () => papi<OrderDetail>(`/orders/${id}/`), refetchInterval: 20_000 });
  const cancel = useMutation({
    mutationFn: () => papi<OrderDetail>(`/orders/${id}/cancel/`, { method: "POST", body: {} }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: pkey(slug, "orders") });
    },
  });
  const o = order.data;
  if (order.isPending) return <Skeleton className="h-96" />;
  if (!o) return null;
  const steps = ORDER_STEPS.filter((s) => s !== "out_for_delivery" || o.fulfilment === "delivery");
  const reached = new Set(o.history.map((h) => h.status));
  const when = (s: OrderStatus) => o.history.find((h) => h.status === s)?.at;
  const reorder = () => {
    o.items.forEach((it) => cart.set({ id: it.product, name: it.name, names: {}, category: "", unit: it.unit, loose: false, price: it.rate, mrp: it.rate, image: null, in_stock: true }, Number(it.quantity)));
    navigate(`${base}/cart`);
  };

  return (
    <div className="space-y-4">
      <div className="animate-fade-up rounded-3xl border border-line bg-white p-5 shadow-card">
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="font-mono text-sm text-muted">{o.number}</p>
            <h1 className="text-xl font-bold">{t(`portal.status.${o.status}`)}</h1>
            <p className="text-xs text-muted">{o.fulfilment === "delivery" ? t("portal.cart.delivery") : t("portal.cart.pickup")} · {o.store}</p>
          </div>
          <p className="text-xl font-bold">{money(o.total)}</p>
        </div>

        {o.status === "cancelled" ? (
          <p className="mt-4 flex items-center gap-2 rounded-xl bg-danger-50 px-3 py-2 text-sm text-danger-700"><XCircle className="size-4" /> {o.cancel_reason}</p>
        ) : (
          <ol className="mt-5 space-y-0">
            {steps.map((s, i) => {
              const done = reached.has(s);
              const current = done && !reached.has(steps[i + 1]);
              return (
                <li key={s} className="relative flex gap-3 pb-5 last:pb-0">
                  {i < steps.length - 1 && <span className={cn("absolute top-7 left-[13px] h-full w-0.5", done && reached.has(steps[i + 1]) ? "bg-success-700" : "bg-line")} />}
                  <span className={cn("relative flex size-7 shrink-0 items-center justify-center rounded-full border-2 transition", done ? "border-success-700 bg-success-700 text-white" : "border-line bg-white")}>
                    {done ? <Check className="size-4" strokeWidth={3} /> : <span className="size-2 rounded-full bg-line" />}
                    {current && <span className="absolute inset-0 animate-ping rounded-full bg-success-700/40" />}
                  </span>
                  <div className="pt-0.5">
                    <p className={cn("text-sm font-semibold", !done && "text-muted")}>{t(`portal.status.${s}`)}</p>
                    {when(s) && <p className="text-[11px] text-muted">{new Date(when(s)!).toLocaleString(i18n.language, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</p>}
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </div>

      <div className="animate-fade-up rounded-2xl border border-line bg-white shadow-card" style={delay(80)}>
        {o.items.map((it) => (
          <div key={it.product} className="flex justify-between gap-3 border-b border-line/70 px-4 py-2.5 text-sm last:border-0">
            <span className="min-w-0"><span className="block truncate font-medium">{it.name}</span><span className="text-xs text-muted">{Number(it.quantity)} {it.unit} × {money(it.rate)}</span></span>
            <span className="font-semibold">{money(it.amount)}</span>
          </div>
        ))}
        {o.address && <p className="flex items-start gap-1.5 border-t border-line px-4 py-2.5 text-xs text-muted"><MapPin className="mt-0.5 size-3.5 shrink-0" /> {o.address}</p>}
        {o.note && <p className="border-t border-line px-4 py-2.5 text-xs text-muted">“{o.note}”</p>}
      </div>

      <div className="flex gap-2">
        <button type="button" onClick={reorder} className="h-12 flex-1 rounded-2xl border border-line bg-white font-semibold active:scale-[0.98]">{t("portal.orders.reorder")}</button>
        {o.status === "placed" && (
          <button type="button" disabled={cancel.isPending} onClick={() => window.confirm(t("portal.orders.cancelConfirm")) && cancel.mutate()} className="h-12 flex-1 rounded-2xl bg-danger-50 font-semibold text-danger-700 active:scale-[0.98]">
            {t("portal.orders.cancel")}
          </button>
        )}
      </div>
      {o.invoice && (
        <Link to={`${base}/bills/${o.invoice}`} className="flex items-center justify-center gap-1 text-sm font-semibold text-brand-700">
          <ReceiptText className="size-4" /> {t("portal.orders.viewBill")}
        </Link>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- bills

function BillCard({ b, i }: { b: BillRow; i: number }) {
  const { t, i18n } = useTranslation();
  const money = useMoney();
  const base = useBase();
  const due = Number(b.credit_total) > 0 && b.status === "completed";
  return (
    <Link to={`${base}/bills/${b.id}`} className="flex animate-fade-up items-center gap-3 rounded-2xl border border-line bg-white p-3 shadow-card transition active:scale-[0.99]" style={delay(i * 50)}>
      <span className={cn("flex size-11 shrink-0 flex-col items-center justify-center rounded-xl text-[10px] font-bold leading-tight", b.status === "cancelled" ? "bg-surface text-muted" : "bg-brand-50 text-brand-800")}>
        <span className="text-base">{new Date(b.billed_at).getDate()}</span>
        {new Date(b.billed_at).toLocaleDateString(i18n.language, { month: "short" })}
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate font-mono text-sm font-semibold">{b.number}</p>
        <p className="text-xs text-muted">{b.store} · {t("portal.shop.items", { count: b.items_count })}</p>
      </div>
      <div className="text-right">
        <p className={cn("font-bold", b.status === "cancelled" && "text-muted line-through")}>{money(b.grand_total)}</p>
        {due && <p className="text-[11px] font-bold text-danger-700">{t("portal.home.due")} {money(b.credit_total)}</p>}
      </div>
    </Link>
  );
}

export function BillsPage() {
  const { t } = useTranslation();
  const { slug } = usePortal();
  const papi = usePortalApi();
  const bills = useInfiniteQuery({
    queryKey: pkey(slug, "bills", "all"),
    queryFn: ({ pageParam }) => papi<{ results: BillRow[]; next: number | null }>("/bills/", { query: { page: pageParam } }),
    initialPageParam: 1,
    getNextPageParam: (l) => l.next ?? undefined,
  });
  const rows = bills.data?.pages.flatMap((p) => p.results) ?? [];
  return (
    <div className="space-y-2">
      <h1 className="text-xl font-bold">{t("portal.bills.title")}</h1>
      {bills.isPending ? <><Skeleton className="h-16" /><Skeleton className="h-16" /><Skeleton className="h-16" /></> : rows.length === 0 ? <Empty icon={<ReceiptText className="size-8" />} text={t("portal.bills.empty")} /> : rows.map((b, i) => <BillCard key={b.id} b={b} i={i % 20} />)}
      {bills.hasNextPage && (
        <button type="button" onClick={() => void bills.fetchNextPage()} className="mx-auto mt-2 flex items-center gap-2 rounded-full border border-line bg-white px-5 py-2 text-sm font-semibold">
          {bills.isFetchingNextPage && <Loader2 className="size-4 animate-spin" />} {t("portal.shop.more")}
        </button>
      )}
    </div>
  );
}

export function BillDetailPage() {
  const { t, i18n } = useTranslation();
  const money = useMoney();
  const { id = "" } = useParams();
  const { slug } = usePortal();
  const papi = usePortalApi();
  const shop = useShop();
  const bill = useQuery({ queryKey: pkey(slug, "bills", id), queryFn: () => papi<BillDetail>(`/bills/${id}/`) });
  const b = bill.data;
  if (bill.isPending) return <Skeleton className="h-96" />;
  if (!b) return null;
  return (
    <div className="mx-auto max-w-md animate-fade-up">
      {/* Receipt look: zig-zag edges */}
      <div className="relative rounded-2xl bg-white shadow-pop [mask-image:linear-gradient(white,white)]">
        <div className="bg-gradient-to-br from-brand-800 to-brand-600 px-5 py-5 text-center text-white">
          <p className="text-sm text-white/80">{shop.data?.name} · {b.store}</p>
          <p className="mt-1 text-3xl font-bold">{money(b.grand_total)}</p>
          <p className="mt-1 font-mono text-xs text-white/85">{b.number}</p>
          <p className="text-xs text-white/80">{new Date(b.billed_at).toLocaleString(i18n.language, { dateStyle: "medium", timeStyle: "short" })}</p>
          {b.status === "cancelled" && <p className="mt-2 inline-block rounded-full bg-white/20 px-3 py-0.5 text-xs font-bold">{t("status.cancelled")}</p>}
        </div>
        <div className="divide-y divide-dashed divide-line px-5">
          {b.items.map((it, i) => (
            <div key={i} className="flex animate-slide-in justify-between gap-3 py-2.5 text-sm" style={delay(i * 30)}>
              <span className="min-w-0"><span className="block font-medium">{it.name}</span><span className="text-xs text-muted">{Number(it.quantity)} {it.unit} × {money(it.rate)}</span></span>
              <span className="font-semibold">{money(it.amount)}</span>
            </div>
          ))}
        </div>
        <dl className="space-y-1 border-t-2 border-dashed border-line px-5 py-4 text-sm">
          <Row label={t("sales.taxable")} value={money(b.taxable_total)} />
          <Row label={t("sales.gst")} value={money(b.gst)} />
          {Number(b.discount_total) > 0 && <Row label={t("portal.bills.discount")} value={`− ${money(b.discount_total)}`} tone="text-success-700" />}
          {Number(b.round_off) !== 0 && <Row label={t("sales.roundOff")} value={money(b.round_off)} />}
          <div className="flex justify-between pt-1 text-base font-bold"><dt>{t("sales.grandTotal")}</dt><dd>{money(b.grand_total)}</dd></div>
          <Row label={t("sales.payment")} value={(b.payments.join(" + ") || "—").toUpperCase()} />
          {Number(b.credit_total) > 0 && <Row label={t("sales.balanceDue")} value={money(b.credit_total)} tone="font-bold text-danger-700" />}
        </dl>
      </div>
      <button type="button" onClick={() => window.print()} className="mt-4 flex h-12 w-full items-center justify-center gap-2 rounded-2xl border border-line bg-white font-semibold">
        <ReceiptText className="size-4" /> {t("portal.bills.save")}
      </button>
    </div>
  );
}

function Row({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return <div className={cn("flex justify-between text-muted", tone)}><dt>{label}</dt><dd>{value}</dd></div>;
}

// ---------------------------------------------------------------- profile

export function ProfilePage() {
  const { t, i18n } = useTranslation();
  const money = useMoney();
  const { slug } = usePortal();
  const papi = usePortalApi();
  const qc = useQueryClient();
  const me = useMe();
  const m = me.data;
  const [name, setName] = useState(m?.name ?? "");
  const [email, setEmail] = useState(m?.email ?? "");
  const [address, setAddress] = useState(m?.address ?? "");
  const [pw, setPw] = useState({ current: "", next: "" });
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const ledger = useQuery({ queryKey: pkey(slug, "ledger"), queryFn: () => papi<{ id: number; kind: string; amount: string; description: string; at: string }[]>("/ledger/") });

  const save = useMutation({
    mutationFn: () => papi<Me>("/me/", { method: "PATCH", body: { name, email, address } }),
    onSuccess: (x) => {
      qc.setQueryData(pkey(slug, "me"), x);
      setMsg({ ok: true, text: t("portal.profile.saved") });
    },
    onError: (e) => setMsg({ ok: false, text: e instanceof ApiError ? e.message : errorMessage(e, t) }),
  });
  const change = useMutation({
    mutationFn: () => papi<Me>("/password/", { method: "POST", body: { current: pw.current, new: pw.next } }),
    onSuccess: () => {
      setPw({ current: "", next: "" });
      setMsg({ ok: true, text: t("portal.profile.passwordChanged") });
    },
    onError: (e) => setMsg({ ok: false, text: e instanceof ApiError ? e.message : errorMessage(e, t) }),
  });
  const logout = useMutation({
    mutationFn: () => papi("/logout/", { method: "POST" }),
    onSettled: () => qc.removeQueries({ queryKey: ["portal", slug] }),
  });
  const dirty = useMemo(() => !!m && (name !== m.name || email !== m.email || address !== m.address), [m, name, email, address]);
  if (!m) return null;

  return (
    <div className="space-y-4">
      <div className="flex animate-fade-up items-center gap-4 rounded-3xl border border-line bg-white p-5 shadow-card">
        <span className="flex size-16 items-center justify-center rounded-full bg-gradient-to-br from-brand-700 to-brand-500 text-2xl font-bold text-white">{m.name.slice(0, 1).toUpperCase()}</span>
        <div className="min-w-0">
          <p className="truncate text-lg font-bold">{m.name}</p>
          <p className="font-mono text-sm text-muted">{m.phone}</p>
          <p className="text-xs text-muted">{t("portal.profile.since", { date: new Date(m.member_since).toLocaleDateString(i18n.language, { month: "long", year: "numeric" }) })}</p>
        </div>
      </div>

      {msg && <p className={cn("animate-fade-up rounded-xl px-3 py-2 text-sm font-medium", msg.ok ? "bg-success-50 text-success-700" : "bg-danger-50 text-danger-700")}>{msg.ok && <CircleCheckBig className="mr-1 inline size-4" />}{msg.text}</p>}

      <section className="animate-fade-up rounded-2xl border border-line bg-white p-4 shadow-card" style={delay(60)}>
        <h2 className="font-bold">{t("portal.profile.details")}</h2>
        {([["name", name, setName, "text"], ["email", email, setEmail, "email"]] as const).map(([k, v, setter, type]) => (
          <label key={k} className="mt-3 block text-sm font-semibold">
            {t(`portal.profile.${k}`)}
            <input type={type} value={v} onChange={(e) => setter(e.target.value)} className="mt-1 h-11 w-full rounded-xl border border-line px-3 font-normal outline-none focus:border-brand-500" />
          </label>
        ))}
        <label className="mt-3 block text-sm font-semibold">
          {t("portal.profile.address")}
          <textarea value={address} onChange={(e) => setAddress(e.target.value)} rows={3} className="mt-1 w-full rounded-xl border border-line p-3 font-normal outline-none focus:border-brand-500" />
        </label>
        <button type="button" disabled={!dirty || save.isPending} onClick={() => save.mutate()} className="mt-3 h-11 w-full rounded-xl bg-brand-700 font-bold text-white disabled:opacity-40">{t("portal.profile.save")}</button>
      </section>

      <section className="animate-fade-up rounded-2xl border border-line bg-white p-4 shadow-card" style={delay(120)}>
        <h2 className="flex items-center justify-between font-bold">{t("portal.profile.account")} <span className={cn("text-sm", Number(m.balance) > 0 ? "text-danger-700" : "text-success-700")}>{money(m.balance)}</span></h2>
        {ledger.data?.length ? (
          <ul className="mt-2 divide-y divide-line">
            {ledger.data.slice(0, 15).map((e) => (
              <li key={e.id} className="flex justify-between gap-3 py-2 text-sm">
                <span className="min-w-0"><span className="block">{t(`customers.ledgerKind.${e.kind}`, { defaultValue: e.kind })}</span><span className="text-xs text-muted">{new Date(e.at).toLocaleDateString(i18n.language)} · {e.description}</span></span>
                <span className={cn("font-semibold", Number(e.amount) > 0 ? "text-danger-700" : "text-success-700")}>{Number(e.amount) > 0 ? "+" : "−"}{money(Math.abs(Number(e.amount)))}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-sm text-muted">{t("portal.profile.noLedger")}</p>
        )}
      </section>

      <section className="animate-fade-up rounded-2xl border border-line bg-white p-4 shadow-card" style={delay(180)}>
        <h2 className="font-bold">{t("portal.profile.changePassword")}</h2>
        <PassField label={t("portal.firstPassword.current")} value={pw.current} onChange={(v) => setPw({ ...pw, current: v })} autoComplete="current-password" />
        <PassField label={t("portal.firstPassword.new")} value={pw.next} onChange={(v) => setPw({ ...pw, next: v })} autoComplete="new-password" hint={t("portal.firstPassword.rules")} />
        <button type="button" disabled={!pw.current || pw.next.length < 8 || change.isPending} onClick={() => change.mutate()} className="mt-3 h-11 w-full rounded-xl border-2 border-brand-600 font-bold text-brand-700 disabled:opacity-40">{t("portal.profile.updatePassword")}</button>
      </section>

      <button type="button" onClick={() => logout.mutate()} className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-danger-50 font-bold text-danger-700 active:scale-[0.98]">
        <LogOut className="size-5" /> {t("portal.profile.logout")}
      </button>
    </div>
  );
}
