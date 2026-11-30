import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Camera,
  CreditCard,
  Smartphone,
  Minus,
  Plus,
  QrCode,
  ScanBarcode,
  Search,
  ShoppingCart,
  Store as StoreIcon,
  Trash2,
  Wallet,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLocation, useNavigate } from "react-router-dom";

import { Button } from "@/components/ui/Button";
import { Badge, Card, CardBody, CardHeader } from "@/components/ui/Card";
import { Field, Input, Select } from "@/components/ui/Form";
import { Modal } from "@/components/ui/Modal";
import { InlineAlert, errorMessage } from "@/components/ui/States";
import { useToast } from "@/components/ui/Toast";
import { AnimatedMoney } from "@/features/analytics/charts";
import { LOOSE_UNITS, useScaleConfig } from "@/features/hardware/scale";
import { WeighModal } from "@/features/hardware/WeighModal";
import { useSession } from "@/features/auth/session";
import { localName } from "@/features/catalog/api";
import { ApiError, api } from "@/lib/api";
import { useDebounced } from "@/lib/useList";
import { deviceIdentity } from "@/lib/device";
import type { CashierShift, POSInvoice, Product, Store } from "@/types/api";

import { CameraScannerModal } from "./CameraScannerModal";
import { CustomerLookup } from "./CustomerLookup";
import type { StaffOnlineOrder } from "./OnlineOrdersPage";
import { ReceiptModal } from "./ReceiptModal";

/**
 * Registers this browser as a POS device for the store/counter (the server treats a repeat as a no-op).
 * A revoked device stays revoked: the server answers `device_revoked` and the cashier sees that message.
 */
async function registerThisDevice(store: string, counter: string, counterName?: string) {
  const phone = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);
  await api("/devices/register/", {
    method: "POST",
    body: {
      identifier: deviceIdentity.get().identifier,
      name: `${phone ? "Phone" : "Computer"} · ${counterName ?? "POS"}`,
      store,
      counter: counter || null,
    },
  });
}

interface CartLine {
  key: string;
  product: Product;
  unit: string;
  unit_code: string;
  factor: number;
  quantity: number;
  unit_price: number;
  mrp: number;
  tax_rate: number;
  /** IMEI / serial numbers for serial-tracked products; one per unit. */
  serials?: string[];
}

/** 0 = no match. Name starting with the query ranks highest, then a word starting with it, then anywhere; codes after names. */
function matchScore(q: string, names: (string | undefined)[], codes: string[]) {
  let best = 0;
  for (const raw of names) {
    const n = raw?.toLowerCase();
    if (!n) continue;
    if (n.startsWith(q)) best = Math.max(best, 100);
    else if (n.split(/[\s\-/(),.]+/).some((w) => w.startsWith(q))) best = Math.max(best, 70);
    else if (n.includes(q)) best = Math.max(best, 40);
  }
  for (const c of codes) {
    const v = c.toLowerCase();
    if (v === q) best = Math.max(best, 90);
    else if (v.startsWith(q)) best = Math.max(best, 50);
    else if (v.includes(q)) best = Math.max(best, 20);
  }
  return best;
}

