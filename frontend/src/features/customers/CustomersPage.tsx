import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy, KeyRound, Pencil, Plus, Smartphone, Wallet } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/Button";
import { Badge, Card, CardBody } from "@/components/ui/Card";
import { DataTable, Pagination, SearchInput, type Column } from "@/components/ui/DataTable";
import { Field, Input, Select, Textarea } from "@/components/ui/Form";
import { Modal } from "@/components/ui/Modal";
import { PageHeader } from "@/components/ui/PageHeader";
import { EmptyState, ErrorState, InlineAlert, LoadingState, errorMessage } from "@/components/ui/States";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { useToast } from "@/components/ui/Toast";
import { useSession } from "@/features/auth/session";
import { useWorkStores } from "@/features/inventory/shared";
import { InvoiceModal } from "@/features/pos/InvoiceView";
import { Money } from "@/features/purchasing/shared";
import { ApiError, api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { formatDate, formatDateTime } from "@/lib/format";
import { useList } from "@/lib/useList";
import type { Customer, POSInvoice } from "@/types/api";

export function CustomersPage() {
  const { t, i18n } = useTranslation();
  const session = useSession();
  const [dues, setDues] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const list = useList<Customer>(session.key("customers"), "/customers/", {
    filters: { has_balance: dues },
    initialSort: { key: "last_visit", dir: "desc" },
  });
  const data = list.query.data;

  const columns: Column<Customer>[] = [
    {
      key: "name",
      header: t("customers.customer"),
      sortKey: "name",
      cell: (c) => (
        <div>
          <p className="font-medium">{c.name}</p>
          <p className="font-mono text-xs text-muted">{c.phone || "—"}</p>
        </div>
      ),
    },
    { key: "bills", header: t("customers.bills"), sortKey: "bills", className: "text-right", headerClassName: "text-right", cell: (c) => <span className="tabular">{c.bills}</span> },
    { key: "spent", header: t("customers.totalSpent"), sortKey: "total_spent", className: "text-right", headerClassName: "text-right", cell: (c) => <Money value={c.total_spent ?? 0} /> },
    { key: "last", header: t("customers.lastVisit"), sortKey: "last_visit", cell: (c) => <span className="text-muted">{c.last_visit ? formatDate(c.last_visit, i18n.language) : "—"}</span> },
    { key: "points", header: t("customers.points"), sortKey: "loyalty_points", className: "text-right", headerClassName: "text-right", cell: (c) => <span className="tabular">{Number(c.loyalty_points)}</span> },
    {
      key: "due",
      header: t("customers.due"),
      className: "text-right",
      headerClassName: "text-right",
      cell: (c) => (Number(c.balance) > 0 ? <span className="font-semibold text-danger-700"><Money value={c.balance} /></span> : <span className="text-muted">—</span>),
    },
  ];

  return (
    <>
      <PageHeader
        title={t("customers.title")}
        description={t("customers.subtitle")}
        actions={
          <div className="flex flex-wrap gap-2">
            <AppLinkButton />
            {session.can("customer.manage") && <Button icon={<Plus className="size-4" />} onClick={() => setAdding(true)}>{t("customers.add")}</Button>}
          </div>
        }
      />
      <Card>
        <div className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-3">
          <SearchInput value={list.search} onChange={list.setSearch} className="w-full max-w-xs" />
          <Select aria-label={t("customers.due")} value={dues} onChange={(e) => setDues(e.target.value)} className="w-auto">
            <option value="">{t("customers.allCustomers")}</option>
            <option value="true">{t("customers.withDues")}</option>
          </Select>
        </div>
        <DataTable
          caption={t("customers.title")}
          columns={columns}
          rows={data?.results}
          rowKey={(c) => c.id}
          loading={list.query.isFetching}
          error={list.query.error}
          onRetry={() => list.query.refetch()}
          sort={list.sort}
          onSortChange={list.setSort}
          onRowClick={(c) => setOpenId(c.id)}
          empty={<EmptyState title={t("customers.empty")} />}
          footer={data && <Pagination page={list.page} pageSize={list.pageSize} count={data.count} onPageChange={list.setPage} />}
        />
      </Card>
      {openId && <CustomerModal id={openId} onClose={() => setOpenId(null)} />}
      {adding && <CustomerForm customer={null} onClose={() => setAdding(false)} onSaved={(c) => { setAdding(false); setOpenId(c.id); }} />}
    </>
  );
}

type Tab = "bills" | "ledger";

function CustomerModal({ id, onClose }: { id: string; onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const session = useSession();
  const [tab, setTab] = useState<Tab>("bills");
  const [editing, setEditing] = useState(false);
  const [collecting, setCollecting] = useState(false);
  const [bill, setBill] = useState<POSInvoice | null>(null);
  const customer = useQuery({ queryKey: session.key("customers", id), queryFn: () => api<Customer>(`/customers/${id}/`) });
  const bills = useList<POSInvoice>(session.key("sales-invoices", "customer", id), "/sales/invoices/", { filters: { customer: id }, pageSize: 10 });
  const ledger = useQuery({
    queryKey: session.key("customers", id, "ledger"),
    queryFn: () => api<{ id: string; kind: string; amount: string; description: string; created_at: string }[]>(`/customers/${id}/ledger/`),
    enabled: tab === "ledger",
  });
  const c = customer.data;
  const canManage = session.can("customer.manage");
  const openBill = async (billId: string) => setBill(await api<POSInvoice>(`/sales/invoices/${billId}/`));

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={c ? c.name : t("common.loading")}
      description={c && [c.phone, c.email, c.gstin && `GSTIN ${c.gstin}`].filter(Boolean).join(" · ")}
      footer={
        <div className="flex w-full flex-wrap justify-between gap-2">
          <Button variant="secondary" onClick={onClose}>{t("common.close")}</Button>
          {c && canManage && (
            <div className="flex gap-2">
              {Number(c.balance) > 0 && <Button variant="secondary" icon={<Wallet className="size-4" />} onClick={() => setCollecting(true)}>{t("customers.collect")}</Button>}
              <Button variant="secondary" icon={<Pencil className="size-4" />} onClick={() => setEditing(true)}>{t("common.edit")}</Button>
            </div>
          )}
        </div>
      }
    >
      {customer.isPending ? (
        <LoadingState />
      ) : customer.isError ? (
        <ErrorState error={customer.error} onRetry={() => customer.refetch()} />
      ) : c && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
            <Stat label={t("customers.totalSpent")} value={<Money value={c.total_spent ?? 0} />} />
            <Stat label={t("customers.bills")} value={c.bills} />
            <Stat label={t("customers.avgBill")} value={<Money value={c.bills ? Number(c.total_spent) / c.bills : 0} />} />
            <Stat label={t("customers.points")} value={Number(c.loyalty_points)} />
            <Stat label={t("customers.due")} value={<span className={cn(Number(c.balance) > 0 && "text-danger-700")}><Money value={c.balance} /></span>} />
          </div>
          <div className="grid gap-x-6 gap-y-1 text-[13px] sm:grid-cols-2">
            <Info label={t("customers.lastVisit")} value={c.last_visit ? formatDateTime(c.last_visit, i18n.language) : "—"} />
            <Info label={t("customers.since")} value={formatDate(c.created_at, i18n.language)} />
            <Info label={t("customers.credit")} value={c.credit_allowed ? <>{t("common.yes")} · {t("customers.limit")} <Money value={c.credit_limit} /></> : t("common.no")} />
            {c.address && <Info label={t("customers.address")} value={c.address} />}
          </div>

          <AppLoginCard customerId={c.id} phone={c.phone} />

          <div className="flex gap-1 border-b border-line">
            {(["bills", "ledger"] as Tab[]).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setTab(k)}
                className={cn("-mb-px border-b-2 px-3 py-2 text-[13px] font-medium", tab === k ? "border-brand-600 text-brand-800" : "border-transparent text-muted hover:text-ink")}
              >
                {t(`customers.tab.${k}`)}
              </button>
            ))}
          </div>

          {tab === "bills" ? (
            bills.query.isPending ? <LoadingState /> : bills.query.data?.results.length === 0 ? <EmptyState title={t("customers.noBills")} /> : (
              <div className="overflow-x-auto rounded-lg border border-line">
                <table className="w-full text-left text-[13px]">
                  <tbody>
                    {bills.query.data?.results.map((b) => (
                      <tr key={b.id} onClick={() => setBill(b)} className="cursor-pointer border-b border-line last:border-0 hover:bg-surface/60">
                        <td className="px-3 py-2 font-mono">{b.number}</td>
                        <td className="px-3 py-2 text-muted">{formatDateTime(b.billed_at, i18n.language)}</td>
                        <td className="px-3 py-2 text-muted">{t("customers.itemsCount", { count: b.items.length })}</td>
                        <td className="px-3 py-2 text-right"><Money value={b.grand_total} /></td>
                        <td className="px-3 py-2">{b.revised_to ? <Badge tone="warning">{t("sales.revised")}</Badge> : <StatusBadge status={b.status} />}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {bills.query.data && bills.query.data.count > bills.pageSize && (
                  <div className="border-t border-line px-3 py-2">
                    <Pagination page={bills.page} pageSize={bills.pageSize} count={bills.query.data.count} onPageChange={bills.setPage} />
                  </div>
                )}
              </div>
            )
          ) : ledger.isPending ? <LoadingState /> : ledger.data?.length === 0 ? <EmptyState title={t("customers.noLedger")} /> : (
            <ul className="divide-y divide-line rounded-lg border border-line">
              {ledger.data?.map((e) => (
                <li key={e.id} className="flex items-center justify-between gap-3 px-3 py-2 text-[13px]">
                  <div>
                    <p>{t(`customers.ledgerKind.${e.kind}`, { defaultValue: e.kind })}</p>
                    <p className="text-xs text-muted">{formatDateTime(e.created_at, i18n.language)} · {e.description}</p>
                  </div>
                  <span className={cn("tabular font-semibold", Number(e.amount) > 0 ? "text-danger-700" : "text-emerald-700")}>
                    {Number(e.amount) > 0 ? "+" : "−"}<Money value={Math.abs(Number(e.amount))} />
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {editing && c && <CustomerForm customer={c} onClose={() => setEditing(false)} onSaved={() => setEditing(false)} />}
      {collecting && c && <CollectModal customer={c} onClose={() => setCollecting(false)} />}
      {bill && <InvoiceModal key={bill.id} invoice={bill} onClose={() => setBill(null)} onOpenNumber={openBill} />}
    </Modal>
  );
}

/** Link customers open on their phone (share on WhatsApp / print on the bill). */
function AppLinkButton() {
  const { t } = useTranslation();
  const session = useSession();
  const toast = useToast();
  const slug = session.membership?.organization.slug;
  if (!slug) return null;
  const url = `${window.location.origin}/shop/${slug}`;
  return (
    <Button
      variant="secondary"
      icon={<Smartphone className="size-4" />}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(url);
          toast.success(t("customers.app.copied", { url }));
        } catch {
          window.prompt(t("customers.app.linkTitle"), url);
        }
      }}
    >
      {t("customers.app.linkButton")}
    </Button>
  );
}

function AppLoginCard({ customerId, phone }: { customerId: string; phone: string }) {
  const { t, i18n } = useTranslation();
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const key = session.key("customers", customerId, "app-login");
  const info = useQuery({ queryKey: key, queryFn: () => api<{ must_change_password: boolean; last_login: string | null; locked: boolean }>(`/customers/${customerId}/app-login/`) });
  const [confirming, setConfirming] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const reset = useMutation({
    mutationFn: () => api(`/customers/${customerId}/reset-app-password/`, { method: "POST" }),
    onSuccess: async () => {
      setConfirming(false);
      setResult({ ok: true, text: t("customers.app.resetDoneTell", { phone }) });
      toast.success(t("customers.app.resetDone"));
      await qc.invalidateQueries({ queryKey: key });
    },
    onError: (e) => {
      setConfirming(false);
      setResult({ ok: false, text: errorMessage(e, t) });
    },
  });
  if (!phone) return <p className="rounded-lg bg-surface px-3 py-2 text-xs text-muted">{t("customers.app.noPhone")}</p>;
  const d = info.data;
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line bg-surface/60 px-3 py-2.5 text-[13px]">
      <div className="flex items-start gap-2">
        <KeyRound className="mt-0.5 size-4 text-brand-700" />
        <div>
          <p className="font-semibold">{t("customers.app.title")} · <span className="font-mono">{phone}</span></p>
          <p className="text-xs text-muted">
            {!d ? "…" : d.locked ? t("customers.app.locked") : d.must_change_password ? t("customers.app.default") : t("customers.app.own")}
            {d?.last_login && ` · ${t("customers.app.lastLogin", { when: formatDateTime(d.last_login, i18n.language) })}`}
          </p>
        </div>
      </div>
      {session.can("customer.manage") &&
        (confirming ? (
          <div className="flex animate-fade-up items-center gap-2">
            <span className="text-xs text-muted">{t("customers.app.resetAsk")}</span>
            <Button size="sm" variant="ghost" onClick={() => setConfirming(false)}>{t("common.cancel")}</Button>
            <Button size="sm" variant="danger" loading={reset.isPending} onClick={() => reset.mutate()}>{t("customers.app.resetYes")}</Button>
          </div>
        ) : (
          <Button size="sm" variant="secondary" icon={<Copy className="size-3.5" />} onClick={() => { setResult(null); setConfirming(true); }}>
            {t("customers.app.reset")}
          </Button>
        ))}
      {result && (
        <p className={`basis-full animate-fade-up rounded-md px-2.5 py-1.5 text-xs font-medium ${result.ok ? "bg-success-50 text-success-700" : "bg-danger-50 text-danger-700"}`}>
          {result.text}
        </p>
      )}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <Card>
      <CardBody className="px-3 py-2.5">
        <p className="text-xs text-muted">{label}</p>
        <p className="mt-0.5 font-bold">{value}</p>
      </CardBody>
    </Card>
  );
}

function Info({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-3 border-b border-line/60 py-1">
      <span className="text-muted">{label}</span>
      <span className="text-right">{value}</span>
    </div>
  );
}

function CustomerForm({ customer, onClose, onSaved }: { customer: Customer | null; onClose: () => void; onSaved: (c: Customer) => void }) {
  const { t } = useTranslation();
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const [f, setF] = useState({
    name: customer?.name ?? "",
    phone: customer?.phone ?? "",
    email: customer?.email ?? "",
    address: customer?.address ?? "",
    gstin: customer?.gstin ?? "",
    credit_allowed: customer?.credit_allowed ?? false,
    credit_limit: customer?.credit_limit ?? "0",
    consent_whatsapp: customer?.consent_whatsapp ?? false,
    is_active: customer?.is_active ?? true,
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((p) => ({ ...p, [k]: v }));
  const save = useMutation({
    mutationFn: () =>
      customer
        ? api<Customer>(`/customers/${customer.id}/`, { method: "PATCH", body: f })
        : api<Customer>("/customers/", { method: "POST", body: f }),
    onSuccess: async (c) => {
      toast.success(t("customers.saved", { name: c.name }));
      await qc.invalidateQueries({ queryKey: session.key("customers") });
      onSaved(c);
    },
    onError: (e) => {
      setErrors(e instanceof ApiError ? e.fieldErrors() : {});
      setError(errorMessage(e, t));
    },
  });
  return (
    <Modal
      open
      onClose={onClose}
      size="md"
      title={customer ? customer.name : t("customers.add")}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>{t("common.cancel")}</Button>
          <Button disabled={!f.name.trim()} loading={save.isPending} onClick={() => save.mutate()}>{t("common.save")}</Button>
        </>
      }
    >
      <div className="space-y-4">
        {error && <InlineAlert>{error}</InlineAlert>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("customers.name")} error={errors.name} required>{(p) => <Input {...p} value={f.name} onChange={(e) => set("name", e.target.value)} autoFocus />}</Field>
          <Field label={t("hr.phone")} error={errors.phone}>{(p) => <Input {...p} type="tel" value={f.phone} onChange={(e) => set("phone", e.target.value)} />}</Field>
          <Field label={t("customers.email")} error={errors.email}>{(p) => <Input {...p} type="email" value={f.email} onChange={(e) => set("email", e.target.value)} />}</Field>
          <Field label="GSTIN" error={errors.gstin}>{(p) => <Input {...p} className="uppercase" value={f.gstin} onChange={(e) => set("gstin", e.target.value.toUpperCase())} />}</Field>
        </div>
        <Field label={t("customers.address")} error={errors.address}>{(p) => <Textarea {...p} value={f.address} onChange={(e) => set("address", e.target.value)} />}</Field>
        <div className="grid items-end gap-4 sm:grid-cols-2">
          <label className="flex items-center gap-2 text-[13px]">
            <input type="checkbox" className="size-4 accent-brand-700" checked={f.credit_allowed} onChange={(e) => set("credit_allowed", e.target.checked)} />
            {t("customers.allowCredit")}
          </label>
          {f.credit_allowed && <Field label={t("customers.limit")} error={errors.credit_limit}>{(p) => <Input {...p} inputMode="decimal" value={f.credit_limit} onChange={(e) => set("credit_limit", e.target.value)} />}</Field>}
        </div>
        <label className="flex items-start gap-2 rounded-md bg-surface p-3 text-[13px]">
          <input type="checkbox" className="mt-0.5 size-4 accent-brand-700" checked={f.consent_whatsapp} onChange={(e) => set("consent_whatsapp", e.target.checked)} />
          <span>
            <span className="font-semibold">{t("whatsapp.consent")}</span>
            <span className="block text-xs text-muted">{t("whatsapp.consentHint")}</span>
          </span>
        </label>
        {customer && (
          <label className="flex items-center gap-2 text-[13px]">
            <input type="checkbox" className="size-4 accent-brand-700" checked={f.is_active} onChange={(e) => set("is_active", e.target.checked)} />
            {t("common.active")}
          </label>
        )}
      </div>
    </Modal>
  );
}

function CollectModal({ customer, onClose }: { customer: Customer; onClose: () => void }) {
  const { t } = useTranslation();
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const stores = useWorkStores().filter((s) => s.permissions.includes("customer.manage"));
  const [store, setStore] = useState(session.store?.id ?? stores[0]?.id ?? "");
  const [amount, setAmount] = useState(customer.balance);
  const [method, setMethod] = useState("cash");
  const [reference, setReference] = useState("");
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: () => api<Customer>(`/customers/${customer.id}/collect/`, { method: "POST", body: { store, amount, method, reference } }),
    onSuccess: async () => {
      toast.success(t("customers.collected", { name: customer.name }));
      await qc.invalidateQueries({ queryKey: session.key("customers") });
      onClose();
    },
    onError: (e) => setError(errorMessage(e, t)),
  });
  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title={t("customers.collect")}
      description={<>{customer.name} · {t("customers.due")} <Money value={customer.balance} /></>}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>{t("common.cancel")}</Button>
          <Button disabled={!(Number(amount) > 0) || !store} loading={save.isPending} onClick={() => save.mutate()}>{t("common.save")}</Button>
        </>
      }
    >
      <div className="space-y-4">
        {error && <InlineAlert>{error}</InlineAlert>}
        <Field label={t("hr.amount")} required>{(p) => <Input {...p} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />}</Field>
        <Field label={t("sales.payment")}>
          {(p) => (
            <Select {...p} value={method} onChange={(e) => setMethod(e.target.value)}>
              {["cash", "upi", "card", "bank_transfer", "cheque"].map((m) => <option key={m} value={m}>{t(`customers.method.${m}`)}</option>)}
            </Select>
          )}
        </Field>
        <Field label={t("customers.reference")}>{(p) => <Input {...p} value={reference} maxLength={80} onChange={(e) => setReference(e.target.value)} />}</Field>
        {stores.length > 1 && (
          <Field label={t("shell.store")}>
            {(p) => (
              <Select {...p} value={store} onChange={(e) => setStore(e.target.value)}>
                {stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </Select>
            )}
          </Field>
        )}
      </div>
    </Modal>
  );
}
