import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";

import "@/i18n";

import { OverviewTab } from "./overview";

vi.mock("@/features/auth/session", () => ({
  useSession: () => ({ key: (...k: unknown[]) => ["org", ...k], me: { user: { id: "u1" } }, membership: { organization: { name: "Shop" } } }),
}));

// jsdom has no matchMedia (the count-up animation asks for prefers-reduced-motion)
window.matchMedia ??= ((q: string) => ({ matches: true, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false })) as typeof window.matchMedia;
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

const data = {
  days: 30,
  messages: { sent: 40, delivered: 36, read: 18, failed: 2, received: 9 },
  funnel: { audience: 20, sent: 19, delivered: 18, read: 10, replied: 4 },
  daily: Array.from({ length: 30 }, (_, i) => ({ date: `2026-11-${String(i + 1).padStart(2, "0")}`, sent: i % 5, received: i % 3 })),
  inbox: { open: 3, unread: 1, waiting: 1 },
  contacts: { total: 50, opted_in: 30, opted_out: 2 },
  templates: { approved: 4, pending: 1, rejected: 0 },
  recent_campaigns: [{ id: "c1", name: "Diwali offer", status: "done", created_at: "2026-11-16T10:00:00Z", total: 20, sent: 19, read: 10, replied: 4 }],
};

it("shows the WhatsApp overview numbers", async () => {
  globalThis.fetch = vi.fn(async () => new Response(JSON.stringify(data), { status: 200, headers: { "Content-Type": "application/json" } })) as typeof fetch;
  render(<QueryClientProvider client={new QueryClient()}><OverviewTab onGo={() => {}} onNewCampaign={() => {}} /></QueryClientProvider>);
  expect(await screen.findByText("Campaign funnel")).toBeInTheDocument();
  expect(screen.getByText("36 of 40 sent")).toBeInTheDocument(); // delivered tile
  expect(screen.getByText("Diwali offer")).toBeInTheDocument();
  expect(screen.getByText("Campaign reply rate 21%")).toBeInTheDocument();
});
