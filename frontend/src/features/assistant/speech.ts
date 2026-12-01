/**
 * Browser Web Speech API wrapper for bilingual/trilingual voice input (SpeechRecognition)
 * and voice readout (SpeechSynthesis) across English, Hindi, and Marathi (India locales).
 */

export type SpeechLangChoice = "auto" | "en" | "hi" | "mr";

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike extends Event {
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionErrorEventLike extends Event {
  error: string;
}

interface SpeechRecognitionLike extends EventTarget {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  continuous: boolean;
  onresult: ((e: SpeechRecognitionEventLike) => void) | null;
  onerror: ((e: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechCtor = new () => SpeechRecognitionLike;

function recognitionCtor(): SpeechCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechCtor;
    webkitSpeechRecognition?: SpeechCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function isVoiceInputSupported(): boolean {
  return recognitionCtor() !== null;
}

export function isVoiceOutputSupported(): boolean {
  return typeof window !== "undefined" && typeof window.speechSynthesis !== "undefined" && typeof SpeechSynthesisUtterance !== "undefined";
}

export function speechLocaleFor(lang?: string): string {
  const short = (lang || "en").slice(0, 2).toLowerCase();
  if (short === "hi") return "hi-IN";
  if (short === "mr") return "mr-IN";
  return "en-IN";
}

export function resolveSpeechLang(choice: SpeechLangChoice, appLang: string): "en" | "hi" | "mr" {
  if (choice === "en" || choice === "hi" || choice === "mr") return choice;
  const short = (appLang || "en").slice(0, 2).toLowerCase();
  return short === "hi" ? "hi" : short === "mr" ? "mr" : "en";
}

export interface VoiceOption {
  uri: string;
  name: string;
  lang: string;
}

function isMicrosoftRavi(voice: SpeechSynthesisVoice): boolean {
  const n = voice.name.toLowerCase();
  return n.includes("microsoft") && /\bravi\b/i.test(n);
}

function matchingVoicesForLocale(voices: SpeechSynthesisVoice[], locale: string): SpeechSynthesisVoice[] {
  const short = locale.slice(0, 2).toLowerCase();
  return voices.filter((v) => {
    const vl = v.lang.toLowerCase();
    if (vl.startsWith(short)) return true;
    // Marathi Devanagari cleanly falls back to hi-IN voices when mr-IN TTS isn't installed
    if (short === "mr" && vl.startsWith("hi")) return true;
    return false;
  });
}

function voiceScore(voice: SpeechSynthesisVoice, locale: string): number {
  const short = locale.slice(0, 2).toLowerCase();
  const full = locale.toLowerCase();
  const vl = voice.lang.toLowerCase();
  const name = voice.name.toLowerCase();

  let score = 0;
  if (short === "en" && isMicrosoftRavi(voice)) score += 1000;
  if (vl === full || vl.startsWith(full)) score += 500;
  else if (vl.startsWith(short)) score += 200;
  if (name.includes("microsoft")) score += 100;
  if (name.includes("online") || name.includes("natural")) score += 50;
  return score;
}

function rankedVoicesForLocale(voices: SpeechSynthesisVoice[], locale: string): SpeechSynthesisVoice[] {
  return [...voices].sort((a, b) => voiceScore(b, locale) - voiceScore(a, locale));
}

function toVoiceOption(v: SpeechSynthesisVoice): VoiceOption {
  return { uri: v.voiceURI, name: v.name, lang: v.lang };
}

export function getVoicesForLang(lang?: string): VoiceOption[] {
  if (!isVoiceOutputSupported()) return [];
  const voices = window.speechSynthesis.getVoices?.() ?? [];
  const locale = speechLocaleFor(lang);
  const filtered = matchingVoicesForLocale(voices, locale);
  const pool = filtered.length ? filtered : voices;
  return rankedVoicesForLocale(pool, locale).map(toVoiceOption);
}

export function getDefaultVoiceForLang(lang?: string): VoiceOption | null {
  if (!isVoiceOutputSupported()) return null;
  const voices = window.speechSynthesis.getVoices?.() ?? [];
  const locale = speechLocaleFor(lang);
  const matched = matchingVoicesForLocale(voices, locale);
  const picked = rankedVoicesForLocale(matched, locale)[0];
  return picked ? toVoiceOption(picked) : null;
}

export function startVoiceListening(opts: {
  lang?: string;
  onInterim: (text: string) => void;
  onFinal: (text: string) => void;
  onError: (code: string) => void;
  onEnd: () => void;
}): () => void {
  const Ctor = recognitionCtor();
  if (!Ctor) {
    opts.onError("unsupported");
    opts.onEnd();
    return () => {};
  }

  const rec = new Ctor();
  rec.lang = speechLocaleFor(opts.lang);
  rec.interimResults = true;
  rec.maxAlternatives = 1;
  rec.continuous = false;

  let finished = false;
  let lastTranscript = "";

  rec.onresult = (event) => {
    let interim = "";
    let finalTxt = "";
    for (let i = 0; i < event.results.length; i++) {
      const res = event.results[i];
      if (!res) continue;
      const chunk = res[0]?.transcript ?? "";
      if (res.isFinal) finalTxt += chunk;
      else interim += chunk;
    }
    const combined = (finalTxt || interim).trim();
    if (combined) {
      lastTranscript = combined;
      opts.onInterim(combined);
    }
    if (finalTxt.trim() && !finished) {
      finished = true;
      opts.onFinal(finalTxt.trim());
    }
  };

  rec.onerror = (event) => {
    if (!finished) {
      opts.onError(event.error || "speech-error");
    }
  };

  rec.onend = () => {
    if (!finished && lastTranscript) {
      finished = true;
      opts.onFinal(lastTranscript);
    }
    opts.onEnd();
  };

  try {
    rec.start();
  } catch {
    opts.onError("start-failed");
    opts.onEnd();
  }

  return () => {
    try {
      rec.stop();
    } catch {
      /* ignore */
    }
  };
}

export function stopSpeaking(): void {
  if (!isVoiceOutputSupported()) return;
  try {
    window.speechSynthesis.cancel();
  } catch {
    /* ignore */
  }
}

export function speakText(text: string, lang?: string, preferredVoiceUri?: string): void {
  if (!isVoiceOutputSupported() || !text.trim()) return;
  try {
    window.speechSynthesis.cancel();
    const utt = new SpeechSynthesisUtterance(text);
    const locale = speechLocaleFor(lang);
    utt.lang = locale;
    utt.rate = 1;
    const voices = window.speechSynthesis.getVoices?.() ?? [];
    const byUri = preferredVoiceUri ? voices.find((v) => v.voiceURI === preferredVoiceUri) : undefined;
    const byLang = rankedVoicesForLocale(matchingVoicesForLocale(voices, locale), locale)[0];
    const picked = byUri ?? byLang;
    if (picked) {
      utt.voice = picked;
      utt.lang = picked.lang || locale;
    }
    window.speechSynthesis.speak(utt);
  } catch {
    /* ignore speech synthesis failures cleanly */
  }
}
