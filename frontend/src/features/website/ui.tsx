import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";

import { cn } from "@/lib/cn";

/** Shared building blocks for the marketing website. */

export const delay = (ms: number) => ({ "--delay": `${ms}ms` }) as CSSProperties;

export function Container({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn("mx-auto w-full max-w-6xl px-4 sm:px-6", className)}>{children}</div>;
}

/** Fades content up the first time it scrolls into view. */
export function Reveal({ children, className, delayMs = 0 }: { children: ReactNode; className?: string; delayMs?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      setShown(true);
      return;
    }
    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) {
          setShown(true);
          io.disconnect();
        }
      },
      { rootMargin: "0px 0px -10% 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return (
    <div ref={ref} className={cn(shown ? "animate-reveal" : "opacity-0", className)} style={delay(delayMs)}>
      {children}
    </div>
  );
}

export function SectionTitle({ eyebrow, title, text, light = false }: { eyebrow: string; title: ReactNode; text?: string; light?: boolean }) {
  return (
    <Reveal className="mx-auto max-w-2xl text-center">
      <p className={cn("inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold uppercase tracking-wider", light ? "bg-white/10 text-brand-200" : "bg-brand-50 text-brand-700")}>
        {eyebrow}
      </p>
      <h2 className={cn("mt-4 text-3xl font-bold tracking-tight text-balance sm:text-[2.6rem] sm:leading-[1.15]", light && "text-white")}>{title}</h2>
      {text && <p className={cn("mt-4 text-lg text-pretty", light ? "text-white/70" : "text-muted")}>{text}</p>}
    </Reveal>
  );
}
