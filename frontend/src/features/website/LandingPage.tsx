import { ArrowRight, Check, CircleCheck, CircleX, Mail, Menu, MessageCircle, Phone, Play, Sparkles, X } from "lucide-react";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Link } from "react-router-dom";

import { BrandLogo } from "@/components/brand/BrandLogo";
import { cn } from "@/lib/cn";

import { BEFORE_AFTER, FACTS, FAQ, HARDWARE, HERO_WORDS, MODULES, SEGMENTS, TRUST, type ModuleKey } from "./content";
import { AlertToast, HeroDashboard, ModuleScreen, OrderToast, ReceiptCard } from "./mocks";
import { MORE_FAQ } from "./details";
import { LeadForm, LeadFormProvider, useLeadForm } from "./LeadForm";
import { trackVisit } from "./track";
import { VideoDemo } from "./VideoDemo";
import { Industries } from "./Industries";
import { DayTimeline, FeatureCatalogue, GoLive, GstAndLanguages, PlanCompare, SeoOverview } from "./sections";
import { Container, delay, Reveal, SectionTitle } from "./ui";
import { SEO_PAGES } from "./seoPages";
import { CONTACT, DEMO_VIDEO, INCLUDED_IN_ALL, PLANS, TRIAL_DAYS } from "./siteConfig";

const NAV = [
  ...(DEMO_VIDEO ? [{ href: "#demo", label: "Demo" }] : []),
  { href: "#features", label: "Features" },
  { href: "#everything", label: "All features" },
  { href: "#solutions", label: "Solutions" },
  { href: "#industries", label: "Industries" },
  { href: "#pricing", label: "Pricing" },
  { href: "#faq", label: "FAQ" },
];

const rupees = (n: number) => `₹${n.toLocaleString("en-IN")}`;
const whatsappLink = (text: string) => `https://wa.me/${CONTACT.whatsapp}?text=${encodeURIComponent(text)}`;

export function LandingPage() {
  useEffect(() => {
    document.title = "GST Billing Software & Retail ERP for Shops | Sharp ERP";
    trackVisit();
  }, []);

  return (
    <LeadFormProvider>
    <div className="min-h-dvh overflow-x-clip bg-white text-ink">
      <SiteHeader />
      <main>
        <Hero />
        <FactsStrip />
        <VideoDemo />
        <ModuleShowcase />
        <FeatureCatalogue />
        <DayTimeline />
        <Industries />
        <Solutions />
        <BeforeAfter />
        <GstAndLanguages />
        <Hardware />
        <Trust />
        <GoLive />
        <Pricing />
        <SeoOverview />
        <Faq />
        <FinalCta />
      </main>
      <SiteFooter />
      <FloatingWhatsApp />
    </div>
    </LeadFormProvider>
  );
}

function FloatingWhatsApp() {
  return (
    <a
      href={whatsappLink("Hi, I'd like to know more about Sharp ERP.")}
      target="_blank"
      rel="noreferrer"
      aria-label="Chat with us on WhatsApp"
      className="group fixed right-4 bottom-4 z-40 sm:right-6 sm:bottom-6"
    >
      {/* Label bubble, slides in from the right on hover (desktop) */}
      <span className="pointer-events-none absolute top-1/2 right-[calc(100%+12px)] hidden -translate-y-1/2 translate-x-2 rounded-full bg-white px-3.5 py-2 text-sm font-semibold whitespace-nowrap text-ink opacity-0 shadow-pop ring-1 ring-line transition-all duration-300 group-hover:translate-x-0 group-hover:opacity-100 sm:block">
        Chat on WhatsApp
      </span>
      <span className="relative flex size-14 items-center justify-center rounded-full bg-[#25D366] text-white shadow-[0_8px_20px_-4px_rgb(0_0_0/0.35)] ring-1 ring-black/5 transition-transform duration-300 group-hover:scale-110">
        <svg aria-hidden viewBox="0 0 24 24" className="relative size-7 fill-current">
          <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 0 1-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 0 1-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 0 1 2.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0 0 12.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 0 0 5.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 0 0-3.48-8.413z" />
        </svg>
      </span>
    </a>
  );
}

/* ---------- Building blocks ---------- */

function PrimaryCta({ children, to = "/register", className }: { children: ReactNode; to?: string; className?: string }) {
  return (
    <Link
      to={to}
      className={cn(
        "group inline-flex h-12 items-center justify-center gap-2 rounded-lg bg-brand-700 px-6 text-base font-semibold text-white shadow-[0_8px_24px_-6px_rgb(210_68_0/0.55)] transition-all hover:-translate-y-0.5 hover:bg-brand-800",
        className,
      )}
    >
      {children}
      <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" />
    </Link>
  );
}

