import { useSyncExternalStore } from "react";

/**
 * PWA install support. Chrome/Edge fire `beforeinstallprompt` once, often before
 * any lazy route mounts, so it is captured at startup and exposed via a hook.
 */
interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

let deferred: BeforeInstallPromptEvent | null = null;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

export function initInstallPrompt() {
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault(); // we show our own button instead of the mini-infobar
    deferred = e as BeforeInstallPromptEvent;
    notify();
  });
  window.addEventListener("appinstalled", () => {
    deferred = null;
    notify();
  });
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Returns an install function while the app is installable, otherwise null. */
export function useInstallPrompt(): (() => Promise<void>) | null {
  const event = useSyncExternalStore(subscribe, () => deferred);
  if (!event) return null;
  return async () => {
    await event.prompt();
    await event.userChoice;
    deferred = null; // a prompt can only be used once
    notify();
  };
}
