import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { PackageCheck, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";

import { Button, IconButton } from "@/components/ui/Button";
import { Card, CardBody, CardHeader } from "@/components/ui/Card";
import { DataTable, Pagination, SearchInput, type Column } from "@/components/ui/DataTable";
import { Field, Input, Select, Textarea } from "@/components/ui/Form";
import { ConfirmDialog } from "@/components/ui/Modal";
import { PageHeader } from "@/components/ui/PageHeader";
import { ProductPicker } from "@/components/ui/ProductPicker";
import { EmptyState, ErrorState, InlineAlert, LoadingState, errorMessage } from "@/components/ui/States";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { useToast } from "@/components/ui/Toast";
import { useSession } from "@/features/auth/session";
import { localName } from "@/features/catalog/api";
import { ProductCell, Qty, StoreSelect } from "@/features/inventory/shared";
import { ApiError, api } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { useList } from "@/lib/useList";
import type { POStatus, Product, PurchaseOrder } from "@/types/api";

import { Money, SupplierSelect, lineTotals, unitOptions } from "./shared";

const STATUSES: POStatus[] = ["draft", "pending_approval", "approved", "partially_received", "received", "closed", "cancelled"];

export function PurchaseOrdersPage() {
  const { t, i18n } = useTranslation();
  const session = useSession();
  const navigate = useNavigate();
  const [status, setStatus] = useState("");
  const list = useList<PurchaseOrder>(session.key("purchase-orders"), "/purchase-orders/", { filters: { status } });
  const data = list.query.data;

  const columns: Column<PurchaseOrder>[] = [
    { key: "number", header: t("inventory.number"), cell: (o) => <span className="font-mono text-[13px] font-medium">{o.number}</span> },
    { key: "supplier", header: t("purchasing.supplier"), cell: (o) => <div><p className="font-medium">{o.supplier_name}</p><p className="text-xs text-muted">{o.store_name}</p></div> },
    { key: "date", header: t("po.orderDate"), sortKey: "order_date", cell: (o) => <span className="text-muted">{formatDate(o.order_date, i18n.language)}</span> },
    { key: "total", header: t("po.total"), sortKey: "total", className: "text-right", headerClassName: "text-right", cell: (o) => <Money value={o.total} /> },
    { key: "status", header: t("common.status"), cell: (o) => <StatusBadge status={o.status} /> },
  ];

  return (
    <>
      <PageHeader
        title={t("nav.purchaseOrders")}
        description={t("po.subtitle")}
        actions={session.can("purchase.manage") && <Button icon={<Plus className="size-4" />} onClick={() => navigate("/purchase-orders/new")}>{t("po.new")}</Button>}
      />
      <Card>
        <div className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-3">
          <SearchInput value={list.search} onChange={list.setSearch} className="w-full max-w-xs" />
          <Select aria-label={t("common.status")} value={status} onChange={(e) => setStatus(e.target.value)} className="w-auto">
            <option value="">{t("products.allStatuses")}</option>
            {STATUSES.map((s) => <option key={s} value={s}>{t(`status.${s}`)}</option>)}
          </Select>
        </div>
        <DataTable
          caption={t("nav.purchaseOrders")}
          columns={columns}
          rows={data?.results}
          rowKey={(o) => o.id}
          loading={list.query.isFetching}
          error={list.query.error}
          onRetry={() => list.query.refetch()}
          sort={list.sort}
          onSortChange={list.setSort}
          onRowClick={(o) => navigate(`/purchase-orders/${o.id}`)}
          empty={<EmptyState title={list.search || status ? t("common.noResults") : t("po.empty")} />}
          footer={data && <Pagination page={list.page} pageSize={list.pageSize} count={data.count} onPageChange={list.setPage} />}
        />
      </Card>
    </>
  );
}

interface Line {
  key: string;
  product: Pick<Product, "id" | "name" | "sku" | "translations" | "base_unit" | "base_unit_code" | "conversions" | "tax_rate_value" | "purchase_price">;
  unit: string;
  quantity: string;
  unit_cost: string;
}

export function POFormPage() {
  const { id } = useParams();
  const session = useSession();
  const po = useQuery({ queryKey: session.key("purchase-orders", id), queryFn: () => api<PurchaseOrder>(`/purchase-orders/${id}/`), enabled: !!id });
  if (id && po.isPending) return <LoadingState />;
  if (id && po.isError) return <ErrorState error={po.error} />;
  return <POForm order={po.data} />;
}

function POForm({ order }: { order?: PurchaseOrder }) {
  const { t, i18n } = useTranslation();
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [store, setStore] = useState(order?.store ?? session.store?.id ?? "");
  const [supplier, setSupplier] = useState(order?.supplier ?? params.get("supplier") ?? "");
  const [expected, setExpected] = useState(order?.expected_date ?? "");
  const [notes, setNotes] = useState(order?.notes ?? "");
  const [lines, setLines] = useState<Line[]>(
    order?.items.map((it) => ({
      key: it.id,
      product: { ...it.product, base_unit: "", conversions: [], tax_rate_value: it.tax_rate, purchase_price: null },
      unit: it.unit,
      quantity: String(Number(it.quantity)),
      unit_cost: it.unit_cost,
    })) ?? [],
  );
  const [error, setError] = useState<string | null>(null);
  const update = (key: string, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  const save = useMutation({
    mutationFn: () => {
      const body = {
        store, supplier, expected_date: expected || null, notes,
        items: lines.map((l) => ({ product: l.product.id, unit: l.unit, quantity: l.quantity, unit_cost: l.unit_cost })),
      };
      return order ? api<PurchaseOrder>(`/purchase-orders/${order.id}/`, { method: "PATCH", body, storeId: store }) : api<PurchaseOrder>("/purchase-orders/", { method: "POST", body, storeId: store });
    },
    onSuccess: async (o) => {
      toast.success(t("po.saved", { number: o.number }));
      await qc.invalidateQueries({ queryKey: session.key("purchase-orders") });
      navigate(`/purchase-orders/${o.id}`, { replace: true });
    },
    onError: (e) => setError(e instanceof ApiError ? (Object.values(e.fieldErrors())[0] ?? e.message) : errorMessage(e, t)),
  });

  const totals = lines.reduce((acc, l) => {
    const x = lineTotals(l.quantity, l.unit_cost, l.product.tax_rate_value);
    return { taxable: acc.taxable + x.taxable, tax: acc.tax + x.tax };
  }, { taxable: 0, tax: 0 });
  const valid = store && supplier && lines.length > 0 && lines.every((l) => Number(l.quantity) > 0 && l.unit_cost !== "");

  return (
    <>
      <PageHeader title={order ? `${t("po.edit")} ${order.number}` : t("po.new")} crumbs={[{ label: t("nav.purchaseOrders"), to: "/purchase-orders" }, { label: order?.number ?? t("po.new") }]} />
      <div className="space-y-6">
        {error && <InlineAlert>{error}</InlineAlert>}
        <Card>
          <CardBody className="grid gap-4 md:grid-cols-3">
            <SupplierSelect value={supplier} onChange={setSupplier} disabled={!!order} />
            <StoreSelect value={store} onChange={setStore} label={t("po.deliverTo")} perm="purchase.manage" />
            <Field label={t("po.expectedDate")}>{(p) => <Input {...p} type="date" value={expected} onChange={(e) => setExpected(e.target.value)} />}</Field>
            <Field label={t("supplier.notes")} className="md:col-span-3">{(p) => <Textarea {...p} value={notes} onChange={(e) => setNotes(e.target.value)} className="min-h-14" />}</Field>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title={t("po.items")} />
          <CardBody className="space-y-4">
            <ProductPicker
              onPick={(p) => setLines((ls) => [...ls, { key: `${p.id}-${Date.now()}`, product: p, unit: p.base_unit, quantity: "", unit_cost: p.purchase_price ?? "" }])}
              excludeIds={lines.map((l) => l.product.id)}
            />
            {lines.length === 0 ? <p className="py-6 text-center text-[13px] text-muted">{t("inventory.addProductsHint")}</p> : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-[13px]">
                  <thead><tr className="border-b border-line text-xs text-muted uppercase"><th className="py-2 pr-3">{t("products.product")}</th><th className="py-2 pr-3">{t("products.unit")}</th><th className="py-2 pr-3">{t("inventory.quantity")}</th><th className="py-2 pr-3">{t("po.unitCost")}</th><th className="py-2 pr-3 text-right">{t("po.amount")}</th><th /></tr></thead>
                  <tbody>
                    {lines.map((l) => {
                      const units = l.product.base_unit ? unitOptions(l.product) : [{ id: l.unit, code: order?.items.find((i) => i.id === l.key)?.unit_code ?? "", factor: 1 }];
                      const x = lineTotals(l.quantity, l.unit_cost, l.product.tax_rate_value);
                      return (
                        <tr key={l.key} className="border-b border-line last:border-0">
                          <td className="py-2 pr-3"><p className="font-medium">{localName(l.product, i18n.language)}</p><p className="font-mono text-xs text-muted">{l.product.sku} · GST {Number(l.product.tax_rate_value)}%</p></td>
                          <td className="w-28 py-2 pr-3">
                            <Select aria-label={t("products.unit")} value={l.unit} className="h-8" onChange={(e) => {
                              const u = units.find((x) => x.id === e.target.value);
                              const base = l.product.purchase_price ? Number(l.product.purchase_price) : null;
                              update(l.key, { unit: e.target.value, ...(u && base !== null ? { unit_cost: (base * u.factor).toFixed(2) } : {}) });
                            }}>
                              {units.map((u) => <option key={u.id} value={u.id}>{u.code}{u.factor !== 1 ? ` (${u.factor})` : ""}</option>)}
                            </Select>
                          </td>
                          <td className="w-28 py-2 pr-3"><Input aria-label={t("inventory.quantity")} inputMode="decimal" value={l.quantity} onChange={(e) => update(l.key, { quantity: e.target.value })} className="h-8" /></td>
                          <td className="w-32 py-2 pr-3"><Input aria-label={t("po.unitCost")} inputMode="decimal" value={l.unit_cost} onChange={(e) => update(l.key, { unit_cost: e.target.value })} className="h-8" /></td>
                          <td className="py-2 pr-3 text-right"><Money value={x.total} /></td>
                          <td className="py-2"><IconButton label={t("common.remove")} onClick={() => setLines((ls) => ls.filter((y) => y.key !== l.key))} className="size-8"><Trash2 className="size-4" /></IconButton></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            {lines.length > 0 && <Totals taxable={totals.taxable} tax={totals.tax} />}
          </CardBody>
          <div className="flex justify-end gap-2 border-t border-line px-5 py-3">
            <Button variant="secondary" onClick={() => navigate(order ? `/purchase-orders/${order.id}` : "/purchase-orders")}>{t("common.cancel")}</Button>
            <Button disabled={!valid} loading={save.isPending} onClick={() => { setError(null); save.mutate(); }}>{t("po.saveDraft")}</Button>
          </div>
        </Card>
        <p className="text-xs text-muted">{t("po.costNote")}</p>
      </div>
    </>
  );
}

export function Totals({ taxable, tax, roundOff }: { taxable: number | string; tax: number | string; roundOff?: number | string }) {
  const { t } = useTranslation();
  const total = Number(taxable) + Number(tax) + Number(roundOff ?? 0);
  return (
    <dl className="ml-auto w-full max-w-xs space-y-1 text-[13px]">
      <div className="flex justify-between"><dt className="text-muted">{t("po.taxable")}</dt><dd><Money value={taxable} /></dd></div>
      <div className="flex justify-between"><dt className="text-muted">{t("po.gst")}</dt><dd><Money value={tax} /></dd></div>
      {roundOff !== undefined && Number(roundOff) !== 0 && <div className="flex justify-between"><dt className="text-muted">{t("po.roundOff")}</dt><dd><Money value={roundOff} /></dd></div>}
      <div className="flex justify-between border-t border-line pt-1 text-sm font-semibold"><dt>{t("po.total")}</dt><dd><Money value={total} /></dd></div>
    </dl>
  );
}

export function PODetailPage() {
  const { id = "" } = useParams();
  const { t, i18n } = useTranslation();
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const navigate = useNavigate();
  const [confirm, setConfirm] = useState<"submit" | "approve" | "cancel" | "close" | null>(null);
  const po = useQuery({ queryKey: session.key("purchase-orders", id), queryFn: () => api<PurchaseOrder>(`/purchase-orders/${id}/`) });

  const act = useMutation({
    mutationFn: (action: string) => api<PurchaseOrder>(`/purchase-orders/${id}/${action}/`, { method: "POST", storeId: po.data?.store }),
    onSuccess: async (_o, action) => {
      toast.success(t(`po.done.${action}`));
      setConfirm(null);
      await qc.invalidateQueries({ queryKey: session.key("purchase-orders") });
    },
    onError: (e) => {
      setConfirm(null);
      toast.error(errorMessage(e, t));
    },
  });

  if (po.isPending) return <LoadingState />;
  if (po.isError) return <ErrorState error={po.error} onRetry={() => po.refetch()} />;
  const o = po.data;
  const storePerms = session.membership?.stores.find((s) => s.id === o.store)?.permissions ?? [];
  const canManage = storePerms.includes("purchase.manage");
  const canApprove = storePerms.includes("purchase.approve");

  return (
    <>
      <PageHeader
        title={o.number}
        description={<span className="inline-flex flex-wrap items-center gap-2">{o.supplier_name} · {o.store_name} <StatusBadge status={o.status} /></span>}
        crumbs={[{ label: t("nav.purchaseOrders"), to: "/purchase-orders" }, { label: o.number }]}
        actions={
          <>
            {o.status === "draft" && canManage && <Button variant="secondary" onClick={() => navigate(`/purchase-orders/${o.id}/edit`)}>{t("common.edit")}</Button>}
            {["draft", "pending_approval", "approved"].includes(o.status) && canManage && <Button variant="ghost" className="text-danger-700" onClick={() => setConfirm("cancel")}>{t("po.cancel")}</Button>}
            {o.status === "draft" && canManage && <Button onClick={() => setConfirm("submit")}>{t("po.submit")}</Button>}
            {o.status === "pending_approval" && canApprove && <Button onClick={() => setConfirm("approve")}>{t("po.approve")}</Button>}
            {["approved", "partially_received"].includes(o.status) && canManage && (
              <>
                <Button variant="secondary" onClick={() => setConfirm("close")}>{t("po.close")}</Button>
                <Button icon={<PackageCheck className="size-4" />} onClick={() => navigate(`/goods-receipts/new?po=${o.id}`)}>{t("po.receive")}</Button>
              </>
            )}
          </>
        }
      />
      {o.status === "pending_approval" && !canApprove && <div className="mb-4"><InlineAlert tone="warning">{t("po.awaitingApproval")}</InlineAlert></div>}
      <Card>
        <CardBody className="overflow-x-auto p-0">
          <table className="w-full text-left text-[13px]">
            <thead><tr className="border-b border-line bg-surface/70 text-xs text-muted uppercase">
              <th className="px-4 py-2.5">{t("products.product")}</th><th className="px-4 py-2.5 text-right">{t("po.ordered")}</th><th className="px-4 py-2.5 text-right">{t("po.received")}</th><th className="px-4 py-2.5 text-right">{t("po.invoiced")}</th><th className="px-4 py-2.5 text-right">{t("po.unitCost")}</th><th className="px-4 py-2.5 text-right">{t("po.amount")}</th>
            </tr></thead>
            <tbody>
              {o.items.map((it) => (
                <tr key={it.id} className="border-b border-line last:border-0">
                  <td className="px-4 py-2"><ProductCell product={it.product} /></td>
                  <td className="px-4 py-2 text-right"><Qty value={it.quantity} unit={it.unit_code} />{Number(it.factor) !== 1 && <span className="block text-xs text-muted"><Qty value={it.ordered_base_quantity} unit={it.product.base_unit_code} /></span>}</td>
                  <td className="px-4 py-2 text-right"><Qty value={it.received_base_quantity} unit={it.product.base_unit_code} /></td>
                  <td className="px-4 py-2 text-right text-muted"><Qty value={it.invoiced_base_quantity} unit={it.product.base_unit_code} /></td>
                  <td className="px-4 py-2 text-right"><Money value={it.unit_cost} /></td>
                  <td className="px-4 py-2 text-right"><Money value={lineTotals(it.quantity, it.unit_cost, it.tax_rate).total} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardBody>
        <div className="border-t border-line px-5 py-4"><Totals taxable={o.subtotal} tax={o.tax_total} /></div>
      </Card>
      <dl className="mt-4 grid gap-x-6 gap-y-1 text-[13px] text-muted sm:grid-cols-2">
        <div>{t("po.orderDate")}: {formatDate(o.order_date, i18n.language)}</div>
        {o.expected_date && <div>{t("po.expectedDate")}: {formatDate(o.expected_date, i18n.language)}</div>}
        <div>{t("po.createdBy")}: {o.created_by_name ?? "—"}</div>
        {o.approved_by_name && <div>{t("po.approvedBy")}: {o.approved_by_name}</div>}
        {o.notes && <div className="sm:col-span-2">{o.notes}</div>}
      </dl>
      <ConfirmDialog
        open={!!confirm}
        onClose={() => setConfirm(null)}
        onConfirm={() => confirm && act.mutate(confirm)}
        loading={act.isPending}
        danger={confirm === "cancel"}
        title={confirm ? t(`po.confirm.${confirm}`, { number: o.number }) : ""}
      />
    </>
  );
}