/* ---------- Header ---------- */

function SiteHeader() {
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  return (
    <header className={cn("sticky top-0 z-40 transition-all", scrolled || open ? "border-b border-line bg-white/90 shadow-card backdrop-blur" : "bg-transparent")}>
      <Container className="flex h-16 items-center justify-between gap-4 xl:max-w-7xl">
        <a href="#top" aria-label="Sharp ERP home">
          <BrandLogo />
        </a>
        <nav className="hidden items-center gap-1 lg:flex" aria-label="Main">
          {NAV.map((n) => (
            <a key={n.href} href={n.href} className="relative px-3 py-2 text-[15px] font-medium text-muted transition-colors duration-200 after:absolute after:inset-x-3 after:bottom-1 after:h-0.5 after:origin-left after:scale-x-0 after:rounded-full after:bg-brand-700 after:transition-transform after:duration-300 after:ease-out hover:text-ink hover:after:scale-x-100">
              {n.label}
            </a>
          ))}
        </nav>
        <div className="hidden items-center gap-2 lg:flex">
          <Link to="/login" className="inline-flex h-10 items-center rounded-lg px-4 font-semibold hover:bg-surface">
            Log in
          </Link>
          <Link to="/register" className="inline-flex h-10 items-center rounded-lg bg-brand-700 px-4 font-semibold text-white hover:bg-brand-800">
            Start free trial
          </Link>
        </div>
        <button
          type="button"
          className="inline-flex size-10 items-center justify-center rounded-md hover:bg-surface lg:hidden"
          aria-label={open ? "Close menu" : "Open menu"}
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
        >
          {open ? <X className="size-5" /> : <Menu className="size-5" />}
        </button>
      </Container>
      {open && (
        <div className="border-t border-line bg-white lg:hidden">
          <Container className="flex flex-col gap-1 py-3">
            {NAV.map((n) => (
              <a key={n.href} href={n.href} onClick={() => setOpen(false)} className="rounded-md px-3 py-2.5 font-medium hover:bg-surface">
                {n.label}
              </a>
            ))}
            <div className="mt-2 grid grid-cols-2 gap-2">
              <Link to="/login" className="inline-flex h-11 items-center justify-center rounded-lg border border-line-strong font-semibold">
                Log in
              </Link>
              <Link to="/register" className="inline-flex h-11 items-center justify-center rounded-lg bg-brand-700 font-semibold text-white">
                Start free trial
              </Link>
            </div>
          </Container>
        </div>
      )}
    </header>
  );
}

/* ---------- Hero ---------- */

function RotatingWord() {
  const [i, setI] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => setI((n) => (n + 1) % HERO_WORDS.length), 2400);
    return () => window.clearInterval(id);
  }, []);
  return (
    // Own line with a fixed height, so the headline never jumps as words change length.
    <span className="block h-[1.12em] overflow-hidden pb-1" aria-live="off">
      <span key={HERO_WORDS[i]} className="animate-word inline-block bg-gradient-to-r from-brand-700 to-brand-500 bg-clip-text text-transparent">
        {HERO_WORDS[i]}
      </span>
    </span>
  );
}

