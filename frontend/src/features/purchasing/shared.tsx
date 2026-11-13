import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/Button";
import { Field, Input, Select } from "@/components/ui/Form";
import { Modal } from "@/components/ui/Modal";
import { InlineAlert, errorMessage } from "@/components/ui/States";
import { useToast } from "@/components/ui/Toast";
import { useSession } from "@/features/auth/session";
import { ApiError, api } from "@/lib/api";
import { formatCurrency } from "@/lib/format";
import type { Paginated, Product, Supplier, SupplierInvoice, SupplierPayment } from "@/types/api";

export function useSuppliers() {
  const session = useSession();
  return useQuery({
    queryKey: session.key("suppliers", "options"),
    queryFn: () => api<Paginated<Supplier>>("/suppliers/", { query: { is_active: true, page_size: 200 } }),
    select: (d) => d.results,
  });
}

export function SupplierSelect({ value, onChange, disabled }: { value: string; onChange: (v: string) => void; disabled?: boolean }) {
  const { t } = useTranslation();
  const suppliers = useSuppliers();
  return (
    <Field label={t("purchasing.supplier")} required>
      {(p) => (
        <Select {...p} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
          <option value="" disabled>
            —
          </option>
          {suppliers.data?.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </Select>
      )}
    </Field>
  );
}

/** Units a product can be bought in: base unit plus pack conversions. */
export function unitOptions(p: Pick<Product, "base_unit" | "base_unit_code" | "conversions">) {
  return [{ id: p.base_unit, code: p.base_unit_code, factor: 1 }, ...p.conversions.map((c) => ({ id: c.unit, code: c.unit_code, factor: Number(c.factor) }))];
}

/** Line maths mirrored from the server for live totals; the server's numbers are authoritative. */
export function lineTotals(quantity: string, unitCost: string, taxRate: string, discount = "0") {
  const taxable = Math.max(0, Math.round((Number(quantity || 0) * Number(unitCost || 0) - Number(discount || 0)) * 100) / 100);
  const tax = Math.round(taxable * Number(taxRate || 0)) / 100;
  return { taxable, tax, total: taxable + tax };
}

export function Money({ value }: { value: string | number | null | undefined }) {
  const { i18n } = useTranslation();
  if (value === null || value === undefined || value === "") return <>—</>;
  return <span className="tabular">{formatCurrency(value, i18n.language)}</span>;
}

export const PAYMENT_METHODS: SupplierPayment["method"][] = ["cash", "bank_transfer", "upi", "cheque", "other"];

export function PaymentModal({
  supplier,
  invoice,
  onClose,
}: {
  supplier: { id: string; name: string };
  invoice?: SupplierInvoice;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const [amount, setAmount] = useState(invoice ? invoice.balance_due : "");
  const [method, setMethod] = useState<SupplierPayment["method"]>("bank_transfer");
  const [reference, setReference] = useState("");
  const [paidOn, setPaidOn] = useState(new Date().toISOString().slice(0, 10));
  const [error, setError] = useState<string | null>(null);

  const pay = useMutation({
    mutationFn: () =>
      api<SupplierPayment>("/supplier-payments/", {
        method: "POST",
        body: { supplier: supplier.id, invoice: invoice?.id ?? null, amount, method, reference, paid_on: paidOn },
      }),
    onSuccess: async () => {
      toast.success(t("payment.recorded"));
      await qc.invalidateQueries({ queryKey: session.key("suppliers") });
      await qc.invalidateQueries({ queryKey: session.key("supplier-invoices") });
      await qc.invalidateQueries({ queryKey: session.key("supplier-payments") });
      onClose();
    },
    onError: (e) => setError(e instanceof ApiError ? (Object.values(e.fieldErrors())[0] ?? e.message) : errorMessage(e, t)),
  });

  return (
    <Modal
      open
      onClose={onClose}
      title={t("payment.title", { name: supplier.name })}
      description={invoice ? t("payment.forInvoice", { number: invoice.invoice_number }) : undefined}
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>{t("common.cancel")}</Button>
          <Button disabled={!(Number(amount) > 0)} loading={pay.isPending} onClick={() => pay.mutate()}>{t("payment.record")}</Button>
        </>
      }
    >
      <div className="space-y-4">
        {error && <InlineAlert>{error}</InlineAlert>}
        <Field label={t("payment.amount")} required>{(p) => <Input {...p} inputMode="decimal" value={amount} autoFocus onChange={(e) => setAmount(e.target.value)} />}</Field>
        <Field label={t("payment.method")} required>
          {(p) => (
            <Select {...p} value={method} onChange={(e) => setMethod(e.target.value as SupplierPayment["method"])}>
              {PAYMENT_METHODS.map((m) => <option key={m} value={m}>{t(`payment.methods.${m}`)}</option>)}
            </Select>
          )}
        </Field>
        <Field label={t("payment.reference")} hint={t("payment.referenceHint")}>{(p) => <Input {...p} value={reference} maxLength={80} onChange={(e) => setReference(e.target.value)} />}</Field>
        <Field label={t("payment.paidOn")} required>{(p) => <Input {...p} type="date" value={paidOn} onChange={(e) => setPaidOn(e.target.value)} />}</Field>
      </div>
    </Modal>
  );
}
