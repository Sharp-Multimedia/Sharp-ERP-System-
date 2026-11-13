import { Bell, Check, Fingerprint, ScanBarcode, ShoppingBag, TriangleAlert } from "lucide-react";
import type { CSSProperties, ReactNode } from "react";

import { cn } from "@/lib/cn";

import type { ModuleKey } from "./content";

/*
 * Illustrative product screens built in HTML with sample data. They stay crisp on any
 * screen, need no screenshots, and are clearly labelled "Sample data".
 */

const delay = (ms: number) => ({ "--delay": `${ms}ms` }) as CSSProperties;

export function Window({ title, children, className }: { title: string; children: ReactNode; className?: string }) {
  return (
    <figure className={cn("overflow-hidden rounded-xl border border-line bg-white shadow-pop", className)} aria-label={`Sample ${title} screen`}>
      <div className="flex items-center gap-1.5 border-b border-line bg-surface px-4 py-2.5">
        <span className="size-2.5 rounded-full bg-[#ff5f57]" />
        <span className="size-2.5 rounded-full bg-[#febc2e]" />
        <span className="size-2.5 rounded-full bg-[#28c840]" />
        <span className="ml-3 truncate text-xs text-subtle">{title}</span>
        <span className="ml-auto shrink-0 rounded bg-brand-50 px-2 py-0.5 text-[10px] font-medium text-brand-800">Sample data</span>
      </div>
      <div className="p-4 sm:p-5">{children}</div>
    </figure>
  );
}

/* ---------- Hero composition ---------- */

export function HeroDashboard() {
  const kpis = [
    { label: "Today's sales", value: "₹48,250", delta: "+12%" },
    { label: "Bills", value: "186", delta: "+8%" },
    { label: "Avg. bill", value: "₹259", delta: "+4%" },
  ];
  return (
    <Window title="Dashboard · All stores">
      <div className="grid grid-cols-3 gap-2.5">
        {kpis.map((k, i) => (
          <div key={k.label} className="animate-fade-up rounded-lg border border-line p-2.5" style={delay(150 + i * 90)}>
            <p className="text-[10px] text-muted">{k.label}</p>
            <p className="tabular mt-0.5 text-base font-bold sm:text-lg">{k.value}</p>
            <p className="text-[10px] font-semibold text-success-700">{k.delta}</p>
          </div>
        ))}
      </div>
      <WeekChart className="mt-3" />
    </Window>
  );
}

