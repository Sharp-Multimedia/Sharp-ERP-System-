import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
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
import type { GoodsReceipt, ProductBrief, PurchaseOrder } from "@/types/api";

import { Totals } from "./PurchaseOrdersPage";
import { Money, SupplierSelect, lineTotals, unitOptions } from "./shared";
import { SerialInput, parseSerials, serialsProblem } from "@/features/inventory/SerialInput";

export function GoodsReceiptsPage() {
  const { t, i18n } = useTranslation();
  const session = useSession();
  const navigate = useNavigate();
  const [status, setStatus] = useState("");
  const list = useList<GoodsReceipt>(session.key("goods-receipts"), "/goods-receipts/", { filters: { status } });
  const data = list.query.data;

  const columns: Column<GoodsReceipt>[] = [
    { key: "number", header: t("inventory.number"), cell: (g) => <span className="font-mono text-[13px] font-medium">{g.number}</span> },
    { key: "supplier", header: t("purchasing.supplier"), cell: (g) => <div><p className="font-medium">{g.supplier_name}</p><p className="text-xs text-muted">{g.purchase_order_number ?? t("grn.direct")}{g.supplier_reference && ` · ${g.supplier_reference}`}</p></div> },
    { key: "date", header: t("grn.receivedDate"), cell: (g) => <span className="text-muted">{formatDate(g.received_date, i18n.language)}</span> },
    { key: "store", header: t("shell.store"), cell: (g) => g.store_name },
    { key: "total", header: t("po.total"), className: "text-right", headerClassName: "text-right", cell: (g) => <Money value={g.total} /> },
    { key: "status", header: t("common.status"), cell: (g) => <StatusBadge status={g.status} /> },
  ];

  return (
    <>
      <PageHeader
        title={t("nav.goodsReceipts")}
        description={t("grn.subtitle")}
        actions={session.can("purchase.manage") && <Button icon={<Plus className="size-4" />} onClick={() => navigate("/goods-receipts/new")}>{t("grn.new")}</Button>}
      />
      <Card>
        <div className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-3">
          <SearchInput value={list.search} onChange={list.setSearch} className="w-full max-w-xs" />
          <Select aria-label={t("common.status")} value={status} onChange={(e) => setStatus(e.target.value)} className="w-auto">
            <option value="">{t("products.allStatuses")}</option>
            <option value="draft">{t("status.draft")}</option>
            <option value="posted">{t("status.posted")}</option>
          </Select>
        </div>
        <DataTable
          caption={t("nav.goodsReceipts")}
          columns={columns}
          rows={data?.results}
          rowKey={(g) => g.id}
          loading={list.query.isFetching}
          error={list.query.error}
          onRetry={() => list.query.refetch()}
          onRowClick={(g) => navigate(`/goods-receipts/${g.id}`)}
          empty={<EmptyState title={t("grn.empty")} hint={t("grn.emptyHint")} />}
          footer={data && <Pagination page={list.page} pageSize={list.pageSize} count={data.count} onPageChange={list.setPage} />}
        />
      </Card>
    </>
  );
}

interface Line {
  key: string;
  po_item: string | null;
  product: ProductBrief & { tax: string };
  units: { id: string; code: string; factor: number }[];
  unit: string;
  quantity: string;
  free_quantity: string;
  unit_cost: string;
  discount_amount: string;
  batch_no: string;
  expiry_date: string;
  mfg_date: string;
  mrp: string;
  serials: string;
}

