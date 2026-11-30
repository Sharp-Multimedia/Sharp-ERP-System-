import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";

import "@/i18n";

import { InboxTab } from "./inbox";

vi.mock("@/features/auth/session", () => ({
  useSession: () => ({
    key: (...k: unknown[]) => ["org", ...k],
    me: { user: { id: "u1", is_platform_admin: false } },
    membership: { organization: { name: "Shop" } },
    can: () => true,
  }),
}));
vi.mock("@/components/ui/Toast", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn() }) }));

const conv = {
  id: "c1", phone: "+919970539363", name: "prajwal warkhade", customer: "x", customer_name: "prajwal warkhade", status: "open",
  assigned_to: null, assigned_name: "", last_message_at: "2026-11-16T15:46:50.536979+05:30",
  last_message_preview: "*Order confirmed*", last_inbound_at: null, unread_count: 0, window_open: false, window_ends_at: null,
};
const msgs = [{ id: 1, direction: "out", kind: "template", body: "*Order confirmed*\nHi", status: "sent", error: "", sent_by: "", created_at: "2026-11-16T15:46:50+05:30" }];

// Like newer browsers, return a Promise: the screen must not hand it to React as an effect cleanup.
Element.prototype.scrollIntoView = vi.fn(() => Promise.resolve()) as unknown as typeof Element.prototype.scrollIntoView;
it("opens a chat when its name is clicked", async () => {
  globalThis.fetch = vi.fn(async (url: RequestInfo | URL) => {
    const u = String(url);
    const body = u.includes("/messages/") ? msgs : u.includes("/counts/") ? { open: 1, unread: 0, mine: 0 } : u.includes("/templates/") ? [] : { results: [conv] };
    return new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
  }) as typeof fetch;
  render(<QueryClientProvider client={new QueryClient()}><InboxTab apiReady onSetup={() => {}} /></QueryClientProvider>);
  fireEvent.click(await screen.findByText("prajwal warkhade"));
  // the conversation opens with its messages and, outside the 24h window, the template button
  // *bold* is shown the WhatsApp way
  expect(await screen.findByText("Order confirmed", { selector: "strong" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: /Send template/ })).toBeInTheDocument();
});