function Hero() {
  return (
    <section id="top" className="relative -mt-16 overflow-hidden pt-16">
      {/* Decorative background: soft grid + warm glow */}
      <div aria-hidden className="pointer-events-none absolute inset-0 bg-gradient-to-b from-brand-50 via-white to-white" />
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 opacity-[0.5] [background-image:linear-gradient(to_right,var(--color-line)_1px,transparent_1px),linear-gradient(to_bottom,var(--color-line)_1px,transparent_1px)] [background-size:44px_44px] [mask-image:radial-gradient(ellipse_70%_60%_at_50%_30%,black,transparent)]"
      />
      <div aria-hidden className="animate-float pointer-events-none absolute -top-24 right-[-10%] size-[520px] rounded-full bg-brand-200/50 blur-3xl" />
      <div aria-hidden className="animate-float pointer-events-none absolute top-1/2 left-[-15%] size-[420px] rounded-full bg-brand-100/60 blur-3xl" style={delay(2000)} />

      <Container className="relative grid items-center gap-14 pt-10 pb-20 sm:pt-16 lg:grid-cols-[1fr_1.05fr] lg:gap-12 lg:pt-10 lg:pb-24 xl:max-w-7xl xl:gap-16">
        <div>
          {/* The H1 carries the search keywords; the big line is the visual headline. */}
          <h1 className="animate-fade-up">
            <span className="inline-flex items-center gap-2 rounded-full border border-brand-200 bg-white/80 px-3 py-1 text-sm font-semibold text-brand-800 shadow-card backdrop-blur">
              <Sparkles className="size-4" /> GST Billing &amp; Retail ERP Software
            </span>
            <span className="mt-5 block text-[2.5rem] leading-[1.08] font-extrabold tracking-tight sm:text-[3.4rem] xl:text-[3.9rem]" style={delay(80)}>
              The smarter way to run your
              <RotatingWord />
            </span>
          </h1>
          <p className="animate-fade-up mt-5 max-w-xl text-lg text-pretty text-muted" style={delay(160)}>
            Fast GST billing, inventory, purchasing, customer credit (udhaar), staff payroll and your own online shop, for every branch, in one simple app.
          </p>
          <div className="animate-fade-up mt-8 flex flex-col gap-3 sm:flex-row" style={delay(240)}>
            <PrimaryCta>Start {TRIAL_DAYS}-day free trial</PrimaryCta>
            <DemoButton
              form="hero"
              className="inline-flex h-12 items-center justify-center rounded-lg border border-line-strong bg-white/80 px-6 text-base font-semibold backdrop-blur transition-colors hover:bg-white"
            >
              Book a free demo
            </DemoButton>
          </div>
          {DEMO_VIDEO && (
            <a href="#demo" className="animate-fade-up group mt-5 inline-flex items-center gap-2.5 text-[15px] font-semibold text-ink hover:text-brand-700" style={delay(280)}>
              <span className="inline-flex size-9 items-center justify-center rounded-full bg-white shadow-card ring-1 ring-line transition-transform group-hover:scale-110">
                <Play className="ml-0.5 size-4 fill-brand-700 text-brand-700" />
              </span>
              Watch how it works <span className="font-normal text-muted">(2 min)</span>
            </a>
          )}
          <ul className="animate-fade-up mt-5 flex flex-wrap gap-x-5 gap-y-2 text-sm text-muted" style={delay(320)}>
            {["No credit card", `Plans from ${rupees(PLANS[0]?.price ?? 0)}/mo`, "All features included"].map((t) => (
              <li key={t} className="flex items-center gap-1.5">
                <CircleCheck className="size-4 text-success-700" /> {t}
              </li>
            ))}
          </ul>
        </div>

        <div className="relative mx-auto w-full max-w-xl lg:max-w-none">
          <div className="animate-fade-up" style={delay(200)}>
            <HeroDashboard />
          </div>
          <ReceiptCard className="animate-float absolute -bottom-14 -left-4 hidden rotate-[-4deg] sm:block lg:-left-6" style={delay(600)} />
          <AlertToast className="animate-float absolute -top-16 right-6 hidden sm:flex lg:-top-14" style={delay(1500)} />
          <OrderToast className="animate-float absolute -right-4 bottom-10 hidden md:flex lg:-right-12" style={delay(2600)} />
        </div>
      </Container>
    </section>
  );
}

function FactsStrip() {
  return (
    <section aria-label="Key facts" className="border-y border-line bg-white">
      <Container className="grid grid-cols-2 divide-line py-8 md:grid-cols-4 md:divide-x">
        {FACTS.map((f, i) => (
          <Reveal key={f.label} delayMs={i * 80} className="px-4 py-3 text-center">
            <p className="text-3xl font-extrabold tracking-tight text-brand-700">{f.value}</p>
            <p className="mt-1 text-sm text-muted">{f.label}</p>
          </Reveal>
        ))}
      </Container>
    </section>
  );
}

/* ---------- Interactive module showcase ---------- */

const AUTOPLAY_MS = 6000;

