import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate, useParams } from "react-router-dom";

import { Button } from "@/components/ui/Button";
import { Card, CardBody } from "@/components/ui/Card";
import { DataTable, Pagination, type Column } from "@/components/ui/DataTable";
import { Field, Input } from "@/components/ui/Form";
import { ConfirmDialog, Modal } from "@/components/ui/Modal";
import { PageHeader } from "@/components/ui/PageHeader";
import { EmptyState, ErrorState, InlineAlert, LoadingState, errorMessage } from "@/components/ui/States";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { useToast } from "@/components/ui/Toast";
import { useSession } from "@/features/auth/session";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { formatDateTime } from "@/lib/format";
import { useList } from "@/lib/useList";
import type { StockCount } from "@/types/api";

import { ProductCell, Qty, StoreSelect } from "./shared";

export function CountsPage() {
  const { t, i18n } = useTranslation();
  const session = useSession();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const [starting, setStarting] = useState(false);
  const [store, setStore] = useState(session.store?.id ?? "");
  const [note, setNote] = useState("");
  const list = useList<StockCount>(session.key("inventory", "counts"), "/inventory/counts/");
  const data = list.query.data;

  const start = useMutation({
    mutationFn: () => api<StockCount>("/inventory/counts/", { method: "POST", storeId: store, body: { store, note } }),
    onSuccess: async (c) => {
      await qc.invalidateQueries({ queryKey: session.key("inventory", "counts") });
      navigate(`/inventory/counts/${c.id}`);
    },
    onError: (e) => toast.error(errorMessage(e, t)),
  });

  const columns: Column<StockCount>[] = [
    { key: "number", header: t("inventory.number"), cell: (c) => <span className="font-mono text-[13px] font-medium">{c.number}</span> },
    { key: "store", header: t("shell.store"), cell: (c) => c.store_name },
    { key: "lines", header: t("inventory.lines"), className: "tabular", cell: (c) => c.line_count },
    { key: "status", header: t("common.status"), cell: (c) => <StatusBadge status={c.status} /> },
    { key: "when", header: t("audit.when"), cell: (c) => <span className="text-muted">{formatDateTime(c.created_at, i18n.language)}<span className="block text-xs">{c.created_by_name}</span></span> },
  ];

  return (
    <>
      <PageHeader
        title={t("inventory.counts")}
        description={t("count.subtitle")}
        crumbs={[{ label: t("nav.inventory"), to: "/inventory" }, { label: t("inventory.counts") }]}
        actions={session.can("inventory.adjust") && <Button icon={<Plus className="size-4" />} onClick={() => setStarting(true)}>{t("count.start")}</Button>}
      />
      <Card>
        <DataTable
          caption={t("inventory.counts")}
          columns={columns}
          rows={data?.results}
          rowKey={(c) => c.id}
          loading={list.query.isFetching}
          error={list.query.error}
          onRetry={() => list.query.refetch()}
          onRowClick={(c) => navigate(`/inventory/counts/${c.id}`)}
          empty={
            <EmptyState
              title={t("count.empty")}
              hint={t("count.emptyHint")}
              action={session.can("inventory.adjust") && <Button size="sm" icon={<Plus className="size-4" />} onClick={() => setStarting(true)}>{t("count.start")}</Button>}
            />
          }
          footer={data && <Pagination page={list.page} pageSize={list.pageSize} count={data.count} onPageChange={list.setPage} />}
        />
      </Card>
      <Modal
        open={starting}
        onClose={() => setStarting(false)}
        title={t("count.start")}
        description={t("count.startHelp")}
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setStarting(false)}>{t("common.cancel")}</Button>
            <Button disabled={!store} loading={start.isPending} onClick={() => start.mutate()}>{t("count.start")}</Button>
          </>
        }
      >
        <div className="space-y-4">
          <StoreSelect value={store} onChange={setStore} label={t("shell.store")} perm="inventory.adjust" />
          <Field label={t("count.note")}>{(p) => <Input {...p} value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} />}</Field>
        </div>
      </Modal>
    </>
  );
}

