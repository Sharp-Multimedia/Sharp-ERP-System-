import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

import "@/i18n";
import { ToastProvider } from "@/components/ui/Toast";
import { PlatformPosters } from "@/features/platform/PlatformPosters";

import { FestivalPostersWorkspace } from "./FestivalPostersWorkspace";
import { PosterArtwork } from "./PosterArtwork";
import { posterToRenderSpec } from "./posterLayout";
import type { AspectRatio, Festival, FestivalPoster, PosterBrandSettings, PosterTemplate, StyleVariant } from "./types";

vi.mock("@/features/auth/session", () => ({
  useSession: () => ({
    key: (...k: unknown[]) => ["org", ...k],
    me: { user: { id: "u1", is_platform_admin: true } },
    membership: { organization: { id: "o1", name: "Patil Kirana" } },
    can: () => true,
  }),
}));

if (typeof HTMLDialogElement !== "undefined") {
  HTMLDialogElement.prototype.showModal ??= function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close ??= function () {
    this.open = false;
  };
}

const STYLES: StyleVariant[] = ["minimal_ivory", "minimal_noir", "minimal_arch", "minimal_colorfield"];

const FEST: Festival = {
  id: "f1",
  slug: "diwali",
  name: "Diwali",
  name_hi: "दीपावली",
  name_mr: "दिवाळी",
  category: "cultural",
  festival_date: "2026-11-08",
  lead_days: 14,
  days_until: 5,
  motif_key: "diya_mandala",
  default_greeting: "Wishing you a luminous Diwali!",
  default_greeting_hi: "दीपावली की शुभकामनाएँ!",
  default_greeting_mr: "दिवाळीच्या शुभेच्छा!",
  default_offer_headline: "Diwali Mega Savings",
  default_offer_badge: "30% OFF",
  accent_colors: ["#f59e0b", "#b91c1c"],
  is_system: true,
  is_active: true,
  is_custom: false,
  template_count: 4,
};

const TEMPLATES: PosterTemplate[] = STYLES.map((variant, idx) => ({
  id: `t-${idx + 1}`,
  festival: FEST.id,
  festival_name: FEST.name,
  festival_slug: FEST.slug,
  slug: `diwali-${variant}`,
  name: `Style ${idx + 1}`,
  subtitle: `Diwali · ${variant}`,
  style_variant: variant,
  tier: idx % 2 === 0 ? "signature" : "premium",
  aspect_ratio: "1:1",
  design_tokens: {
    bgStart: "#3f0715",
    bgEnd: "#140207",
    surface: "#531020",
    accent: "#f6c453",
    secondary: "#fb7185",
    text: "#fff8eb",
    muted: "#f7d9b4",
    badgeBg: "#f6c453",
    badgeText: "#2b050f",
    motifKey: "diya_mandala",
    dark: idx !== 2,
  },
  default_headline: "Happy Diwali",
  default_subheadline: "Wishing you prosperity!",
  default_offer_text: "Flat 30% Off Festive Picks",
  default_offer_badge: "30% OFF",
  default_cta_text: "Shop Now",
  is_system: true,
  is_published: true,
  is_custom: false,
  sort_order: idx + 1,
}));

const POSTERS: FestivalPoster[] = [
  {
    id: "p1",
    scope: "organization",
    organization: "o1",
    festival: FEST.id,
    festival_name: FEST.name,
    festival_name_hi: FEST.name_hi,
    festival_name_mr: FEST.name_mr,
    festival_slug: FEST.slug,
    festival_date: FEST.festival_date,
    festival_motif: FEST.motif_key,
    days_until: 5,
    template: TEMPLATES[0].id,
    template_name: TEMPLATES[0].name,
    style_variant: TEMPLATES[0].style_variant,
    design_tokens: TEMPLATES[0].design_tokens,
    title: "Diwali — Style 1",
    brand_name: "Patil Kirana",
    tagline: "Fresh Groceries Daily",
    headline: "Happy Diwali",
    subheadline: "Wishing you joy & prosperity!",
    offer_badge: "30% OFF",
    offer_text: "Flat 30% Off Dry Fruits",
    cta_text: "Visit Us",
    phone: "+91 98765 43210",
    address: "Pune",
    website: "/shop/patil",
    aspect_ratio: "1:1",
    custom_tokens: {},
    has_logo: false,
    has_rendered_image: false,
    is_auto_created: true,
    is_customized: false,
    status: "ready",
    last_whatsapp_template: null,
    created_at: "2026-11-01T00:00:00Z",
    updated_at: "2026-11-01T00:00:00Z",
  },
];