function ModuleShowcase() {
  const [active, setActive] = useState<ModuleKey>("pos");
  // Autoplay runs while the section is on screen, pauses on hover, and stops for good once the visitor picks a tab.
  const [autoplay, setAutoplay] = useState(true);
  const [hovering, setHovering] = useState(false);
  const [inView, setInView] = useState(false);
  const sectionRef = useRef<HTMLElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const current = MODULES.find((m) => m.key === active) ?? MODULES[0]!;

  useEffect(() => {
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) setAutoplay(false);
    const el = sectionRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([e]) => setInView(!!e?.isIntersecting), { threshold: 0.35 });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  // Keep the active tab visible inside the (phone-width) scrolling tab row, without scrolling the page.
  useEffect(() => {
    const list = listRef.current;
    const btn = list?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!list || !btn || list.scrollWidth <= list.clientWidth) return;
    list.scrollTo({ left: btn.offsetLeft - (list.clientWidth - btn.offsetWidth) / 2, behavior: "smooth" });
  }, [active]);

  const next = () => {
    const i = MODULES.findIndex((m) => m.key === active);
    setActive(MODULES[(i + 1) % MODULES.length]!.key);
  };
  const paused = hovering || !inView;

  return (
    <section ref={sectionRef} id="features" className="scroll-mt-16 py-24 sm:py-28">
      <Container>
        <SectionTitle
          eyebrow="Features"
          title={
            <>
              One app for <span className="text-brand-700">your whole business</span>
            </>
          }
          text="Stop juggling a billing machine, registers, notebooks and spreadsheets. Pick a module to see it in action."
        />

        <div onMouseEnter={() => setHovering(true)} onMouseLeave={() => setHovering(false)}>
          <Reveal className="mt-12">
            <div
              ref={listRef}
              role="tablist"
              aria-label="Modules"
              className="scrollbar-none relative -mx-4 flex gap-2 overflow-x-auto px-4 py-2 [mask-image:linear-gradient(to_right,transparent,black_20px,black_calc(100%-20px),transparent)] sm:mx-0 sm:flex-wrap sm:justify-center sm:overflow-visible sm:px-0 sm:[mask-image:none]"
            >
              {MODULES.map(({ key, icon: Icon, name }) => {
                const isActive = active === key;
                return (
                  <button
                    key={key}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    onClick={() => {
                      setAutoplay(false);
                      setActive(key);
                    }}
                    className={cn(
                      "relative inline-flex shrink-0 items-center gap-2 overflow-hidden rounded-full border px-4 py-2.5 text-sm font-semibold transition-all duration-300 ease-out active:scale-95",
                      isActive
                        ? "scale-[1.03] border-brand-700 bg-brand-700 text-white shadow-[0_8px_22px_-8px_rgb(210_68_0/0.7)]"
                        : "border-line bg-white text-ink hover:-translate-y-0.5 hover:border-brand-200 hover:bg-brand-50",
                    )}
                  >
                    <Icon className={cn("size-4 transition-transform duration-300", isActive && "rotate-[-8deg] scale-110")} /> {name}
                    {isActive && autoplay && (
                      <span
                        key={`${key}-progress`}
                        aria-hidden
                        onAnimationEnd={next}
                        className={cn("animate-progress absolute inset-x-0 bottom-0 h-[3px] bg-white/60", paused && "[animation-play-state:paused]")}
                        style={{ "--duration": `${AUTOPLAY_MS}ms` } as CSSProperties}
                      />
                    )}
                  </button>
                );
              })}
            </div>
          </Reveal>

          <div key={current.key} role="tabpanel" className="mt-10 grid items-center gap-10 lg:grid-cols-[1fr_1.25fr] lg:gap-14">
            <div className="animate-swap">
              <span className="inline-flex size-12 items-center justify-center rounded-xl bg-brand-50 text-brand-700">
                <current.icon className="size-6" />
              </span>
              <h3 className="mt-5 text-2xl font-bold tracking-tight sm:text-3xl">{current.title}</h3>
              <p className="mt-3 text-lg text-muted">{current.text}</p>
              <ul className="mt-6 space-y-3">
                {current.points.map((p, i) => (
                  <li key={p} className="animate-swap flex items-start gap-3" style={delay(120 + i * 80)}>
                    <span className="mt-0.5 inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-brand-700 text-white">
                      <Check className="size-3" />
                    </span>
                    {p}
                  </li>
                ))}
              </ul>
            </div>
            <div className="animate-swap relative" style={delay(100)}>
              <div aria-hidden className="absolute -inset-6 -z-10 rounded-[2rem] bg-gradient-to-br from-brand-50 via-white to-brand-100/60" />
              <ModuleScreen module={current.key} />
            </div>
          </div>
        </div>
      </Container>
    </section>
  );
}

/* ---------- Solutions by store type ---------- */

