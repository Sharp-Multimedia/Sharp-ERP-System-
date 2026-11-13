import { useCallback, useEffect, useState } from "react";

import { useSession } from "@/features/auth/session";

/** A counter login: the only kind of user who bills. Owners and managers see sales, not the POS. */
export function useIsCounterUser() {
  const session = useSession();
  return (session.membership?.counters?.length ?? 0) > 0;
}

const AUTO_KEY = "xspert-counter-fullscreen-auto";

/**
 * Counter screens run full screen (no Chrome tabs/address bar). Browsers only allow entering full screen
 * from a click or key press, so it starts on the first one after sign-in. Esc leaves it (browser rule);
 * after that it stays off until the cashier presses the Full screen button, so it never fights them.
 */
export function useCounterFullscreen(enabled: boolean) {
  const [isFull, setIsFull] = useState(() => typeof document !== "undefined" && !!document.fullscreenElement);
  const supported = typeof document !== "undefined" && !!document.documentElement.requestFullscreen;

  const enter = useCallback(() => {
    if (!supported || document.fullscreenElement) return;
    document.documentElement.requestFullscreen({ navigationUI: "hide" }).catch(() => {
      /* refused (e.g. not a user gesture): the button stays available */
    });
  }, [supported]);

  useEffect(() => {
    const onChange = () => setIsFull(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  useEffect(() => {
    if (!enabled || !supported) return;
    let already = false;
    try {
      already = sessionStorage.getItem(AUTO_KEY) === "1";
    } catch {
      /* storage blocked: still try once */
    }
    if (already) return;
    const onGesture = () => {
      try {
        sessionStorage.setItem(AUTO_KEY, "1");
      } catch {
        /* ignore */
      }
      enter();
      window.removeEventListener("pointerdown", onGesture, true);
      window.removeEventListener("keydown", onGesture, true);
    };
    window.addEventListener("pointerdown", onGesture, true);
    window.addEventListener("keydown", onGesture, true);
    return () => {
      window.removeEventListener("pointerdown", onGesture, true);
      window.removeEventListener("keydown", onGesture, true);
    };
  }, [enabled, supported, enter]);

  return { isFull, enter, supported };
}