export function GRNFormPage() {
  const { t, i18n } = useTranslation();
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const poId = params.get("po");
  const po = useQuery({ queryKey: session.key("purchase-orders", poId), queryFn: () => api<PurchaseOrder>(`/purchase-orders/${poId}/`), enabled: !!poId });
  const [store, setStore] = useState(session.store?.id ?? "");
  const [supplier, setSupplier] = useState("");
  const [reference, setReference] = useState("");
  const [receivedDate, setReceivedDate] = useState(new Date().toISOString().slice(0, 10));
  const [notes, setNotes] = useState("");
  const [lines, setLines] = useState<Line[]>([]);
  const [error, setError] = useState<string | null>(null);

  // Prefill from the purchase order's pending quantities.
  useEffect(() => {
    if (!po.data) return;
    setStore(po.data.store);
    setSupplier(po.data.supplier);
    setLines(
      po.data.items
        .filter((it) => Number(it.pending_base_quantity) > 0)
        .map((it) => ({
          key: it.id, po_item: it.id, product: { ...it.product, tax: it.tax_rate },
          units: [{ id: it.unit, code: it.unit_code, factor: Number(it.factor) }], unit: it.unit,
          quantity: String(Number(it.pending_base_quantity) / Number(it.factor)), free_quantity: "", unit_cost: it.unit_cost,
          discount_amount: "", batch_no: "", expiry_date: "", mfg_date: "", mrp: "", serials: "",
        })),
    );
  }, [po.data]);

  const update = (key: string, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  const save = useMutation({
    mutationFn: (post: boolean) =>
      api<GoodsReceipt>("/goods-receipts/", {
        method: "POST",
        storeId: store,
        body: {
          store, supplier, purchase_order: poId, received_date: receivedDate, supplier_reference: reference, notes, post,
          items: lines.flatMap((l) => {
            const base = {
              po_item: l.po_item, product: l.product.id, unit: l.unit, unit_cost: l.unit_cost, expiry_date: l.expiry_date || null,
              mfg_date: l.mfg_date || null, mrp: l.mrp || null,
            };
            if (!l.product.track_serials) {
              return [{ ...base, quantity: l.quantity || "0", free_quantity: l.free_quantity || "0", discount_amount: l.discount_amount || "0", batch_no: l.batch_no }];
            }
            // One line per IMEI: paid units first, then free ones; the discount is spread over the paid units.
            const serials = parseSerials(l.serials);
            const paid = Number(l.quantity || 0);
            const disc = Number(l.discount_amount || 0);
            const each = paid > 0 ? Math.floor((disc / paid) * 100) / 100 : 0;
            return serials.map((sn, i) => ({
              ...base, batch_no: sn, quantity: i < paid ? "1" : "0", free_quantity: i < paid ? "0" : "1",
              discount_amount: i < paid ? (i === paid - 1 ? (disc - each * (paid - 1)).toFixed(2) : each.toFixed(2)) : "0",
            }));
          }),
        },
      }),
    onSuccess: async (g) => {
      toast.success(g.status === "posted" ? t("grn.posted", { number: g.number }) : t("grn.saved", { number: g.number }));
      await qc.invalidateQueries({ queryKey: session.key() });
      navigate(`/goods-receipts/${g.id}`, { replace: true });
    },
    onError: (e) => setError(e instanceof ApiError ? (Object.values(e.fieldErrors())[0] ?? e.message) : errorMessage(e, t)),
  });

  if (poId && po.isPending) return <LoadingState />;
  const totals = lines.reduce((a, l) => {
    const x = lineTotals(l.quantity, l.unit_cost, l.product.tax, l.discount_amount);
    return { taxable: a.taxable + x.taxable, tax: a.tax + x.tax };
  }, { taxable: 0, tax: 0 });
  const expectedSerials = (l: Line) => (Number(l.quantity || 0) + Number(l.free_quantity || 0)) * (l.units.find((u) => u.id === l.unit)?.factor ?? 1);
  const missingBatch = lines.some((l) =>
    l.product.track_serials
      ? serialsProblem(l.serials, expectedSerials(l)) !== null || (l.product.track_expiry && !l.expiry_date)
      : (l.product.track_batches && !l.batch_no.trim()) || (l.product.track_expiry && !l.expiry_date),
  );
  const valid = store && supplier && lines.length > 0 && lines.every((l) => Number(l.quantity || 0) + Number(l.free_quantity || 0) > 0 && l.unit_cost !== "") && !missingBatch;

  return (
    <>
      <PageHeader title={t("grn.new")} description={po.data ? t("grn.againstPo", { number: po.data.number }) : t("grn.direct")} crumbs={[{ label: t("nav.goodsReceipts"), to: "/goods-receipts" }, { label: t("grn.new") }]} />
      <div className="space-y-6">
        {error && <InlineAlert>{error}</InlineAlert>}
        <Card>
          <CardBody className="grid gap-4 md:grid-cols-4">
            <SupplierSelect value={supplier} onChange={setSupplier} disabled={!!poId} />
            {poId ? <Field label={t("shell.store")}>{(p) => <Input {...p} disabled value={po.data?.store_name ?? ""} />}</Field> : <StoreSelect value={store} onChange={setStore} label={t("shell.store")} perm="purchase.manage" />}
            <Field label={t("grn.receivedDate")} required>{(p) => <Input {...p} type="date" value={receivedDate} onChange={(e) => setReceivedDate(e.target.value)} />}</Field>
            <Field label={t("grn.reference")} hint={t("grn.referenceHint")}>{(p) => <Input {...p} value={reference} maxLength={60} onChange={(e) => setReference(e.target.value)} />}</Field>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title={t("po.items")} description={t("grn.itemsHelp")} />
          <CardBody className="space-y-4">
            {!poId && (
              <ProductPicker
                excludeIds={lines.map((l) => l.product.id)}
                onPick={(p) => setLines((ls) => [...ls, {
                  key: `${p.id}-${Date.now()}`, po_item: null,
                  product: { id: p.id, sku: p.sku, name: p.name, translations: p.translations, base_unit_code: p.base_unit_code, track_batches: p.track_batches, track_expiry: p.track_expiry, track_serials: p.track_serials, tax: p.tax_rate_value },
                  units: unitOptions(p), unit: p.base_unit, quantity: "", free_quantity: "", unit_cost: p.purchase_price ?? "", discount_amount: "",
                  batch_no: "", expiry_date: "", mfg_date: "", mrp: p.mrp, serials: "",
                }])}
              />
            )}
            {lines.length === 0 ? <p className="py-6 text-center text-[13px] text-muted">{poId ? t("grn.nothingPending") : t("inventory.addProductsHint")}</p> : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[900px] text-left text-[13px]">
                  <thead><tr className="border-b border-line text-xs text-muted uppercase">
                    <th className="py-2 pr-2">{t("products.product")}</th><th className="py-2 pr-2">{t("products.unit")}</th><th className="py-2 pr-2">{t("grn.qty")}</th><th className="py-2 pr-2">{t("grn.free")}</th><th className="py-2 pr-2">{t("po.unitCost")}</th><th className="py-2 pr-2">{t("grn.discount")}</th><th className="py-2 pr-2">{t("inventory.batch")}</th><th className="py-2 pr-2">{t("inventory.expiry")}</th><th className="py-2 pr-2 text-right">{t("po.amount")}</th><th />
                  </tr></thead>
                  <tbody>
                    {lines.map((l) => (
                      <tr key={l.key} className="border-b border-line align-top last:border-0">
                        <td className="py-2 pr-2"><p className="font-medium">{localName(l.product, i18n.language)}</p><p className="font-mono text-xs text-muted">{l.product.sku}</p></td>
                        <td className="w-24 py-2 pr-2">
                          <Select aria-label={t("products.unit")} value={l.unit} disabled={!!l.po_item} onChange={(e) => update(l.key, { unit: e.target.value })} className="h-8">
                            {l.units.map((u) => <option key={u.id} value={u.id}>{u.code}</option>)}
                          </Select>
                        </td>
                        <td className="w-20 py-2 pr-2"><Input aria-label={t("grn.qty")} inputMode="decimal" value={l.quantity} onChange={(e) => update(l.key, { quantity: e.target.value })} className="h-8" /></td>
                        <td className="w-20 py-2 pr-2"><Input aria-label={t("grn.free")} inputMode="decimal" value={l.free_quantity} onChange={(e) => update(l.key, { free_quantity: e.target.value })} className="h-8" /></td>
                        <td className="w-24 py-2 pr-2"><Input aria-label={t("po.unitCost")} inputMode="decimal" value={l.unit_cost} onChange={(e) => update(l.key, { unit_cost: e.target.value })} className="h-8" /></td>
                        <td className="w-20 py-2 pr-2"><Input aria-label={t("grn.discount")} inputMode="decimal" value={l.discount_amount} onChange={(e) => update(l.key, { discount_amount: e.target.value })} className="h-8" /></td>
                        <td className="w-28 py-2 pr-2">{l.product.track_serials ? <SerialInput value={l.serials} onChange={(v) => update(l.key, { serials: v })} expected={expectedSerials(l)} /> : l.product.track_batches ? <Input aria-label={t("inventory.batch")} value={l.batch_no} onChange={(e) => update(l.key, { batch_no: e.target.value })} className="h-8 font-mono" aria-invalid={!l.batch_no.trim()} /> : <span className="text-muted">—</span>}</td>
                        <td className="w-36 py-2 pr-2">{l.product.track_expiry ? <Input aria-label={t("inventory.expiry")} type="date" value={l.expiry_date} onChange={(e) => update(l.key, { expiry_date: e.target.value })} className="h-8" aria-invalid={!l.expiry_date} /> : <span className="text-muted">—</span>}</td>
                        <td className="py-2 pr-2 text-right"><Money value={lineTotals(l.quantity, l.unit_cost, l.product.tax, l.discount_amount).total} /></td>
                        <td className="py-2"><IconButton label={t("common.remove")} onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))} className="size-8"><Trash2 className="size-4" /></IconButton></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {missingBatch && <InlineAlert tone="warning">{t("grn.batchNeeded")}</InlineAlert>}
            {lines.length > 0 && <Totals taxable={totals.taxable} tax={totals.tax} />}
            <Field label={t("supplier.notes")}>{(p) => <Textarea {...p} value={notes} onChange={(e) => setNotes(e.target.value)} className="min-h-14" />}</Field>
          </CardBody>
          <div className="flex flex-wrap justify-end gap-2 border-t border-line px-5 py-3">
            <Button variant="secondary" onClick={() => navigate(-1)}>{t("common.cancel")}</Button>
            <Button variant="secondary" disabled={!valid} loading={save.isPending && save.variables === false} onClick={() => { setError(null); save.mutate(false); }}>{t("grn.saveDraft")}</Button>
            <Button disabled={!valid} loading={save.isPending && save.variables === true} onClick={() => { setError(null); save.mutate(true); }}>{t("grn.saveAndPost")}</Button>
          </div>
        </Card>
      </div>
    </>
  );
}

export function GRNDetailPage() {
  const { id = "" } = useParams();
  const { t, i18n } = useTranslation();
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const [confirm, setConfirm] = useState(false);
  const grn = useQuery({ queryKey: session.key("goods-receipts", id), queryFn: () => api<GoodsReceipt>(`/goods-receipts/${id}/`) });
  const post = useMutation({
    mutationFn: () => api<GoodsReceipt>(`/goods-receipts/${id}/post/`, { method: "POST", storeId: grn.data?.store }),
    onSuccess: async (g) => {
      toast.success(t("grn.posted", { number: g.number }));
      setConfirm(false);
      await qc.invalidateQueries({ queryKey: session.key() });
    },
    onError: (e) => {
      setConfirm(false);
      toast.error(errorMessage(e, t));
    },
  });

  if (grn.isPending) return <LoadingState />;
  if (grn.isError) return <ErrorState error={grn.error} onRetry={() => grn.refetch()} />;
  const g = grn.data;
  const canPost = g.status === "draft" && (session.membership?.stores.find((s) => s.id === g.store)?.permissions.includes("purchase.manage") ?? false);

  return (
    <>
      <PageHeader
        title={g.number}
        description={<span className="inline-flex flex-wrap items-center gap-2">{g.supplier_name} · {g.store_name}{g.purchase_order_number && ` · ${g.purchase_order_number}`} <StatusBadge status={g.status} /></span>}
        crumbs={[{ label: t("nav.goodsReceipts"), to: "/goods-receipts" }, { label: g.number }]}
        actions={canPost && <Button onClick={() => setConfirm(true)}>{t("grn.post")}</Button>}
      />
      {g.status === "draft" && <div className="mb-4"><InlineAlert tone="warning">{t("grn.draftNote")}</InlineAlert></div>}
      <Card>
        <CardBody className="overflow-x-auto p-0">
          <table className="w-full text-left text-[13px]">
            <thead><tr className="border-b border-line bg-surface/70 text-xs text-muted uppercase">
              <th className="px-4 py-2.5">{t("products.product")}</th><th className="px-4 py-2.5">{t("inventory.batch")}</th><th className="px-4 py-2.5 text-right">{t("grn.qty")}</th><th className="px-4 py-2.5 text-right">{t("grn.stockIn")}</th><th className="px-4 py-2.5 text-right">{t("po.unitCost")}</th><th className="px-4 py-2.5 text-right">{t("po.amount")}</th>
            </tr></thead>
            <tbody>
              {g.items.map((it) => (
                <tr key={it.id} className="border-b border-line last:border-0">
                  <td className="px-4 py-2"><ProductCell product={it.product} /></td>
                  <td className="px-4 py-2 font-mono text-xs">{it.batch_no || "—"}{it.expiry_date && <span className="block text-muted">{formatDate(it.expiry_date, i18n.language)}</span>}</td>
                  <td className="px-4 py-2 text-right"><Qty value={it.quantity} unit={it.unit_code} />{Number(it.free_quantity) > 0 && <span className="block text-xs text-success-700">+{Number(it.free_quantity)} {t("grn.free")}</span>}</td>
                  <td className="px-4 py-2 text-right"><Qty value={it.base_quantity} unit={it.product.base_unit_code} /></td>
                  <td className="px-4 py-2 text-right"><Money value={it.unit_cost} /></td>
                  <td className="px-4 py-2 text-right"><Money value={Number(it.taxable_amount) + Number(it.tax_amount)} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardBody>
        <div className="border-t border-line px-5 py-4"><Totals taxable={g.subtotal} tax={g.tax_total} /></div>
      </Card>
      <p className="mt-4 text-[13px] text-muted">
        {t("grn.receivedDate")}: {formatDate(g.received_date, i18n.language)}{g.supplier_reference && ` · ${t("grn.reference")}: ${g.supplier_reference}`}
        {g.posted_by_name && ` · ${t("grn.postedBy", { name: g.posted_by_name })}`}
      </p>
      <ConfirmDialog open={confirm} onClose={() => setConfirm(false)} onConfirm={() => post.mutate()} loading={post.isPending} title={t("grn.postTitle", { number: g.number })} body={t("grn.postBody")} confirmLabel={t("grn.post")} />
    </>
  );
}
