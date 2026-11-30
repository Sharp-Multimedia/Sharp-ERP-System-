import { Play } from "lucide-react";
import { useRef, useState } from "react";

import { cn } from "@/lib/cn";

import { DEMO_VIDEO } from "./siteConfig";
import { Container, Reveal, SectionTitle } from "./ui";

// Start times (seconds) match the captions burned into the video.
const CHAPTERS: { t: number; title: string; text: string }[] = [
  { t: 0, title: "Introduction", text: "What Sharp ERP covers" },
  { t: 17.2, title: "Sign in", text: "Separate logins for owner, manager and cashier" },
  { t: 25.1, title: "Owner dashboard", text: "Today's sales, bills and cash in the drawer" },
  { t: 33.8, title: "GST billing at the counter", text: "Scan or search, take payment, print the bill" },
  { t: 57.6, title: "Sales history", text: "Find, reprint or correct any bill" },
  { t: 66.6, title: "Products", text: "MRP, GST, HSN, barcodes, Excel import" },
  { t: 77.8, title: "Inventory", text: "Live stock and low-stock alerts" },
  { t: 86.3, title: "Reorder list", text: "What to buy next from suppliers" },
  { t: 94.9, title: "Customers & udhaar", text: "Purchases, points and credit dues" },
  { t: 102.3, title: "Attendance & payroll", text: "Fingerprint machine and monthly salary" },
  { t: 111.2, title: "Reports", text: "Sales, margins, busy hours and top products" },
  { t: 120.1, title: "Hindi & Marathi", text: "Each person picks their language" },
];

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

/** Product walkthrough video with clickable chapters. The file only downloads when someone presses play. */
export function VideoDemo() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [started, setStarted] = useState(false);
  const [now, setNow] = useState(0);
  const active = CHAPTERS.reduce((acc, c, i) => (now >= c.t - 0.2 ? i : acc), 0);

  const playFrom = (t: number) => {
    const v = videoRef.current;
    if (!v) return;
    setStarted(true);
    v.currentTime = t;
    void v.play().catch(() => {});
  };

  if (!DEMO_VIDEO) return null;

  return (
    <section id="demo" className="scroll-mt-16 bg-ink py-24 text-white sm:py-28">
      <Container className="xl:max-w-7xl">
        <SectionTitle
          light
          eyebrow="Watch the demo"
          title="See Sharp ERP in action"
          text="A 2-minute tour of a real kirana store with Hindi voice-over: billing, stock, customers, staff and reports. Captions on screen too."
        />
        <div className="mt-12 grid gap-6 lg:grid-cols-[1.8fr_1fr] lg:gap-8">
          <Reveal>
            <div className="relative overflow-hidden rounded-2xl bg-black shadow-[0_30px_60px_-20px_rgb(0_0_0/0.6)] ring-1 ring-white/10">
              <video
                ref={videoRef}
                className="aspect-video w-full"
                src={DEMO_VIDEO.src}
                poster={DEMO_VIDEO.poster}
                preload="none"
                playsInline
                controls={started}
                onPlay={() => setStarted(true)}
                onTimeUpdate={(e) => setNow(e.currentTarget.currentTime)}
                aria-label="Video: how Sharp ERP works"
              />
              {!started && (
                <button
                  type="button"
                  onClick={() => playFrom(0)}
                  className="group absolute inset-0 flex items-center justify-center bg-gradient-to-t from-black/40 via-transparent to-transparent"
                  aria-label="Play the 2-minute demo video (Hindi voice-over)"
                >
                  <span className="relative inline-flex size-20 items-center justify-center rounded-full bg-brand-700 shadow-[0_10px_30px_-5px_rgb(210_68_0/0.7)] transition-transform duration-300 group-hover:scale-110 sm:size-24">
                    <span aria-hidden className="absolute inset-0 animate-ping rounded-full bg-brand-500/40 [animation-duration:2.2s]" />
                    <Play className="ml-1 size-9 fill-white text-white sm:size-10" />
                  </span>
                  <span className="absolute bottom-4 left-4 rounded-full bg-black/60 px-3 py-1 text-sm font-semibold backdrop-blur">
                    2 min · हिंदी आवाज़ के साथ
                  </span>
                </button>
              )}
            </div>
          </Reveal>

          <Reveal delayMs={100}>
            <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-2">
              <p className="px-3 pt-2 pb-1 text-xs font-semibold tracking-wider text-white/50 uppercase">Chapters</p>
              <ol className="scrollbar-none max-h-[26rem] overflow-y-auto">
                {CHAPTERS.map((c, i) => {
                  const on = started && active === i;
                  return (
                    <li key={c.t}>
                      <button
                        type="button"
                        onClick={() => playFrom(c.t)}
                        aria-current={on ? "true" : undefined}
                        className={cn("flex w-full items-start gap-3 rounded-xl px-3 py-2.5 text-left transition-colors", on ? "bg-brand-700/90" : "hover:bg-white/[0.06]")}
                      >
                        <span className={cn("tabular mt-0.5 w-9 shrink-0 text-xs font-semibold", on ? "text-white" : "text-brand-500")}>{clock(c.t)}</span>
                        <span className="min-w-0">
                          <span className="block text-sm font-semibold">{c.title}</span>
                          <span className={cn("block text-xs", on ? "text-white/85" : "text-white/55")}>{c.text}</span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ol>
            </div>
          </Reveal>
        </div>
      </Container>
    </section>
  );
}
