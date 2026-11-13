import { BookOpen, Cake, Check, Footprints, Gift, Hammer, Info, Milk, Pill, Shirt, ShoppingBasket, Smartphone, Sparkles, Store, type LucideIcon } from "lucide-react";
import { useState } from "react";

import { cn } from "@/lib/cn";

import { Container, delay, Reveal, SectionTitle } from "./ui";

/*
 * Every point here is backed by a feature the app has today. The app does NOT have size/colour
 * variants or serial/IMEI tracking, and has no pharmacy-specific registers, so those are not claimed.
 */
const INDUSTRIES: { key: string; icon: LucideIcon; name: string; points: string[] }[] = [
  {
    key: "grocery",
    icon: ShoppingBasket,
    name: "Grocery & kirana",
    points: ["Loose items sold by weight", "Customer credit (udhaar)", "Low-stock alerts & reorder list"],
  },
  {
    key: "supermarket",
    icon: Store,
    name: "Supermarkets",
    points: ["Many counters, one live stock", "Weighing scale & barcode labels", "Batch & expiry alerts"],
  },
  {
    key: "clothing",
    icon: Shirt,
    name: "Clothing & garments",
    points: ["Barcode tag printed for every item", "Each size or colour as its own item code", "Stock and sales by store and category"],
  },
  {
    key: "footwear",
    icon: Footprints,
    name: "Footwear",
    points: ["Barcode labels for every box", "Categories and brands", "Transfer stock between branches"],
  },
  {
    key: "hardware",
    icon: Hammer,
    name: "Hardware & paints",
    points: ["Sell by piece, box or carton from one stock", "Supplier bills & purchase returns", "Credit for regular contractors"],
  },
  {
    key: "medical",
    icon: Pill,
    name: "Medical & pharmacy",
    points: ["Batch numbers and expiry dates", "First-expiry-first-out stock", "HSN code & GST rate per product"],
  },
  {
    key: "electronics",
    icon: Smartphone,
    name: "Mobile & electronics",
    points: ["GST invoices with your GSTIN", "Cash, UPI, card or part payment", "Purchase orders to distributors"],
  },
  {
    key: "stationery",
    icon: BookOpen,
    name: "Stationery & books",
    points: ["Thousands of items via Excel import", "Fast search and barcode billing", "Reorder list for fast-moving items"],
  },
  {
    key: "cosmetics",
    icon: Sparkles,
    name: "Cosmetics & beauty",
    points: ["MRP and selling price per item", "Expiry tracking for products", "Customer purchase history"],
  },
  {
    key: "bakery",
    icon: Cake,
    name: "Bakery & sweets",
    points: ["Sell by kg or by piece", "Daily sales and busy hours", "Online orders for pickup or delivery"],
  },
  {
    key: "dairy",
    icon: Milk,
    name: "Dairy & daily needs",
    points: ["Credit accounts for regular customers", "Short-expiry stock alerts", "Fast barcode billing"],
  },
  {
    key: "gifts",
    icon: Gift,
    name: "Gifts & toys",
    points: ["Barcode labels for unmarked items", "Estimated margin from purchase prices", "Stock counts that catch losses"],
  },
];

/** "Works for your business": the trades Sharp ERP fits, with what matters to each. */
export function Industries() {
  const [open, setOpen] = useState("clothing");
  return (
    <section id="industries" className="scroll-mt-16 py-24 sm:py-28">
      <Container>
        <SectionTitle
          eyebrow="Industries"
          title={
            <>
              Not just grocery: built for <span className="text-brand-700">every kind of shop</span>
            </>
          }
          text="Clothing, hardware, medical, electronics, stationery and more. If you sell products over a counter, Sharp ERP runs your billing, stock and staff."
        />
        <div className="mt-14 grid grid-cols-2 items-start gap-3 sm:items-stretch sm:gap-4 md:grid-cols-3 lg:grid-cols-4">
          {INDUSTRIES.map(({ key, icon: Icon, name, points }, i) => {
            const isOpen = open === key;
            return (
              <Reveal key={key} delayMs={(i % 4) * 60} className="sm:h-full">
                <button
                  type="button"
                  onClick={() => setOpen(key)}
                  onMouseEnter={() => setOpen(key)}
                  aria-expanded={isOpen}
                  className={cn(
                    "group flex w-full flex-col sm:h-full rounded-2xl border p-4 text-left transition-all duration-300 sm:p-5",
                    isOpen ? "border-brand-500 bg-brand-50/50 shadow-pop ring-1 ring-brand-500" : "border-line bg-white shadow-card hover:-translate-y-0.5 hover:border-brand-200",
                  )}
                >
                  <span
                    className={cn(
                      "inline-flex size-11 items-center justify-center rounded-xl transition-all duration-300",
                      isOpen ? "scale-110 -rotate-6 bg-brand-700 text-white" : "bg-brand-50 text-brand-700",
                    )}
                  >
                    <Icon className="size-5" />
                  </span>
                  <span className="mt-3 font-semibold leading-snug sm:text-[17px]">{name}</span>
                  <ul className={cn("mt-2 space-y-1.5 text-[13px] text-muted sm:text-sm", !isOpen && "hidden sm:block")}>
                    {points.map((p, j) => (
                      <li key={p} className={cn("flex gap-1.5", isOpen && "animate-swap")} style={isOpen ? delay(j * 60) : undefined}>
                        <Check className="mt-0.5 size-3.5 shrink-0 text-brand-700" /> {p}
                      </li>
                    ))}
                  </ul>
                </button>
              </Reveal>
            );
          })}
        </div>
        <Reveal className="mt-8">
          <p className="mx-auto flex max-w-3xl items-start justify-center gap-2 text-center text-sm text-muted">
            <Info className="mt-0.5 size-4 shrink-0" />
            Don't see your trade? If you buy stock and sell it with a bill, it will fit. Book a free demo and we'll show it with your own products.
          </p>
        </Reveal>
      </Container>
    </section>
  );
}
