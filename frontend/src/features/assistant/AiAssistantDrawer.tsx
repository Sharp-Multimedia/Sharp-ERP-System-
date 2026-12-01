import { useMutation } from "@tanstack/react-query";
import { ArrowRight, Globe, Mic, MicOff, RotateCcw, Send, Sparkles, Volume2, VolumeX, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";

import { useSession } from "@/features/auth/session";
import { errorMessage } from "@/components/ui/States";
import { cn } from "@/lib/cn";

import { askAssistant, type AssistantChart, type AssistantResponse } from "./api";
import {
  getDefaultVoiceForLang,
  getVoicesForLang,
  isVoiceInputSupported,
  isVoiceOutputSupported,
  resolveSpeechLang,
  speakText,
  startVoiceListening,
  stopSpeaking,
  type SpeechLangChoice,
} from "./speech";

const VOICE_LANG_KEY = "sharp.ai.voiceLang";
const VOICE_URI_KEY = "sharp.ai.voiceUri";

function readStoredVoiceLang(): SpeechLangChoice {
  try {
    const raw = window.localStorage.getItem(VOICE_LANG_KEY);
    if (raw === "en" || raw === "hi" || raw === "mr" || raw === "auto") return raw;
  } catch {
    /* ignore storage failures */
  }
  return "auto";
}

function readStoredVoiceUri(): string {
  try {
    return window.localStorage.getItem(VOICE_URI_KEY) ?? "";
  } catch {
    return "";
  }
}

interface ChatTurn {
  id: string;
  role: "user" | "assistant";
  text: string;
  viaVoice?: boolean;
  reply?: AssistantResponse;
  error?: boolean;
}

interface AiAssistantDrawerProps {
  open: boolean;
  onClose: () => void;
  autoListenKey?: number;
}

export function AiAssistantDrawer({ open, onClose, autoListenKey = 0 }: AiAssistantDrawerProps) {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const session = useSession();

  const [messages, setMessages] = useState<ChatTurn[]>([]);
  const [input, setInput] = useState("");
  const [listening, setListening] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [autoSpeak, setAutoSpeak] = useState(true);
  const [speechLang, setSpeechLang] = useState<SpeechLangChoice>(readStoredVoiceLang);
  const [voiceUri, setVoiceUri] = useState<string>(readStoredVoiceUri);

  const effectiveLang = resolveSpeechLang(speechLang, i18n.language);
  const [voices, setVoices] = useState(() => getVoicesForLang(effectiveLang));
  const [defaultVoice, setDefaultVoice] = useState(() => getDefaultVoiceForLang(effectiveLang));

  const stopRecRef = useRef<(() => void) | null>(null);
  const feedEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const lastAutoListenRef = useRef(0);
  // Follow-up questions continue the same saved conversation.
  const conversationRef = useRef<string | null>(null);

  useEffect(() => {
    const refresh = () => {
      setVoices(getVoicesForLang(effectiveLang));
      setDefaultVoice(getDefaultVoiceForLang(effectiveLang));
    };
    refresh();
    if (!isVoiceOutputSupported()) return;
    const synth = window.speechSynthesis;
    synth.addEventListener?.("voiceschanged", refresh);
    return () => synth.removeEventListener?.("voiceschanged", refresh);
  }, [effectiveLang]);

  const selectSpeechLang = useCallback((next: SpeechLangChoice) => {
    setSpeechLang(next);
    setVoiceUri("");
    try {
      window.localStorage.setItem(VOICE_LANG_KEY, next);
      window.localStorage.removeItem(VOICE_URI_KEY);
    } catch {
      /* ignore */
    }
  }, []);

  const selectVoiceUri = useCallback((uri: string) => {
    setVoiceUri(uri);
    try {
      if (uri) window.localStorage.setItem(VOICE_URI_KEY, uri);
      else window.localStorage.removeItem(VOICE_URI_KEY);
    } catch {
      /* ignore */
    }
  }, []);

  const promptT = i18n.getFixedT(effectiveLang);
  const starterPrompts = [
    promptT("assistant.prompts.todaySales"),
    promptT("assistant.prompts.weekProfit"),
    promptT("assistant.prompts.lowStock"),
    promptT("assistant.prompts.topItems"),
    promptT("assistant.prompts.customerDues"),
    promptT("assistant.prompts.staffToday"),
  ];

  const askMutation = useMutation({
    mutationFn: (vars: { question: string; viaVoice: boolean }) =>
      askAssistant({
        message: vars.question,
        language: effectiveLang,
        store: session.store?.id ?? null,
        conversation: conversationRef.current,
      }),
    onSuccess: (data, vars) => {
      if (data.conversation) conversationRef.current = data.conversation;
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: "assistant",
          text: data.answer,
          reply: data,
        },
      ]);
      if (autoSpeak || vars.viaVoice) {
        speakText(data.spoken || data.answer, data.language || effectiveLang, voiceUri || undefined);
      }
    },
    onError: (err) => {
      setMessages((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: "assistant",
          text: errorMessage(err, t),
          error: true,
        },
      ]);
    },
  });

  const submitQuestion = useCallback(
    (rawText: string, viaVoice = false) => {
      const q = rawText.trim();
      if (!q || askMutation.isPending) return;
      setVoiceError(null);
      setInput("");
      setMessages((prev) => [...prev, { id: `u-${Date.now()}`, role: "user", text: q, viaVoice }]);
      askMutation.mutate({ question: q, viaVoice });
    },
    [askMutation],
  );

  const stopListening = useCallback(() => {
    stopRecRef.current?.();
    stopRecRef.current = null;
    setListening(false);
  }, []);

  const toggleVoice = useCallback(() => {
    if (listening) {
      stopListening();
      return;
    }
    if (!isVoiceInputSupported()) {
      setVoiceError(t("assistant.voiceUnsupported"));
      return;
    }
    stopSpeaking();
    setVoiceError(null);
    setListening(true);
    stopRecRef.current = startVoiceListening({
      lang: effectiveLang,
      onInterim: (txt) => setInput(txt),
      onFinal: (txt) => {
        setListening(false);
        stopRecRef.current = null;
        submitQuestion(txt, true);
      },
      onError: (code) => {
        setListening(false);
        stopRecRef.current = null;
        if (code !== "aborted") {
          setVoiceError(code === "not-allowed" ? t("assistant.micPermission") : t("assistant.voiceRetry"));
        }
      },
      onEnd: () => {
        setListening(false);
        stopRecRef.current = null;
      },
    });
  }, [effectiveLang, listening, stopListening, submitQuestion, t]);

  useEffect(() => {
    if (open) {
      inputRef.current?.focus();
    } else {
      stopListening();
      stopSpeaking();
    }
  }, [open, stopListening]);

  useEffect(() => {
    if (open && autoListenKey > 0 && autoListenKey !== lastAutoListenRef.current) {
      lastAutoListenRef.current = autoListenKey;
      toggleVoice();
    }
  }, [autoListenKey, open, toggleVoice]);

  useEffect(() => {
    feedEndRef.current?.scrollIntoView?.({ behavior: "smooth" });
  }, [messages, askMutation.isPending]);

  if (!open) return null;

  const lastSuggestions =
    [...messages].reverse().find((m) => m.role === "assistant" && m.reply?.suggestions?.length)?.reply?.suggestions ??
    starterPrompts;

  return (
    <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true" aria-label={t("assistant.title")}>
      {/* Backdrop */}
      <div className="fixed inset-0 bg-ink/35 backdrop-blur-[1px]" onClick={onClose} aria-hidden />

      {/* Slide-over Panel */}
      <section className="relative z-10 flex h-full w-full max-w-md flex-col border-l border-line bg-white shadow-2xl">
        {/* Header */}
        <header className="flex items-center justify-between gap-2 border-b border-line bg-white px-4 py-3">
          <div className="flex items-center gap-2.5">
            <span className="grid size-9 place-items-center rounded-xl bg-brand-700 text-white shadow-sm">
              <Sparkles className="size-4" />
            </span>
            <div>
              <h2 className="text-sm font-bold text-ink">{t("assistant.title")}</h2>
              <p className="text-[11px] text-muted">{t("assistant.subtitle")}</p>
            </div>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => {
                if (autoSpeak) stopSpeaking();
                setAutoSpeak((v) => !v);
              }}
              title={autoSpeak ? t("assistant.voiceOn") : t("assistant.voiceOff")}
              aria-label={autoSpeak ? t("assistant.voiceOn") : t("assistant.voiceOff")}
              className={cn(
                "rounded-md p-2 transition-colors",
                autoSpeak ? "bg-brand-50 text-brand-700" : "text-muted hover:bg-surface",
              )}
            >
              {autoSpeak ? <Volume2 className="size-4" /> : <VolumeX className="size-4" />}
            </button>
            {messages.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  stopSpeaking();
                  setMessages([]);
                  conversationRef.current = null;
                }}
                title={t("assistant.clear")}
                aria-label={t("assistant.clear")}
                className="rounded-md p-2 text-muted hover:bg-surface hover:text-ink"
              >
                <RotateCcw className="size-4" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label={t("common.close")}
              className="rounded-md p-2 text-muted hover:bg-surface hover:text-ink"
            >
              <X className="size-4" />
            </button>
          </div>
        </header>

        {/* Speech & Sound Language Selector */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-surface/60 px-4 py-2">
          <div className="flex flex-wrap items-center gap-1" role="group" aria-label={t("assistant.voiceLang")}>
            <Globe className="size-3.5 shrink-0 text-muted" />
            <span className="mr-0.5 text-[11px] font-medium text-muted">{t("assistant.voiceLang")}:</span>
            {(
              [
                { code: "auto", label: t("assistant.voiceLangAuto") },
                { code: "en", label: "English" },
                { code: "hi", label: "हिन्दी" },
                { code: "mr", label: "मराठी" },
              ] as const
            ).map((opt) => {
              const active = speechLang === opt.code;
              return (
                <button
                  key={opt.code}
                  type="button"
                  aria-pressed={active}
                  onClick={() => selectSpeechLang(opt.code)}
                  className={cn(
                    "rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors",
                    active
                      ? "bg-brand-600 text-white"
                      : "bg-white text-ink ring-1 ring-line hover:bg-brand-50 hover:text-brand-700",
                  )}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
          {voices.length > 0 && (
            <select
              value={voiceUri}
              onChange={(e) => selectVoiceUri(e.target.value)}
              aria-label={t("assistant.voicePick")}
              className="max-w-[180px] truncate rounded-md border border-line bg-white px-2 py-0.5 text-[11px] text-ink focus:border-brand-500 focus:outline-none"
            >
              <option value="">
                {defaultVoice ? `${t("assistant.voiceDefault")} · ${defaultVoice.name}` : t("assistant.voiceDefault")}
              </option>
              {voices.map((v) => (
                <option key={v.uri} value={v.uri}>
                  {v.name} ({v.lang})
                </option>
              ))}
            </select>
          )}
        </div>

        {/* Chat Stream */}
        <div className="flex-1 space-y-4 overflow-y-auto bg-surface/50 p-4">
          {messages.length === 0 ? (
            <div className="space-y-4 py-3">
              <div className="rounded-xl border border-brand-200 bg-white p-4 shadow-xs">
                <p className="text-sm font-semibold text-ink">{t("assistant.welcomeTitle")}</p>
                <p className="mt-1 text-xs leading-relaxed text-muted">{t("assistant.welcomeHint")}</p>
              </div>
              <div className="space-y-2">
                <p className="text-[11px] font-semibold tracking-wide text-muted uppercase">{t("assistant.tryAsking")}</p>
                <div className="flex flex-wrap gap-1.5">
                  {starterPrompts.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => submitQuestion(prompt)}
                      className="rounded-full border border-line bg-white px-3 py-1.5 text-left text-xs font-medium text-ink transition hover:border-brand-400 hover:bg-brand-50/40"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            messages.map((msg) => (
              <div key={msg.id} className={cn("flex flex-col gap-2", msg.role === "user" ? "items-end" : "items-start")}>
                <div
                  className={cn(
                    "max-w-[90%] rounded-2xl px-3.5 py-2.5 text-[13px] leading-relaxed shadow-xs",
                    msg.role === "user"
                      ? "rounded-br-sm bg-brand-700 text-white"
                      : msg.error
                        ? "rounded-bl-sm border border-danger-200 bg-danger-50 text-danger-800"
                        : "rounded-bl-sm border border-line bg-white text-ink",
                  )}
                >
                  <div className="flex items-start gap-2">
                    {msg.viaVoice && <Mic className="mt-0.5 size-3.5 shrink-0 opacity-80" />}
                    <p>{msg.text}</p>
                  </div>

                  {/* Structured Metrics Grid */}
                  {msg.reply && msg.reply.metrics.length > 0 && (
                    <div className="mt-2.5 grid grid-cols-2 gap-1.5 border-t border-line pt-2.5">
                      {msg.reply.metrics.map((m, idx) => (
                        <div key={idx} className="rounded-lg bg-surface px-2.5 py-1.5">
                          <p className="truncate text-[10px] font-medium text-muted uppercase">{m.label}</p>
                          <p className="truncate text-xs font-bold text-ink">{m.value}</p>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Breakdown List */}
                  {msg.reply && msg.reply.items.length > 0 && (
                    <ul className="mt-2.5 divide-y divide-line rounded-lg border border-line bg-surface/60 text-xs">
                      {msg.reply.items.map((it, idx) => (
                        <li key={idx} className="flex items-center justify-between gap-2 px-2.5 py-1.5">
                          <div className="min-w-0">
                            <p className="truncate font-semibold text-ink">{it.title}</p>
                            {it.detail && <p className="truncate text-[10px] text-muted">{it.detail}</p>}
                          </div>
                          <span className="shrink-0 font-bold text-brand-700">{it.value}</span>
                        </li>
                      ))}
                    </ul>
                  )}

                  {msg.reply?.chart && msg.reply.chart.points.length > 1 && <MiniChart chart={msg.reply.chart} />}

                  {msg.reply?.sources && msg.reply.sources.length > 0 && (
                    <details className="mt-2 text-[10.5px] text-muted">
                      <summary className="cursor-pointer select-none font-medium hover:text-ink">
                        {t("assistant.howCalculated")}{msg.reply.period ? ` · ${msg.reply.period.label}` : ""}
                      </summary>
                      <ul className="mt-1 list-disc space-y-0.5 pl-4">
                        {msg.reply.sources.map((s) => <li key={s}>{s}</li>)}
                      </ul>
                    </details>
                  )}

                  {/* Actions & Replay Speech */}
                  {msg.reply && (
                    <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                      {msg.reply.actions.map((act) => (
                        <button
                          key={act.to}
                          type="button"
                          onClick={() => {
                            navigate(act.to);
                            onClose();
                          }}
                          className="inline-flex items-center gap-1 rounded-md border border-brand-200 bg-brand-50 px-2 py-1 text-[11px] font-semibold text-brand-800 hover:bg-brand-100"
                        >
                          {act.label}
                          <ArrowRight className="size-3" />
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() =>
                          speakText(msg.reply!.spoken || msg.text, msg.reply!.language || effectiveLang, voiceUri || undefined)
                        }
                        className="ml-auto inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] text-muted hover:bg-surface hover:text-ink"
                        aria-label={t("assistant.listenReply")}
                      >
                        <Volume2 className="size-3.5" />
                        {t("assistant.listenReply")}
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ))
          )}

          {askMutation.isPending && (
            <div className="flex items-center gap-2 rounded-xl border border-line bg-white px-3.5 py-2.5 text-xs text-muted shadow-xs">
              <Sparkles className="size-3.5 animate-pulse text-brand-700" />
              <span>{t("assistant.thinking")}</span>
            </div>
          )}

          <div ref={feedEndRef} />
        </div>

        {/* Follow-up Suggestion Chips */}
        {messages.length > 0 && !askMutation.isPending && (
          <div className="flex gap-1.5 overflow-x-auto border-t border-line bg-white px-3 py-2">
            {lastSuggestions.slice(0, 4).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => submitQuestion(s)}
                className="shrink-0 rounded-full border border-line bg-surface px-2.5 py-1 text-[11px] font-medium text-ink hover:border-brand-400 hover:bg-brand-50/40"
              >
                {s}
              </button>
            ))}
          </div>
        )}

        {/* Composer */}
        <footer className="border-t border-line bg-white p-3">
          {listening && (
            <div className="mb-2 flex items-center justify-between rounded-lg bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-700">
              <span className="flex items-center gap-2">
                <span className="size-2 animate-ping rounded-full bg-red-600" />
                {t("assistant.listeningHint")}
              </span>
              <button type="button" onClick={stopListening} className="underline">
                {t("assistant.stopListening")}
              </button>
            </div>
          )}

          {voiceError && (
            <p className="mb-2 rounded-md bg-amber-50 px-2.5 py-1 text-[11px] text-amber-800">{voiceError}</p>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              submitQuestion(input, false);
            }}
            className="flex items-center gap-2"
          >
            <button
              type="button"
              onClick={toggleVoice}
              title={listening ? t("assistant.stopListening") : t("assistant.tapToSpeak")}
              aria-label={listening ? t("assistant.stopListening") : t("assistant.tapToSpeak")}
              className={cn(
                "grid size-10 shrink-0 place-items-center rounded-xl border transition-all",
                listening
                  ? "border-red-600 bg-red-600 text-white shadow-md"
                  : "border-line bg-surface text-ink hover:border-brand-400 hover:bg-brand-50 hover:text-brand-700",
              )}
            >
              {listening ? <MicOff className="size-4" /> : <Mic className="size-4" />}
            </button>

            <input
              ref={inputRef}
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={t("assistant.inputPh")}
              className="h-10 min-w-0 flex-1 rounded-xl border border-line bg-surface px-3 text-sm text-ink focus:border-brand-500 focus:bg-white focus:outline-none"
            />

            <button
              type="submit"
              disabled={!input.trim() || askMutation.isPending}
              aria-label={t("assistant.send")}
              className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand-700 text-white transition hover:bg-brand-800 disabled:opacity-40"
            >
              <Send className="size-4" />
            </button>
          </form>
        </footer>
      </section>
    </div>
  );
}

/** Small bar chart for an answer (sales per day, top products, monthly trend). */
function MiniChart({ chart }: { chart: AssistantChart }) {
  const max = Math.max(...chart.points.map((p) => p.value), 0) || 1;
  const fmt = (v: number) =>
    chart.unit === "₹" ? `₹${Math.round(v).toLocaleString("en-IN")}` : v.toLocaleString("en-IN", { maximumFractionDigits: 2 });
  return (
    <figure className="mt-2.5 rounded-lg border border-line bg-surface/60 p-2.5">
      <figcaption className="mb-1.5 text-[10.5px] font-semibold text-muted uppercase">{chart.title}</figcaption>
      <div className="flex h-24 items-end gap-1" role="img" aria-label={chart.title}>
        {chart.points.map((p, i) => (
          <div key={i} className="flex h-full min-w-0 flex-1 flex-col items-center gap-1" title={`${p.label}: ${fmt(p.value)}`}>
            {/* The bar area takes the column's height, so the percentage has something to be a percentage of. */}
            <div className="flex w-full flex-1 items-end">
              <div className="w-full rounded-t bg-brand-600/85" style={{ height: `${Math.max(3, (p.value / max) * 100)}%` }} />
            </div>
            <span className="w-full truncate text-center text-[9px] text-muted">{p.label}</span>
          </div>
        ))}
      </div>
    </figure>
  );
}
