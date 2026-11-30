import { ArrowRight, Check, ChevronRight, MessageCircle } from "lucide-react";
import { useEffect } from "react";
import { Link, Navigate, useLocation } from "react-router-dom";

import { BrandLogo } from "@/components/brand/BrandLogo";

import { LeadForm, LeadFormProvider, useLeadForm } from "./LeadForm";
import { findSeoPage, SEO_PAGES, type SeoPage } from "./seoPages";
import { CONTACT, INCLUDED_IN_ALL, PLANS, TRIAL_DAYS } from "./siteConfig";
import { trackVisit } from "./track";
import { Container, Reveal } from "./ui";

/** Lead "form" name, e.g. "seo:kirana-store", so the Leads tab shows which page brought the enquiry. */
const formName = (page: SeoPage) => `seo:${page.path.split("/").filter(Boolean).pop()}`.slice(0, 40);

/** One search landing page (a shop type or a feature). Content comes from seoPages.ts; the build writes the same text into static HTML. */
export function SeoLandingPage() {
  const { pathname } = useLocation();
  const page = findSeoPage(pathname);

  useEffect(() => {
    if (!page) return;
    document.title = page.title;
    window.scrollTo(0, 0);
    trackVisit();
  }, [page]);

  if (!page) return <Navigate to="/" replace />;
  return (
    <LeadFormProvider>
      <div className="min-h-dvh overflow-x-clip bg-white text-ink">
        <Header />
        <main>
          <Hero page={page} />
          <Points page={page} />
          <Included />
          <Faqs page={page} />
          <Demo page={page} />
          <Related current={page} />
        </main>
        <Footer />
      </div>
    </LeadFormProvider>
  );
}

function Header() {
  return (
    <header className="sticky top-0 z-40 border-b border-line bg-white/90 backdrop-blur">
      <Container className="flex h-16 items-center justify-between gap-3">
        <Link to="/" aria-label="Sharp ERP home">
          <BrandLogo />
        </Link>
        <nav className="flex items-center gap-1 sm:gap-2" aria-label="Main">
          <a href="/#pricing" className="hidden rounded-lg px-3 py-2 font-medium text-muted hover:text-ink sm:inline-flex">
            Pricing
          </a>
          <Link to="/login" className="inline-flex h-10 items-center rounded-lg px-3 font-semibold hover:bg-surface">
            Log in
          </Link>
          <Link to="/register" className="inline-flex h-10 items-center rounded-lg bg-brand-700 px-3 font-semibold whitespace-nowrap text-white hover:bg-brand-800 sm:px-4">
            Free trial
          </Link>
        </nav>
      </Container>
    </header>
  );
}

function Hero({ page }: { page: SeoPage }) {
  const open = useLeadForm();
  return (
    <section className="bg-gradient-to-b from-brand-50/60 to-white pt-10 pb-14 sm:pt-14 sm:pb-20">
      <Container className="max-w-4xl">
        <nav aria-label="Breadcrumb" className="mb-6 flex flex-wrap items-center gap-1 text-sm text-muted">
          <Link to="/" className="hover:text-ink">Home</Link>
          <ChevronRight className="size-3.5" />
          <span className="text-ink">{page.name}</span>
        </nav>
        <h1 className="text-[2.1rem] leading-tight font-extrabold tracking-tight text-balance sm:text-5xl">{page.h1}</h1>
        {page.intro.map((p) => (
          <p key={p} className="mt-4 text-lg text-pretty text-muted">
            {p}
          </p>
        ))}
        <div className="mt-8 flex flex-col gap-3 sm:flex-row">
          <Link to="/register" className="inline-flex h-12 items-center justify-center gap-2 rounded-lg bg-brand-700 px-6 font-semibold text-white hover:bg-brand-800">
            Start {TRIAL_DAYS}-day free trial <ArrowRight className="size-4" />
          </Link>
          <button
            type="button"
            onClick={() => open(formName(page), `Free demo: ${page.name}`)}
            className="inline-flex h-12 items-center justify-center rounded-lg border border-line-strong px-6 font-semibold hover:bg-surface"
          >
            Book a free demo
          </button>
        </div>
        <p className="mt-3 text-sm text-muted">No card needed · English, हिंदी, मराठी · from ₹{PLANS[0]?.price ?? 499}/month</p>
      </Container>
    </section>
  );
}

function Points({ page }: { page: SeoPage }) {
  return (
    <section className="py-14 sm:py-20">
      <Container>
        <h2 className="text-center text-2xl font-bold tracking-tight sm:text-3xl">
          What you get{page.kind === "industry" ? ` for your ${page.name.toLowerCase()}` : ""}
        </h2>
        <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {page.points.map((pt, i) => (
            <Reveal key={pt.title} delayMs={(i % 3) * 60}>
              <div className="h-full rounded-2xl border border-line bg-white p-5 shadow-card">
                <span className="inline-flex size-9 items-center justify-center rounded-lg bg-brand-50 text-brand-700">
                  <Check className="size-4" />
                </span>
                <h3 className="mt-3 font-semibold">{pt.title}</h3>
                <p className="mt-1 text-[15px] text-muted">{pt.text}</p>
              </div>
            </Reveal>
          ))}
        </div>
      </Container>
    </section>
  );
}