const SETTINGS: PosterBrandSettings = {
  id: "s1",
  scope: "organization",
  organization: "o1",
  brand_name: "Patil Kirana",
  tagline: "Fresh Groceries Daily",
  phone: "+91 98765 43210",
  email: "",
  address: "Pune",
  website: "/shop/patil",
  primary_color: "#b0161d",
  accent_color: "#f59e0b",
  has_logo: false,
  auto_create_enabled: true,
  auto_days_before: 15,
  default_aspect_ratio: "1:1",
  updated_at: "2026-11-01T00:00:00Z",
};

function wrap(ui: React.ReactNode) {
  return render(
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <ToastProvider>{ui}</ToastProvider>
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

describe("PosterArtwork", () => {
  it.each(STYLES)("renders %s style cleanly", (variant) => {
    const tpl = TEMPLATES.find((t) => t.style_variant === variant)!;
    const spec = posterToRenderSpec(POSTERS[0], { templateOverride: tpl });
    const { container } = render(<PosterArtwork spec={spec} />);
    expect(container.querySelector("svg")).toBeInTheDocument();
    // Greetings are set as a small italic "Happy" over a large "Diwali"
    expect(screen.getByText("Happy")).toBeInTheDocument();
    expect(screen.getAllByText("Diwali").length).toBeGreaterThan(0);
  });

  it.each<AspectRatio>(["1:1", "9:16", "1.91:1"])("renders aspect ratio %s with correct viewBox", (ratio) => {
    const spec = posterToRenderSpec(POSTERS[0], { aspectOverride: ratio });
    const { container } = render(<PosterArtwork spec={spec} />);
    const svg = container.querySelector("svg");
    const expected = ratio === "9:16" ? "0 0 1080 1920" : ratio === "1.91:1" ? "0 0 1200 628" : "0 0 1080 1080";
    expect(svg?.getAttribute("viewBox")).toBe(expected);
  });
});

describe("FestivalPostersWorkspace & PlatformPosters", () => {
  beforeEach(() => {
    globalThis.fetch = vi.fn(async (input) => {
      const url = String(input);
      if (url.includes("/festivals/")) return new Response(JSON.stringify([FEST]), { status: 200 });
      if (url.includes("/templates/")) return new Response(JSON.stringify(TEMPLATES), { status: 200 });
      if (url.includes("/items/")) return new Response(JSON.stringify(POSTERS), { status: 200 });
      if (url.includes("/settings/")) return new Response(JSON.stringify(SETTINGS), { status: 200 });
      if (url.includes("/platform/organizations/")) {
        return new Response(JSON.stringify({ results: [{ id: "o1", name: "Patil Kirana", slug: "patil" }] }), { status: 200 });
      }
      return new Response("{}", { status: 200 });
    }) as typeof fetch;
  });

  it("shows auto-created posters and every template for a festival", async () => {
    wrap(<FestivalPostersWorkspace scope="organization" />);
    expect(await screen.findByText("Ready for Diwali")).toBeInTheDocument();
    expect(screen.getByText("Auto-created (1)")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: "Templates (4)" }));
    expect(await screen.findByText("Style 4")).toBeInTheDocument();
    expect(screen.getByText("4 premium templates")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: /Offer templates/i }));
    expect(await screen.findByText("Flash Sale 50% OFF")).toBeInTheDocument();
    expect(screen.getByText("Buy 1 Get 1 Free")).toBeInTheDocument();
    expect(screen.getByText("VIP Scan & Save QR")).toBeInTheDocument();
  });

  it("renders Super Admin PlatformPosters with Sharp ERP & Business target switcher", async () => {
    wrap(<PlatformPosters />);
    expect(await screen.findByText("Brand preview & auto-generation target")).toBeInTheDocument();
    expect(await screen.findByText("Ready for Diwali")).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Sharp ERP (Platform brand)" })).toBeInTheDocument();
  });

  it("opens the advanced 3-pane studio with pro themes, design controls, and safe guides", async () => {
    wrap(<FestivalPostersWorkspace scope="organization" />);
    const btn = await screen.findByRole("button", { name: "Customize & Canva Studio" });
    fireEvent.click(btn);

    expect(await screen.findByText("Pro themes")).toBeInTheDocument();
    fireEvent.click(screen.getByText("Pro themes"));
    expect(await screen.findByText("Obsidian Champagne")).toBeInTheDocument();

    fireEvent.click(screen.getByText("Design"));
    expect(screen.getByText("Layers & effects")).toBeInTheDocument();

    fireEvent.click(screen.getByTitle("Guides"));
    expect(await screen.findByText("SAFE ZONE")).toBeInTheDocument();
  });
});
