import { BarChart3, Boxes, Check, Clock, FileText, Fingerprint, Languages, Minus, Package, ShoppingCart, Truck, type LucideIcon } from "lucide-react";
import { useState } from "react";

import { cn } from "@/lib/cn";

import { CATALOGUE, COMPARE, DAY, GO_LIVE, GST_POINTS, LANG_SAMPLES } from "./details";
import { PLANS } from "./siteConfig";
import { Container, delay, Reveal, SectionTitle } from "./ui";

const CATALOGUE_ICONS: LucideIcon[] = [ShoppingCart, Package, Boxes, Truck, Fingerprint, BarChart3];

/* ---------- Everything inside: full feature catalogue ---------- */

export function FeatureCatalogue() {
  return (
    <section id="everything" className="scroll-mt-16 bg-surface py-24 sm:py-28">
      <Container>
        <SectionTitle
          eyebrow="Everything inside"
          title="36 things Sharp ERP does for you"
          text="Not just billing. Here's the full list of what's included in every plan."
        />
        <div className="mt-14 grid gap-5 md:grid-cols-2 lg:grid-cols-3">
          {CATALOGUE.map((group, gi) => {
            const Icon = CATALOGUE_ICONS[gi] ?? Package;
            return (
              <Reveal key={group.title} delayMs={(gi % 3) * 80} className="h-full">
                <div className="group h-full rounded-2xl border border-line bg-white p-6 shadow-card transition-all duration-300 ease-out hover:-translate-y-1 hover:border-brand-200 hover:shadow-pop">
                  <div className="flex items-center gap-3">
                    <span className="inline-flex size-10 items-center justify-center rounded-lg bg-brand-700 text-white transition-transform duration-300 group-hover:scale-110 group-hover:-rotate-6">
                      <Icon className="size-5" />
                    </span>
                    <h3 className="text-lg font-bold">{group.title}</h3>
                  </div>
                  <ul className="mt-5 space-y-3.5">
                    {group.items.map(([name, text]) => (
                      <li key={name} className="flex gap-3">
                        <Check className="mt-0.5 size-4 shrink-0 text-brand-700" />
                        <span>
                          <span className="block text-[15px] font-semibold leading-snug">{name}</span>
                          <span className="block text-sm text-muted">{text}</span>
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              </Reveal>
            );
          })}
        </div>
      </Container>
    </section>
  );
}

/* ---------- A day with Sharp ERP ---------- */

export function DayTimeline() {
  return (
    <section className="py-24 sm:py-28">
      <Container className="max-w-5xl">
        <SectionTitle eyebrow="A day with Sharp ERP" title="From opening the shutter to closing the cash" text="Here's what a normal day looks like once your store runs on Sharp ERP." />
        <ol className="relative mt-14 space-y-8 before:absolute before:top-2 before:bottom-2 before:left-[19px] before:w-0.5 before:bg-gradient-to-b before:from-brand-500 before:via-brand-200 before:to-brand-500 md:before:left-1/2 md:before:-translate-x-1/2">
          {DAY.map((d, i) => (
            <li key={d.time} className={cn("relative flex items-start gap-5 md:w-1/2", i % 2 === 0 ? "md:pr-12" : "md:ml-auto md:flex-row-reverse md:pl-12 md:text-right")}>
              <span
                className={cn(
                  "relative z-10 inline-flex size-10 shrink-0 items-center justify-center rounded-full border-4 border-white bg-brand-700 text-white shadow-card",
                  i % 2 === 0 ? "md:absolute md:-right-5" : "md:absolute md:-left-5",
                )}
              >
                <Clock className="size-4" />
              </span>
              <Reveal delayMs={60} className="flex-1">
                <div className="rounded-xl border border-line bg-white p-5 shadow-card">
                  <p className="text-sm font-bold text-brand-700">{d.time}</p>
                  <h3 className="mt-1 text-lg font-semibold">{d.title}</h3>
                  <p className="mt-1 text-muted">{d.text}</p>
                </div>
              </Reveal>
            </li>
          ))}
        </ol>
      </Container>
    </section>
  );
}

/* ---------- GST + languages ---------- */

export function GstAndLanguages() {
  const [lang, setLang] = useState<"en" | "hi" | "mr">("hi");
  const langs = [
    { key: "en" as const, label: "English" },
    { key: "hi" as const, label: "हिंदी" },
    { key: "mr" as const, label: "मराठी" },
  ];
  return (
    <section className="bg-surface py-24 sm:py-28">
      <Container className="grid gap-6 lg:grid-cols-2">
        <Reveal className="h-full">
          <div className="h-full rounded-2xl border border-line bg-white p-7 shadow-card sm:p-9">
            <span className="inline-flex size-12 items-center justify-center rounded-xl bg-brand-50 text-brand-700">
              <FileText className="size-6" />
            </span>
            <h2 className="mt-5 text-2xl font-bold tracking-tight sm:text-3xl">GST-ready from the first bill</h2>
            <p className="mt-2 text-muted">Proper tax invoices without extra work for your cashier.</p>
            <ul className="mt-7 space-y-5">
              {GST_POINTS.map((g) => (
                <li key={g.title} className="flex gap-3">
                  <span className="mt-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-success-50 text-success-700">
                    <Check className="size-3.5" />
                  </span>
                  <span>
                    <span className="block font-semibold">{g.title}</span>
                    <span className="block text-sm text-muted">{g.text}</span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </Reveal>

        <Reveal delayMs={100} className="h-full">
          <div className="h-full rounded-2xl bg-ink p-7 text-white shadow-pop sm:p-9">
            <span className="inline-flex size-12 items-center justify-center rounded-xl bg-white/10 text-brand-500">
              <Languages className="size-6" />
            </span>
            <h2 className="mt-5 text-2xl font-bold tracking-tight sm:text-3xl">Your staff's language</h2>
            <p className="mt-2 text-white/70">Each person picks English, Hindi or Marathi for themselves. Try it:</p>
            <div className="mt-6 inline-flex rounded-lg bg-white/10 p-1" role="group" aria-label="Preview language">
              {langs.map((l) => (
                <button
                  key={l.key}
                  type="button"
                  onClick={() => setLang(l.key)}
                  aria-pressed={lang === l.key}
                  className={cn("rounded-md px-4 py-2 text-sm font-semibold transition-colors", lang === l.key ? "bg-white text-ink" : "text-white/75 hover:text-white")}
                >
                  {l.label}
                </button>
              ))}
            </div>
            <ul key={lang} lang={lang} className="mt-6 grid grid-cols-2 gap-3">
              {LANG_SAMPLES.map((s, i) => (
                <li key={s.en} className="animate-fade-up rounded-lg border border-white/10 bg-white/[0.04] px-4 py-3" style={delay(i * 50)}>
                  <span className="block text-lg font-semibold">{s[lang]}</span>
                  {lang !== "en" && <span className="block text-xs text-white/50">{s.en}</span>}
                </li>
              ))}
            </ul>
          </div>
        </Reveal>
      </Container>
    </section>
  );
}

/* ---------- Go live in an hour ---------- */

export function GoLive() {
  return (
    <section className="py-24 sm:py-28">
      <Container>
        <SectionTitle eyebrow="Getting started" title="Go live in about an hour" text="No technician visit, no installation. Here's exactly what setting up looks like." />
        <ol className="mt-14 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {GO_LIVE.map((s, i) => (
            <Reveal key={s.title} delayMs={(i % 3) * 80} className="h-full">
              <li className="relative h-full overflow-hidden rounded-2xl border border-line bg-white p-6 shadow-card">
                <span aria-hidden className="absolute -top-4 -right-1 text-[5.5rem] leading-none font-extrabold text-brand-50 select-none">
                  {i + 1}
                </span>
                <div className="relative">
                  <span className="inline-flex rounded-full bg-brand-50 px-2.5 py-0.5 text-xs font-semibold text-brand-800">{s.time}</span>
                  <h3 className="mt-3 text-lg font-semibold">{s.title}</h3>
                  <p className="mt-1.5 text-muted">{s.text}</p>
                </div>
              </li>
            </Reveal>
          ))}
        </ol>
      </Container>
    </section>
  );
}

/* ---------- Plan comparison table ---------- */

export function PlanCompare() {
  return (
    <Reveal className="mt-12">
      <div className="overflow-x-auto rounded-2xl border border-line bg-white">
        <table className="w-full min-w-[560px] text-left text-[15px]">
          <caption className="sr-only">Compare plans</caption>
          <thead>
            <tr className="bg-surface">
              <th scope="col" className="px-5 py-4 font-semibold">Compare plans</th>
              {PLANS.map((p) => (
                <th key={p.name} scope="col" className={cn("px-5 py-4 text-center font-bold", p.highlighted && "text-brand-700")}>
                  {p.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {COMPARE.map((row) => (
              <tr key={row.label} className="border-t border-line">
                <th scope="row" className="px-5 py-3.5 font-medium">{row.label}</th>
                {row.values.map((v, i) => (
                  <td key={i} className={cn("px-5 py-3.5 text-center", PLANS[i]?.highlighted && "bg-brand-50/40")}>
                    {v === "yes" ? (
                      <Check className="mx-auto size-5 text-success-700" aria-label="Included" />
                    ) : v === "no" ? (
                      <Minus className="mx-auto size-5 text-subtle" aria-label="Not included" />
                    ) : (
                      <span className="tabular font-semibold">{v}</span>
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Reveal>
  );
}

/* ---------- Search-friendly overview (plain, keyword-rich text that matches what the app does) ---------- */

const SEO_BLOCKS: { title: string; text: string }[] = [
  {
    title: "GST billing software for shops",
    text: "Make GST tax invoices in seconds with barcode scanning, weighed loose items and every payment mode: cash, UPI, card or credit. Each product carries its HSN code and GST rate, your GSTIN prints on every bill, and billing keeps working even when the internet drops.",
  },
  {
    title: "Inventory & stock management software",
    text: "Stock updates by itself with every sale, purchase and return. Get low-stock and expiry alerts, track batches first-expiry-first-out, run stock counts with manager approval and move stock between branches.",
  },
  {
    title: "Retail ERP for multi-store businesses",
    text: "Run every store and billing counter from one ERP system: purchasing and supplier ledgers, customer credit (udhaar), staff attendance from biometric machines, payroll, analytics and a full audit log, with role-based access for each staff member.",
  },
  {
    title: "Billing software for every kind of shop",
    text: "Built for Indian retail: kirana and general stores, supermarkets, clothing and footwear shops, hardware and paint stores, medical stores, mobile and electronics shops, stationery, cosmetics, bakeries and gift shops. Use it in English, Hindi or Marathi on a PC, tablet or phone, or install it as a desktop app.",
  },
];

export function SeoOverview() {
  return (
    <section aria-labelledby="seo-overview-title" className="border-t border-line py-20 sm:py-24">
      <Container>
        <Reveal className="mx-auto max-w-3xl text-center">
          <h2 id="seo-overview-title" className="text-3xl font-bold tracking-tight text-balance sm:text-4xl">
            Billing software and ERP system built for Indian retail
          </h2>
          <p className="mt-4 text-lg text-muted">
            Sharp ERP brings POS billing, inventory, purchasing, customers and payroll together in one simple, affordable app.
          </p>
        </Reveal>
        <div className="mt-12 grid gap-x-10 gap-y-8 md:grid-cols-2">
          {SEO_BLOCKS.map((b, i) => (
            <Reveal key={b.title} delayMs={(i % 2) * 80}>
              <h3 className="text-xl font-semibold">{b.title}</h3>
              <p className="mt-2 text-muted">{b.text}</p>
            </Reveal>
          ))}
        </div>
      </Container>
    </section>
  );
}
