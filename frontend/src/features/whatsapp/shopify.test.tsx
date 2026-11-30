import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";

import "@/i18n";

import { ShopifyTab } from "./shopify";

vi.mock("@/features/auth/session", () => ({
  useSession: () => ({ key: (...k: unknown[]) => ["org", ...k], me: { user: { id: "u1" } }, membership: { organization: { name: "Shop" }, stores: [{ id: "s1", name: "Main" }] } }),
}));
vi.mock("@/components/ui/Toast", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn() }) }));

const base = {
  connected: false, shop_domain: "", shop_name: "", store: null, connected_at: null, last_webhook_at: null, last_error: "",
  webhook_url: "http://localhost:5173/api/v1/shopify/webhook/", public_url_ok: false, cart_enabled: true, cart_delay_minutes: 60,
  cart_marketing_only: true, cart_template: null, order_enabled: true, order_template: null, shipped_enabled: true, shipped_template: null,
  stats: { days: 30, abandoned: 3, reminded: 2, recovered: 1, recovered_value: "600.00", orders: 4, orders_value: "2400.00", orders_unmatched: 1, waiting: 1 },
  checkouts: [], orders: [],
  gokwik: { enabled: true, url: "https://x.trycloudflare.com/api/v1/shopify/gokwik/webhook/", header: "X-API-KEY", key: "k123", last_at: null, last_payload: null },
};

function mockApi(shopify: object) {
  globalThis.fetch = vi.fn(async (url: RequestInfo | URL) => {
    const body = String(url).includes("/templates/") ? [] : shopify;
    return new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
  }) as typeof fetch;
}

it("shows the connect form and the public address warning", async () => {
  mockApi(base);
  render(<QueryClientProvider client={new QueryClient()}><ShopifyTab apiReady /></QueryClientProvider>);
  expect(await screen.findByText("Connect your Shopify store")).toBeInTheDocument();
  expect(screen.getByText(/Shopify can.t reach this computer/)).toBeInTheDocument();
});

it("shows automations, stats and orders when connected", async () => {
  mockApi({
    ...base, connected: true, shop_domain: "shuddhayu.myshopify.com", shop_name: "Shuddhayu", public_url_ok: true,
    orders: [{ id: "o1", name: "#1001", customer_name: "Prajwal", phone: "+919970539363", total: "650.00", financial_status: "paid",
      created_at: "2026-11-17T10:00:00Z", matched_items: 1, unmatched_items: [{ title: "Gift box", sku: "BOX-9", quantity: 1 }],
      confirmation_status: "sent", shipped_status: "", error: "", online_order: "SH-1001" }],
  });
  render(<QueryClientProvider client={new QueryClient()}><ShopifyTab apiReady /></QueryClientProvider>);
  expect(await screen.findByText("Shuddhayu")).toBeInTheDocument();
  expect(screen.getByText("Carts recovered")).toBeInTheDocument();
  expect(screen.getAllByText("Abandoned checkout").length).toBeGreaterThan(0);
  expect(screen.getByText(/Not in your catalogue: Gift box \(BOX-9\)/)).toBeInTheDocument();
  expect(screen.getByText(/Create the three ready-made WhatsApp templates/)).toBeInTheDocument();
  expect(screen.getByText("k123")).toBeInTheDocument(); // GoKwik key to paste
});