function Included() {
  return (
    <section className="bg-surface py-14">
      <Container className="max-w-4xl">
        <h2 className="text-2xl font-bold tracking-tight">Included in every plan</h2>
        <ul className="mt-6 grid gap-x-6 gap-y-2.5 sm:grid-cols-2">
          {INCLUDED_IN_ALL.map((x) => (
            <li key={x} className="flex gap-2 text-[15px]">
              <Check className="mt-0.5 size-4 shrink-0 text-brand-700" /> {x}
            </li>
          ))}
        </ul>
        <p className="mt-6 text-sm text-muted">
          Plans: {PLANS.map((p) => `${p.name} ${p.price ? `₹${p.price.toLocaleString("en-IN")}/month` : "custom"}`).join(" · ")}. Prices exclude GST.{" "}
          <a href="/#pricing" className="font-semibold text-brand-700 hover:underline">Compare plans</a>
        </p>
      </Container>
    </section>
  );
}

function Faqs({ page }: { page: SeoPage }) {
  return (
    <section className="py-14 sm:py-20">
      <Container className="max-w-3xl">
        <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">Questions</h2>
        <div className="mt-6 divide-y divide-line rounded-2xl border border-line">
          {page.faqs.map((f) => (
            <details key={f.q} className="group p-5">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-semibold">
                {f.q}
                <ChevronRight className="size-4 shrink-0 text-muted transition-transform group-open:rotate-90" />
              </summary>
              <p className="mt-2 text-muted">{f.a}</p>
            </details>
          ))}
        </div>
      </Container>
    </section>
  );
}

function Demo({ page }: { page: SeoPage }) {
  return (
    <section className="pb-14 sm:pb-20">
      <Container className="grid max-w-5xl gap-6 lg:grid-cols-[1.3fr_1fr]">
        <div className="rounded-2xl border border-line bg-white p-6 shadow-card sm:p-8">
          <h2 className="text-2xl font-bold tracking-tight">Get a free demo</h2>
          <p className="mt-1 mb-6 text-muted">Tell us about your shop and we'll call you back.</p>
          <LeadForm form={formName(page)} />
        </div>
        <div className="flex flex-col justify-center rounded-2xl bg-brand-700 p-6 text-white sm:p-8">
          <p className="text-xl font-bold">Prefer WhatsApp?</p>
          <p className="mt-2 text-white/80">Send us a message and we'll show you Sharp ERP with your own products.</p>
          <a
            href={`https://wa.me/${CONTACT.whatsapp}?text=${encodeURIComponent(`Hi, I'd like a demo of Sharp ERP for my ${page.name.toLowerCase()}.`)}`}
            target="_blank"
            rel="noreferrer"
            className="mt-5 inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-white px-5 font-semibold text-brand-800 hover:bg-brand-50"
          >
            <MessageCircle className="size-4" /> Chat on WhatsApp
          </a>
        </div>
      </Container>
    </section>
  );
}

function Related({ current }: { current: SeoPage }) {
  const groups = [
    { title: "Billing software by shop type", pages: SEO_PAGES.filter((p) => p.kind === "industry") },
    { title: "Features", pages: SEO_PAGES.filter((p) => p.kind === "feature") },
  ];
  return (
    <section className="border-t border-line py-12">
      <Container className="grid gap-8 sm:grid-cols-2">
        {groups.map((g) => (
          <div key={g.title}>
            <h2 className="font-semibold">{g.title}</h2>
            <ul className="mt-3 grid gap-2 text-[15px]">
              {g.pages.map((p) =>
                p.path === current.path ? (
                  <li key={p.path} className="font-medium text-ink">{p.name}</li>
                ) : (
                  <li key={p.path}>
                    <Link to={p.path} className="text-brand-700 hover:underline">{p.name}</Link>
                  </li>
                ),
              )}
            </ul>
          </div>
        ))}
      </Container>
    </section>
  );
}

function Footer() {
  return (
    <footer className="border-t border-line bg-surface">
      <Container className="flex flex-col items-center justify-between gap-3 py-6 text-sm text-subtle sm:flex-row">
        <span>© {new Date().getFullYear()} Sharp ERP System</span>
        <nav className="flex flex-wrap justify-center gap-4">
          <Link to="/privacy" className="hover:text-ink">Privacy</Link>
          <Link to="/terms" className="hover:text-ink">Terms</Link>
          <a href={`mailto:${CONTACT.email}`} className="hover:text-ink">{CONTACT.email}</a>
        </nav>
      </Container>
    </footer>
  );
}
