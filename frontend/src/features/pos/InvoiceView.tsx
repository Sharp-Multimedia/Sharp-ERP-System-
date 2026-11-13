import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Pencil, Plus, Printer, Trash2 } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Card";
import { Field, Input, Select } from "@/components/ui/Form";
import { Modal } from "@/components/ui/Modal";
import { InlineAlert, errorMessage } from "@/components/ui/States";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { useToast } from "@/components/ui/Toast";
import { useSession } from "@/features/auth/session";
import { Money } from "@/features/purchasing/shared";
import { api } from "@/lib/api";
import { useDebounced } from "@/lib/useList";
import { formatDateTime } from "@/lib/format";
import type { POSInvoice, Product } from "@/types/api";
import { SerialInput, parseSerials, serialsProblem } from "@/features/inventory/SerialInput";
import { WhatsAppBillButton } from "@/features/whatsapp/WhatsAppBillButton";

const PAY_METHODS = ["cash", "upi", "card", "other"] as const;

/** Mirrors the server rule: owner/manager any bill; a cashier only their own bill made today. */
export function useCanEditBill(i: POSInvoice) {
  const session = useSession();
  if (i.status !== "completed") return false;
  if (session.can("pos.cancel")) return true;
  const today = new Date().toDateString();
  return i.cashier === session.me.user.id && new Date(i.billed_at).toDateString() === today;
}

