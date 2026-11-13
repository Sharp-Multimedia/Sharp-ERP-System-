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
import { ApiError, api } from "@/lib/api";
import { formatDate, formatDateTime } from "@/lib/format";
import { useList } from "@/lib/useList";
import type { Adjustment, AdjustmentKind, Product } from "@/types/api";

import { BatchSelect } from "./BatchSelect";
import { ProductCell, Qty, StoreSelect } from "./shared";
import { SerialInput, parseSerials, serialsProblem } from "./SerialInput";

const KINDS: AdjustmentKind[] = ["opening", "increase", "decrease", "damage", "quarantine", "release", "write_off", "expiry"];
const INCOMING: AdjustmentKind[] = ["opening", "increase"];

export function AdjustmentsPage() {
  const { t, i18n } = useTranslation();
  const session = useSession();
  const navigate = useNavigate();
  const [viewing, setViewing] = useState<Adjustment | null>(null);
  const list = useList<Adjustment>(session.key("inventory", "adjustments"), "/inventory/adjustments/");
  const data = list.query.data;

  const columns: Column<Adjustment>[] = [
    { key: "number", header: t("inventory.number"), cell: (a) => <span className="font-mono text-[13px] font-medium">{a.number}</span> },
    { key: "kind", header: t("inventory.kind"), cell: (a) => t(`adjustment.kinds.${a.kind}`) },
    { key: "reason", header: t("inventory.reason"), cell: (a) => <span className="line-clamp-1">{a.reason}</span> },
    { key: "lines", header: t("inventory.lines"), className: "tabular", cell: (a) => a.lines.length },
    { key: "store", header: t("shell.store"), cell: (a) => a.store_name },
    { key: "when", header: t("audit.when"), cell: (a) => <span className="text-muted">{formatDateTime(a.created_at, i18n.language)}<span className="block text-xs">{a.created_by_name}</span></span> },
  ];

  return (
    <>
      <PageHeader
        title={t("inventory.adjustments")}
        description={t("adjustment.subtitle")}
        crumbs={[{ label: t("nav.inventory"), to: "/inventory" }, { label: t("inventory.adjustments") }]}
        actions={session.can("inventory.adjust") && <Button icon={<Plus className="size-4" />} onClick={() => navigate("/inventory/adjustments/new")}>{t("adjustment.new")}</Button>}
      />
      <Card>
        <DataTable
          caption={t("inventory.adjustments")}
          columns={columns}
          rows={data?.results}
          rowKey={(a) => a.id}
          loading={list.query.isFetching}
          error={list.query.error}
          onRetry={() => list.query.refetch()}
          onRowClick={setViewing}
          empty={
            <EmptyState
              title={t("adjustment.empty")}
              hint={t("adjustment.emptyHint")}
              action={session.can("inventory.adjust") && <Button size="sm" icon={<Plus className="size-4" />} onClick={() => navigate("/inventory/adjustments/new")}>{t("adjustment.new")}</Button>}
            />
          }
          footer={data && <Pagination page={list.page} pageSize={list.pageSize} count={data.count} onPageChange={list.setPage} />}
        />
      </Card>
      <Modal open={!!viewing} onClose={() => setViewing(null)} title={viewing ? `${viewing.number} · ${t(`adjustment.kinds.${viewing.kind}`)}` : ""} description={viewing?.reason} size="lg">
        {viewing && (
          <table className="w-full text-left text-[13px]">
            <thead>
              <tr className="border-b border-line text-xs text-muted uppercase">
                <th className="py-2">{t("products.product")}</th>
                <th className="py-2">{t("inventory.batch")}</th>
                <th className="py-2 text-right">{t("inventory.quantity")}</th>
              </tr>
            </thead>
            <tbody>
              {viewing.lines.map((l) => (
                <tr key={l.id} className="border-b border-line last:border-0">
                  <td className="py-2"><ProductCell product={l.product} /></td>
                  <td className="py-2 font-mono text-xs">{l.batch_no || "—"}{l.expiry_date && <span className="block text-muted">{formatDate(l.expiry_date, i18n.language)}</span>}</td>
                  <td className="py-2 text-right"><Qty value={l.quantity} unit={l.product.base_unit_code} /></td>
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
  quantity: string;
  batch: string;
  batch_no: string;
  expiry_date: string;
  mfg_date: string;
  unit_cost: string;
  serials: string;
}

export function AdjustmentFormPage() {
  const { t, i18n } = useTranslation();
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const navigate = useNavigate();
  const [store, setStore] = useState(session.store?.id ?? "");
  const [kind, setKind] = useState<AdjustmentKind>("opening");
  const [reason, setReason] = useState("");
  const [lines, setLines] = useState<Line[]>([]);
  const [error, setError] = useState<string | null>(null);
  const incoming = INCOMING.includes(kind);
  const bucket = kind === "release" ? "quarantine" : kind === "write_off" ? "damaged" : "sellable";

  const update = (key: string, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  const save = useMutation({
    mutationFn: () =>
      api<Adjustment>("/inventory/adjustments/", {
        method: "POST",
        storeId: store,
        body: {
          store,
          kind,
          reason,
          lines: lines.flatMap((l) => {
            const line = {
              product: l.product.id,
              quantity: l.quantity,
              batch: !incoming && l.batch ? l.batch : null,
              batch_no: incoming ? l.batch_no : undefined,
              expiry_date: incoming && l.expiry_date ? l.expiry_date : null,
              mfg_date: incoming && l.mfg_date ? l.mfg_date : null,
              unit_cost: incoming && l.unit_cost ? l.unit_cost : null,
            };
            // Stock coming in with IMEI tracking: one line (and one batch) per serial number.
            return incoming && l.product.track_serials ? parseSerials(l.serials).map((sn) => ({ ...line, quantity: "1", batch_no: sn })) : [line];
          }),
        },
      }),
    onSuccess: async (a) => {
      toast.success(t("adjustment.saved", { number: a.number }));
      await qc.invalidateQueries({ queryKey: session.key("inventory") });
      navigate("/inventory/adjustments");
    },
    onError: (e) => setError(e instanceof ApiError ? (Object.values(e.fieldErrors())[0] ?? e.message) : errorMessage(e, t)),
  });

  const valid = store && reason.trim() && lines.length > 0 && lines.every((l) => Number(l.quantity) > 0 && (!incoming || !l.product.track_serials || serialsProblem(l.serials, Number(l.quantity)) === null));

  return (
    <>
      <PageHeader title={t("adjustment.new")} crumbs={[{ label: t("nav.inventory"), to: "/inventory" }, { label: t("inventory.adjustments"), to: "/inventory/adjustments" }, { label: t("adjustment.new") }]} />
      <div className="space-y-6">
        {error && <InlineAlert>{error}</InlineAlert>}
        <Card>
          <CardBody className="grid gap-4 md:grid-cols-3">
            <StoreSelect value={store} onChange={setStore} label={t("shell.store")} perm="inventory.adjust" />
            <Field label={t("inventory.kind")} hint={t(`adjustment.help.${kind}`)} required>
              {(p) => (
                <Select {...p} value={kind} onChange={(e) => { setKind(e.target.value as AdjustmentKind); setLines((ls) => ls.map((l) => ({ ...l, batch: "" }))); }}>
                  {KINDS.map((k) => <option key={k} value={k}>{t(`adjustment.kinds.${k}`)}</option>)}
                </Select>
              )}
            </Field>
            <Field label={t("inventory.reason")} required>
              {(p) => <Input {...p} value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} placeholder={t(`adjustment.reasonHint.${incoming ? "in" : "out"}`)} />}
            </Field>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title={t("inventory.lines")} />
          <CardBody className="space-y-4">
            <ProductPicker
              onPick={(p) => setLines((ls) => [...ls, { key: crypto.randomUUID?.() ?? String(Date.now()), product: p, quantity: "", batch: "", batch_no: "", expiry_date: "", mfg_date: "", unit_cost: p.purchase_price ?? "", serials: "" }])}
              excludeIds={incoming ? [] : lines.map((l) => l.product.id)}
            />
            {lines.length === 0 ? (
              <p className="py-6 text-center text-[13px] text-muted">{t("inventory.addProductsHint")}</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-[13px]">
                  <thead>
                    <tr className="border-b border-line text-xs text-muted uppercase">
                      <th className="py-2 pr-3">{t("products.product")}</th>
                      <th className="py-2 pr-3">{t("inventory.quantity")}</th>
                      <th className="py-2 pr-3">{t("inventory.batch")}</th>
                      {incoming && <th className="py-2 pr-3">{t("inventory.expiry")}</th>}
                      {incoming && <th className="py-2 pr-3">{t("inventory.unitCost")}</th>}
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {lines.map((l) => (
                      <tr key={l.key} className="border-b border-line align-top last:border-0">
                        <td className="py-2 pr-3">
                          <p className="font-medium">{localName(l.product, i18n.language)}</p>
                          <p className="font-mono text-xs text-muted">{l.product.sku}</p>
                        </td>
                        <td className="w-32 py-2 pr-3">
                          <div className="flex items-center gap-1.5">
                            <Input aria-label={t("inventory.quantity")} inputMode="decimal" value={l.quantity} onChange={(e) => update(l.key, { quantity: e.target.value })} className="h-8" />
                            <span className="text-xs text-muted">{l.product.base_unit_code}</span>
                          </div>
                        </td>
                        <td className="w-48 py-2 pr-3">
                          {incoming ? (
                            l.product.track_serials ? (
                              <SerialInput value={l.serials} onChange={(v) => update(l.key, { serials: v })} expected={Number(l.quantity)} />
                            ) : l.product.track_batches ? (
                              <Input aria-label={t("inventory.batch")} value={l.batch_no} onChange={(e) => update(l.key, { batch_no: e.target.value })} className="h-8 font-mono" placeholder={t("inventory.batchNo")} />
                            ) : (
                              <span className="text-muted">—</span>
                            )
                          ) : (
                            <BatchSelect storeId={store} productId={l.product.id} bucket={bucket} value={l.batch} onChange={(v) => update(l.key, { batch: v })} allowAuto={kind !== "expiry"} />
                          )}
                        </td>
                        {incoming && (
                          <td className="w-40 py-2 pr-3">
                            {l.product.track_expiry ? (
                              <Input aria-label={t("inventory.expiry")} type="date" value={l.expiry_date} onChange={(e) => update(l.key, { expiry_date: e.target.value })} className="h-8" />
                            ) : (
                              <span className="text-muted">—</span>
                            )}
                          </td>
                        )}
                        {incoming && (
                          <td className="w-32 py-2 pr-3">
                            {l.product.purchase_price !== null ? (
                              <Input aria-label={t("inventory.unitCost")} inputMode="decimal" value={l.unit_cost} onChange={(e) => update(l.key, { unit_cost: e.target.value })} className="h-8" />
                            ) : (
                              <span className="text-muted">{t("products.costHidden")}</span>
                            )}
                          </td>
                        )}
                        <td className="py-2">
                          <IconButton label={t("common.remove")} onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))} className="size-8">
                            <Trash2 className="size-4" />
                          </IconButton>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardBody>
          <div className="flex justify-end gap-2 border-t border-line px-5 py-3">
            <Button variant="secondary" onClick={() => navigate("/inventory/adjustments")}>{t("common.cancel")}</Button>
            <Button disabled={!valid} loading={save.isPending} onClick={() => { setError(null); save.mutate(); }}>{t("adjustment.post")}</Button>
          </div>
        </Card>
        <p className="text-xs text-muted">{t("adjustment.permanentNote")}</p>
      </div>
    </>
  );
}