export function POSPage() {
  const { t, i18n } = useTranslation();
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();

  // Only this login's own counters (needs pos.sell, not store.view), so hiding Stores from cashiers can't break billing
  const stores = useQuery({
    queryKey: session.key("pos", "my-counters"),
    queryFn: () => api<Store[]>("/sales/shifts/my-counters/"),
    staleTime: 300_000,
  });
  const [storeId, setStoreId] = useState<string>(session.store?.id ?? "");
  const [counterId, setCounterId] = useState<string>("");

  const activeStore = stores.data?.find((s) => s.id === storeId) ?? stores.data?.[0];

  useEffect(() => {
    if (!storeId && stores.data && stores.data.length > 0) {
      setStoreId(stores.data[0].id);
    }
  }, [stores.data, storeId]);

  // A counter login opens POS straight on its own counter (and that counter's store)
  const myId = session.me.user.id;
  const myCounter = useMemo(
    () => stores.data?.flatMap((s) => s.counters).find((c) => c.is_active && c.assigned_user === myId),
    [stores.data, myId],
  );

  useEffect(() => {
    if (counterId) return;
    if (myCounter) {
      setStoreId(myCounter.store);
      setCounterId(myCounter.id);
      return;
    }
    if (activeStore && activeStore.counters.length > 0) {
      const activeCounter = activeStore.counters.find((c) => c.is_active) ?? activeStore.counters[0];
      setCounterId(activeCounter.id);
    }
  }, [activeStore, counterId, myCounter]);

  // Current Open Shift Query
  const shiftQuery = useQuery({
    queryKey: session.key("current-shift", storeId, counterId),
    queryFn: async () => {
      if (!storeId) return null;
      const res = await api<{ shift: CashierShift | null }>("/sales/shifts/current/", {
        query: { store: storeId, counter: counterId || undefined },
      });
      return res.shift;
    },
    enabled: !!storeId,
  });

  // Products for instant scan matching and search suggestions
  const productsQuery = useQuery({
    queryKey: session.key("pos-products", storeId),
    queryFn: () => api<{ results: Product[] }>("/products/", { query: { page_size: 250, status: "active" } }),
    staleTime: 60_000,
  });

  // State
  const [cart, setCart] = useState<CartLine[]>([]);
  const [searchTerm, setSearchTerm] = useState<string>("");
  const [highlight, setHighlight] = useState<number>(0);
  const [cartFilter, setCartFilter] = useState<string>("");
  // USB scanner guns "type" a code very fast. Detecting that speed lets a scan add the item even when the
  // scanner is set to send no Enter (or a Tab) after the code, which many ship with.
  const scanBurst = useRef<{ last: number; fast: number; timer?: number }>({ last: 0, fast: 0 });
  const [lastScan, setLastScan] = useState<{ code: string; ok: boolean } | null>(null);
  const submitScan = (code: string) => {
    window.clearTimeout(scanBurst.current.timer);
    scanBurst.current.fast = 0;
    const c = code.trim();
    if (!c) return;
    setSearchTerm("");
    void handleBarcodeOrSku(c).then((ok) => setLastScan({ code: c, ok }));
  };
  // Last added/bumped line, for the flash animation (n re-triggers it on repeat scans)
  const [flash, setFlash] = useState<{ key: string; n: number } | null>(null);
  const [customerPhone, setCustomerPhone] = useState<string>("");
  const [customerName, setCustomerName] = useState<string>("");

  // Modals
  const [cameraOpen, setCameraOpen] = useState<boolean>(false);
  const [paymentOpen, setPaymentOpen] = useState<boolean>(false);
  const [closeShiftOpen, setCloseShiftOpen] = useState<boolean>(false);
  const [completedInvoice, setCompletedInvoice] = useState<POSInvoice | null>(null);

  // Search input ref for autofocus
  const searchInputRef = useRef<HTMLInputElement>(null);

  const currentShift = shiftQuery.data;

  // Sound beep on cart add
  const playBeep = () => {
    try {
      const ctx = new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(987, ctx.currentTime);
      gain.gain.setValueAtTime(0.12, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.08);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.08);
    } catch {}
  };

  // Add Product to Cart
  const addProductToCart = (product: Product, unitId?: string, qty = 1, serial?: string) => {
    setCart((prev) => {
      const targetUnitId = unitId || product.base_unit;
      const conversion = product.conversions?.find((c) => c.unit === targetUnitId);
      const factor = conversion ? Number(conversion.factor) : 1;
      const unitCode = conversion ? conversion.unit_code : product.base_unit_code;
      const basePrice = Number(product.selling_price ?? product.mrp ?? 0);
      const unitPrice = Number((basePrice * factor).toFixed(2));
      const mrp = Number(((Number(product.mrp) || basePrice) * factor).toFixed(2));

      const existingIndex = prev.findIndex((l) => l.product.id === product.id && l.unit === targetUnitId);
      if (existingIndex > -1) {
        const next = [...prev];
        const cur = next[existingIndex];
        if (serial && cur.serials?.includes(serial)) return prev; // same phone scanned twice
        next[existingIndex] = {
          ...cur,
          quantity: cur.quantity + qty,
          ...(serial ? { serials: [...(cur.serials ?? []), serial] } : {}),
        };
        return next;
      }

      return [
        ...prev,
        {
          key: `${product.id}-${targetUnitId}-${Date.now()}`,
          product,
          unit: targetUnitId,
          unit_code: unitCode,
          factor,
          quantity: qty,
          unit_price: unitPrice,
          mrp,
          tax_rate: Number(product.tax_rate_value ?? 0),
          ...(serial ? { serials: [serial] } : {}),
        },
      ];
    });

    setFlash((f) => ({ key: `${product.id}-${unitId || product.base_unit}`, n: (f?.n ?? 0) + 1 }));
    playBeep();
  };

  // "Bill in POS" from Online orders: load that order's items and customer once, then link the bill to it
  const location = useLocation();
  const navigate = useNavigate();
  const [linkedOrder, setLinkedOrder] = useState<StaffOnlineOrder | null>(null);
  useEffect(() => {
    const incoming = (location.state as { onlineOrder?: StaffOnlineOrder } | null)?.onlineOrder;
    if (!incoming || !productsQuery.isSuccess || !currentShift) return;
    navigate(location.pathname, { replace: true, state: null }); // consume it, so a refresh doesn't add it twice
    setLinkedOrder(incoming);
    setCustomerPhone(incoming.customer_phone.replace(/^\+91/, ""));
    setCustomerName(incoming.customer_name);
    void (async () => {
      for (const it of incoming.items) {
        const product = productsQuery.data?.results.find((p) => p.id === it.product) ?? (await api<Product>(`/products/${it.product}/`).catch(() => null));
        if (product) addProductToCart(product, undefined, Number(it.quantity));
        else toast.error(`${it.name}: no longer in the catalogue`);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.state, productsQuery.isSuccess, currentShift]);

  // Loose items (sold by KG/G/L/ML) ask for the weight: live from the scale, or typed
  const scaleConfig = useScaleConfig();
  const [weighing, setWeighing] = useState<{ product: Product; unitId?: string } | null>(null);
  const [serialAsk, setSerialAsk] = useState<Product | null>(null);
  const addOrWeigh = (product: Product, unitId?: string) => {
    if (product.track_serials) {
      setSerialAsk(product);
      return;
    }
    const unitCode = unitId ? product.conversions?.find((c) => c.unit === unitId)?.unit_code ?? product.base_unit_code : product.base_unit_code;
    if ((scaleConfig.data?.prompt_for_loose ?? true) && LOOSE_UNITS.has(unitCode.toUpperCase())) {
      setWeighing({ product, unitId });
    } else {
      addProductToCart(product, unitId, 1);
    }
  };

  // Handle scanned or typed barcode
  const handleBarcodeOrSku = async (code: string): Promise<boolean> => {
    const trimmed = code.trim();
    if (!trimmed) return false;

    // 1. Check in already loaded products
    const loaded = productsQuery.data?.results ?? [];
    const localMatch = loaded.find(
      (p) =>
        p.barcodes?.some((b) => b.barcode.toLowerCase() === trimmed.toLowerCase()) ||
        p.sku.toLowerCase() === trimmed.toLowerCase(),
    );

    if (localMatch) {
      const barcodeObj = localMatch.barcodes?.find((b) => b.barcode.toLowerCase() === trimmed.toLowerCase());
      addOrWeigh(localMatch, barcodeObj?.unit ?? undefined);
      setSearchTerm("");
      return true;
    }

    // 2. Fetch from backend lookup endpoint
    try {
      const lookedUp = await api<Product & { scanned_unit?: string; scanned_quantity?: string | null; scanned_serial?: string | null }>(`/products/lookup/`, {
        query: { code: trimmed },
      });
      if (lookedUp && lookedUp.id) {
        // A weighing-scale sticker already carries the quantity
        if (lookedUp.scanned_serial) addProductToCart(lookedUp, undefined, 1, lookedUp.scanned_serial);
        else if (lookedUp.scanned_quantity) addProductToCart(lookedUp, lookedUp.scanned_unit, Number(lookedUp.scanned_quantity));
        else addOrWeigh(lookedUp, lookedUp.scanned_unit);
        setSearchTerm("");
        return true;
      }
    } catch {
      toast.error(`No product found with barcode or SKU: ${trimmed}`);
      return false;
    }

    toast.error(`No product found with barcode or SKU: ${trimmed}`);
    return false;
  };

  // Cart math
  const cartTotals = useMemo(() => {
    let subtotal = 0;
    let taxTotal = 0;

    for (const line of cart) {
      const lineGross = line.quantity * line.unit_price;
      // Tax included in price
      const taxable = (lineGross * 100) / (100 + line.tax_rate);
      const tax = lineGross - taxable;
      subtotal += taxable;
      taxTotal += tax;
    }

    const grandExact = subtotal + taxTotal;
    const rounded = Math.round(grandExact);
    const roundOff = rounded - grandExact;

    return {
      subtotal: subtotal.toFixed(2),
      taxTotal: taxTotal.toFixed(2),
      cgst: (taxTotal / 2).toFixed(2),
      sgst: (taxTotal / 2).toFixed(2),
      roundOff: roundOff.toFixed(2),
      grandTotal: rounded.toFixed(2),
    };
  }, [cart]);

  // Search suggestions (type 2+ characters), best match first: "sug" puts Sugar before "Brown sugar" before "Isabgol (sugar free)"
  // Big catalogues (40k+ items) don't fit in the browser: ask the server too, and rank both together
  const debouncedTerm = useDebounced(searchTerm.trim(), 250);
  const serverSearch = useQuery({
    queryKey: session.key("pos-search", debouncedTerm),
    queryFn: () => api<{ results: Product[] }>("/products/", { query: { search: debouncedTerm, page_size: 12, status: "active" } }),
    enabled: debouncedTerm.length >= 2 && !/^\d{8,}$/.test(debouncedTerm), // a scanned barcode goes straight to lookup
    staleTime: 60_000,
    placeholderData: (prev) => prev,
  });
  const suggestions = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (q.length < 2) return [];
    const pool = new Map((productsQuery.data?.results ?? []).map((p) => [p.id, p]));
    for (const p of serverSearch.data?.results ?? []) pool.set(p.id, p);
    return [...pool.values()]
      .map((p) => ({ p, score: matchScore(q, [p.name, p.translations?.hi, p.translations?.mr], [p.sku, ...(p.barcodes?.map((b) => b.barcode) ?? [])]) }))
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score || a.p.name.length - b.p.name.length)
      .slice(0, 8)
      .map((x) => x.p);
  }, [productsQuery.data, serverSearch.data, searchTerm]);

  // Order lines newest first; while "Find in bill" has text, matches move to the top (best match first)
  const { orderedLines, matchCount } = useMemo(() => {
    const q = cartFilter.trim().toLowerCase();
    const rows = cart.map((line, idx) => ({
      line,
      idx,
      score: q ? matchScore(q, [line.product.name, line.product.translations?.hi, line.product.translations?.mr], [line.product.sku, ...(line.product.barcodes?.map((b) => b.barcode) ?? [])]) : 0,
    }));
    const newestFirst = rows.reverse();
    if (!q) return { orderedLines: newestFirst.map((r) => ({ ...r, match: false })), matchCount: 0 };
    const hits = newestFirst.filter((r) => r.score > 0).sort((a, b) => b.score - a.score);
    const rest = newestFirst.filter((r) => r.score === 0);
    return { orderedLines: [...hits.map((r) => ({ ...r, match: true })), ...rest.map((r) => ({ ...r, match: false }))], matchCount: hits.length };
  }, [cart, cartFilter]);

  const exactMatch = (code: string) => {
    const c = code.trim().toLowerCase();
    return !!c && (productsQuery.data?.results ?? []).some((p) => p.sku.toLowerCase() === c || p.barcodes?.some((b) => b.barcode.toLowerCase() === c));
  };
  const pickSuggestion = (p: Product) => {
    addOrWeigh(p);
    setSearchTerm("");
    searchInputRef.current?.focus();
  };

  // Every phone on the bill needs its IMEI before payment.
  const tryCharge = () => {
    const trimmed = cart.map((l) => (l.serials && l.serials.length > l.quantity ? { ...l, serials: l.serials.slice(0, l.quantity) } : l));
    if (trimmed.some((l, i) => l !== cart[i])) setCart(trimmed);
    const missing = trimmed.find((l) => l.product.track_serials && (l.serials?.length ?? 0) < l.quantity);
    if (missing) {
      toast.error(t("serials.scanBeforeCharge", { name: localName(missing.product, i18n.language) }));
      setSerialAsk(missing.product);
      return;
    }
    setPaymentOpen(true);
  };

  // Keyboard: F2 focuses the scan box, F9 charges; stray typing (a scanner gun) lands in the scan box
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = document.activeElement as HTMLElement | null;
      const typing = el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable);
      const modalOpen = !!document.querySelector("dialog[open]");
      if (e.key === "F2") {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key === "F9" && cart.length > 0 && !modalOpen) {
        e.preventDefault();
        tryCharge();
      } else if (!typing && !modalOpen && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [cart.length]);

  return (
    <div className="space-y-4 pb-24 lg:pb-0">
      {/* Top POS Terminal Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-line bg-white p-3 shadow-sm sm:gap-3 sm:p-4">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <div className="flex items-center gap-2">
            <StoreIcon className="size-5 text-brand-600" />
            <span className="font-bold text-sm text-zinc-900">{activeStore?.name ?? "—"}</span>
          </div>
          <span className="hidden text-zinc-300 sm:inline">|</span>
          <div className="flex items-center gap-1.5">
            <span className="text-xs text-muted">Counter:</span>
            <span className="rounded bg-brand-50 px-2 py-0.5 font-mono text-xs font-bold text-brand-700">
              {activeStore?.counters.find((c) => c.id === counterId)?.name ?? "—"}
            </span>
          </div>
          <span className="hidden text-zinc-300 sm:inline">|</span>
          <div>
            {currentShift ? (
              <Badge tone="success">
                Shift Open (₹{Number(currentShift.opening_cash).toFixed(2)} float)
              </Badge>
            ) : (
              <Badge tone="danger">No Active Shift</Badge>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2">
          {currentShift ? (
            <Button size="sm" variant="secondary" onClick={() => setCloseShiftOpen(true)}>
              Close Shift
            </Button>
          ) : (
            <Button size="sm" onClick={() => shiftQuery.refetch()}>
              Refresh Shift
            </Button>
          )}
          {/* Phones use the camera button in the scan bar */}
          <span className="hidden sm:contents">
            <Button
              size="sm"
              variant="secondary"
              icon={<Camera className="size-4 text-brand-600" />}
              onClick={() => setCameraOpen(true)}
              className="border-brand-200 bg-brand-50/50 hover:bg-brand-100"
            >
              Scan with Mobile Cam
            </Button>
          </span>
        </div>
      </div>

      {/* If No Shift is open, prompt to start cashier shift */}
      {!currentShift && shiftQuery.isSuccess && (
        <OpenShiftCard
          stores={stores.data ?? []}
          selectedStoreId={storeId}
          onStoreChange={setStoreId}
          selectedCounterId={counterId}
          onCounterChange={setCounterId}
          onShiftOpened={() => {
            shiftQuery.refetch();
            qc.invalidateQueries({ queryKey: session.key("current-shift") });
          }}
        />
      )}

      {/* Active Shift: scanner-first billing. The order is the main area; search/scan sits on top of it. */}
      {currentShift && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_380px]">
          <section className="flex min-h-[55dvh] animate-fade-up flex-col overflow-hidden rounded-2xl border border-line bg-white shadow-card lg:min-h-[620px]">
            {linkedOrder && (
              <div className="flex animate-fade-up items-center justify-between gap-2 bg-sky-50 px-4 py-2 text-[13px] text-sky-900">
                <span>
                  Billing online order <b className="font-mono">{linkedOrder.number}</b> for {linkedOrder.customer_name} ·{" "}
                  {linkedOrder.fulfilment === "delivery" ? "home delivery" : "store pickup"}
                </span>
                <button type="button" onClick={() => setLinkedOrder(null)} className="text-xs font-semibold underline">Unlink</button>
              </div>
            )}
            {/* Scan / search bar */}
            <div className="relative border-b border-line bg-gradient-to-r from-brand-50 via-white to-white p-3">
              <div className="flex items-center gap-2">
                <div className="relative flex-1">
                  <span className="pointer-events-none absolute top-1/2 left-3.5 flex size-6 -translate-y-1/2 items-center justify-center">
                    <span className="absolute inline-flex size-full animate-ping rounded-full bg-brand-500/40" />
                    <ScanBarcode className="relative size-5 text-brand-700" />
                  </span>
                  <input
                    ref={searchInputRef}
                    type="text"
                    autoFocus
                    autoComplete="off"
                    value={searchTerm}
                    onChange={(e) => {
                      setSearchTerm(e.target.value);
                      setHighlight(0);
                    }}
                    onKeyDown={(e) => {
                      // Scanner speed check: keys < 35 ms apart; 6+ of them then a 120 ms pause = a scan
                      if (e.key.length === 1) {
                        const now = performance.now();
                        const b = scanBurst.current;
                        b.fast = now - b.last < 35 ? b.fast + 1 : 1;
                        b.last = now;
                        window.clearTimeout(b.timer);
                        b.timer = window.setTimeout(() => {
                          if (b.fast >= 6 && searchInputRef.current) submitScan(searchInputRef.current.value);
                        }, 120);
                      }
                      if (e.key === "Tab" && scanBurst.current.fast >= 6) {
                        e.preventDefault(); // scanner set to send Tab after the code
                        submitScan(e.currentTarget.value);
                        return;
                      }
                      if (e.key === "ArrowDown" && suggestions.length) {
                        e.preventDefault();
                        setHighlight((h) => (h + 1) % suggestions.length);
                      } else if (e.key === "ArrowUp" && suggestions.length) {
                        e.preventDefault();
                        setHighlight((h) => (h - 1 + suggestions.length) % suggestions.length);
                      } else if (e.key === "Escape") {
                        setSearchTerm("");
                      } else if (e.key === "Enter") {
                        e.preventDefault();
                        const value = e.currentTarget.value;
                        // A fast burst, an exact barcode/SKU, or nothing to pick = treat as a scan; else take the highlighted suggestion
                        if (scanBurst.current.fast >= 6 || exactMatch(value) || !suggestions.length) submitScan(value);
                        else pickSuggestion(suggestions[Math.min(highlight, suggestions.length - 1)]);
                      }
                    }}
                    placeholder="Scan barcode or type product name / SKU…  (F2)"
                    aria-label="Scan barcode or search product"
                    className="h-14 w-full rounded-xl border-2 border-brand-200 bg-white pr-4 pl-12 text-base font-medium shadow-sm transition outline-none placeholder:text-subtle focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15"
                  />
                </div>
                <Button
                  size="lg"
                  variant="secondary"
                  icon={<Camera className="size-5 text-brand-600" />}
                  onClick={() => setCameraOpen(true)}
                  className="h-14 shrink-0 border-brand-200"
                >
                  <span className="hidden sm:inline">Camera</span>
                </Button>
              </div>

              {lastScan && (
                <p key={`${lastScan.code}-${lastScan.ok}`} className={`mt-1.5 animate-fade-up px-1 text-xs font-medium ${lastScan.ok ? "text-success-700" : "text-danger-700"}`}>
                  {lastScan.ok ? "✓ Scanned" : "✗ Not found"}: <span className="font-mono">{lastScan.code}</span>
                  {!lastScan.ok && " — add this barcode to the product (Products → edit → Barcodes)"}
                </p>
              )}
              {suggestions.length > 0 && (
                <ul className="absolute right-3 left-3 z-30 mt-2 max-h-80 animate-fade-up overflow-y-auto rounded-xl border border-line bg-white py-1 shadow-pop" role="listbox">
                  {suggestions.map((p, idx) => (
                    <li key={p.id} role="option" aria-selected={idx === highlight}>
                      <button
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onMouseEnter={() => setHighlight(idx)}
                        onClick={() => pickSuggestion(p)}
                        className={`flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left ${idx === highlight ? "bg-brand-50" : ""}`}
                      >
                        <span className="min-w-0">
                          <span className="block truncate font-semibold text-zinc-900">{localName(p, i18n.language)}</span>
                          <span className="font-mono text-xs text-muted">
                            {p.sku}
                            {p.barcodes?.[0] && ` · ${p.barcodes[0].barcode}`}
                          </span>
                        </span>
                        <span className="flex shrink-0 items-center gap-2">
                          <span className="font-bold text-brand-800">₹{Number(p.selling_price ?? p.mrp ?? 0).toFixed(2)}</span>
                          <span className="rounded bg-surface px-1.5 py-0.5 text-[10px] font-semibold text-muted uppercase">{p.base_unit_code}</span>
                          <Plus className="size-4 text-brand-600" />
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* Order header with an in-bill search (bills often run to 100+ lines) */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2">
              <div className="flex items-center gap-2">
                <span className="flex size-7 items-center justify-center rounded-lg bg-brand-600 text-white shadow-sm">
                  <ShoppingCart className="size-4" />
                </span>
                <h3 className="text-[15px] font-bold text-zinc-900">Current Order</h3>
                <span className="rounded-full bg-surface px-2 py-0.5 text-[11px] font-semibold text-muted tabular">
                  {cart.length} items · {Number(cart.reduce((a, l) => a + l.quantity, 0).toFixed(3))} qty
                </span>
              </div>
              <div className="flex items-center gap-2">
                {cart.length > 0 && (
                  <div className="relative">
                    <Search className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted" />
                    <input
                      type="search"
                      value={cartFilter}
                      onChange={(e) => setCartFilter(e.target.value)}
                      onKeyDown={(e) => e.key === "Escape" && setCartFilter("")}
                      placeholder="Find in bill…"
                      aria-label="Find item in this bill"
                      className="h-8 w-44 rounded-lg border border-line bg-white pr-2 pl-7 text-xs outline-none transition focus:w-56 focus:border-brand-500"
                    />
                    {cartFilter.trim() && (
                      <span className="absolute top-1/2 right-2 -translate-y-1/2 text-[10px] font-bold text-brand-700">{matchCount}</span>
                    )}
                  </div>
                )}
                {cart.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setCart([]);
                      setCartFilter("");
                    }}
                    className="flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-danger-700 hover:bg-danger-50"
                  >
                    <Trash2 className="size-3.5" /> Clear
                  </button>
                )}
              </div>
            </div>

            {/* Order lines: newest first; while searching, matching lines jump to the top */}
            <div className="flex-1 overflow-y-auto">
              {cart.length > 0 && (
                <div className="sticky top-0 z-10 hidden grid-cols-[1.75rem_minmax(0,1fr)_4.5rem_6.5rem_5rem_1.5rem] sm:grid items-center gap-2 border-b border-line bg-surface/95 px-4 py-1.5 text-[10px] font-semibold tracking-wide text-muted uppercase backdrop-blur">
                  <span>#</span>
                  <span>Item</span>
                  <span className="text-right">Rate</span>
                  <span className="text-center">Qty</span>
                  <span className="text-right">Amount</span>
                  <span />
                </div>
              )}
              {orderedLines.map(({ line, idx, match }) => {
                const flashing = flash?.key === `${line.product.id}-${line.unit}`;
                return (
                  <div
                    key={flashing ? `${line.key}-${flash?.n}` : line.key}
                    className={`grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1.5 border-b border-line/60 px-3 py-2 text-[13px] sm:grid-cols-[1.75rem_minmax(0,1fr)_4.5rem_6.5rem_5rem_1.5rem] sm:gap-y-0 sm:px-4 sm:py-1 ${
                      flashing ? "animate-flash" : ""
                    } ${match ? "bg-brand-50 ring-1 ring-brand-200 ring-inset" : cartFilter.trim() ? "opacity-50" : ""}`}
                  >
                    <span className="hidden text-[11px] font-bold text-muted tabular sm:block">{idx + 1}</span>
                    <div className="order-1 min-w-0 leading-tight sm:order-none">
                      <p className="truncate font-medium text-zinc-900" title={localName(line.product, i18n.language)}>
                        {localName(line.product, i18n.language)}
                      </p>
                      <p className="truncate font-mono text-[10px] text-muted">
                        <span className="sm:hidden">₹{line.unit_price.toFixed(2)} · </span>
                        {line.product.sku} · {line.unit_code}
                        {line.mrp > line.unit_price && <span className="ml-1 text-success-700">MRP ₹{line.mrp.toFixed(2)}</span>}
                      </p>
                      {line.product.track_serials && (
                        <div className="mt-1 flex flex-wrap gap-1">
                          {(line.serials ?? []).map((sn) => (
                            <span key={sn} className="inline-flex items-center gap-1 rounded bg-info-50 px-1.5 font-mono text-[10px] text-info-700">
                              <Smartphone className="size-3" /> {sn}
                            </span>
                          ))}
                          {(line.serials?.length ?? 0) < line.quantity && (
                            <button type="button" onClick={() => setSerialAsk(line.product)} className="rounded bg-danger-50 px-1.5 text-[10px] font-semibold text-danger-700 hover:underline">
                              {t("serials.missing", { count: line.quantity - (line.serials?.length ?? 0) })}
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                    <span className="hidden text-right text-xs text-muted tabular sm:block">₹{line.unit_price.toFixed(2)}</span>
                    <div className="order-3 flex items-center gap-1 sm:order-none sm:justify-center sm:gap-0.5">
                      <button
                        type="button"
                        aria-label="Decrease quantity"
                        onClick={() =>
                          setCart((prev) =>
                            prev
                              .map((l, i) => (i === idx ? { ...l, quantity: l.quantity - 1, ...(l.serials ? { serials: l.serials.slice(0, Math.max(l.quantity - 1, 0)) } : {}) } : l))
                              .filter((l) => l.quantity > 0),
                          )
                        }
                        className="flex size-9 items-center justify-center rounded-lg border border-line bg-white text-zinc-600 transition hover:border-brand-200 hover:bg-brand-50 active:scale-90 sm:size-6 sm:rounded-md"
                      >
                        <Minus className="size-3" />
                      </button>
                      <span key={line.quantity} className="min-w-10 animate-pop text-center text-base font-bold tabular sm:min-w-8 sm:text-[13px]">{Number(line.quantity.toFixed(3))}</span>
                      <button
                        type="button"
                        aria-label="Increase quantity"
                        onClick={() => (line.product.track_serials ? setSerialAsk(line.product) : setCart((prev) => prev.map((l, i) => (i === idx ? { ...l, quantity: l.quantity + 1 } : l))))}
                        className="flex size-9 items-center justify-center rounded-lg border border-line bg-white text-zinc-600 transition hover:border-brand-200 hover:bg-brand-50 active:scale-90 sm:size-6 sm:rounded-md"
                      >
                        <Plus className="size-3" />
                      </button>
                    </div>
                    <span className="order-2 text-right font-semibold text-zinc-900 tabular sm:order-none">₹{(line.quantity * line.unit_price).toFixed(2)}</span>
                    <button
                      type="button"
                      aria-label="Remove item"
                      onClick={() => setCart((prev) => prev.filter((_, i) => i !== idx))}
                      className="order-4 flex size-9 items-center justify-center justify-self-end rounded-lg text-zinc-400 transition hover:bg-danger-50 hover:text-danger-700 sm:order-none sm:size-6 sm:rounded-md"
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  </div>
                );
              })}

              {cart.length === 0 && (
                <div className="flex h-full min-h-[420px] flex-col items-center justify-center px-6 text-center">
                  <div className="relative mb-5">
                    <span className="absolute inset-0 animate-ping rounded-full bg-brand-200/60" />
                    <span className="relative flex size-24 items-center justify-center rounded-full bg-gradient-to-br from-brand-500 to-brand-700 text-white shadow-pop">
                      <ScanBarcode className="size-11" />
                    </span>
                  </div>
                  <p className="text-xl font-bold text-zinc-900">Ready to scan</p>
                  <p className="mt-1 max-w-sm text-sm text-muted">
                    Scan a barcode with the scanner gun, or type a product name above and press Enter. Items appear here instantly.
                  </p>
                  <div className="mt-4 flex flex-wrap justify-center gap-2 text-xs text-muted">
                    <kbd className="rounded-md border border-line bg-surface px-2 py-1 font-mono">F2</kbd> search
                    <kbd className="ml-2 rounded-md border border-line bg-surface px-2 py-1 font-mono">F9</kbd> charge
                    <kbd className="ml-2 rounded-md border border-line bg-surface px-2 py-1 font-mono">Esc</kbd> clear search
                  </div>
                </div>
              )}
            </div>
          </section>

          {/* Right: customer, totals, charge (sticky) */}
          <aside className="space-y-4 lg:sticky lg:top-4 lg:self-start">
            <div className="relative z-20 animate-fade-up rounded-2xl border border-line bg-white p-4 shadow-card" style={{ "--delay": "60ms" } as React.CSSProperties}>
              <p className="mb-2 text-xs font-semibold tracking-wide text-muted uppercase">Customer</p>
              <CustomerLookup
                size="lg"
                phone={customerPhone}
                name={customerName}
                onChange={(p, n) => {
                  setCustomerPhone(p);
                  setCustomerName(n);
                }}
              />
            </div>

            <div className="animate-fade-up overflow-hidden rounded-2xl border border-line bg-white shadow-card" style={{ "--delay": "120ms" } as React.CSSProperties}>
              <div className="space-y-1.5 p-4 text-sm">
                <div className="flex justify-between text-muted">
                  <span>Items</span>
                  <span className="tabular">{cart.length} ({cart.reduce((a, l) => a + l.quantity, 0)} qty)</span>
                </div>
                <div className="flex justify-between text-muted">
                  <span>Taxable value</span>
                  <span className="tabular">₹{cartTotals.subtotal}</span>
                </div>
                <div className="flex justify-between text-muted">
                  <span>GST (CGST ₹{cartTotals.cgst} + SGST ₹{cartTotals.sgst})</span>
                  <span className="tabular">₹{cartTotals.taxTotal}</span>
                </div>
                {Number(cartTotals.roundOff) !== 0 && (
                  <div className="flex justify-between text-muted">
                    <span>Round off</span>
                    <span className="tabular">₹{cartTotals.roundOff}</span>
                  </div>
                )}
              </div>
              <div className="relative overflow-hidden bg-gradient-to-br from-brand-800 via-brand-700 to-brand-500 p-5 text-white">
                <div className="pointer-events-none absolute inset-0 animate-shimmer bg-gradient-to-r from-transparent via-white/10 to-transparent" />
                <p className="relative text-xs font-semibold tracking-wide text-white/80 uppercase">Total payable</p>
                <AnimatedMoney value={Number(cartTotals.grandTotal)} className="relative mt-1 block text-4xl font-extrabold tracking-tight" />
              </div>
              <div className="p-4">
                <Button
                  size="xl"
                  disabled={cart.length === 0}
                  onClick={tryCharge}
                  className="w-full text-lg font-bold shadow-md transition active:scale-[0.98]"
                >
                  Charge ₹{cartTotals.grandTotal} <span className="ml-1 text-xs font-medium opacity-80">(F9)</span>
                </Button>
              </div>
            </div>
          </aside>
        </div>
      )}

      {/* Camera Barcode Scanner Modal */}
      <CameraScannerModal
        open={cameraOpen}
        onClose={() => setCameraOpen(false)}
        onScan={(barcode) => handleBarcodeOrSku(barcode)}
        title="Mobile Camera Scanner"
        sidePanel={
          <ScannerBillPanel
            cart={cart}
            setCart={setCart}
            grandTotal={cartTotals.grandTotal}
            language={i18n.language}
            onCharge={() => {
              setCameraOpen(false);
              tryCharge();
            }}
          />
        }
      />

      {/* Payment / Checkout Modal */}
      {paymentOpen && currentShift && (
        <PaymentModal
          open={paymentOpen}
          onClose={() => setPaymentOpen(false)}
          storeId={storeId}
          counterId={counterId}
          shiftId={currentShift.id}
          grandTotal={Number(cartTotals.grandTotal)}
          cart={cart}
          customerPhone={customerPhone}
          customerName={customerName}
          onSuccess={(invoice) => {
            setPaymentOpen(false);
            if (linkedOrder) {
              const status = linkedOrder.fulfilment === "delivery" ? "ready" : "completed";
              void api(`/online-orders/${linkedOrder.id}/status/`, { method: "POST", body: { status, invoice: invoice.id } })
                .then(() => qc.invalidateQueries({ queryKey: session.key("online-orders") }))
                .catch((e) => toast.error(errorMessage(e, t)));
              setLinkedOrder(null);
            }
            setCart([]);
            setCartFilter("");
            setCustomerName("");
            setCustomerPhone("");
            setCompletedInvoice(invoice);
          }}
        />
      )}

      {weighing && (
        <WeighModal
          productName={localName(weighing.product, i18n.language)}
          unit={(weighing.unitId ? weighing.product.conversions?.find((c) => c.unit === weighing.unitId)?.unit_code : undefined) ?? weighing.product.base_unit_code}
          price={Number(weighing.product.selling_price ?? weighing.product.mrp ?? 0)}
          onClose={() => {
            setWeighing(null);
            searchInputRef.current?.focus();
          }}
          onConfirm={(q) => {
            addProductToCart(weighing.product, weighing.unitId, q);
            setWeighing(null);
            setTimeout(() => searchInputRef.current?.focus(), 0);
          }}
        />
      )}

      {currentShift && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-white/95 px-3 pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))] shadow-[0_-8px_24px_rgba(0,0,0,0.08)] backdrop-blur lg:hidden">
          <div className="mx-auto flex max-w-3xl items-center gap-3">
            <div className="min-w-0">
              <p className="text-[11px] text-muted">
                {cart.length} items · {Number(cart.reduce((a, l) => a + l.quantity, 0).toFixed(3))} qty
              </p>
              <AnimatedMoney value={Number(cartTotals.grandTotal)} className="text-xl font-extrabold" />
            </div>
            <Button
              size="lg"
              disabled={cart.length === 0}
              onClick={tryCharge}
              className="h-12 flex-1 text-base font-bold shadow-md active:scale-[0.98]"
            >
              Charge
            </Button>
          </div>
        </div>
      )}

      {/* Receipt Slip Modal */}
      {serialAsk && (
        <SerialPrompt
          product={serialAsk}
          taken={cart.flatMap((l) => l.serials ?? [])}
          onClose={() => setSerialAsk(null)}
          onAdd={(sn) => {
            addProductToCart(serialAsk, undefined, 1, sn);
            setSerialAsk(null);
            setTimeout(() => searchInputRef.current?.focus(), 50);
          }}
        />
      )}
      <ReceiptModal
        invoice={completedInvoice}
        onClose={() => setCompletedInvoice(null)}
        onNewSale={() => {
          setCompletedInvoice(null);
          setTimeout(() => searchInputRef.current?.focus(), 0);
        }}
      />

      {/* Close Shift Modal */}
      {closeShiftOpen && currentShift && (
        <CloseShiftModal
          shift={currentShift}
          open={closeShiftOpen}
          onClose={() => setCloseShiftOpen(false)}
          onShiftClosed={() => {
            setCloseShiftOpen(false);
            shiftQuery.refetch();
          }}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------
// Subcomponents: OpenShiftCard, PaymentModal, CloseShiftModal
// ---------------------------------------------------------------------------------

/** Compact live bill shown beside the camera so the cashier sees each scan land without closing the scanner */
function ScannerBillPanel({
  cart,
  setCart,
  grandTotal,
  language,
  onCharge,
}: {
  cart: CartLine[];
  setCart: React.Dispatch<React.SetStateAction<CartLine[]>>;
  grandTotal: string;
  language: string;
  onCharge: () => void;
}) {
  const changeQty = (key: string, delta: number) =>
    setCart((prev) =>
      prev.map((l) => (l.key === key ? { ...l, quantity: l.quantity + delta } : l)).filter((l) => l.quantity > 0),
    );

  return (
    <>
      <div className="flex items-center gap-2 border-b border-line px-4 py-3">
        <ShoppingCart className="size-5 text-brand-700" />
        <h3 className="font-bold text-sm">Current Order ({cart.length})</h3>
      </div>

      <div className="min-h-[120px] flex-1 overflow-y-auto p-3 space-y-2 max-h-[40vh] md:max-h-none">
        {cart.map((line) => (
          <div key={line.key} className="flex items-center gap-2 rounded-xl border border-line bg-surface/30 p-2">
            <div className="min-w-0 flex-1">
              <p className="font-semibold text-xs truncate">{localName(line.product, language)}</p>
              <p className="text-[11px] text-muted">
                ₹{line.unit_price.toFixed(2)} · {line.unit_code}
              </p>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => changeQty(line.key, -1)}
                className="rounded-lg border border-line bg-white p-1 text-zinc-600 hover:bg-zinc-100"
              >
                <Minus className="size-3.5" />
              </button>
              <span className="w-7 text-center font-bold text-xs">{line.quantity}</span>
              <button
                type="button"
                onClick={() => changeQty(line.key, 1)}
                className="rounded-lg border border-line bg-white p-1 text-zinc-600 hover:bg-zinc-100"
              >
                <Plus className="size-3.5" />
              </button>
            </div>
            <p className="w-16 text-right font-bold text-xs">₹{(line.quantity * line.unit_price).toFixed(2)}</p>
          </div>
        ))}

        {cart.length === 0 && (
          <div className="py-10 text-center">
            <ShoppingCart className="mx-auto size-8 text-muted/50" />
            <p className="mt-2 text-xs text-muted">Scan a product to add it to the bill</p>
          </div>
        )}
      </div>

      <div className="border-t border-line bg-surface/50 p-3 space-y-2">
        <div className="flex justify-between text-base font-bold">
          <span>TOTAL:</span>
          <span className="text-brand-800">₹{grandTotal}</span>
        </div>
        <Button size="sm" disabled={cart.length === 0} onClick={onCharge} className="w-full font-bold">
          Charge ₹{grandTotal}
        </Button>
      </div>
    </>
  );
}

function OpenShiftCard({
  stores,
  selectedStoreId,
  onStoreChange,
  selectedCounterId,
  onCounterChange,
  onShiftOpened,
}: {
  stores: Store[];
  selectedStoreId: string;
  onStoreChange: (id: string) => void;
  selectedCounterId: string;
  onCounterChange: (id: string) => void;
  onShiftOpened: () => void;
}) {
  const { t } = useTranslation();
  const toast = useToast();
  const session = useSession();
  const myUserId = session.me.user.id;
  const [openingCash, setOpeningCash] = useState<string>("500.00");
  const [error, setError] = useState<string | null>(null);

  const activeStore = stores.find((s) => s.id === selectedStoreId) ?? stores[0];

  const openShiftMutation = useMutation({
    mutationFn: async () => {
      // A phone or PC billing for the first time registers itself as this counter's device (no-op if it already is)
      await registerThisDevice(
        selectedStoreId,
        selectedCounterId,
        activeStore?.counters.find((c) => c.id === selectedCounterId)?.name,
      );
      return api<CashierShift>("/sales/shifts/open/", {
        method: "POST",
        body: {
          store: selectedStoreId,
          counter: selectedCounterId,
          opening_cash: openingCash,
          device_identifier: deviceIdentity.get().identifier,
        },
      });
    },
    onSuccess: () => {
      toast.success("Cashier Shift Started Successfully!");
      onShiftOpened();
    },
    onError: (err) => setError(errorMessage(err, t)),
  });

  return (
    <Card className="mx-auto max-w-lg mt-8">
      <CardHeader
        title="Open Cashier Shift"
        description="Select your store and counter to start customer billing."
      />
      <CardBody className="space-y-4">
        {error && <InlineAlert>{error}</InlineAlert>}
        {!session.can("shift.manage") && (
          <InlineAlert>
            This login's role cannot open shifts. Ask the owner to open Roles → Cashier and tick “Open and close own shift”.
          </InlineAlert>
        )}
        {stores.length === 0 && (
          <InlineAlert tone="info">No counter is assigned to this login. Ask the owner to create a counter login in Stores → Counters.</InlineAlert>
        )}

        <Field label="Store" required>
          {(p) => (
            <Select {...p} value={selectedStoreId} onChange={(e) => onStoreChange(e.target.value)}>
              {stores.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.code})
                </option>
              ))}
            </Select>
          )}
        </Field>

        <Field label="Billing Counter" required>
          {(p) => (
            <Select {...p} value={selectedCounterId} onChange={(e) => onCounterChange(e.target.value)}>
              {activeStore?.counters
                .filter((c) => c.is_active && c.assigned_user === myUserId) // a cashier opens only their own counter
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code} · {c.name}
                  </option>
                ))}
            </Select>
          )}
        </Field>

        <Field label="Opening Cash Float (₹)" required>
          {(p) => (
            <Input
              {...p}
              type="number"
              step="0.01"
              value={openingCash}
              onChange={(e) => setOpeningCash(e.target.value)}
              placeholder="e.g. 500.00"
              className="font-mono text-base font-bold"
            />
          )}
        </Field>

        <Button
          size="lg"
          onClick={() => openShiftMutation.mutate()}
          loading={openShiftMutation.isPending}
          disabled={!selectedStoreId || !selectedCounterId || Number(openingCash) < 0}
          className="w-full mt-2"
        >
          Open Shift & Begin Billing
        </Button>
      </CardBody>
    </Card>
  );
}

