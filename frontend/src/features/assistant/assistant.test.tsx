import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";

import "@/i18n";
import { ToastProvider } from "@/components/ui/Toast";

import { AiAssistantDrawer } from "./AiAssistantDrawer";

vi.mock("@/features/auth/session", () => ({
  useSession: () => ({
    me: { user: { id: "u1", full_name: "Owner", email: "o@sharp.in" }, memberships: [] },
    membership: { organization: { id: "o1", name: "Patil Kirana" }, stores: [], all_stores: true },
    store: { id: "s1", name: "Main Store" },
    can: () => true,
  }),
}));

function renderDrawer(open = true) {
  return render(
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <ToastProvider>
          <AiAssistantDrawer open={open} onClose={vi.fn()} />
        </ToastProvider>
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

describe("AiAssistantDrawer voice & text chat", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    const store = new Map<string, string>();
    Object.defineProperty(window, "localStorage", {
      writable: true,
      configurable: true,
      value: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => {
          store.set(k, String(v));
        },
        removeItem: (k: string) => {
          store.delete(k);
        },
        clear: () => {
          store.clear();
        },
      },
    });
    // Mock speechSynthesis cleanly
    Object.defineProperty(window, "speechSynthesis", {
      writable: true,
      value: {
        speak: vi.fn(),
        cancel: vi.fn(),
        getVoices: () => [],
      },
    });
    (globalThis as unknown as { SpeechSynthesisUtterance: unknown }).SpeechSynthesisUtterance = class {
      text: string;
      lang = "en-IN";
      rate = 1;
      voice: unknown = null;
      constructor(t: string) {
        this.text = t;
      }
    };
  });

  it("answers starter prompt and typed questions with KPI metrics and speaks reply", async () => {
    globalThis.fetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          intent: "sales",
          language: "en",
          answer: "Today's sales are ₹4,500.00 across 6 completed bills.",
          spoken: "Today's sales are rupees 4,500.00 across 6 completed bills.",
          metrics: [
            { label: "Today Sales", value: "₹4,500.00" },
            { label: "Bills", value: "6" },
          ],
          items: [],
          actions: [{ label: "View Sales", to: "/sales" }],
          suggestions: ["Top selling products today"],
        }),
        { status: 200 },
      ),
    ) as typeof fetch;

    renderDrawer(true);

    // Click starter prompt "What is today's sale?"
    fireEvent.click(screen.getByRole("button", { name: "What is today's sale?" }));

    expect(await screen.findByText("Today's sales are ₹4,500.00 across 6 completed bills.")).toBeInTheDocument();
    expect(screen.getByText("₹4,500.00")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /View Sales/i })).toBeInTheDocument();
    expect(window.speechSynthesis.speak).toHaveBeenCalled();

    // Type a follow-up message
    const input = screen.getByPlaceholderText(/What is today's sale/i);
    fireEvent.change(input, { target: { value: "how is business?" } });
    fireEvent.submit(input.closest("form")!);
    expect(globalThis.fetch).toHaveBeenCalledTimes(2);
  });

  it("records voice speech via SpeechRecognition and sends transcribed query", async () => {
    let instance: {
      onresult: ((e: unknown) => void) | null;
      onend: (() => void) | null;
      start: () => void;
    } | null = null;

    class MockSpeechRecognition {
      lang = "en-IN";
      interimResults = true;
      maxAlternatives = 1;
      continuous = false;
      onresult: ((e: unknown) => void) | null = null;
      onerror: ((e: unknown) => void) | null = null;
      onend: (() => void) | null = null;
      start() {
        instance = this;
      }
      stop() {}
      abort() {}
    }
    (window as unknown as { SpeechRecognition?: unknown }).SpeechRecognition = MockSpeechRecognition;

    globalThis.fetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          intent: "low_stock",
          language: "en",
          answer: "2 items are low on stock.",
          spoken: "2 items are low on stock.",
          metrics: [{ label: "Low Stock Items", value: "2" }],
          items: [{ title: "Groundnut Oil", detail: "Main Store · Min 20", value: "4 ltr" }],
          actions: [{ label: "Reorder Stock", to: "/reorder" }],
          suggestions: [],
        }),
        { status: 200 },
      ),
    ) as typeof fetch;

    renderDrawer(true);
    fireEvent.click(screen.getByRole("button", { name: "Tap to speak" }));
    expect(screen.getByText(/Listening\.\.\. speak your question/i)).toBeInTheDocument();

    // Simulate browser speech result event
    instance!.onresult!({
      results: [{ isFinal: true, 0: { transcript: "which items are low on stock" } }],
    });

    expect(await screen.findByText("2 items are low on stock.")).toBeInTheDocument();
    expect(screen.getByText("Groundnut Oil")).toBeInTheDocument();
  });

  it("lets user pick speech & sound language independently with voice fallback and persistence", async () => {
    const speakMock = vi.fn();
    const enVoice = { voiceURI: "en-in-1", name: "Rishi", lang: "en-IN" };
    const hiVoice = { voiceURI: "hi-in-1", name: "Lekha", lang: "hi-IN" };
    Object.defineProperty(window, "speechSynthesis", {
      writable: true,
      value: {
        speak: speakMock,
        cancel: vi.fn(),
        getVoices: () => [enVoice, hiVoice],
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      },
    });

    let recLang = "";
    class LangAwareRecognition {
      lang = "en-IN";
      interimResults = true;
      maxAlternatives = 1;
      continuous = false;
      onresult: ((e: unknown) => void) | null = null;
      onerror: ((e: unknown) => void) | null = null;
      onend: (() => void) | null = null;
      start() {
        recLang = this.lang;
      }
      stop() {}
      abort() {}
    }
    (window as unknown as { SpeechRecognition?: unknown }).SpeechRecognition = LangAwareRecognition;

    const sentPayloads: Array<{ message: string; language?: string }> = [];
    globalThis.fetch = vi.fn(async (url, init) => {
      if (!String(url).includes("/intelligence/assistant/ask/")) {
        return new Response("{}", { status: 200 });
      }
      const body = JSON.parse(String(init?.body ?? "{}")) as { message: string; language?: string };
      sentPayloads.push(body);
      return new Response(
        JSON.stringify({
          intent: "sales",
          language: body.language ?? "en",
          answer: "आज की कुल बिक्री ₹4,500.00 है।",
          spoken: "आज की कुल बिक्री 4,500 रुपये है।",
          metrics: [],
          items: [],
          actions: [],
          suggestions: [],
        }),
        { status: 200 },
      );
    }) as typeof fetch;

    renderDrawer(true);

    // Switch Speech language to Hindi
    fireEvent.click(screen.getByRole("button", { name: "हिन्दी" }));
    expect(window.localStorage.getItem("sharp.ai.voiceLang")).toBe("hi");

    // Starter prompts adapt immediately to selected speech language
    const hiPrompt = await screen.findByRole("button", { name: "आज की बिक्री कितनी है?" });

    // Filtered browser voice selector lists the Hindi voice
    const voiceSelect = screen.getByLabelText("Select voice") as HTMLSelectElement;
    expect(Array.from(voiceSelect.options).map((o) => o.value)).toEqual(["", "hi-in-1"]);
    fireEvent.change(voiceSelect, { target: { value: "hi-in-1" } });
    expect(window.localStorage.getItem("sharp.ai.voiceUri")).toBe("hi-in-1");

    // Tapping mic uses hi-IN locale for voice recognition
    fireEvent.click(screen.getByRole("button", { name: "Tap to speak" }));
    expect(recLang).toBe("hi-IN");
    fireEvent.click(screen.getAllByRole("button", { name: "Stop listening" })[0]!);

    // Asking sends language="hi" and speaks response using selected Hindi voice
    fireEvent.click(hiPrompt);
    expect(await screen.findByText("आज की कुल बिक्री ₹4,500.00 है।")).toBeInTheDocument();
    expect(sentPayloads[0]?.language).toBe("hi");
    const lastUtt = speakMock.mock.calls.at(-1)?.[0] as { lang: string; voice: unknown };
    expect(lastUtt.lang).toBe("hi-IN");
    expect(lastUtt.voice).toBe(hiVoice);

    // Switching to Marathi adapts prompts to Marathi & keeps Hindi voice fallback when mr-IN TTS isn't installed
    fireEvent.click(screen.getByRole("button", { name: "मराठी" }));
    expect(await screen.findByRole("button", { name: "आजची विक्री किती झाली?" })).toBeInTheDocument();
    const mrVoiceSelect = screen.getByLabelText("Select voice") as HTMLSelectElement;
    expect(Array.from(mrVoiceSelect.options).map((o) => o.value)).toEqual(["", "hi-in-1"]);
  });

  it("prefers Microsoft Ravi - English (India) as the default English voice over David/Heera", async () => {
    const speakMock = vi.fn();
    const david = { voiceURI: "david", name: "Microsoft David - English (United States)", lang: "en-US" };
    const heera = { voiceURI: "heera", name: "Microsoft Heera - English (India)", lang: "en-IN" };
    const ravi = { voiceURI: "ravi", name: "Microsoft Ravi - English (India)", lang: "en-IN" };
    Object.defineProperty(window, "speechSynthesis", {
      writable: true,
      value: {
        speak: speakMock,
        cancel: vi.fn(),
        getVoices: () => [david, heera, ravi],
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      },
    });

    globalThis.fetch = vi.fn(async (url) => {
      if (!String(url).includes("/intelligence/assistant/ask/")) {
        return new Response("{}", { status: 200 });
      }
      return new Response(
        JSON.stringify({
          intent: "sales",
          language: "en",
          answer: "Today sales are ₹1,200.",
          spoken: "Today sales are rupees 1,200.",
          metrics: [],
          items: [],
          actions: [],
          suggestions: [],
        }),
        { status: 200 },
      );
    }) as typeof fetch;

    renderDrawer(true);

    // Voice selector ranks Microsoft Ravi first and labels the default option accordingly
    const voiceSelect = screen.getByLabelText("Select voice") as HTMLSelectElement;
    expect(Array.from(voiceSelect.options).map((o) => o.value)).toEqual(["", "ravi", "heera", "david"]);
    expect(voiceSelect.options[0]?.textContent).toContain("Microsoft Ravi");

    // Asking with default voice speaks with Microsoft Ravi
    fireEvent.click(screen.getByRole("button", { name: "What is today's sale?" }));
    expect(await screen.findByText("Today sales are ₹1,200.")).toBeInTheDocument();
    const lastUtt = speakMock.mock.calls.at(-1)?.[0] as { voice: unknown; lang: string };
    expect(lastUtt.voice).toBe(ravi);
    expect(lastUtt.lang).toBe("en-IN");
  });
});
