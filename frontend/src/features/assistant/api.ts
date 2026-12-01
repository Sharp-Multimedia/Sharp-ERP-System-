import { api } from "@/lib/api";

export interface AssistantMetric {
  label: string;
  value: string;
}

export interface AssistantItem {
  title: string;
  detail: string;
  value: string;
}

export interface AssistantAction {
  label: string;
  to: string;
}

export interface AssistantChart {
  type: "bar" | "line";
  title: string;
  unit: string;
  points: { label: string; value: number }[];
}

export interface AssistantResponse {
  intent: string;
  language: "en" | "hi" | "mr";
  answer: string;
  spoken: string;
  metrics: AssistantMetric[];
  items: AssistantItem[];
  actions: AssistantAction[];
  suggestions: string[];
  /** Sharp Intelligence engine extras */
  chart?: AssistantChart | null;
  /** Plain sentences describing exactly which records were counted. */
  sources?: string[];
  period?: { label: string; start: string; end: string } | null;
  conversation?: string;
}

const ASK_URL = "/intelligence/assistant/ask/";

export function askAssistant(body: {
  message: string;
  language?: string;
  store?: string | null;
  conversation?: string | null;
}): Promise<AssistantResponse> {
  return api<AssistantResponse>(ASK_URL, {
    method: "POST",
    body: {
      message: body.message,
      language: body.language?.slice(0, 2) || "en",
      ...(body.store ? { store: body.store } : {}),
      ...(body.conversation ? { conversation: body.conversation } : {}),
    },
  });
}

export function fetchSuggestions(language?: string): Promise<{ suggestions: string[] }> {
  return api<{ suggestions: string[] }>(ASK_URL, {
    query: { language: language?.slice(0, 2) || "en" },
  });
}