export function CountDetailPage() {
  const { id = "" } = useParams();
  const { t, i18n } = useTranslation();
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const [entries, setEntries] = useState<Record<string, string>>({});
  const [decision, setDecision] = useState<"approve" | "reject" | null>(null);
  const [note, setNote] = useState("");
  const key = session.key("inventory", "counts", id);
  const count = useQuery({ queryKey: key, queryFn: () => api<StockCount>(`/inventory/counts/${id}/`) });

  const act = useMutation({
    mutationFn: async (action: "save" | "submit" | "approve" | "reject") => {
      const dirty = Object.entries(entries).map(([line_id, v]) => ({ line_id, counted_quantity: v === "" ? null : v }));
      if ((action === "save" || action === "submit") && dirty.length) {
        await api(`/inventory/counts/${id}/record/`, { method: "POST", body: { entries: dirty } });
      }
      if (action === "save") return null;
      return api<StockCount>(`/inventory/counts/${id}/${action}/`, { method: "POST", body: action === "submit" ? undefined : { note } });
    },
    onSuccess: async (_r, action) => {
      setEntries({});
      setDecision(null);
      toast.success(t(`count.done.${action}`));
      await qc.invalidateQueries({ queryKey: session.key("inventory") });
    },
    onError: (e) => {
      setDecision(null);
      toast.error(errorMessage(e, t));
    },
  });

  if (count.isPending) return <LoadingState />;
  if (count.isError) return <ErrorState error={count.error} onRetry={() => count.refetch()} />;
  const c = count.data;
  const editable = c.status === "draft" && session.can("inventory.adjust");
  const value = (lineId: string, saved: string | null) => entries[lineId] ?? (saved === null ? "" : String(Number(saved)));
  const variances = c.lines.filter((l) => l.variance !== null && Number(l.variance) !== 0).length;
  const canDecide = c.status === "submitted" && (session.membership?.stores.find((s) => s.id === c.store)?.permissions.includes("inventory.approve") ?? false);

  return (
    <>
      <PageHeader
        title={c.number}
        description={<span className="inline-flex items-center gap-2">{c.store_name} <StatusBadge status={c.status} /></span>}
        crumbs={[{ label: t("nav.inventory"), to: "/inventory" }, { label: t("inventory.counts"), to: "/inventory/counts" }, { label: c.number }]}
        actions={
          <>
            {editable && <Button variant="secondary" loading={act.isPending && act.variables === "save"} disabled={!Object.keys(entries).length} onClick={() => act.mutate("save")}>{t("common.save")}</Button>}
            {editable && <Button loading={act.isPending && act.variables === "submit"} onClick={() => act.mutate("submit")}>{t("count.submit")}</Button>}
            {canDecide && <Button variant="secondary" onClick={() => setDecision("reject")}>{t("count.reject")}</Button>}
            {canDecide && <Button onClick={() => setDecision("approve")}>{t("count.approve")}</Button>}
          </>
        }
      />
      {c.status === "submitted" && <div className="mb-4"><InlineAlert tone="warning">{t("count.awaiting", { count: variances })}</InlineAlert></div>}
      {c.decision_note && <div className="mb-4"><InlineAlert tone="info">{c.decided_by_name}: {c.decision_note}</InlineAlert></div>}
      <Card>
        <CardBody className="overflow-x-auto p-0">
          <table className="w-full text-left text-[13px]">
            <thead>
              <tr className="border-b border-line bg-surface/70 text-xs text-muted uppercase">
                <th className="px-4 py-2.5">{t("products.product")}</th>
                <th className="px-4 py-2.5">{t("inventory.batch")}</th>
                <th className="px-4 py-2.5 text-right">{t("count.system")}</th>
                <th className="px-4 py-2.5 text-right">{t("count.counted")}</th>
                <th className="px-4 py-2.5 text-right">{t("count.variance")}</th>
              </tr>
            </thead>
            <tbody>
              {c.lines.map((l) => {
                const v = value(l.id, l.counted_quantity);
                const variance = v === "" ? null : Number(v) - Number(l.system_quantity);
                return (
                  <tr key={l.id} className="border-b border-line last:border-0">
                    <td className="px-4 py-2"><ProductCell product={l.product} /></td>
                    <td className="px-4 py-2 font-mono text-xs">{l.batch_no || "—"}</td>
                    <td className="px-4 py-2 text-right"><Qty value={l.system_quantity} unit={l.product.base_unit_code} /></td>
                    <td className="px-4 py-2 text-right">
                      {editable ? (
                        <Input aria-label={t("count.counted")} inputMode="decimal" value={v} onChange={(e) => setEntries((s) => ({ ...s, [l.id]: e.target.value }))} className="ml-auto h-8 w-28 text-right" />
                      ) : v === "" ? "—" : <Qty value={v} />}
                    </td>
                    <td className={cn("px-4 py-2 text-right font-medium", variance && variance < 0 && "text-danger-700", variance && variance > 0 && "text-success-700")}>
                      {variance === null ? "—" : <Qty value={variance} signed />}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {c.lines.length === 0 && <EmptyState title={t("count.noLines")} />}
        </CardBody>
      </Card>
      <p className="mt-3 text-xs text-muted">{t("count.footer", { created: formatDateTime(c.created_at, i18n.language), by: c.created_by_name ?? "—" })}</p>
      <ConfirmDialog
        open={!!decision}
        onClose={() => setDecision(null)}
        onConfirm={() => decision && act.mutate(decision)}
        loading={act.isPending}
        danger={decision === "reject"}
        title={decision === "approve" ? t("count.approveTitle") : t("count.rejectTitle")}
        body={
          <span className="block space-y-3">
            <span className="block">{decision === "approve" ? t("count.approveBody", { count: variances }) : t("count.rejectBody")}</span>
            <Input aria-label={t("count.note")} value={note} onChange={(e) => setNote(e.target.value)} placeholder={t("count.note")} />
          </span>
        }
        confirmLabel={decision === "approve" ? t("count.approve") : t("count.reject")}
      />
    </>
  );
}