function Solutions() {
  const [active, setActive] = useState(SEGMENTS[0]!.key);
  const seg = SEGMENTS.find((s) => s.key === active) ?? SEGMENTS[0]!;
  return (
    <section id="solutions" className="scroll-mt-16 bg-surface py-24 sm:py-28">
      <Container>
        <SectionTitle eyebrow="Solutions" title="Built for the way your store works" text="Whether you run one shop or twenty, Sharp ERP fits the size of your business." />
        <div className="mt-12 grid gap-4 md:grid-cols-3">
          {SEGMENTS.map(({ key, icon: Icon, name }, i) => (
            <Reveal key={key} delayMs={i * 80}>
              <button
                type="button"
                onClick={() => setActive(key)}
                aria-pressed={active === key}
                className={cn(
                  "flex w-full items-center gap-4 rounded-xl border bg-white p-5 text-left transition-all",
                  active === key ? "border-brand-500 shadow-pop ring-1 ring-brand-500" : "border-line hover:-translate-y-0.5 hover:shadow-card",
                )}
              >
                <span className={cn("inline-flex size-12 shrink-0 items-center justify-center rounded-xl", active === key ? "bg-brand-700 text-white" : "bg-brand-50 text-brand-700")}>
                  <Icon className="size-6" />
                </span>
                <span className="font-semibold">{name}</span>
              </button>
            </Reveal>
          ))}
        </div>

        <div key={seg.key} className="animate-swap mt-6 overflow-hidden rounded-2xl border border-line bg-white shadow-card">
          <div className="border-b border-line px-6 py-5 sm:px-8">
            <h3 className="text-xl font-bold sm:text-2xl">{seg.headline}</h3>
          </div>
          <div className="grid md:grid-cols-2">
            <div className="p-6 sm:p-8">
              <p className="text-sm font-semibold uppercase tracking-wider text-danger-700">Today</p>
              <ul className="mt-4 space-y-3">
                {seg.pains.map((p) => (
                  <li key={p} className="flex items-start gap-3 text-muted">
                    <CircleX className="mt-0.5 size-5 shrink-0 text-danger-600" /> {p}
                  </li>
                ))}
              </ul>
            </div>
            <div className="border-t border-line bg-brand-50/40 p-6 sm:p-8 md:border-t-0 md:border-l">
              <p className="text-sm font-semibold uppercase tracking-wider text-success-700">With Sharp ERP</p>
              <ul className="mt-4 space-y-3">
                {seg.wins.map((w) => (
                  <li key={w} className="flex items-start gap-3 font-medium">
                    <CircleCheck className="mt-0.5 size-5 shrink-0 text-success-700" /> {w}
                  </li>
                ))}
              </ul>
              <a href="#pricing" className="mt-6 inline-flex items-center gap-1.5 text-sm font-semibold text-brand-700 hover:underline">
                Recommended: {seg.plan} plan <ArrowRight className="size-4" />
              </a>
            </div>
          </div>
        </div>
      </Container>
    </section>
  );
}

/* ---------- Before / after ---------- */

function BeforeAfter() {
  return (
    <section className="py-24 sm:py-28">
      <Container className="max-w-4xl">
        <SectionTitle eyebrow="The difference" title="Goodbye notebooks. Hello clarity." />
        <div className="mt-12 overflow-hidden rounded-2xl border border-line">
          <div className="grid grid-cols-2 bg-surface text-sm font-semibold">
            <p className="px-5 py-3 text-muted sm:px-6">The old way</p>
            <p className="border-l border-line px-5 py-3 text-brand-700 sm:px-6">With Sharp ERP</p>
          </div>
          {BEFORE_AFTER.map((r, i) => (
            <Reveal key={r.before} delayMs={i * 60} className="grid grid-cols-2 border-t border-line">
              <p className="flex items-start gap-2 px-5 py-4 text-muted line-through decoration-line-strong sm:px-6">{r.before}</p>
              <p className="flex items-start gap-2 border-l border-line px-5 py-4 font-medium sm:px-6">
                <Check className="mt-1 size-4 shrink-0 text-success-700" /> {r.after}
              </p>
            </Reveal>
          ))}
        </div>
      </Container>
    </section>
  );
}

/* ---------- Hardware ---------- */