function PaymentModal({
  open,
  onClose,
  storeId,
  counterId,
  shiftId,
  grandTotal,
  cart,
  customerPhone,
  customerName,
  onSuccess,
}: {
  open: boolean;
  onClose: () => void;
  storeId: string;
  counterId: string;
  shiftId: string;
  grandTotal: number;
  cart: CartLine[];
  customerPhone: string;
  customerName: string;
  onSuccess: (inv: POSInvoice) => void;
}) {
  const { t } = useTranslation();
  const toast = useToast();
  const session = useSession();
  const [method, setMethod] = useState<"cash" | "upi" | "card">("cash");
  const [cashTendered, setCashTendered] = useState<string>(String(grandTotal));
  const [paidDigital, setPaidDigital] = useState<string>(String(grandTotal));
  const [refNo, setRefNo] = useState<string>("");
  const [error, setError] = useState<string | null>(null);

  const tendered = Number(cashTendered) || 0;
  const changeGiven = method === "cash" ? Math.max(0, tendered - grandTotal) : 0;
  // Paying less than the bill: the rest goes on the customer's account (udhaar)
  const round2 = (n: number) => Math.round(n * 100) / 100;
  const paidNow = round2(Math.min(grandTotal, Math.max(0, method === "cash" ? tendered : Number(paidDigital) || 0)));
  const balanceDue = round2(grandTotal - paidNow);
  const canGiveCredit = session.can("pos.credit_sale");
  const hasCustomer = customerPhone.replace(/\D/g, "").length >= 10;
  const creditBlocked = balanceDue > 0 && (!hasCustomer || !canGiveCredit);

  const checkoutMutation = useMutation({
    mutationFn: async () => {
      const payload = {
        store: storeId,
        counter: counterId,
        shift: shiftId,
        device: deviceIdentity.get().identifier,
        customer_name: customerName,
        customer_phone: customerPhone,
        items: cart.map((c) => ({
          product: c.product.id,
          unit: c.unit,
          quantity: String(c.quantity),
          unit_price: String(c.unit_price),
          ...(c.serials?.length ? { serials: c.serials } : {}),
        })),
        payments: paidNow > 0 ? [{ method, amount: paidNow.toFixed(2), reference: refNo }] : [],
        credit_amount: balanceDue.toFixed(2),
        cash_tendered: method === "cash" ? String(tendered) : "0",
      };

      const checkout = () =>
        api<POSInvoice>("/sales/invoices/checkout/", {
          method: "POST",
          body: { ...payload, device: deviceIdentity.get().identifier },
        });
      try {
        return await checkout();
      } catch (err) {
        // This browser isn't a registered device (shift opened elsewhere, storage cleared, or it was revoked):
        // register it for this counter and try the sale once more.
        if (!(err instanceof ApiError) || err.code !== "device_inactive") throw err;
        await registerThisDevice(storeId, counterId);
        return checkout();
      }
    },
    onSuccess: (inv) => {
      toast.success(`Bill generated: ${inv.number}`);
      onSuccess(inv);
    },
    onError: (err) => setError(errorMessage(err, t)),
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Complete Payment"
      size="md"
      footer={
        <div className="flex w-full items-center justify-between">
          <Button variant="secondary" onClick={onClose}>
            Back to Bill
          </Button>
          <Button
            onClick={() => checkoutMutation.mutate()}
            loading={checkoutMutation.isPending}
            disabled={creditBlocked}
            className="font-bold"
          >
            {balanceDue > 0
              ? t("pos.confirmPartial", { paid: paidNow.toFixed(2), due: balanceDue.toFixed(2) })
              : `Confirm & Pay ₹${grandTotal.toFixed(2)}`}
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        {error && <InlineAlert>{error}</InlineAlert>}

        {/* Amount Due Card */}
        <div className="rounded-2xl bg-brand-50/80 border border-brand-200 p-4 text-center">
          <span className="text-xs font-semibold text-brand-800 uppercase tracking-wide">
            Total Payable Amount
          </span>
          <p className="text-3xl font-extrabold text-brand-800 mt-0.5">₹{grandTotal.toFixed(2)}</p>
        </div>

        {/* Payment Methods */}
        <div className="grid grid-cols-3 gap-2">
          <button
            type="button"
            onClick={() => {
              setMethod("cash");
              setCashTendered(String(grandTotal));
            }}
            className={`flex flex-col items-center gap-1.5 rounded-xl border p-3 font-medium transition ${
              method === "cash"
                ? "border-brand-600 bg-brand-50 text-brand-800 ring-2 ring-brand-500"
                : "border-line bg-white text-zinc-600 hover:bg-zinc-50"
            }`}
          >
            <Wallet className="size-5 text-emerald-600" />
            <span className="text-xs">Cash</span>
          </button>

          <button
            type="button"
            onClick={() => setMethod("upi")}
            className={`flex flex-col items-center gap-1.5 rounded-xl border p-3 font-medium transition ${
              method === "upi"
                ? "border-brand-600 bg-brand-50 text-brand-800 ring-2 ring-brand-500"
                : "border-line bg-white text-zinc-600 hover:bg-zinc-50"
            }`}
          >
            <QrCode className="size-5 text-sky-600" />
            <span className="text-xs">UPI QR</span>
          </button>

          <button
            type="button"
            onClick={() => setMethod("card")}
            className={`flex flex-col items-center gap-1.5 rounded-xl border p-3 font-medium transition ${
              method === "card"
                ? "border-brand-600 bg-brand-50 text-brand-800 ring-2 ring-brand-500"
                : "border-line bg-white text-zinc-600 hover:bg-zinc-50"
            }`}
          >
            <CreditCard className="size-5 text-indigo-600" />
            <span className="text-xs">Card</span>
          </button>
        </div>

        {/* Method Specific Inputs */}
        {method === "cash" && (
          <div className="space-y-3 rounded-xl border border-line bg-surface/30 p-3">
            <Field label="Cash Tendered by Customer (₹)">
              {(p) => (
                <Input
                  {...p}
                  type="number"
                  step="1"
                  value={cashTendered}
                  onChange={(e) => setCashTendered(e.target.value)}
                  className="font-mono text-lg font-bold"
                />
              )}
            </Field>

            {/* Fast Cash Buttons */}
            <div className="flex flex-wrap gap-1.5">
              {[grandTotal, 100, 200, 500, 1000, 2000].map((amt) => {
                if (amt < grandTotal && amt !== grandTotal && amt < grandTotal / 2) return null;
                return (
                  <button
                    key={amt}
                    type="button"
                    onClick={() => setCashTendered(String(amt))}
                    className="rounded-lg border border-line bg-white px-2.5 py-1 text-xs font-semibold text-zinc-700 hover:bg-zinc-100"
                  >
                    {amt === grandTotal ? "Exact" : `₹${amt}`}
                  </button>
                );
              })}
            </div>

            {tendered >= grandTotal && (
              <div className="flex items-center justify-between rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2 text-emerald-900">
                <span className="text-xs font-semibold">Change to Return:</span>
                <span className="font-mono text-base font-extrabold text-emerald-700">
                  ₹{changeGiven.toFixed(2)}
                </span>
              </div>
            )}
          </div>
        )}

        {(method === "upi" || method === "card") && (
          <Field label={t("pos.amountPaidNow")} hint={t("pos.amountPaidHint")}>
            {(p) => (
              <Input
                {...p}
                type="number"
                step="1"
                min="0"
                value={paidDigital}
                onChange={(e) => setPaidDigital(e.target.value)}
                className="font-mono text-lg font-bold"
              />
            )}
          </Field>
        )}

        {balanceDue > 0 && (
          <div
            className={`rounded-lg border px-3 py-2 text-sm ${
              creditBlocked ? "border-danger-600/30 bg-danger-50 text-danger-700" : "border-amber-200 bg-amber-50 text-amber-900"
            }`}
          >
            <div className="flex items-center justify-between font-semibold">
              <span>{t("pos.balanceDue")}</span>
              <span className="font-mono text-base font-extrabold">₹{balanceDue.toFixed(2)}</span>
            </div>
            <p className="mt-0.5 text-xs">
              {!hasCustomer
                ? t("pos.needMobileForDue")
                : !canGiveCredit
                  ? t("pos.noCreditPermission")
                  : t("pos.dueToAccount", { name: customerName || customerPhone })}
            </p>
          </div>
        )}

        {(method === "upi" || method === "card") && (
          <div className="space-y-3 rounded-xl border border-line bg-surface/30 p-3">
            <Field label="Transaction / Reference ID (Optional)">
              {(p) => (
                <Input
                  {...p}
                  value={refNo}
                  onChange={(e) => setRefNo(e.target.value)}
                  placeholder="e.g. UPI Ref / Card Last 4 digits"
                  className="font-mono text-sm"
                />
              )}
            </Field>
          </div>
        )}
      </div>
    </Modal>
  );
}

function CloseShiftModal({
  shift,
  open,
  onClose,
  onShiftClosed,
}: {
  shift: CashierShift;
  open: boolean;
  onClose: () => void;
  onShiftClosed: () => void;
}) {
  const { t } = useTranslation();
  const toast = useToast();
  const [countedCash, setCountedCash] = useState<string>(String(shift.opening_cash));
  const [note, setNote] = useState<string>("");
  const [error, setError] = useState<string | null>(null);

  const closeMutation = useMutation({
    mutationFn: () => {
      return api<CashierShift>(`/sales/shifts/${shift.id}/close/`, {
        method: "POST",
        body: {
          counted_cash: countedCash,
          note,
        },
      });
    },
    onSuccess: (s) => {
      toast.success(`Shift closed. Variance: ₹${s.variance}`);
      onShiftClosed();
    },
    onError: (err) => setError(errorMessage(err, t)),
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Close Cashier Shift"
      size="sm"
      footer={
        <div className="flex w-full justify-between">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            onClick={() => closeMutation.mutate()}
            loading={closeMutation.isPending}
            disabled={Number(countedCash) < 0}
          >
            Confirm & Close Shift
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        {error && <InlineAlert>{error}</InlineAlert>}

        <div className="rounded-xl bg-surface p-3 space-y-1 text-xs">
          <div className="flex justify-between">
            <span className="text-muted">Opening Cash:</span>
            <span className="font-mono font-bold">₹{Number(shift.opening_cash).toFixed(2)}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-muted">Store / Counter:</span>
            <span className="font-semibold">{shift.store_name} / {shift.counter_code}</span>
          </div>
        </div>

        <Field label="Actual Counted Cash in Drawer (₹)" required>
          {(p) => (
            <Input
              {...p}
              type="number"
              step="0.01"
              value={countedCash}
              onChange={(e) => setCountedCash(e.target.value)}
              className="font-mono text-base font-bold"
            />
          )}
        </Field>

        <Field label="Closing Remarks (Optional)">
          {(p) => (
            <Input
              {...p}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g. Cash handed over to manager"
            />
          )}
        </Field>
      </div>
    </Modal>
  );
}


/** Ask for the IMEI / serial of a serial-tracked product; checks it is in stock when online. */
function SerialPrompt({ product, taken, onAdd, onClose }: { product: Product; taken: string[]; onAdd: (serial: string) => void; onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const submit = async () => {
    const sn = value.trim().toUpperCase().replace(/\s+/g, "");
    if (!sn) return;
    if (taken.includes(sn)) return setError(t("serials.alreadyOnBill"));
    setChecking(true);
    setError(null);
    try {
      const hit = await api<Product & { scanned_serial?: string | null }>("/products/lookup/", { query: { code: sn } });
      if (hit.id !== product.id || !hit.scanned_serial) {
        setError(t("serials.notThisProduct"));
        setChecking(false);
        return;
      }
    } catch (e) {
      // Offline: accept it; the bill is checked again when it syncs.
      if (navigator.onLine) {
        setError(t("serials.notInStock"));
        setChecking(false);
        return;
      }
    }
    setChecking(false);
    onAdd(sn);
  };
  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title={t("serials.scanTitle")}
      description={localName(product, i18n.language)}
      footer={
        <div className="flex w-full justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>{t("common.cancel")}</Button>
          <Button loading={checking} disabled={!value.trim()} onClick={() => void submit()}>{t("serials.add")}</Button>
        </div>
      }
    >
      <Field label={t("serials.one")} error={error ?? undefined} hint={t("serials.scanHint")}>
        {(p) => (
          <Input
            {...p}
            autoFocus
            className="font-mono text-base"
            value={value}
            onChange={(e) => {
              setValue(e.target.value);
              setError(null);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                void submit();
              }
            }}
          />
        )}
      </Field>
    </Modal>
  );
}