/** Bill view with print and (when allowed) edit. Shared by the Sales and Customers pages. */
export function InvoiceModal({ invoice: i, onClose, onOpenNumber }: { invoice: POSInvoice; onClose: () => void; onOpenNumber?: (id: string) => void }) {
  const { t, i18n } = useTranslation();
  const [editing, setEditing] = useState(false);
  const canEdit = useCanEditBill(i);
  const gst = Number(i.cgst_total) + Number(i.sgst_total) + Number(i.igst_total) + Number(i.cess_total);
  const revisedAway = !!i.revised_to;

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={
        <span className="inline-flex flex-wrap items-center gap-2 font-mono">
          {i.number} {revisedAway ? <Badge tone="warning">{t("sales.revised")}</Badge> : <StatusBadge status={i.status} />}
        </span>
      }
      description={`${formatDateTime(i.billed_at, i18n.language)} · ${i.store_name} · ${i.counter_code} · ${i.cashier_name}`}
      footer={
        <div className="flex w-full justify-between gap-2">
          <Button variant="secondary" onClick={onClose}>{t("common.close")}</Button>
          <div className="flex gap-2">
            {canEdit && <Button variant="secondary" icon={<Pencil className="size-4" />} onClick={() => setEditing(true)}>{t("sales.editBill")}</Button>}
            <WhatsAppBillButton invoiceId={i.id} phone={i.customer_phone} />
            <Button variant="secondary" icon={<Printer className="size-4" />} onClick={() => window.print()}>{t("sales.print")}</Button>
          </div>
        </div>
      }
    >
      {i.revised_to && (
        <div className="mb-3"><InlineAlert>
          {t("sales.revisedTo")}{" "}
          <button type="button" className="font-mono font-semibold underline" onClick={() => onOpenNumber?.(i.revised_to!.id)}>{i.revised_to.number}</button>
        </InlineAlert></div>
      )}
      {i.revised_from && (
        <p className="mb-3 text-[13px] text-muted">
          {t("sales.correctionOf")}{" "}
          <button type="button" className="font-mono font-semibold text-ink underline" onClick={() => onOpenNumber?.(i.revised_from!)}>{i.revised_from_number}</button>
        </p>
      )}
      {i.status === "cancelled" && !revisedAway && i.cancel_reason && <p className="mb-3 text-[13px] text-danger-700">{i.cancel_reason}</p>}
      <p className="mb-3 text-[13px]">
        <span className="text-muted">{t("sales.customer")}: </span>
        {i.customer_name || t("sales.walkIn")} {i.customer_phone && <span className="font-mono text-muted">· {i.customer_phone}</span>}
      </p>
      <div className="overflow-x-auto rounded-lg border border-line">
        <table className="w-full text-left text-[13px]">
          <thead>
            <tr className="border-b border-line bg-surface/70 text-xs text-muted uppercase">
              <th className="px-3 py-2">{t("sales.items")}</th>
              <th className="px-3 py-2 text-right">{t("sales.qty")}</th>
              <th className="px-3 py-2 text-right">{t("sales.rate")}</th>
              <th className="px-3 py-2 text-right">{t("sales.amount")}</th>
            </tr>
          </thead>
          <tbody>
            {i.items.map((it) => (
              <tr key={it.id} className="border-b border-line last:border-0">
                <td className="px-3 py-2">
                  <p className="font-medium">{it.product_name}</p>
                  <p className="font-mono text-xs text-muted">{it.sku}</p>
                  {!!it.serial_numbers?.length && (
                    <p className="mt-0.5 font-mono text-xs text-info-700">
                      IMEI/SN: {it.serial_numbers.join(", ")}
                      {!!it.warranty_months && <span className="ml-2 font-sans text-muted">· {t("serials.warranty", { count: it.warranty_months })}</span>}
                    </p>
                  )}
                </td>
                <td className="px-3 py-2 text-right tabular">{Number(it.quantity)} {it.unit_code}</td>
                <td className="px-3 py-2 text-right"><Money value={it.unit_price} /></td>
                <td className="px-3 py-2 text-right"><Money value={it.line_total} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <dl className="mt-4 ml-auto max-w-xs space-y-1 text-[13px]">
        <Row label={t("sales.taxable")} value={<Money value={i.taxable_total} />} />
        <Row label={t("sales.gst")} value={<Money value={gst} />} />
        {Number(i.round_off) !== 0 && <Row label={t("sales.roundOff")} value={<Money value={i.round_off} />} />}
        <div className="flex justify-between border-t border-line pt-2 text-base font-bold">
          <dt>{t("sales.grandTotal")}</dt>
          <dd><Money value={i.grand_total} /></dd>
        </div>
        <Row label={t("sales.payment")} value={<span className="uppercase">{i.payments.filter((p) => p.status !== "refunded" || i.status === "cancelled").map((p) => p.method).join(" + ")}</span>} />
        {Number(i.credit_total) > 0 && (
          <>
            <Row label={t("sales.paidNow")} value={<Money value={Number(i.grand_total) - Number(i.credit_total)} />} />
            <div className="flex justify-between font-bold text-danger-700">
              <dt>{t("sales.balanceDue")}</dt>
              <dd><Money value={i.credit_total} /></dd>
            </div>
          </>
        )}
        {i.notes && <Row label={t("sales.notes")} value={i.notes} />}
      </dl>
      {editing && <EditBillModal invoice={i} onClose={() => setEditing(false)} onRevised={(id) => { setEditing(false); onOpenNumber?.(id); }} />}
    </Modal>
  );
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-3 text-muted">
      <dt>{label}</dt>
      <dd className="text-right">{value}</dd>
    </div>
  );
}

interface EditLine {
  key: string;
  product: string;
  name: string;
  unit: string | null;
  unit_code: string;
  quantity: string;
  unit_price: string;
  /** Added in this edit and price not typed: let the server use the current store price */
  serverPrice: boolean;
  /** Phones on the original bill: every IMEI, and the ones the customer keeps (unticked = returned). */
  serials?: string[];
  kept?: string[];
  /** A phone added in this edit: its IMEI(s), one per line. */
  newSerials?: string;
  tracksSerials?: boolean;
}

function EditBillModal({ invoice: i, onClose, onRevised }: { invoice: POSInvoice; onClose: () => void; onRevised: (newId: string) => void }) {
  const { t } = useTranslation();
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const salePayments = i.payments.filter((p) => p.status !== "refunded" && p.status !== "failed");
  const [name, setName] = useState(i.customer_name);
  const [phone, setPhone] = useState(i.customer_phone);
  const [notes, setNotes] = useState(i.notes);
  const [method, setMethod] = useState<string>(salePayments[0]?.method ?? "cash");
  const [lines, setLines] = useState<EditLine[]>(() =>
    i.items.map((it) => ({
      key: it.id, product: it.product, name: it.product_name, unit: it.unit, unit_code: it.unit_code, quantity: String(Number(it.quantity)),
      unit_price: it.unit_price, serverPrice: false,
      ...(it.serial_numbers?.length ? { serials: it.serial_numbers, kept: it.serial_numbers, tracksSerials: true } : {}),
    })),
  );
  const [reason, setReason] = useState("");
  const [search, setSearch] = useState("");
  const [error, setError] = useState<string | null>(null);
  const q = useDebounced(search);
  const found = useQuery({
    queryKey: session.key("products", "bill-edit", q),
    queryFn: () => api<{ results: Product[] }>("/products/", { query: { search: q, page_size: 8, status: "active" } }),
    enabled: q.trim().length >= 2,
  });

  const itemsChanged =
    lines.some((l) => l.serials && (l.kept?.length ?? 0) !== l.serials.length) ||
    lines.length !== i.items.length ||
    lines.some((l, idx) => {
      const it = i.items[idx];
      return !it || l.product !== it.product || Number(l.quantity) !== Number(it.quantity) || Number(l.unit_price) !== Number(it.unit_price);
    });
  const estimate = lines.reduce((a, l) => a + Number(l.quantity || 0) * Number(l.unit_price || 0), 0);
  const serialsOk = (l: EditLine) =>
    !l.tracksSerials || (l.serials ? (l.kept?.length ?? 0) === Number(l.quantity) : serialsProblem(l.newSerials ?? "", Number(l.quantity)) === null);
  const valid = lines.length > 0 && lines.every((l) => Number(l.quantity) > 0 && Number(l.unit_price) >= 0 && serialsOk(l));
  const refresh = () => qc.invalidateQueries({ queryKey: session.key() });

  const saveDetails = useMutation({
    mutationFn: () =>
      api<POSInvoice>(`/sales/invoices/${i.id}/details/`, {
        method: "PATCH",
        body: { customer_name: name, customer_phone: phone, notes, ...(salePayments.length === 1 ? { payment_method: method } : {}) },
      }),
    onSuccess: async () => {
      toast.success(t("sales.billUpdated"));
      await refresh();
      onClose();
    },
    onError: (e) => setError(errorMessage(e, t)),
  });
  const revise = useMutation({
    mutationFn: () =>
      api<POSInvoice>(`/sales/invoices/${i.id}/revise/`, {
        method: "POST",
        body: {
          items: lines.map((l) => ({
            product: l.product, unit: l.unit, quantity: l.quantity, unit_price: l.serverPrice ? null : l.unit_price,
            // Phones: send exactly which IMEIs stay on the corrected bill
            ...(l.tracksSerials ? { serials: l.serials ? l.kept : parseSerials(l.newSerials ?? "") } : {}),
          })),
          payment_method: method,
          customer_name: name,
          customer_phone: phone,
          notes,
          reason,
        },
      }),
    onSuccess: async (n) => {
      toast.success(t("sales.billRevised", { old: i.number, number: n.number }));
      await refresh();
      onRevised(n.id);
    },
    onError: (e) => setError(errorMessage(e, t)),
  });

  const setLine = (key: string, patch: Partial<EditLine>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const addProduct = (p: Product) => {
    setLines((ls) => [...ls, { key: `${p.id}-${Date.now()}`, product: p.id, name: p.name, unit: null, unit_code: p.base_unit_code, quantity: "1", unit_price: String(p.selling_price ?? p.mrp ?? "0"), serverPrice: true, ...(p.track_serials ? { tracksSerials: true, newSerials: "" } : {}) }]);
    setSearch("");
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={`${t("sales.editBill")} · ${i.number}`}
      description={itemsChanged ? t("sales.reviseHelp") : t("sales.detailsHelp")}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>{t("common.cancel")}</Button>
          {itemsChanged ? (
            <Button disabled={!valid} loading={revise.isPending} onClick={() => { setError(null); revise.mutate(); }}>{t("sales.saveAsCorrected")}</Button>
          ) : (
            <Button loading={saveDetails.isPending} onClick={() => { setError(null); saveDetails.mutate(); }}>{t("common.save")}</Button>
          )}
        </>
      }
    >
      <div className="space-y-4">
        {error && <InlineAlert>{error}</InlineAlert>}
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label={t("sales.customer")}>{(p) => <Input {...p} value={name} onChange={(e) => setName(e.target.value)} />}</Field>
          <Field label={t("hr.phone")}>{(p) => <Input {...p} type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />}</Field>
          <Field label={t("sales.payment")} hint={salePayments.length > 1 && !itemsChanged ? t("sales.splitPaymentHint") : undefined}>
            {(p) => (
              <Select {...p} value={method} disabled={salePayments.length > 1 && !itemsChanged} onChange={(e) => setMethod(e.target.value)}>
                {PAY_METHODS.map((m) => <option key={m} value={m}>{m.toUpperCase()}</option>)}
              </Select>
            )}
          </Field>
          <Field label={t("sales.notes")} className="sm:col-span-3">{(p) => <Input {...p} value={notes} maxLength={300} onChange={(e) => setNotes(e.target.value)} />}</Field>
        </div>

        <div className="overflow-x-auto rounded-lg border border-line">
          <table className="w-full text-left text-[13px]">
            <thead>
              <tr className="border-b border-line bg-surface/70 text-xs text-muted uppercase">
                <th className="px-3 py-2">{t("sales.items")}</th>
                <th className="w-28 px-3 py-2">{t("sales.qty")}</th>
                <th className="w-32 px-3 py-2">{t("sales.rate")}</th>
                <th className="px-3 py-2 text-right">{t("sales.amount")}</th>
                <th className="w-10" />
              </tr>
            </thead>
            <tbody>
              {lines.map((l) => (
                <tr key={l.key} className="border-b border-line last:border-0">
                  <td className="px-3 py-1.5 font-medium">
                    {l.name} <span className="text-xs text-muted">{l.unit_code}</span>
                    {l.serials && (
                      <div className="mt-1 space-y-0.5">
                        <p className="text-[11px] font-normal text-muted">{t("serials.untickReturned")}</p>
                        {l.serials.map((sn) => (
                          <label key={sn} className="flex items-center gap-1.5 font-mono text-[11px] font-normal">
                            <input
                              type="checkbox"
                              checked={l.kept?.includes(sn) ?? false}
                              onChange={(e) => {
                                const kept = e.target.checked ? [...(l.kept ?? []), sn] : (l.kept ?? []).filter((x) => x !== sn);
                                setLine(l.key, { kept, quantity: String(kept.length) });
                              }}
                            />
                            {sn}
                          </label>
                        ))}
                      </div>
                    )}
                    {l.tracksSerials && !l.serials && (
                      <SerialInput className="mt-1" value={l.newSerials ?? ""} onChange={(v) => setLine(l.key, { newSerials: v })} expected={Number(l.quantity)} />
                    )}
                  </td>
                  <td className="px-3 py-1.5"><Input aria-label={t("sales.qty")} inputMode="decimal" className="h-8" value={l.quantity} readOnly={!!l.serials} onChange={(e) => setLine(l.key, { quantity: e.target.value })} /></td>
                  <td className="px-3 py-1.5"><Input aria-label={t("sales.rate")} inputMode="decimal" className="h-8" value={l.unit_price} onChange={(e) => setLine(l.key, { unit_price: e.target.value, serverPrice: false })} /></td>
                  <td className="px-3 py-1.5 text-right"><Money value={Number(l.quantity || 0) * Number(l.unit_price || 0)} /></td>
                  <td className="px-1">
                    <button type="button" aria-label={t("common.remove")} onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))} className="p-1 text-muted hover:text-danger-700">
                      <Trash2 className="size-4" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="relative">
          <Input aria-label={t("sales.addItem")} placeholder={t("sales.addItemPlaceholder")} value={search} onChange={(e) => setSearch(e.target.value)} />
          {found.data && search.trim().length >= 2 && (
            <ul className="absolute z-10 mt-1 max-h-56 w-full overflow-y-auto rounded-md border border-line bg-white shadow-pop">
              {found.data.results.map((p) => (
                <li key={p.id}>
                  <button type="button" onClick={() => addProduct(p)} className="flex w-full items-center justify-between px-3 py-2 text-left text-[13px] hover:bg-surface">
                    <span><Plus className="mr-1 inline size-3.5" />{p.name} <span className="font-mono text-xs text-muted">{p.sku}</span></span>
                    <Money value={p.selling_price ?? p.mrp ?? 0} />
                  </button>
                </li>
              ))}
              {found.data.results.length === 0 && <li className="px-3 py-2 text-[13px] text-muted">{t("common.noResults")}</li>}
            </ul>
          )}
        </div>

        {itemsChanged && (
          <>
            <div className="flex justify-between rounded-md bg-surface px-3 py-2 text-[13px]">
              <span className="text-muted">{t("sales.oldTotal")}: <Money value={i.grand_total} /></span>
              <span className="font-semibold">{t("sales.newTotalApprox")}: <Money value={estimate} /></span>
            </div>
            <Field label={t("sales.editReason")} hint={t("sales.editReasonHint")}>{(p) => <Input {...p} value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} />}</Field>
          </>
        )}
      </div>
    </Modal>
  );
}
