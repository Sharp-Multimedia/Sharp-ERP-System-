import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";

import { Button, IconButton } from "@/components/ui/Button";
import { Card, CardBody, CardHeader } from "@/components/ui/Card";
import { DataTable, Pagination, type Column } from "@/components/ui/DataTable";
import { Field, Input } from "@/components/ui/Form";
import { ConfirmDialog, Modal } from "@/components/ui/Modal";
import { PageHeader } from "@/components/ui/PageHeader";
import { ProductPicker } from "@/components/ui/ProductPicker";
import { EmptyState, InlineAlert, errorMessage } from "@/components/ui/States";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { useToast } from "@/components/ui/Toast";
import { useSession } from "@/features/auth/session";
import { localName } from "@/features/catalog/api";
import { ApiError, api } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { useList } from "@/lib/useList";
import type { Product, Transfer } from "@/types/api";

import { BatchSelect } from "./BatchSelect";
import { ProductCell, Qty, StoreSelect, useWorkStores } from "./shared";

export function TransfersPage() {
  const { t, i18n } = useTranslation();
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const navigate = useNavigate();
  const stores = useWorkStores();
  const [viewing, setViewing] = useState<Transfer | null>(null);
  const [confirm, setConfirm] = useState<"dispatch" | "receive" | "cancel" | null>(null);
  const list = useList<Transfer>(session.key("inventory", "transfers"), "/inventory/transfers/");
  const data = list.query.data;
  const can = (storeId: string) => stores.find((s) => s.id === storeId)?.permissions.includes("inventory.transfer") ?? false;

  const act = useMutation({
    mutationFn: ({ tr, action }: { tr: Transfer; action: "dispatch" | "receive" | "cancel" }) =>
      api<Transfer>(`/inventory/transfers/${tr.id}/${action}/`, { method: "POST", storeId: action === "receive" ? tr.to_store : tr.from_store }),
    onSuccess: async (tr, { action }) => {
      toast.success(t(`transfer.done.${action}`));
      setViewing(tr);
      setConfirm(null);
      await qc.invalidateQueries({ queryKey: session.key("inventory") });
    },
    onError: (e) => {
      setConfirm(null);
      toast.error(errorMessage(e, t));
    },
  });

  const columns: Column<Transfer>[] = [
    { key: "number", header: t("inventory.number"), cell: (x) => <span className="font-mono text-[13px] font-medium">{x.number}</span> },
    { key: "route", header: t("transfer.route"), cell: (x) => <span>{x.from_store_name} → {x.to_store_name}</span> },
    { key: "lines", header: t("inventory.lines"), className: "tabular", cell: (x) => x.lines.length },
    { key: "status", header: t("common.status"), cell: (x) => <StatusBadge status={x.status} /> },
    { key: "when", header: t("audit.when"), cell: (x) => <span className="text-muted">{formatDateTime(x.created_at, i18n.language)}</span> },
  ];

  return (
    <>
      <PageHeader
        title={t("inventory.transfers")}
        description={t("transfer.subtitle")}
        crumbs={[{ label: t("nav.inventory"), to: "/inventory" }, { label: t("inventory.transfers") }]}
        actions={session.can("inventory.transfer") && stores.length > 1 && <Button icon={<Plus className="size-4" />} onClick={() => navigate("/inventory/transfers/new")}>{t("transfer.new")}</Button>}
      />
      {stores.length < 2 && <div className="mb-4"><InlineAlert tone="info">{t("transfer.needTwoStores")}</InlineAlert></div>}
      <Card>
        <DataTable
          caption={t("inventory.transfers")}
          columns={columns}
          rows={data?.results}
          rowKey={(x) => x.id}
          loading={list.query.isFetching}
          error={list.query.error}
          onRetry={() => list.query.refetch()}
          onRowClick={setViewing}
          empty={<EmptyState title={t("transfer.empty")} />}
          footer={data && <Pagination page={list.page} pageSize={list.pageSize} count={data.count} onPageChange={list.setPage} />}
        />
      </Card>
      <Modal
        open={!!viewing}
        onClose={() => setViewing(null)}
        title={viewing ? `${viewing.number} · ${viewing.from_store_name} → ${viewing.to_store_name}` : ""}
        description={viewing?.note}
        size="lg"
        footer={
          viewing && (
            <>
              {viewing.status === "draft" && can(viewing.from_store) && <Button variant="ghost" className="mr-auto text-danger-700" onClick={() => setConfirm("cancel")}>{t("common.cancel")}</Button>}
              {viewing.status === "draft" && can(viewing.from_store) && <Button onClick={() => setConfirm("dispatch")}>{t("transfer.dispatch")}</Button>}
              {viewing.status === "dispatched" && can(viewing.to_store) && <Button onClick={() => setConfirm("receive")}>{t("transfer.receive")}</Button>}
            </>
          )
        }
      >
        {viewing && (
          <>
            <div className="mb-3"><StatusBadge status={viewing.status} /></div>
            <table className="w-full text-left text-[13px]">
              <tbody>
                {viewing.lines.map((l) => (
                  <tr key={l.id} className="border-b border-line last:border-0">
                    <td className="py-2"><ProductCell product={l.product} /></td>
                    <td className="py-2 font-mono text-xs">{l.batch_no || "—"}</td>
                    <td className="py-2 text-right"><Qty value={l.quantity} unit={l.product.base_unit_code} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
      </Modal>
      <ConfirmDialog
        open={!!confirm}
        onClose={() => setConfirm(null)}
        onConfirm={() => viewing && confirm && act.mutate({ tr: viewing, action: confirm })}
        loading={act.isPending}
        danger={confirm === "cancel"}
        title={confirm ? t(`transfer.confirm.${confirm}`) : ""}
        body={confirm ? t(`transfer.confirmBody.${confirm}`) : ""}
      />
    </>
  );
}

interface Line {
  key: string;
  product: Product;
  batch: string;
  quantity: string;
}

export function TransferFormPage() {
  const { t, i18n } = useTranslation();
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const navigate = useNavigate();
  const [from, setFrom] = useState(session.store?.id ?? "");
  const [to, setTo] = useState("");
  const [note, setNote] = useState("");
  const [lines, setLines] = useState<Line[]>([]);
  const [error, setError] = useState<string | null>(null);
  const update = (key: string, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  const save = useMutation({
    mutationFn: () =>
      api<Transfer>("/inventory/transfers/", {
        method: "POST",
        storeId: from,
        body: { from_store: from, to_store: to, note, lines: lines.map((l) => ({ product: l.product.id, batch: l.batch || null, quantity: l.quantity })) },
      }),
    onSuccess: async (tr) => {
      toast.success(t("transfer.created", { number: tr.number }));
      await qc.invalidateQueries({ queryKey: session.key("inventory") });
      navigate("/inventory/transfers");
    },
    onError: (e) => setError(e instanceof ApiError ? (Object.values(e.fieldErrors())[0] ?? e.message) : errorMessage(e, t)),
  });
  const valid = from && to && from !== to && lines.length > 0 && lines.every((l) => Number(l.quantity) > 0);

  return (
    <>
      <PageHeader title={t("transfer.new")} crumbs={[{ label: t("nav.inventory"), to: "/inventory" }, { label: t("inventory.transfers"), to: "/inventory/transfers" }, { label: t("transfer.new") }]} />
      <div className="space-y-6">
        {error && <InlineAlert>{error}</InlineAlert>}
        <Card>
          <CardBody className="grid gap-4 md:grid-cols-3">
            <StoreSelect value={from} onChange={(v) => { setFrom(v); setLines([]); }} label={t("transfer.from")} perm="inventory.transfer" />
            <StoreSelect value={to} onChange={setTo} label={t("transfer.to")} exclude={from} />
            <Field label={t("count.note")}>{(p) => <Input {...p} value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} />}</Field>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title={t("inventory.lines")} />
          <CardBody className="space-y-4">
            <ProductPicker onPick={(p) => setLines((ls) => [...ls, { key: `${p.id}-${Date.now()}`, product: p, batch: "", quantity: "" }])} />
            {lines.length === 0 ? (
              <p className="py-6 text-center text-[13px] text-muted">{t("inventory.addProductsHint")}</p>
            ) : (
              <table className="w-full text-left text-[13px]">
                <tbody>
                  {lines.map((l) => (
                    <tr key={l.key} className="border-b border-line last:border-0">
                      <td className="py-2 pr-3"><p className="font-medium">{localName(l.product, i18n.language)}</p><p className="font-mono text-xs text-muted">{l.product.sku}</p></td>
                      <td className="w-56 py-2 pr-3"><BatchSelect storeId={from} productId={l.product.id} value={l.batch} onChange={(v) => update(l.key, { batch: v })} /></td>
                      <td className="w-36 py-2 pr-3">
                        <div className="flex items-center gap-1.5">
                          <Input aria-label={t("inventory.quantity")} inputMode="decimal" value={l.quantity} onChange={(e) => update(l.key, { quantity: e.target.value })} className="h-8" />
                          <span className="text-xs text-muted">{l.product.base_unit_code}</span>
                        </div>
                      </td>
                      <td className="py-2"><IconButton label={t("common.remove")} onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))} className="size-8"><Trash2 className="size-4" /></IconButton></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </CardBody>
          <div className="flex justify-end gap-2 border-t border-line px-5 py-3">
            <Button variant="secondary" onClick={() => navigate("/inventory/transfers")}>{t("common.cancel")}</Button>
            <Button disabled={!valid} loading={save.isPending} onClick={() => { setError(null); save.mutate(); }}>{t("transfer.saveDraft")}</Button>
          </div>
        </Card>
      </div>
    </>
  );
}
