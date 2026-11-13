import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Mail, MessageCircle, Phone, StickyNote } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { DataTable, Pagination, SearchInput, type Column } from "@/components/ui/DataTable";
import { Field, Select, Textarea } from "@/components/ui/Form";
import { Modal } from "@/components/ui/Modal";
import { EmptyState } from "@/components/ui/States";
import { useToast } from "@/components/ui/Toast";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { formatDate } from "@/lib/format";
import { useList } from "@/lib/useList";

export interface Lead {
  id: string;
  name: string;
  phone: string;
  email: string;
  business_name: string;
  city: string;
  store_type: string;
  message: string;
  form: string;
  source: string;
  utm_campaign: string;
  status: LeadStatus;
  notes: string;
  contacted_at: string | null;
  created_at: string;
}

export type LeadStatus = "new" | "contacted" | "demo" | "converted" | "lost";
export const LEAD_STATUSES: LeadStatus[] = ["new", "contacted", "demo", "converted", "lost"];

const STATUS_STYLE: Record<LeadStatus, string> = {
  new: "bg-brand-50 text-brand-800 border-brand-200",
  contacted: "bg-info-50 text-info-700 border-info-700/20",
  demo: "bg-warning-50 text-warning-700 border-warning-700/20",
  converted: "bg-success-50 text-success-700 border-success-700/20",
  lost: "bg-surface text-muted border-line",
};

export function waLink(phone: string, text: string) {
  const digits = phone.replace(/\D/g, "");
  const n = digits.length === 10 ? `91${digits}` : digits;
  return `https://wa.me/${n}?text=${encodeURIComponent(text)}`;
}

/** Website enquiries: who asked to be contacted, and where each one is in the follow-up. */
export function PlatformLeads({ counts }: { counts?: Partial<Record<LeadStatus, number>> }) {
  const { t, i18n } = useTranslation();
  const [status, setStatus] = useState<LeadStatus | "">("");
  const [editing, setEditing] = useState<Lead | null>(null);
  const list = useList<Lead>(["platform", "leads"], "/platform/leads/", { filters: { status } });
  const qc = useQueryClient();
  const toast = useToast();
  const update = useMutation({
    mutationFn: ({ id, ...body }: { id: string; status?: LeadStatus; notes?: string }) =>
      api<Lead>(`/platform/leads/${id}/`, { method: "PATCH", body }),
    onSuccess: async () => {
      toast.success(t("platform.leads.saved"));
      await qc.invalidateQueries({ queryKey: ["platform"] });
    },
  });
  const data = list.query.data;

  const columns: Column<Lead>[] = [
    {
      key: "who",
      header: t("platform.leads.person"),
      cell: (l) => (
        <div className="min-w-0">
          <p className="font-medium">{l.name}</p>
          <p className="text-xs text-muted">{[l.business_name, l.city].filter(Boolean).join(" · ") || "—"}</p>
          {l.message && <p className="mt-0.5 line-clamp-1 max-w-xs text-xs text-subtle italic">“{l.message}”</p>}
        </div>
      ),
    },
    {
      key: "contact",
      header: t("platform.leads.contact"),
      cell: (l) => (
        <div className="flex items-center gap-1.5">
          <span className="tabular mr-1 text-[13px]">{l.phone}</span>
          <ActionLink href={waLink(l.phone, t("platform.leads.waMessage", { name: l.name }))} label="WhatsApp" external tone="wa">
            <MessageCircle className="size-4" />
          </ActionLink>
          <ActionLink href={`tel:${l.phone}`} label={t("platform.call")}>
            <Phone className="size-4" />
          </ActionLink>
          {l.email && (
            <ActionLink href={`mailto:${l.email}`} label="Email">
              <Mail className="size-4" />
            </ActionLink>
          )}
        </div>
      ),
    },
    {
      key: "type",
      header: t("platform.leads.storeType"),
      cell: (l) => <span className="text-[13px]">{l.store_type ? t(`platform.leads.types.${l.store_type}`) : "—"}</span>,
    },
    {
      key: "source",
      header: t("platform.leads.source"),
      cell: (l) => (
        <div className="text-[13px]">
          <p>{l.source || "—"}</p>
          <p className="text-xs text-muted">{l.utm_campaign || (l.form ? t("platform.leads.viaForm", { form: l.form }) : "")}</p>
        </div>
      ),
    },
    { key: "date", header: t("platform.leads.received"), cell: (l) => <span className="text-[13px] text-muted">{formatDate(l.created_at, i18n.language)}</span> },
    {
      key: "status",
      header: t("common.status"),
      cell: (l) => (
        <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
          <select
            aria-label={t("common.status")}
            value={l.status}
            onChange={(e) => update.mutate({ id: l.id, status: e.target.value as LeadStatus })}
            className={cn("h-8 rounded-full border px-2.5 text-xs font-semibold", STATUS_STYLE[l.status])}
          >
            {LEAD_STATUSES.map((s) => (
              <option key={s} value={s}>
                {t(`platform.leads.status.${s}`)}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => setEditing(l)}
            className={cn("inline-flex size-8 items-center justify-center rounded-md border border-line hover:bg-surface", l.notes ? "text-brand-700" : "text-muted")}
            aria-label={t("platform.leads.notes")}
            title={l.notes || t("platform.leads.addNote")}
          >
            <StickyNote className="size-4" />
          </button>
        </div>
      ),
    },
  ];

  return (
    <>
      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-5">
        {LEAD_STATUSES.map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => setStatus(status === s ? "" : s)}
            aria-pressed={status === s}
            className={cn(
              "rounded-lg border bg-white p-3 text-left shadow-card transition-all hover:-translate-y-0.5",
              status === s ? "border-brand-500 ring-1 ring-brand-500" : "border-line",
            )}
          >
            <p className="text-xs text-muted">{t(`platform.leads.status.${s}`)}</p>
            <p className="mt-0.5 text-2xl font-bold tabular">{counts?.[s] ?? 0}</p>
          </button>
        ))}
      </div>

      <Card>
        <div className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-3">
          <SearchInput value={list.search} onChange={list.setSearch} className="w-full max-w-xs" />
          <Select aria-label={t("common.status")} value={status} onChange={(e) => setStatus(e.target.value as LeadStatus | "")} className="w-auto">
            <option value="">{t("common.all")}</option>
            {LEAD_STATUSES.map((s) => (
              <option key={s} value={s}>
                {t(`platform.leads.status.${s}`)}
              </option>
            ))}
          </Select>
        </div>
        <DataTable
          caption={t("platform.leads.title")}
          columns={columns}
          rows={data?.results}
          rowKey={(l) => l.id}
          loading={list.query.isFetching}
          error={list.query.error}
          onRetry={() => list.query.refetch()}
          empty={<EmptyState title={t("platform.leads.empty")} hint={t("platform.leads.emptyHint")} />}
          footer={data && <Pagination page={list.page} pageSize={list.pageSize} count={data.count} onPageChange={list.setPage} />}
        />
      </Card>

      {editing && <NotesModal lead={editing} saving={update.isPending} onClose={() => setEditing(null)} onSave={(notes) => update.mutate({ id: editing.id, notes }, { onSuccess: () => setEditing(null) })} />}
    </>
  );
}

