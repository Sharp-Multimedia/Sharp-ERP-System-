import { useQuery } from "@tanstack/react-query";
import { Download, Receipt } from "lucide-react";
import { useEffect } from "react";
import { useParams } from "react-router-dom";

import { LoadingState } from "@/components/ui/States";

interface PublicBill {
  shop: { name: string; business: string; gstin: string; address: string; phone: string };
  number: string;
  billed_at: string;
  status: string;
  customer_name: string;
  items: { name: string; quantity: string; unit: string; rate: string; amount: string; tax_rate: string; serials: string[]; warranty_months: number }[];
  taxable_total: string;
  cgst: string;
  sgst: string;
  igst: string;
  discount: string;
  round_off: string;
  grand_total: string;
  payments: { method: string; amount: string }[];
}

const inr = (v: string | number) => `₹${Number(v).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** The bill a customer opens from the WhatsApp message. No login: the link itself is the (signed) key. */
export function PublicBillPage() {
  const { token = "" } = useParams();
  const q = useQuery({
    queryKey: ["public-bill", token],
    queryFn: async () => {
      const r = await fetch(`/api/v1/public/bills/${encodeURIComponent(token)}/`, { credentials: "omit" });
      if (!r.ok) throw new Error(r.status === 404 ? "notfound" : "error");
      return (await r.json()) as PublicBill;
    },
    retry: 1,
  });
  useEffect(() => {
    if (q.data) document.title = `Bill ${q.data.number} · ${q.data.shop.name}`;
  }, [q.data]);

  if (q.isPending) return <LoadingState className="min-h-dvh" />;
  if (q.isError)
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-3 bg-surface px-6 text-center">
        <Receipt className="size-10 text-muted" />
        <p className="text-lg font-semibold">This bill link is not valid.</p>
        <p className="text-muted">Please ask the shop to send it again.</p>
      </div>
    );
  const b = q.data;
  const taxes = [
    Number(b.cgst) > 0 && ["CGST", b.cgst],
    Number(b.sgst) > 0 && ["SGST", b.sgst],
    Number(b.igst) > 0 && ["IGST", b.igst],
  ].filter(Boolean) as [string, string][];

  return (
    <div className="min-h-dvh bg-surface px-3 py-6 print:bg-white print:p-0">
      <div className="mx-auto max-w-md overflow-hidden rounded-2xl bg-white shadow-pop print:max-w-none print:rounded-none print:shadow-none">
        <div className="bg-brand-700 px-6 py-5 text-white print:bg-white print:text-ink">
          <p className="text-xl font-bold">{b.shop.name}</p>
          {b.shop.business && b.shop.business !== b.shop.name && <p className="text-sm opacity-90">{b.shop.business}</p>}
          {b.shop.address && <p className="mt-1 text-xs opacity-85">{b.shop.address}</p>}
          <p className="mt-1 text-xs opacity-85">{[b.shop.gstin && `GSTIN ${b.shop.gstin}`, b.shop.phone].filter(Boolean).join(" · ")}</p>
        </div>
        <div className="flex items-start justify-between border-b border-dashed border-line px-6 py-4 text-[13px]">
          <div>
            <p className="text-xs text-muted uppercase">Tax invoice</p>
            <p className="font-mono font-semibold">{b.number}</p>
            {b.customer_name && <p className="mt-1">{b.customer_name}</p>}
          </div>
          <div className="text-right">
            <p>{new Date(b.billed_at).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}</p>
            <p className="text-xs text-muted">{new Date(b.billed_at).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}</p>
            {b.status !== "completed" && <p className="mt-1 rounded bg-danger-50 px-2 text-xs font-semibold text-danger-700">Cancelled</p>}
          </div>
        </div>
        <ul className="divide-y divide-line px-6 text-[13px]">
          {b.items.map((it, i) => (
            <li key={i} className="flex justify-between gap-3 py-2.5">
              <div className="min-w-0">
                <p className="font-medium">{it.name}</p>
                <p className="text-xs text-muted">
                  {Number(it.quantity)} {it.unit} × {inr(it.rate)} · GST {Number(it.tax_rate)}%
                </p>
                {it.serials.length > 0 && (
                  <p className="font-mono text-[11px] text-info-700">
                    IMEI/SN: {it.serials.join(", ")}
                    {it.warranty_months > 0 && <span className="font-sans text-muted"> · {it.warranty_months} months warranty</span>}
                  </p>
                )}
              </div>
              <p className="shrink-0 font-semibold tabular">{inr(it.amount)}</p>
            </li>
          ))}
        </ul>
        <div className="space-y-1 border-t border-dashed border-line px-6 py-4 text-[13px]">
          <Row label="Taxable value" value={inr(b.taxable_total)} />
          {taxes.map(([k, v]) => <Row key={k} label={k} value={inr(v)} />)}
          {Number(b.discount) > 0 && <Row label="Discount" value={`− ${inr(b.discount)}`} />}
          {Number(b.round_off) !== 0 && <Row label="Round off" value={inr(b.round_off)} />}
          <div className="flex justify-between pt-2 text-lg font-bold">
            <span>Total</span>
            <span className="tabular">{inr(b.grand_total)}</span>
          </div>
          {b.payments.length > 0 && <p className="text-xs text-muted">Paid by {b.payments.map((p) => `${p.method.toUpperCase()} ${inr(p.amount)}`).join(", ")}</p>}
        </div>
        <div className="flex gap-2 border-t border-line px-6 py-4 print:hidden">
          <button type="button" onClick={() => window.print()} className="inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-lg bg-brand-700 font-semibold text-white hover:bg-brand-800">
            <Download className="size-4" /> Save / print bill
          </button>
        </div>
        <p className="pb-5 text-center text-[11px] text-subtle">
          Thank you for shopping with us · Billing by{" "}
          <a href="https://erp.xspert.in/?utm_source=bill&utm_campaign=whatsapp-bill" className="font-semibold text-brand-700" target="_blank" rel="noreferrer">
            Sharp ERP
          </a>
        </p>
      </div>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between">
      <span className="text-muted">{label}</span>
      <span className="tabular">{value}</span>
    </div>
  );
}