function Hardware() {
  return (
    <section id="hardware" className="relative scroll-mt-16 overflow-hidden bg-ink py-24 text-white sm:py-28">
      <div aria-hidden className="pointer-events-none absolute -top-40 left-1/2 size-[600px] -translate-x-1/2 rounded-full bg-brand-700/25 blur-3xl" />
      <Container className="relative">
        <SectionTitle light eyebrow="Hardware" title="Works with the hardware you already have" text="No special machines to buy. Plug in your existing devices and start billing." />
        <div className="mt-14 grid grid-cols-2 gap-4 md:grid-cols-3">
          {HARDWARE.map(({ icon: Icon, name, text }, i) => (
            <Reveal key={name} delayMs={i * 70}>
              <div className="group h-full rounded-xl border border-white/10 bg-white/[0.04] p-5 transition-colors hover:border-brand-500/60 hover:bg-white/[0.07] sm:p-6">
                <span className="inline-flex size-11 items-center justify-center rounded-lg bg-brand-500/15 text-brand-500 transition-transform group-hover:scale-110">
                  <Icon className="size-5" />
                </span>
                <p className="mt-4 font-semibold">{name}</p>
                <p className="mt-1 text-sm text-white/60">{text}</p>
              </div>
            </Reveal>
          ))}
        </div>
      </Container>
    </section>
  );
}

/* ---------- Trust ---------- */

function Trust() {
  return (
    <section className="py-24 sm:py-28">
      <Container>
        <SectionTitle eyebrow="Control & safety" title="You stay in control of your business" />
        <div className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {TRUST.map(({ icon: Icon, title, text }, i) => (
            <Reveal key={title} delayMs={i * 80}>
              <div className="h-full rounded-xl border border-line p-6 transition-all hover:-translate-y-1 hover:shadow-pop">
                <Icon className="size-7 text-brand-700" />
                <h3 className="mt-4 font-semibold">{title}</h3>
                <p className="mt-2 text-[15px] text-muted">{text}</p>
              </div>
            </Reveal>
          ))}
        </div>
      </Container>
    </section>
  );
}

/* ---------- Pricing ---------- */

function Pricing() {
  return (
    <section id="pricing" className="scroll-mt-16 bg-gradient-to-b from-surface to-white py-24 sm:py-28">
      <Container>
        <SectionTitle eyebrow="Pricing" title="Simple pricing. Every feature included." text={`Plans differ only by the number of stores, staff and billing devices. Start with a ${TRIAL_DAYS}-day free trial.`} />
        <div className="mt-14 grid gap-6 lg:grid-cols-3 lg:items-stretch">
          {PLANS.map((p, i) => (
            <Reveal key={p.name} delayMs={i * 90} className="h-full">
              <div
                className={cn(
                  "relative flex h-full flex-col rounded-2xl border p-7 transition-all",
                  p.highlighted ? "border-transparent bg-ink text-white shadow-[0_24px_48px_-16px_rgb(23_23_23/0.45)] lg:-translate-y-3" : "border-line bg-white shadow-card hover:shadow-pop",
                )}
              >
                {p.highlighted && (
                  <span className="absolute -top-3 left-7 inline-flex items-center gap-1 rounded-full bg-gradient-to-r from-brand-700 to-brand-500 px-3 py-1 text-xs font-semibold text-white">
                    <Sparkles className="size-3" /> Most popular
                  </span>
                )}
                <h3 className="text-xl font-bold">{p.name}</h3>
                <p className={cn("mt-1", p.highlighted ? "text-white/65" : "text-muted")}>{p.tagline}</p>
                <p className="mt-6 flex items-baseline gap-1">
                  {p.price === null ? (
                    <span className="text-4xl font-extrabold">Custom</span>
                  ) : (
                    <>
                      <span className="tabular text-5xl font-extrabold tracking-tight">{rupees(p.price)}</span>
                      <span className={p.highlighted ? "text-white/65" : "text-muted"}>/month</span>
                    </>
                  )}
                </p>
                <ul className="mt-7 flex-1 space-y-3">
                  {p.features.map((f) => (
                    <li key={f} className="flex items-start gap-2.5">
                      <Check className={cn("mt-0.5 size-5 shrink-0", p.highlighted ? "text-brand-500" : "text-brand-700")} /> {f}
                    </li>
                  ))}
                </ul>
                <div className="mt-8">
                  {p.price === null ? (
                    <DemoButton
                      form="enterprise"
                      title="Talk to us about Enterprise"
                      className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-lg border border-line-strong bg-white font-semibold text-ink hover:bg-surface"
                    >
                      <MessageCircle className="size-4" /> Talk to us
                    </DemoButton>
                  ) : (
                    <Link
                      to="/register"
                      className={cn(
                        "inline-flex h-12 w-full items-center justify-center rounded-lg font-semibold transition-colors",
                        p.highlighted ? "bg-brand-700 text-white hover:bg-brand-600" : "border border-line-strong bg-white hover:bg-surface",
                      )}
                    >
                      Start free trial
                    </Link>
                  )}
                </div>
              </div>
            </Reveal>
          ))}
        </div>

        <Reveal className="mt-12 rounded-2xl border border-line bg-white p-6 sm:p-8">
          <p className="text-center font-semibold">Included in every plan</p>
          <ul className="mt-6 grid gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-4">
            {INCLUDED_IN_ALL.map((f) => (
              <li key={f} className="flex items-center gap-2 text-[15px]">
                <CircleCheck className="size-4 shrink-0 text-success-700" /> {f}
              </li>
            ))}
          </ul>
        </Reveal>
        <PlanCompare />
        <p className="mt-4 text-center text-sm text-subtle">Prices exclude GST.</p>
      </Container>
    </section>
  );
}

