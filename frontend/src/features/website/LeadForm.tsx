import { CircleCheck, MessageCircle } from "lucide-react";
import { createContext, useContext, useState, type FormEvent, type ReactNode } from "react";

import { Field, Input, Select, Textarea } from "@/components/ui/Form";
import { Modal } from "@/components/ui/Modal";
import { cn } from "@/lib/cn";

import { CONTACT } from "./siteConfig";
import { attribution } from "./track";

/* ---------- Open the demo form from anywhere on the page ---------- */

type Opener = (form: string, title?: string) => void;
const LeadContext = createContext<Opener>(() => {});

export function useLeadForm() {
  return useContext(LeadContext);
}

export function LeadFormProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState<{ form: string; title: string } | null>(null);
  return (
    <LeadContext.Provider value={(form, title = "Book a free demo") => setOpen({ form, title })}>
      {children}
      <Modal
        open={open !== null}
        onClose={() => setOpen(null)}
        title={open?.title ?? ""}
        description="Leave your details and our team will call you to show Sharp ERP for your store."
      >
        {open && <LeadForm form={open.form} compact />}
      </Modal>
    </LeadContext.Provider>
  );
}

/* ---------- The form ---------- */

const STORE_TYPES = [
  { value: "kirana", label: "Kirana / general store" },
  { value: "supermarket", label: "Supermarket" },
  { value: "chain", label: "Multi-branch chain" },
  { value: "other", label: "Other" },
];

type Errors = Partial<Record<"name" | "phone" | "email" | "form", string>>;

export function LeadForm({ form, compact = false, className }: { form: string; compact?: boolean; className?: string }) {
  const [state, setState] = useState<"idle" | "sending" | "done">("idle");
  const [errors, setErrors] = useState<Errors>({});

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const value = (k: string) => String(fd.get(k) ?? "").trim();
    const next: Errors = {};
    if (value("name").length < 2) next.name = "Please enter your name.";
    if (value("phone").replace(/\D/g, "").length < 10) next.phone = "Enter a valid 10-digit mobile number.";
    setErrors(next);
    if (Object.keys(next).length) return;

    setState("sending");
    try {
      const a = attribution();
      const res = await fetch("/api/v1/marketing/leads/", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "omit",
        body: JSON.stringify({
          name: value("name"),
          phone: value("phone"),
          email: value("email"),
          business_name: value("business_name"),
          city: value("city"),
          store_type: value("store_type"),
          message: value("message"),
          website: value("website"),
          form,
          visitor_id: a.visitor_id,
          referrer: a.referrer,
          utm_source: a.utm_source,
          utm_campaign: a.utm_campaign,
        }),
      });
      if (res.ok) {
        setState("done");
        return;
      }
      // API errors look like {"error": {"code", "message", "details": {field: [msg]}}}
      const body = (await res.json().catch(() => ({}))) as { error?: { message?: string; details?: Record<string, string[]> } };
      const d = body.error?.details ?? {};
      setErrors({
        name: d.name?.[0],
        phone: d.phone?.[0],
        email: d.email?.[0],
        form: res.status === 429 ? "Too many requests. Please wait a minute and try again." : !d.name && !d.phone && !d.email ? body.error?.message ?? "Something went wrong. Please try again." : undefined,
      });
    } catch {
      setErrors({ form: "Couldn't send. Check your internet connection and try again." });
    }
    setState("idle");
  }

  if (state === "done") {
    return (
      <div className={cn("animate-swap flex flex-col items-center py-6 text-center", className)} role="status">
        <span className="inline-flex size-14 items-center justify-center rounded-full bg-success-50 text-success-700">
          <CircleCheck className="size-8" />
        </span>
        <p className="mt-4 text-xl font-bold">Thank you! We'll be in touch soon.</p>
        <p className="mt-2 max-w-sm text-muted">Our team will call you to set up your free demo. Want to talk right now?</p>
        <a
          href={`https://wa.me/${CONTACT.whatsapp}?text=${encodeURIComponent("Hi, I just requested a demo of Sharp ERP.")}`}
          target="_blank"
          rel="noreferrer"
          className="mt-5 inline-flex h-11 items-center gap-2 rounded-lg bg-[#25D366] px-5 font-semibold text-white hover:brightness-95"
        >
          <MessageCircle className="size-4" /> Chat on WhatsApp
        </a>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} noValidate className={cn("space-y-4", className)}>
      <div className={cn("grid gap-4", !compact && "sm:grid-cols-2")}>
        <Field label="Your name" required error={errors.name}>
          {(p) => <Input {...p} name="name" autoComplete="name" maxLength={120} placeholder="e.g. Ramesh Patil" />}
        </Field>
        <Field label="Mobile number" required error={errors.phone}>
          {(p) => <Input {...p} name="phone" type="tel" inputMode="tel" autoComplete="tel" maxLength={20} placeholder="98765 43210" />}
        </Field>
        <Field label="Business name">
          {(p) => <Input {...p} name="business_name" autoComplete="organization" maxLength={150} placeholder="e.g. Patil Kirana Store" />}
        </Field>
        <Field label="City">
          {(p) => <Input {...p} name="city" autoComplete="address-level2" maxLength={80} placeholder="e.g. Pune" />}
        </Field>
        <Field label="Type of store">
          {(p) => (
            <Select {...p} name="store_type" defaultValue="">
              <option value="">Select…</option>
              {STORE_TYPES.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Email (optional)" error={errors.email}>
          {(p) => <Input {...p} name="email" type="email" autoComplete="email" maxLength={254} placeholder="you@example.com" />}
        </Field>
      </div>
      <Field label="Anything you'd like us to know? (optional)">
        {(p) => <Textarea {...p} name="message" rows={compact ? 2 : 3} maxLength={1000} placeholder="Number of counters, current software, best time to call…" />}
      </Field>

      {/* Honeypot: hidden from people and screen readers; bots fill it in. */}
      <div aria-hidden className="absolute left-[-9999px] h-0 w-0 overflow-hidden">
        <label>
          Website
          <input name="website" tabIndex={-1} autoComplete="off" />
        </label>
      </div>

      {errors.form && (
        <p role="alert" className="rounded-md border border-danger-700/20 bg-danger-50 px-3 py-2 text-sm text-danger-700">
          {errors.form}
        </p>
      )}

      <button
        type="submit"
        disabled={state === "sending"}
        className="inline-flex h-12 w-full items-center justify-center rounded-lg bg-brand-700 px-6 text-base font-semibold text-white transition-colors hover:bg-brand-800 disabled:opacity-60"
      >
        {state === "sending" ? "Sending…" : "Request a call back"}
      </button>
      <p className="text-center text-xs text-subtle">We only use your details to contact you about Sharp ERP. No spam.</p>
    </form>
  );
}
