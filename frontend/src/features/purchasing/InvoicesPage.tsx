import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Wallet } from "lucide-react";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate, useParams } from "react-router-dom";

import { Button } from "@/components/ui/Button";
import { Card, CardBody, CardHeader } from "@/components/ui/Card";
import { DataTable, Pagination, SearchInput, type Column } from "@/components/ui/DataTable";
import { Field, Input, Select } from "@/components/ui/Form";
import { PageHeader } from "@/components/ui/PageHeader";
import { EmptyState, ErrorState, InlineAlert, LoadingState, errorMessage } from "@/components/ui/States";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { useToast } from "@/components/ui/Toast";
import { useSession } from "@/features/auth/session";
import { ProductCell, Qty, StoreSelect } from "@/features/inventory/shared";
import { ApiError, api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { formatDate } from "@/lib/format";
import { useList } from "@/lib/useList";
import type { SupplierInvoice, SupplierPayment, UninvoicedItem } from "@/types/api";

import { Totals } from "./PurchaseOrdersPage";
import { Money, PaymentModal, SupplierSelect, lineTotals, useSuppliers } from "./shared";

export function SupplierInvoicesPage() {
  const { t, i18n } = useTranslation();
  const session = useSession();
  const navigate = useNavigate();
  const [status, setStatus] = useState("");
  const list = useList<SupplierInvoice>(session.key("supplier-invoices"), "/supplier-invoices/", { filters: { status } });
  const data = list.query.data;
  const today = new Date().toISOString().slice(0, 10);

  const columns: Column<SupplierInvoice>[] = [
    { key: "number", header: t("invoice.number"), cell: (i) => <div><p className="font-mono text-[13px] font-medium">{i.invoice_number}</p><p className="text-xs text-muted">{i.supplier_name}</p></div> },
    { key: "date", header: t("invoice.date"), sortKey: "invoice_date", cell: (i) => <span className="text-muted">{formatDate(i.invoice_date, i18n.language)}</span> },
    { key: "due", header: t("invoice.due"), sortKey: "due_date", cell: (i) => <span className={cn(i.status !== "paid" && i.due_date && i.due_date < today ? "font-medium text-danger-700" : "text-muted")}>{formatDate(i.due_date, i18n.language)}</span> },
    { key: "total", header: t("po.total"), sortKey: "total", className: "text-right", headerClassName: "text-right", cell: (i) => <Money value={i.total} /> },
    { key: "balance", header: t("invoice.balance"), className: "text-right", headerClassName: "text-right", cell: (i) => <Money value={i.balance_due} /> },
    { key: "status", header: t("common.status"), cell: (i) => <StatusBadge status={i.status} /> },
  ];

  return (
    <>
      <PageHeader
        title={t("nav.supplierInvoices")}
        description={t("invoice.subtitle")}
        actions={session.can("purchase.manage") && <Button icon={<Plus className="size-4" />} onClick={() => navigate("/supplier-invoices/new")}>{t("invoice.new")}</Button>}
      />
      <Card>
        <div className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-3">
          <SearchInput value={list.search} onChange={list.setSearch} className="w-full max-w-xs" />
          <Select aria-label={t("common.status")} value={status} onChange={(e) => setStatus(e.target.value)} className="w-auto">
            <option value="">{t("products.allStatuses")}</option>
            {(["unpaid", "partial", "paid"] as const).map((s) => <option key={s} value={s}>{t(`status.${s}`)}</option>)}
          </Select>
        </div>
        <DataTable
          caption={t("nav.supplierInvoices")}
          columns={columns}
          rows={data?.results}
          rowKey={(i) => i.id}
          loading={list.query.isFetching}
          error={list.query.error}
          onRetry={() => list.query.refetch()}
          sort={list.sort}
          onSortChange={list.setSort}
          onRowClick={(i) => navigate(`/supplier-invoices/${i.id}`)}
          empty={<EmptyState title={t("invoice.empty")} />}
          footer={data && <Pagination page={list.page} pageSize={list.pageSize} count={data.count} onPageChange={list.setPage} />}
        />
      </Card>
    </>
  );
}

export function SupplierInvoiceFormPage() {
  const { t, i18n } = useTranslation();
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const navigate = useNavigate();
  const suppliers = useSuppliers();
  const [supplier, setSupplier] = useState("");
  const [store, setStore] = useState(session.store?.id ?? "");
  const [number, setNumber] = useState("");
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [roundOff, setRoundOff] = useState("0");
  const [picked, setPicked] = useState<Record<string, { on: boolean; qty: string; cost: string }>>({});
  const [error, setError] = useState<string | null>(null);

  const items = useQuery({
    queryKey: session.key("goods-receipts", "uninvoiced", supplier),
    queryFn: () => api<UninvoicedItem[]>("/goods-receipts/uninvoiced-items/", { query: { supplier } }),
    enabled: !!supplier,
  });

  const rows = useMemo(() => (items.data ?? []).map((it) => ({ it, sel: picked[it.id] ?? { on: true, qty: it.billable_base_quantity, cost: it.base_unit_cost } })), [items.data, picked]);
  const chosen = rows.filter((r) => r.sel.on);
  const totals = chosen.reduce((a, r) => {
    const x = lineTotals(r.sel.qty, r.sel.cost, r.it.tax_rate);
    return { taxable: a.taxable + x.taxable, tax: a.tax + x.tax };
  }, { taxable: 0, tax: 0 });
  const setRow = (id: string, base: UninvoicedItem, patch: Partial<{ on: boolean; qty: string; cost: string }>) =>
    setPicked((p) => ({ ...p, [id]: { ...(p[id] ?? { on: true, qty: base.billable_base_quantity, cost: base.base_unit_cost }), ...patch } }));

  const save = useMutation({
    mutationFn: () =>
      api<SupplierInvoice>("/supplier-invoices/", {
        method: "POST",
        storeId: store,
        body: { supplier, store, invoice_number: number, invoice_date: date, round_off: roundOff || "0", items: chosen.map((r) => ({ receipt_item: r.it.id, base_quantity: r.sel.qty, unit_cost: r.sel.cost })) },
      }),
    onSuccess: async (inv) => {
      toast.success(t("invoice.saved", { number: inv.invoice_number }));
      await qc.invalidateQueries({ queryKey: session.key() });
      navigate(`/supplier-invoices/${inv.id}`, { replace: true });
    },
    onError: (e) => setError(e instanceof ApiError ? (Object.values(e.fieldErrors())[0] ?? e.message) : errorMessage(e, t)),
  });
  const valid = supplier && store && number.trim() && chosen.length > 0;
  const terms = suppliers.data?.find((s) => s.id === supplier)?.payment_terms_days;

  return (
    <>
      <PageHeader title={t("invoice.new")} description={t("invoice.newHelp")} crumbs={[{ label: t("nav.supplierInvoices"), to: "/supplier-invoices" }, { label: t("invoice.new") }]} />
      <div className="space-y-6">
        {error && <InlineAlert>{error}</InlineAlert>}
        <Card>
          <CardBody className="grid gap-4 md:grid-cols-4">
            <SupplierSelect value={supplier} onChange={(v) => { setSupplier(v); setPicked({}); }} />
            <StoreSelect value={store} onChange={setStore} label={t("shell.store")} perm="purchase.manage" />
            <Field label={t("invoice.number")} required>{(p) => <Input {...p} value={number} maxLength={60} onChange={(e) => setNumber(e.target.value)} />}</Field>
            <Field label={t("invoice.date")} hint={terms ? t("invoice.termsHint", { count: terms }) : undefined} required>{(p) => <Input {...p} type="date" value={date} onChange={(e) => setDate(e.target.value)} />}</Field>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title={t("invoice.receivedItems")} description={t("invoice.receivedItemsHelp")} />
          {!supplier ? <EmptyState title={t("invoice.pickSupplier")} /> : items.isPending ? <LoadingState /> : rows.length === 0 ? <EmptyState title={t("invoice.nothingToBill")} /> : (
            <CardBody className="overflow-x-auto p-0">
              <table className="w-full text-left text-[13px]">
                <thead><tr className="border-b border-line bg-surface/70 text-xs text-muted uppercase"><th className="w-10 px-4 py-2.5" /><th className="px-4 py-2.5">{t("products.product")}</th><th className="px-4 py-2.5">{t("nav.goodsReceipts")}</th><th className="px-4 py-2.5">{t("invoice.billQty")}</th><th className="px-4 py-2.5">{t("invoice.costPerUnit")}</th><th className="px-4 py-2.5 text-right">{t("po.amount")}</th></tr></thead>
                <tbody>
                  {rows.map(({ it, sel }) => (
                    <tr key={it.id} className={cn("border-b border-line last:border-0", !sel.on && "opacity-50")}>
                      <td className="px-4 py-2"><input type="checkbox" aria-label={it.product.name} className="size-4 accent-brand-700" checked={sel.on} onChange={(e) => setRow(it.id, it, { on: e.target.checked })} /></td>
                      <td className="px-4 py-2"><ProductCell product={it.product} /></td>
                      <td className="px-4 py-2 text-muted">{it.receipt_number}<span className="block text-xs">{formatDate(it.received_date, i18n.language)}</span></td>
                      <td className="w-36 px-4 py-2"><div className="flex items-center gap-1.5"><Input aria-label={t("invoice.billQty")} inputMode="decimal" value={sel.qty} disabled={!sel.on} onChange={(e) => setRow(it.id, it, { qty: e.target.value })} className="h-8" /><span className="text-xs text-muted">/ {Number(it.billable_base_quantity)}</span></div></td>
                      <td className="w-32 px-4 py-2"><Input aria-label={t("invoice.costPerUnit")} inputMode="decimal" value={sel.cost} disabled={!sel.on} onChange={(e) => setRow(it.id, it, { cost: e.target.value })} className="h-8" /></td>
                      <td className="px-4 py-2 text-right"><Money value={lineTotals(sel.qty, sel.cost, it.tax_rate).total} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </CardBody>
          )}
          {chosen.length > 0 && (
            <div className="flex flex-wrap items-end justify-between gap-4 border-t border-line px-5 py-4">
              <Field label={t("po.roundOff")} className="w-36">{(p) => <Input {...p} inputMode="decimal" value={roundOff} onChange={(e) => setRoundOff(e.target.value)} />}</Field>
              <Totals taxable={totals.taxable} tax={totals.tax} roundOff={roundOff} />
            </div>
          )}
          <div className="flex justify-end gap-2 border-t border-line px-5 py-3">
            <Button variant="secondary" onClick={() => navigate("/supplier-invoices")}>{t("common.cancel")}</Button>
            <Button disabled={!valid} loading={save.isPending} onClick={() => { setError(null); save.mutate(); }}>{t("invoice.save")}</Button>
          </div>
        </Card>
      </div>
    </>
  );
}

export function SupplierInvoiceDetailPage() {
  const { id = "" } = useParams();
  const { t, i18n } = useTranslation();
  const session = useSession();
  const [paying, setPaying] = useState(false);
  const inv = useQuery({ queryKey: session.key("supplier-invoices", id), queryFn: () => api<SupplierInvoice>(`/supplier-invoices/${id}/`) });
  const payments = useQuery({
    queryKey: session.key("supplier-payments", "invoice", id),
    queryFn: () => api<{ results: SupplierPayment[] }>("/supplier-payments/", { query: { invoice: id } }),
  });
  if (inv.isPending) return <LoadingState />;
  if (inv.isError) return <ErrorState error={inv.error} onRetry={() => inv.refetch()} />;
  const i = inv.data;

  return (
    <>
      <PageHeader
        title={i.invoice_number}
        description={<span className="inline-flex flex-wrap items-center gap-2">{i.supplier_name} · {formatDate(i.invoice_date, i18n.language)} <StatusBadge status={i.status} /></span>}
        crumbs={[{ label: t("nav.supplierInvoices"), to: "/supplier-invoices" }, { label: i.invoice_number }]}
        actions={i.status !== "paid" && session.can("payment.manage") && <Button icon={<Wallet className="size-4" />} onClick={() => setPaying(true)}>{t("payment.record")}</Button>}
      />
      <div className="grid gap-6 xl:grid-cols-[1fr_340px]">
        <Card>
          <CardBody className="overflow-x-auto p-0">
            <table className="w-full text-left text-[13px]">
              <thead><tr className="border-b border-line bg-surface/70 text-xs text-muted uppercase"><th className="px-4 py-2.5">{t("products.product")}</th><th className="px-4 py-2.5">{t("nav.goodsReceipts")}</th><th className="px-4 py-2.5 text-right">{t("inventory.quantity")}</th><th className="px-4 py-2.5 text-right">{t("invoice.costPerUnit")}</th><th className="px-4 py-2.5 text-right">{t("po.amount")}</th></tr></thead>
              <tbody>
                {i.items.map((it) => (
                  <tr key={it.id} className="border-b border-line last:border-0">
                    <td className="px-4 py-2"><ProductCell product={it.product} /></td>
                    <td className="px-4 py-2 text-muted">{it.receipt_number}</td>
                    <td className="px-4 py-2 text-right"><Qty value={it.base_quantity} unit={it.product.base_unit_code} /></td>
                    <td className="px-4 py-2 text-right"><Money value={it.unit_cost} /></td>
                    <td className="px-4 py-2 text-right"><Money value={Number(it.taxable_amount) + Number(it.tax_amount)} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardBody>
          <div className="border-t border-line px-5 py-4"><Totals taxable={i.subtotal} tax={i.tax_total} roundOff={i.round_off} /></div>
        </Card>
        <Card className="self-start">
          <CardHeader title={t("invoice.payments")} />
          <CardBody className="space-y-3">
            <div className="flex justify-between text-[13px]"><span className="text-muted">{t("invoice.due")}</span><span>{formatDate(i.due_date, i18n.language)}</span></div>
            <div className="flex justify-between text-[13px]"><span className="text-muted">{t("invoice.paid")}</span><Money value={i.paid_amount} /></div>
            <div className="flex justify-between text-sm font-semibold"><span>{t("invoice.balance")}</span><Money value={i.balance_due} /></div>
            <ul className="divide-y divide-line border-t border-line pt-2">
              {payments.data?.results.map((p) => (
                <li key={p.id} className="flex justify-between py-2 text-[13px]">
                  <span>{t(`payment.methods.${p.method}`)}{p.reference && <span className="block text-xs text-muted">{p.reference}</span>}</span>
                  <span className="text-right"><Money value={p.amount} /><span className="block text-xs text-muted">{formatDate(p.paid_on, i18n.language)}</span></span>
                </li>
              ))}
            </ul>
          </CardBody>
        </Card>
      </div>
      {paying && <PaymentModal supplier={{ id: i.supplier, name: i.supplier_name }} invoice={i} onClose={() => setPaying(false)} />}
    </>
  );
}
