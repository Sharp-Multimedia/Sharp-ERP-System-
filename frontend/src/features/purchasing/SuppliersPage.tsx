import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Truck, Wallet } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate, useParams } from "react-router-dom";

import { Button } from "@/components/ui/Button";
import { Badge, Card, CardBody, CardHeader, KpiCard } from "@/components/ui/Card";
import { DataTable, Pagination, SearchInput, type Column } from "@/components/ui/DataTable";
import { Field, Input, Switch, Textarea } from "@/components/ui/Form";
import { Modal } from "@/components/ui/Modal";
import { PageHeader } from "@/components/ui/PageHeader";
import { EmptyState, ErrorState, InlineAlert, LoadingState, errorMessage } from "@/components/ui/States";
import { useToast } from "@/components/ui/Toast";
import { useSession } from "@/features/auth/session";
import { ApiError, api } from "@/lib/api";
import { formatDate, formatDateTime } from "@/lib/format";
import { useList } from "@/lib/useList";
import type { LedgerEntry, Supplier } from "@/types/api";

import { Money, PaymentModal } from "./shared";

export function SuppliersPage() {
  const { t } = useTranslation();
  const session = useSession();
  const navigate = useNavigate();
  const [editing, setEditing] = useState<Supplier | "new" | null>(null);
  const list = useList<Supplier>(session.key("suppliers", "list"), "/suppliers/", { filters: { is_active: "true" } });
  const data = list.query.data;

  const columns: Column<Supplier>[] = [
    { key: "name", header: t("purchasing.supplier"), sortKey: "name", cell: (s) => <div><p className="font-semibold">{s.name}</p><p className="text-xs text-muted">{s.contact_person}{s.phone && ` · ${s.phone}`}</p></div> },
    { key: "gstin", header: "GSTIN", cell: (s) => <span className="font-mono text-xs">{s.gstin || "—"}</span> },
    { key: "terms", header: t("supplier.terms"), cell: (s) => (s.payment_terms_days ? t("supplier.days", { count: s.payment_terms_days }) : t("supplier.immediate")) },
    { key: "balance", header: t("supplier.payable"), sortKey: "balance", className: "text-right", headerClassName: "text-right", cell: (s) => <span className={Number(s.balance) > 0 ? "font-semibold" : "text-muted"}><Money value={s.balance} /></span> },
  ];

  return (
    <>
      <PageHeader
        title={t("nav.suppliers")}
        description={t("supplier.subtitle")}
        actions={session.can("supplier.manage") && <Button icon={<Plus className="size-4" />} onClick={() => setEditing("new")}>{t("supplier.new")}</Button>}
      />
      <Card>
        <div className="border-b border-line px-4 py-3"><SearchInput value={list.search} onChange={list.setSearch} className="w-full max-w-xs" /></div>
        <DataTable
          caption={t("nav.suppliers")}
          columns={columns}
          rows={data?.results}
          rowKey={(s) => s.id}
          loading={list.query.isFetching}
          error={list.query.error}
          onRetry={() => list.query.refetch()}
          sort={list.sort}
          onSortChange={list.setSort}
          onRowClick={(s) => navigate(`/suppliers/${s.id}`)}
          empty={<EmptyState icon={<Truck className="size-5" />} title={list.search ? t("common.noResults") : t("supplier.empty")} />}
          footer={data && <Pagination page={list.page} pageSize={list.pageSize} count={data.count} onPageChange={list.setPage} />}
        />
      </Card>
      {editing && <SupplierModal supplier={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
    </>
  );
}

function SupplierModal({ supplier, onClose }: { supplier: Supplier | null; onClose: () => void }) {
  const { t } = useTranslation();
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const [v, setV] = useState({
    name: supplier?.name ?? "", code: supplier?.code ?? "", contact_person: supplier?.contact_person ?? "", phone: supplier?.phone ?? "",
    email: supplier?.email ?? "", gstin: supplier?.gstin ?? "", state_code: supplier?.state_code ?? "", address: supplier?.address ?? "",
    payment_terms_days: String(supplier?.payment_terms_days ?? 0), opening_balance: supplier?.opening_balance ?? "0", notes: supplier?.notes ?? "",
    is_active: supplier?.is_active ?? true,
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (k: keyof typeof v, val: string | boolean) => setV((s) => ({ ...s, [k]: val }));

  const save = useMutation({
    mutationFn: () => {
      const body: Record<string, unknown> = { ...v, payment_terms_days: Number(v.payment_terms_days || 0) };
      if (supplier) delete body.opening_balance;
      return supplier ? api<Supplier>(`/suppliers/${supplier.id}/`, { method: "PATCH", body }) : api<Supplier>("/suppliers/", { method: "POST", body });
    },
    onSuccess: async () => {
      toast.success(t("common.saved"));
      await qc.invalidateQueries({ queryKey: session.key("suppliers") });
      onClose();
    },
    onError: (e) => (e instanceof ApiError ? setErrors({ ...e.fieldErrors(), _: Object.keys(e.fieldErrors()).length ? "" : e.message }) : toast.error(errorMessage(e, t))),
  });

  const text = (k: keyof typeof v, label: string, extra: Record<string, unknown> = {}) => (
    <Field label={label} error={errors[k]} required={k === "name"}>
      {(p) => <Input {...p} value={String(v[k])} onChange={(e) => set(k, e.target.value)} {...extra} />}
    </Field>
  );

  return (
    <Modal
      open
      onClose={onClose}
      title={supplier ? t("supplier.edit") : t("supplier.new")}
      size="lg"
      footer={<><Button variant="secondary" onClick={onClose}>{t("common.cancel")}</Button><Button loading={save.isPending} disabled={!v.name.trim()} onClick={() => save.mutate()}>{t("common.save")}</Button></>}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        {errors._ && <div className="sm:col-span-2"><InlineAlert>{errors._}</InlineAlert></div>}
        {text("name", t("common.name"), { autoFocus: true })}
        {text("code", t("common.code"))}
        {text("contact_person", t("supplier.contact"))}
        {text("phone", t("stores.phone"), { type: "tel" })}
        {text("email", t("stores.email"), { type: "email" })}
        {text("gstin", "GSTIN", { className: "uppercase", maxLength: 15 })}
        {text("state_code", t("stores.stateCode"), { maxLength: 2, inputMode: "numeric" })}
        {text("payment_terms_days", t("supplier.terms"), { inputMode: "numeric", type: "number", min: 0 })}
        {!supplier && text("opening_balance", t("supplier.openingBalance"), { inputMode: "decimal" })}
        <Field label={t("org.address")} className="sm:col-span-2">{(p) => <Textarea {...p} value={v.address} onChange={(e) => set("address", e.target.value)} />}</Field>
        <Field label={t("supplier.notes")} className="sm:col-span-2">{(p) => <Textarea {...p} value={v.notes} onChange={(e) => set("notes", e.target.value)} />}</Field>
        {supplier && <div className="sm:col-span-2"><Switch checked={v.is_active} onChange={(x) => set("is_active", x)} label={t("common.active")} /></div>}
      </div>
    </Modal>
  );
}

export function SupplierDetailPage() {
  const { id = "" } = useParams();
  const { t, i18n } = useTranslation();
  const session = useSession();
  const [editing, setEditing] = useState(false);
  const [paying, setPaying] = useState(false);
  const supplier = useQuery({ queryKey: session.key("suppliers", id), queryFn: () => api<Supplier>(`/suppliers/${id}/`) });
  const ledger = useQuery({ queryKey: session.key("suppliers", id, "ledger"), queryFn: () => api<LedgerEntry[]>(`/suppliers/${id}/ledger/`) });

  if (supplier.isPending) return <LoadingState />;
  if (supplier.isError) return <ErrorState error={supplier.error} onRetry={() => supplier.refetch()} />;
  const s = supplier.data;
  let running = 0;

  return (
    <>
      <PageHeader
        title={s.name}
        description={[s.contact_person, s.phone, s.gstin].filter(Boolean).join(" · ")}
        crumbs={[{ label: t("nav.suppliers"), to: "/suppliers" }, { label: s.name }]}
        actions={
          <>
            {session.can("supplier.manage") && <Button variant="secondary" onClick={() => setEditing(true)}>{t("common.edit")}</Button>}
            {session.can("payment.manage") && <Button icon={<Wallet className="size-4" />} onClick={() => setPaying(true)}>{t("payment.record")}</Button>}
          </>
        }
      />
      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <KpiCard label={t("supplier.payable")} value={<Money value={s.balance} />} />
        <KpiCard label={t("supplier.terms")} value={s.payment_terms_days ? t("supplier.days", { count: s.payment_terms_days }) : t("supplier.immediate")} />
        <KpiCard label={t("common.status")} value={s.is_active ? t("common.active") : t("common.inactive")} />
      </div>
      <Card>
        <CardHeader title={t("supplier.ledger")} description={t("supplier.ledgerHelp")} />
        {ledger.isPending ? <LoadingState /> : ledger.isError ? <ErrorState error={ledger.error} /> : ledger.data.length === 0 ? <EmptyState title={t("supplier.noLedger")} /> : (
          <CardBody className="overflow-x-auto p-0">
            <table className="w-full text-left text-[13px]">
              <thead><tr className="border-b border-line bg-surface/70 text-xs text-muted uppercase"><th className="px-4 py-2.5">{t("audit.when")}</th><th className="px-4 py-2.5">{t("supplier.entry")}</th><th className="px-4 py-2.5 text-right">{t("supplier.amount")}</th><th className="px-4 py-2.5 text-right">{t("supplier.runningBalance")}</th></tr></thead>
              <tbody>
                {ledger.data.map((e) => {
                  running += Number(e.amount);
                  return (
                    <tr key={e.id} className="border-b border-line last:border-0">
                      <td className="px-4 py-2 text-muted">{formatDateTime(e.created_at, i18n.language)}</td>
                      <td className="px-4 py-2"><Badge tone={e.kind === "payment" || e.kind === "return" ? "success" : "neutral"}>{t(`supplier.kinds.${e.kind}`)}</Badge> <span className="ml-1">{e.description}</span></td>
                      <td className={`px-4 py-2 text-right ${Number(e.amount) < 0 ? "text-success-700" : ""}`}><Money value={e.amount} /></td>
                      <td className="px-4 py-2 text-right font-medium"><Money value={running} /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </CardBody>
        )}
      </Card>
      {s.address && <p className="mt-4 text-[13px] whitespace-pre-line text-muted">{s.address}</p>}
      <p className="mt-2 text-xs text-muted">{t("supplier.since", { date: formatDate(s.created_at, i18n.language) })}</p>
      {editing && <SupplierModal supplier={s} onClose={() => setEditing(false)} />}
      {paying && <PaymentModal supplier={s} onClose={() => setPaying(false)} />}
    </>
  );
}
