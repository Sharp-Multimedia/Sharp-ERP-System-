import { CheckCircle2, Info, X, XCircle } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/cn";

type Tone = "success" | "error" | "info";
interface ToastItem {
  id: number;
  tone: Tone;
  message: string;
}

interface ToastApi {
  success: (m: string) => void;
  error: (m: string) => void;
  info: (m: string) => void;
}

const ToastContext = createContext<ToastApi | null>(null);

let nextId = 1;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const { t } = useTranslation();
  const layer = useRef<HTMLDivElement>(null);

  // Modal dialogs live in the browser's top layer and cover anything else, so a message from inside a
  // modal used to be invisible. Showing the stack as a popover puts it in the top layer too; re-showing
  // it on each new message keeps it above whichever dialog opened last.
  useEffect(() => {
    const el = layer.current as (HTMLDivElement & { showPopover?: () => void; hidePopover?: () => void }) | null;
    if (!el?.showPopover) return;
    try {
      if (el.matches(":popover-open")) el.hidePopover?.();
      if (items.length) el.showPopover();
    } catch {
      /* older browser: falls back to the plain fixed layer */
    }
  }, [items]);

  const dismiss = useCallback((id: number) => {
    setItems((xs) => xs.filter((x) => x.id !== id));
  }, []);

  const push = useCallback(
    (tone: Tone, message: string) => {
      const id = nextId++;
      setItems((xs) => [...xs.slice(-3), { id, tone, message }]);
      window.setTimeout(() => dismiss(id), tone === "error" ? 7000 : 4000);
    },
    [dismiss],
  );

  const api = useMemo<ToastApi>(
    () => ({
      success: (m) => push("success", m),
      error: (m) => push("error", m),
      info: (m) => push("info", m),
    }),
    [push],
  );

  const icons = {
    success: <CheckCircle2 className="size-4 text-success-700" aria-hidden />,
    error: <XCircle className="size-4 text-danger-700" aria-hidden />,
    info: <Info className="size-4 text-info-700" aria-hidden />,
  };

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div
        ref={layer}
        popover="manual"
        aria-live="polite"
        className="pointer-events-none fixed top-auto left-auto right-4 bottom-4 z-50 m-0 flex w-[min(24rem,calc(100%-2rem))] flex-col gap-2 overflow-visible border-0 bg-transparent p-0 [&:not(:popover-open)]:flex"
      >
        {items.map((item) => (
          <div
            key={item.id}
            role={item.tone === "error" ? "alert" : "status"}
            className={cn(
              "pointer-events-auto flex items-start gap-2.5 rounded-md border border-line bg-white px-3.5 py-3 shadow-pop",
            )}
          >
            <span className="mt-0.5">{icons[item.tone]}</span>
            <p className="flex-1 text-[13px]">{item.message}</p>
            <button
              type="button"
              onClick={() => dismiss(item.id)}
              className="text-subtle hover:text-ink"
              aria-label={t("common.close")}
            >
              <X className="size-4" />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast must be used inside ToastProvider");
  return ctx;
}