function NotesModal({ lead, saving, onClose, onSave }: { lead: Lead; saving: boolean; onClose: () => void; onSave: (notes: string) => void }) {
  const { t } = useTranslation();
  const [notes, setNotes] = useState(lead.notes);
  return (
    <Modal
      open
      onClose={onClose}
      title={lead.name}
      description={[lead.business_name, lead.city, lead.phone].filter(Boolean).join(" · ")}
      footer={
        <div className="flex w-full justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>{t("common.cancel")}</Button>
          <Button loading={saving} onClick={() => onSave(notes)}>{t("common.save")}</Button>
        </div>
      }
    >
      {lead.message && (
        <div className="mb-4 rounded-md bg-surface p-3 text-sm">
          <p className="text-xs font-semibold text-muted">{t("platform.leads.theirMessage")}</p>
          <p className="mt-1">{lead.message}</p>
        </div>
      )}
      <Field label={t("platform.leads.notes")} hint={t("platform.leads.notesHint")}>
        {(p) => <Textarea {...p} rows={5} value={notes} onChange={(e) => setNotes(e.target.value)} />}
      </Field>
    </Modal>
  );
}

function ActionLink({ href, label, children, external, tone }: { href: string; label: string; children: React.ReactNode; external?: boolean; tone?: "wa" }) {
  return (
    <a
      href={href}
      aria-label={label}
      title={label}
      onClick={(e) => e.stopPropagation()}
      {...(external ? { target: "_blank", rel: "noreferrer" } : {})}
      className={cn(
        "inline-flex size-8 items-center justify-center rounded-md border transition-colors",
        tone === "wa" ? "border-[#25D366]/40 text-[#128C7E] hover:bg-[#25D366]/10" : "border-line text-muted hover:border-brand-200 hover:bg-brand-50 hover:text-brand-700",
      )}
    >
      {children}
    </a>
  );
}