/* ---------- FAQ ---------- */

function Faq() {
  return (
    <section id="faq" className="scroll-mt-16 py-24 sm:py-28">
      <Container className="grid gap-12 lg:grid-cols-[1fr_1.6fr]">
        <Reveal>
          <p className="inline-flex rounded-full bg-brand-50 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-brand-700">FAQ</p>
          <h2 className="mt-4 text-3xl font-bold tracking-tight sm:text-[2.6rem] sm:leading-[1.15]">Questions? Answers.</h2>
          <p className="mt-4 text-lg text-muted">Can't find what you're looking for? Message us and we'll help you out.</p>
          <a
            href={whatsappLink("Hi, I have a question about Sharp ERP.")}
            target="_blank"
            rel="noreferrer"
            className="mt-6 inline-flex h-11 items-center gap-2 rounded-lg border border-line-strong px-5 font-semibold hover:bg-surface"
          >
            <MessageCircle className="size-4 text-success-700" /> Ask on WhatsApp
          </a>
        </Reveal>
        <div className="space-y-3">
          {[...FAQ, ...MORE_FAQ].map((f, i) => (
            <Reveal key={f.q} delayMs={i * 40}>
              <details className="group rounded-xl border border-line bg-white px-5 py-4 transition-colors open:border-brand-200 open:bg-brand-50/30">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-semibold">
                  {f.q}
                  <span className="inline-flex size-7 shrink-0 items-center justify-center rounded-full bg-surface text-lg text-muted transition-transform group-open:rotate-45 group-open:bg-brand-700 group-open:text-white">+</span>
                </summary>
                <p className="mt-3 text-muted">{f.a}</p>
              </details>
            </Reveal>
          ))}
        </div>
      </Container>
    </section>
  );
}

/* ---------- Final CTA & contact ---------- */