export function WeekChart({ className }: { className?: string }) {
  const week = [52, 64, 48, 71, 66, 92, 79];
  const days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  return (
    <div className={cn("rounded-lg border border-line p-3", className)}>
      <div className="flex items-baseline justify-between">
        <p className="text-xs font-semibold">Sales this week</p>
        <p className="tabular text-xs text-muted">₹3.2L</p>
      </div>
      <div className="mt-3 flex h-24 gap-2 sm:h-28">
        {week.map((v, i) => (
          <div key={days[i]} className="flex flex-1 flex-col items-center gap-1">
            {/* The bar's % height needs a parent with a definite height: this flex-1 track. */}
            <div className="flex w-full flex-1 items-end">
              <div
                className={cn("animate-grow-y w-full rounded-t-md", i === 5 ? "bg-gradient-to-t from-brand-700 to-brand-500" : "bg-brand-200")}
                style={{ height: `${v}%`, ...delay(300 + i * 70) }}
              />
            </div>
            <span className="text-[10px] text-subtle">{days[i]}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function ReceiptCard({ className, style }: { className?: string; style?: CSSProperties }) {
  const lines = [
    ["Wheat Atta 5kg", "₹265"],
    ["Toned Milk 1L ×2", "₹108"],
    ["Basmati Rice 1kg", "₹145"],
  ];
  return (
    <div className={cn("w-48 rounded-lg border border-line bg-white p-3.5 font-mono text-[10.5px] shadow-pop", className)} style={style}>
      <p className="text-center font-sans text-xs font-bold">TAX INVOICE</p>
      <p className="text-center text-subtle">Bill #A-1042 · Counter 1</p>
      <div className="my-2 border-t border-dashed border-line-strong" />
      {lines.map(([n, p]) => (
        <div key={n} className="flex justify-between gap-2">
          <span className="truncate">{n}</span>
          <span className="tabular">{p}</span>
        </div>
      ))}
      <div className="my-2 border-t border-dashed border-line-strong" />
      <div className="flex justify-between font-sans text-xs font-bold">
        <span>Total</span>
        <span className="tabular">₹518</span>
      </div>
      <p className="mt-1 text-subtle">Paid by UPI · GST incl.</p>
    </div>
  );
}

export function AlertToast({ className, style }: { className?: string; style?: CSSProperties }) {
  return (
    <div className={cn("flex w-60 items-start gap-3 rounded-lg border border-line bg-white p-3 shadow-pop", className)} style={style}>
      <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-md bg-warning-50 text-warning-700">
        <TriangleAlert className="size-4" />
      </span>
      <div className="text-xs">
        <p className="font-semibold">Low stock: Sunflower Oil 1L</p>
        <p className="text-muted">6 left at Main Road store</p>
      </div>
    </div>
  );
}

export function OrderToast({ className, style }: { className?: string; style?: CSSProperties }) {
  return (
    <div className={cn("flex w-56 items-start gap-3 rounded-lg border border-line bg-white p-3 shadow-pop", className)} style={style}>
      <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-md bg-success-50 text-success-700">
        <ShoppingBag className="size-4" />
      </span>
      <div className="text-xs">
        <p className="font-semibold">New online order</p>
        <p className="text-muted">7 items · ₹1,240</p>
      </div>
    </div>
  );
}

/* ---------- Module screens ---------- */

export function ModuleScreen({ module }: { module: ModuleKey }) {
  switch (module) {
    case "pos":
      return <PosScreen />;
    case "inventory":
      return <InventoryScreen />;
    case "purchasing":
      return <PurchasingScreen />;
    case "staff":
      return <StaffScreen />;
    case "online":
      return <OnlineScreen />;
    case "analytics":
      return <AnalyticsScreen />;
  }
}

function PosScreen() {
  const items = [
    { n: "Wheat Atta 5kg", q: 1, p: 265 },
    { n: "Toned Milk 1L", q: 2, p: 108 },
    { n: "Basmati Rice 1kg", q: 1, p: 145 },
    { n: "Sunflower Oil 1L", q: 1, p: 168 },
  ];
  const total = items.reduce((a, i) => a + i.p, 0);
  return (
    <Window title="POS · Counter 1">
      <div className="flex items-center gap-2 rounded-lg border-2 border-brand-500 bg-brand-50/40 px-3 py-2 text-sm">
        <ScanBarcode className="size-4 text-brand-700" />
        <span className="text-muted">Scan barcode or search product…</span>
      </div>
      <div className="mt-3 grid gap-3 sm:grid-cols-[1.5fr_1fr]">
        <ul className="divide-y divide-line rounded-lg border border-line">
          {items.map((it, i) => (
            <li key={it.n} className={cn("animate-slide-in flex items-center justify-between px-3 py-2 text-xs", i === items.length - 1 && "animate-flash")} style={delay(i * 120)}>
              <span className="truncate pr-2">{it.n}</span>
              <span className="tabular shrink-0 text-muted">×{it.q}</span>
              <span className="tabular w-14 shrink-0 text-right font-semibold">₹{it.p}</span>
            </li>
          ))}
        </ul>
        <div className="flex flex-col rounded-lg bg-ink p-3 text-white">
          <p className="text-[11px] text-white/60">Total payable</p>
          <p className="tabular text-2xl font-bold">₹{total}</p>
          <div className="mt-3 grid grid-cols-2 gap-1.5 text-[11px] font-semibold">
            {["Cash", "UPI", "Card", "Credit"].map((m) => (
              <span key={m} className={cn("rounded-md py-1.5 text-center", m === "UPI" ? "bg-brand-500" : "bg-white/10")}>
                {m}
              </span>
            ))}
          </div>
        </div>
      </div>
    </Window>
  );
}

function InventoryScreen() {
  const rows = [
    { n: "Sunflower Oil 1L", s: 6, tone: "warn", tag: "Low" },
    { n: "Paneer 200g", s: 24, tone: "danger", tag: "Expires in 2 days" },
    { n: "Wheat Atta 5kg", s: 84, tone: "ok", tag: "In stock" },
    { n: "Basmati Rice 1kg", s: 132, tone: "ok", tag: "In stock" },
  ];
  const tones: Record<string, string> = { warn: "bg-warning-50 text-warning-700", danger: "bg-danger-50 text-danger-700", ok: "bg-success-50 text-success-700" };
  return (
    <Window title="Inventory · Main Road store">
      <div className="grid grid-cols-3 gap-2.5 text-center">
        {[["1,284", "Products"], ["12", "Low stock"], ["5", "Expiring soon"]].map(([v, l]) => (
          <div key={l} className="rounded-lg border border-line p-2.5">
            <p className="tabular text-lg font-bold">{v}</p>
            <p className="text-[10px] text-muted">{l}</p>
          </div>
        ))}
      </div>
      <ul className="mt-3 divide-y divide-line rounded-lg border border-line">
        {rows.map((r, i) => (
          <li key={r.n} className="animate-slide-in flex items-center justify-between gap-2 px-3 py-2.5 text-xs" style={delay(i * 100)}>
            <span className="truncate">{r.n}</span>
            <span className="flex items-center gap-2">
              <span className="tabular font-semibold">{r.s}</span>
              <span className={cn("rounded-full px-2 py-0.5 text-[10px] font-medium", tones[r.tone])}>{r.tag}</span>
            </span>
          </li>
        ))}
      </ul>
    </Window>
  );
}

function PurchasingScreen() {
  const steps = ["Purchase order", "Goods received", "Supplier bill", "Paid"];
  return (
    <Window title="Purchasing · PO-0318">
      <div className="flex items-center justify-between rounded-lg border border-line p-3">
        <div>
          <p className="text-xs font-semibold">Shree Traders</p>
          <p className="text-[11px] text-muted">42 items · ₹38,600</p>
        </div>
        <span className="rounded-full bg-info-50 px-2 py-0.5 text-[10px] font-medium text-info-700">Received</span>
      </div>
      <ol className="mt-4 grid grid-cols-4 gap-1">
        {steps.map((s, i) => (
          <li key={s} className="animate-fade-up text-center" style={delay(i * 140)}>
            <span className={cn("mx-auto flex size-8 items-center justify-center rounded-full text-xs font-bold", i < 2 ? "bg-brand-700 text-white" : i === 2 ? "bg-brand-100 text-brand-800 ring-2 ring-brand-500" : "bg-surface text-subtle")}>
              {i < 2 ? <Check className="size-4" /> : i + 1}
            </span>
            <p className="mt-1.5 text-[10px] leading-tight text-muted">{s}</p>
          </li>
        ))}
      </ol>
      <div className="mt-4 rounded-lg bg-surface p-3 text-xs">
        <div className="flex justify-between"><span className="text-muted">You owe Shree Traders</span><span className="tabular font-semibold">₹38,600</span></div>
        <div className="mt-1 flex justify-between"><span className="text-muted">Due date</span><span>in 15 days</span></div>
      </div>
    </Window>
  );
}

function StaffScreen() {
  const staff = [
    { n: "Ravi K.", in: "09:02", st: "Present" },
    { n: "Sunita P.", in: "09:14", st: "Late" },
    { n: "Amit S.", in: "08:57", st: "Present" },
    { n: "Pooja M.", in: "—", st: "Leave" },
  ];
  const tone: Record<string, string> = { Present: "bg-success-50 text-success-700", Late: "bg-warning-50 text-warning-700", Leave: "bg-surface text-muted" };
  return (
    <Window title="Attendance · Today">
      <div className="flex items-center gap-3 rounded-lg bg-ink p-3 text-white">
        <span className="inline-flex size-9 items-center justify-center rounded-md bg-white/10">
          <Fingerprint className="size-5 text-brand-500" />
        </span>
        <div className="text-xs">
          <p className="font-semibold">Fingerprint machine connected</p>
          <p className="text-white/60">Punches sync automatically</p>
        </div>
      </div>
      <ul className="mt-3 divide-y divide-line rounded-lg border border-line">
        {staff.map((s, i) => (
          <li key={s.n} className="animate-slide-in flex items-center justify-between px-3 py-2 text-xs" style={delay(i * 100)}>
            <span>{s.n}</span>
            <span className="flex items-center gap-3">
              <span className="tabular text-muted">{s.in}</span>
              <span className={cn("w-16 rounded-full py-0.5 text-center text-[10px] font-medium", tone[s.st])}>{s.st}</span>
            </span>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-right text-[11px] text-muted">Payslips for October: <span className="font-semibold text-ink">ready</span></p>
    </Window>
  );
}

function OnlineScreen() {
  const products = [
    { n: "Wheat Atta 5kg", p: "₹265" },
    { n: "Toned Milk 1L", p: "₹54" },
    { n: "Basmati Rice", p: "₹145" },
    { n: "Sunflower Oil", p: "₹168" },
  ];
  return (
    <div className="flex items-center justify-center gap-6">
      <div className="w-56 rounded-[2rem] border-[6px] border-ink bg-white p-3 shadow-pop" aria-label="Sample online shop on a phone">
        <div className="mx-auto mb-2 h-1.5 w-16 rounded-full bg-line" />
        <p className="text-xs font-bold">Sharma General Store</p>
        <p className="text-[10px] text-muted">Order online · Pick up or delivery</p>
        <div className="mt-2 grid grid-cols-2 gap-2">
          {products.map((p, i) => (
            <div key={p.n} className="animate-fade-up rounded-lg border border-line p-2" style={delay(i * 100)}>
              <div className="mb-1.5 h-10 rounded-md bg-gradient-to-br from-brand-50 to-brand-100" />
              <p className="truncate text-[10px]">{p.n}</p>
              <p className="text-[10px] font-semibold">{p.p}</p>
            </div>
          ))}
        </div>
        <div className="mt-2 rounded-lg bg-brand-700 py-2 text-center text-[11px] font-semibold text-white">View cart · ₹632</div>
      </div>
      <div className="hidden space-y-3 sm:block">
        <OrderToast className="animate-fade-up" style={delay(500)} />
        <div className="animate-fade-up flex w-56 items-center gap-3 rounded-lg border border-line bg-white p-3 text-xs shadow-card" style={delay(700)}>
          <Bell className="size-4 text-brand-700" /> Share your shop link on WhatsApp
        </div>
      </div>
    </div>
  );
}

function AnalyticsScreen() {
  const stores = [
    { n: "Main Road", v: 86 },
    { n: "Station Rd", v: 64 },
    { n: "MG Nagar", v: 48 },
  ];
  const pay = [
    { n: "UPI", v: 54, c: "bg-brand-500" },
    { n: "Cash", v: 32, c: "bg-brand-200" },
    { n: "Card", v: 14, c: "bg-ink" },
  ];
  return (
    <Window title="Analytics · This month">
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-lg border border-line p-3">
          <p className="text-xs font-semibold">Sales by store</p>
          <ul className="mt-3 space-y-2.5">
            {stores.map((s, i) => (
              <li key={s.n} className="text-[11px]">
                <div className="flex justify-between"><span>{s.n}</span><span className="tabular text-muted">₹{(s.v * 0.1).toFixed(1)}L</span></div>
                <div className="mt-1 h-2 rounded-full bg-surface">
                  <div className="animate-fade-up h-2 rounded-full bg-gradient-to-r from-brand-700 to-brand-500" style={{ width: `${s.v}%`, ...delay(i * 120) }} />
                </div>
              </li>
            ))}
          </ul>
        </div>
        <div className="rounded-lg border border-line p-3">
          <p className="text-xs font-semibold">Payment modes</p>
          <div className="mt-3 flex h-3 overflow-hidden rounded-full">
            {pay.map((p) => (
              <div key={p.n} className={p.c} style={{ width: `${p.v}%` }} />
            ))}
          </div>
          <ul className="mt-3 space-y-1.5">
            {pay.map((p) => (
              <li key={p.n} className="flex items-center justify-between text-[11px]">
                <span className="flex items-center gap-2"><span className={cn("size-2.5 rounded-sm", p.c)} />{p.n}</span>
                <span className="tabular text-muted">{p.v}%</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
      <WeekChart className="mt-3" />
    </Window>
  );
}
