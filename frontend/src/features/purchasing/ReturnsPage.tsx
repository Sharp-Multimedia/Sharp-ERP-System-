import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";

import { Button, IconButton } from "@/components/ui/Button";
import { Card, CardBody, CardHeader } from "@/components/ui/Card";
import { DataTable, Pagination, type Column } from "@/components/ui/DataTable";
import { Field, Input, Select } from "@/components/ui/Form";
import { Modal } from "@/components/ui/Modal";
import { PageHeader } from "@/components/ui/PageHeader";
import { ProductPicker } from "@/components/ui/ProductPicker";
import { EmptyState, InlineAlert, errorMessage } from "@/components/ui/States";
import { useToast } from "@/components/ui/Toast";
import { useSession } from "@/features/auth/session";
import { localName } from "@/features/catalog/api";
import { BatchSelect } from "@/features/inventory/BatchSelect";
import { ProductCell, Qty, StoreSelect } from "@/features/inventory/shared";
import { ApiError, api } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { useList } from "@/lib/useList";
import type { Bucket, Product, PurchaseReturn } from "@/types/api";

import { Money, SupplierSelect } from "./shared";

export function PurchaseReturnsPage() {
  const { t, i18n } = useTranslation();
  const session = useSession();
  const navigate = useNavigate();
  const [viewing, setViewing] = useState<PurchaseReturn | null>(null);
  const list = useList<PurchaseReturn>(session.key("purchase-returns"), "/purchase-returns/");
  const data = list.query.data;
  const columns: Column<PurchaseReturn>[] = [
    { key: "number", header: t("inventory.number"), cell: (r) => <span className="font-mono text-[13px] font-medium">{r.number}</span> },
    { key: "supplier", header: t("purchasing.supplier"), cell: (r) => r.supplier_name },
    { key: "reason", header: t("inventory.reason"), cell: (r) => <span className="line-clamp-1">{r.reason}</span> },
    { key: "total", header: t("po.total"), className: "text-right", headerClassName: "text-right", cell: (r) => <Money value={r.total} /> },
    { key: "when", header: t("audit.when"), cell: (r) => <span className="text-muted">{formatDateTime(r.created_at, i18n.language)}</span> },
  ];
  return (
    <>
      <PageHeader
        title={t("nav.purchaseReturns")}
        description={t("preturn.subtitle")}
        actions={session.can("purchase.manage") && <Button icon={<Plus className="size-4" />} onClick={() => navigate("/purchase-returns/new")}>{t("preturn.new")}</Button>}
      />
      <Card>
        <DataTable
          caption={t("nav.purchaseReturns")}
          columns={columns}
          rows={data?.results}
          rowKey={(r) => r.id}
          loading={list.query.isFetching}
          error={list.query.error}
          onRetry={() => list.query.refetch()}
          onRowClick={setViewing}
          empty={<EmptyState title={t("preturn.empty")} />}
          footer={data && <Pagination page={list.page} pageSize={list.pageSize} count={data.count} onPageChange={list.setPage} />}
        />
      </Card>
      <Modal open={!!viewing} onClose={() => setViewing(null)} title={viewing ? `${viewing.number} · ${viewing.supplier_name}` : ""} description={viewing?.reason} size="lg">
        {viewing && (
          <table className="w-full text-left text-[13px]">
            <tbody>
              {viewing.items.map((it) => (
                <tr key={it.id} className="border-b border-line last:border-0">
                  <td className="py-2"><ProductCell product={it.product} /></td>
                  <td className="py-2 font-mono text-xs">{it.batch_no || "—"} · {t(`bucket.${it.bucket}`)}</td>
                  <td className="py-2 text-right"><Qty value={it.base_quantity} unit={it.product.base_unit_code} /></td>
                  <td className="py-2 text-right"><Money value={it.amount} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Modal>
    </>
  );
}

interface Line {
  key: string;
  product: Product;
  batch: string;
  bucket: Bucket;
  quantity: string;
}

export function PurchaseReturnFormPage() {
  const { t, i18n } = useTranslation();
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const navigate = useNavigate();
  const [store, setStore] = useState(session.store?.id ?? "");
  const [supplier, setSupplier] = useState("");
  const [reason, setReason] = useState("");
  const [lines, setLines] = useState<Line[]>([]);
  const [error, setError] = useState<string | null>(null);
  const update = (key: string, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  const save = useMutation({
    mutationFn: () =>
      api<PurchaseReturn>("/purchase-returns/", {
        method: "POST",
        storeId: store,
        body: { store, supplier, reason, items: lines.map((l) => ({ batch: l.batch, bucket: l.bucket, base_quantity: l.quantity })) },
      }),
    onSuccess: async (r) => {
      toast.success(t("preturn.saved", { number: r.number }));
      await qc.invalidateQueries({ queryKey: session.key() });
      navigate("/purchase-returns");
    },
    onError: (e) => setError(e instanceof ApiError ? (Object.values(e.fieldErrors())[0] ?? e.message) : errorMessage(e, t)),
  });
  const valid = store && supplier && reason.trim() && lines.length > 0 && lines.every((l) => l.batch && Number(l.quantity) > 0);

  return (
    <>
      <PageHeader title={t("preturn.new")} crumbs={[{ label: t("nav.purchaseReturns"), to: "/purchase-returns" }, { label: t("preturn.new") }]} />
      <div className="space-y-6">
        {error && <InlineAlert>{error}</InlineAlert>}
        <Card>
          <CardBody className="grid gap-4 md:grid-cols-3">
            <SupplierSelect value={supplier} onChange={setSupplier} />
            <StoreSelect value={store} onChange={(v) => { setStore(v); setLines([]); }} label={t("shell.store")} perm="purchase.manage" />
            <Field label={t("inventory.reason")} required>{(p) => <Input {...p} value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} placeholder={t("preturn.reasonHint")} />}</Field>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title={t("po.items")} />
          <CardBody className="space-y-4">
            <ProductPicker onPick={(p) => setLines((ls) => [...ls, { key: `${p.id}-${Date.now()}`, product: p, batch: "", bucket: "sellable", quantity: "" }])} />
            {lines.length === 0 ? <p className="py-6 text-center text-[13px] text-muted">{t("inventory.addProductsHint")}</p> : (
              <table className="w-full text-left text-[13px]">
                <tbody>
                  {lines.map((l) => (
                    <tr key={l.key} className="border-b border-line last:border-0">
                      <td className="py-2 pr-3"><p className="font-medium">{localName(l.product, i18n.language)}</p><p className="font-mono text-xs text-muted">{l.product.sku}</p></td>
                      <td className="w-36 py-2 pr-3">
                        <Select aria-label={t("inventory.bucket")} value={l.bucket} onChange={(e) => update(l.key, { bucket: e.target.value as Bucket, batch: "" })} className="h-8">
                          {(["sellable", "damaged", "quarantine"] as Bucket[]).map((b) => <option key={b} value={b}>{t(`bucket.${b}`)}</option>)}
                        </Select>
                      </td>
                      <td className="w-56 py-2 pr-3"><BatchSelect storeId={store} productId={l.product.id} bucket={l.bucket} value={l.batch} onChange={(v) => update(l.key, { batch: v })} allowAuto={false} /></td>
                      <td className="w-32 py-2 pr-3"><div className="flex items-center gap-1.5"><Input aria-label={t("inventory.quantity")} inputMode="decimal" value={l.quantity} onChange={(e) => update(l.key, { quantity: e.target.value })} className="h-8" /><span className="text-xs text-muted">{l.product.base_unit_code}</span></div></td>
                      <td className="py-2"><IconButton label={t("common.remove")} onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))} className="size-8"><Trash2 className="size-4" /></IconButton></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </CardBody>
          <div className="flex justify-end gap-2 border-t border-line px-5 py-3">
            <Button variant="secondary" onClick={() => navigate("/purchase-returns")}>{t("common.cancel")}</Button>
            <Button disabled={!valid} loading={save.isPending} onClick={() => { setError(null); save.mutate(); }}>{t("preturn.post")}</Button>
          </div>
        </Card>
        <p className="text-xs text-muted">{t("preturn.note")}</p>
      </div>
    </>
  );
}