function FinalCta() {
  const contacts = [
    { icon: MessageCircle, label: "WhatsApp", value: "Chat with us", href: whatsappLink("Hi, I'd like a demo of Sharp ERP."), external: true },
    { icon: Phone, label: "Call us", value: CONTACT.phone, href: `tel:${CONTACT.phone.replace(/\s/g, "")}` },
    { icon: Mail, label: "Email", value: CONTACT.email, href: `mailto:${CONTACT.email}` },
  ];
  return (
    <section id="contact" className="scroll-mt-16 pb-24">
      <Container>
        <Reveal>
          <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-brand-700 via-brand-600 to-brand-500 px-6 py-14 text-center text-white sm:px-12 sm:py-20">
            <div aria-hidden className="animate-float pointer-events-none absolute -top-20 -right-20 size-72 rounded-full bg-white/10 blur-2xl" />
            <div aria-hidden className="animate-float pointer-events-none absolute -bottom-24 -left-16 size-72 rounded-full bg-black/10 blur-2xl" style={delay(1800)} />
            <h2 className="relative text-3xl font-extrabold tracking-tight text-balance sm:text-5xl">Ready to run a smarter store?</h2>
            <p className="relative mx-auto mt-4 max-w-xl text-lg text-white/85">
              Set up in minutes. Try every feature free for {TRIAL_DAYS} days. No credit card needed.
            </p>
            <div className="relative mt-8 flex flex-col justify-center gap-3 sm:flex-row">
              <Link
                to="/register"
                className="group inline-flex h-12 items-center justify-center gap-2 rounded-lg bg-white px-7 text-base font-semibold text-brand-800 transition-transform hover:-translate-y-0.5"
              >
                Start free trial <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" />
              </Link>
              <DemoButton
                form="final-cta"
                className="inline-flex h-12 items-center justify-center gap-2 rounded-lg border border-white/40 px-7 text-base font-semibold hover:bg-white/10"
              >
                Book a free demo
              </DemoButton>
            </div>
          </div>
        </Reveal>

        <div className="mt-10 grid gap-6 lg:grid-cols-[1.4fr_1fr]">
          <Reveal>
            <div className="rounded-2xl border border-line bg-white p-6 shadow-card sm:p-8">
              <h3 className="text-2xl font-bold tracking-tight">Get a free demo</h3>
              <p className="mt-1 mb-6 text-muted">Tell us about your store and we'll call you back.</p>
              <LeadForm form="contact" />
            </div>
          </Reveal>
          <div className="flex flex-col gap-4">
          {contacts.map(({ icon: Icon, label, value, href, external }, i) => (
            <Reveal key={label} delayMs={i * 80}>
              <a
                href={href}
                {...(external ? { target: "_blank", rel: "noreferrer" } : {})}
                className="flex items-center gap-4 rounded-xl border border-line p-5 transition-all hover:-translate-y-0.5 hover:border-brand-200 hover:shadow-card"
              >
                <span className="inline-flex size-11 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-700">
                  <Icon className="size-5" />
                </span>
                <span>
                  <span className="block text-sm text-muted">{label}</span>
                  <span className="block font-semibold">{value}</span>
                </span>
              </a>
            </Reveal>
          ))}
            <Reveal delayMs={260}>
              <div className="rounded-xl bg-surface p-5 text-sm text-muted">
                <p className="font-semibold text-ink">Prefer to try it yourself?</p>
                <p className="mt-1">Start the {TRIAL_DAYS}-day free trial: no card, every feature unlocked.</p>
                <Link to="/register" className="mt-3 inline-flex items-center gap-1.5 font-semibold text-brand-700 hover:underline">
                  Start free trial <ArrowRight className="size-4" />
                </Link>
              </div>
            </Reveal>
          </div>
        </div>
      </Container>
    </section>
  );
}

function DemoButton({ form, title, className, children }: { form: string; title?: string; className?: string; children: ReactNode }) {
  const open = useLeadForm();
  return (
    <button type="button" onClick={() => open(form, title)} className={className}>
      {children}
    </button>
  );
}

function SiteFooter() {
  const cols = [
    { title: "Product", links: [["Features", "#features"], ["Solutions", "#solutions"], ["Hardware", "#hardware"], ["Pricing", "#pricing"], ...SEO_PAGES.filter((p) => p.kind === "feature").map((p) => [p.name, p.path])] },
    { title: "Billing software for", links: SEO_PAGES.filter((p) => p.kind === "industry").map((p) => [p.name, p.path]) },
    { title: "Get started", links: [["Start free trial", "/register"], ["Log in", "/login"], ["FAQ", "#faq"], ["Privacy policy", "/privacy"], ["Terms of service", "/terms"]] },
    { title: "Contact", links: [["WhatsApp", whatsappLink("Hi!")], [CONTACT.phone, `tel:${CONTACT.phone.replace(/\s/g, "")}`], [CONTACT.email, `mailto:${CONTACT.email}`]] },
  ];
  return (
    <footer className="border-t border-line bg-surface">
      <Container className="grid grid-cols-2 gap-10 py-14 md:grid-cols-[1.4fr_1fr_1fr_1fr_1fr]">
        <div className="col-span-2 md:col-span-1">
          <BrandLogo />
          <p className="mt-4 max-w-xs text-sm text-muted">Retail ERP for kirana stores, supermarkets and multi-branch businesses.</p>
        </div>
        {cols.map((c) => (
          <div key={c.title}>
            <p className="text-sm font-semibold">{c.title}</p>
            <ul className="mt-4 space-y-2.5 text-sm text-muted [overflow-wrap:anywhere]">
              {c.links.map(([label, href]) => (
                <li key={label}>
                  {href!.startsWith("/") ? (
                    <Link to={href!} className="hover:text-ink">{label}</Link>
                  ) : (
                    <a href={href} {...(href!.startsWith("http") ? { target: "_blank", rel: "noreferrer" } : {})} className="hover:text-ink">
                      {label}
                    </a>
                  )}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </Container>
      <div className="border-t border-line">
        <Container className="py-6 text-center text-sm text-subtle">© {new Date().getFullYear()} Sharp ERP System. All rights reserved.</Container>
      </div>
    </footer>
  );
}
