import { useState } from "react";
import { useTranslation } from "react-i18next";

import { Card } from "@/components/ui/Card";
import { DataTable, Pagination, SearchInput, type Column } from "@/components/ui/DataTable";
import { Modal } from "@/components/ui/Modal";
import { PageHeader } from "@/components/ui/PageHeader";
import { EmptyState } from "@/components/ui/States";
import { useSession } from "@/features/auth/session";
import { formatDateTime } from "@/lib/format";
import { useDebounced, useList } from "@/lib/useList";
import type { AuditEntry } from "@/types/api";

export function AuditLogPage() {
  const { t, i18n } = useTranslation();
  const session = useSession();
  const [action, setAction] = useState("");
  const debouncedAction = useDebounced(action);
  const [selected, setSelected] = useState<AuditEntry | null>(null);
  const list = useList<AuditEntry>(session.key("audit"), "/audit-logs/", {
    filters: { action: debouncedAction },
    initialSort: { key: "created_at", dir: "desc" },
  });
  const data = list.query.data;

  const columns: Column<AuditEntry>[] = [
    {
      key: "when",
      header: t("audit.when"),
      sortKey: "created_at",
      cell: (a) => <span className="tabular whitespace-nowrap text-muted">{formatDateTime(a.created_at, i18n.language)}</span>,
    },
    {
      key: "who",
      header: t("audit.who"),
      cell: (a) => (a.actor_name ? <span title={a.actor_email ?? undefined}>{a.actor_name}</span> : <span className="text-muted">{t("audit.system")}</span>),
    },
    { key: "action", header: t("audit.action"), sortKey: "action", cell: (a) => <code className="rounded bg-surface px-1.5 py-0.5 text-xs">{a.action}</code> },
    { key: "summary", header: t("audit.summary"), cell: (a) => a.summary },
    { key: "store", header: t("audit.store"), cell: (a) => a.store_name ?? "—" },
  ];

  return (
    <>
      <PageHeader title={t("audit.title")} description={t("audit.subtitle")} />
      <Card>
        <div className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-3">
          <SearchInput value={list.search} onChange={list.setSearch} className="w-full max-w-xs" />
          <SearchInput value={action} onChange={setAction} placeholder={t("audit.filterAction")} className="w-full max-w-[14rem]" />
        </div>
        <DataTable
          caption={t("audit.title")}
          columns={columns}
          rows={data?.results}
          rowKey={(a) => a.id}
          loading={list.query.isFetching}
          error={list.query.error}
          onRetry={() => list.query.refetch()}
          sort={list.sort}
          onSortChange={list.setSort}
          onRowClick={setSelected}
          empty={<EmptyState title={list.search || action ? t("common.noResults") : t("audit.empty")} />}
          footer={data && <Pagination page={list.page} pageSize={list.pageSize} count={data.count} onPageChange={list.setPage} />}
        />
      </Card>
      <Modal open={!!selected} onClose={() => setSelected(null)} title={selected?.summary || selected?.action} description={selected ? formatDateTime(selected.created_at, i18n.language) : undefined}>
        {selected && (
          <dl className="grid grid-cols-[8rem_1fr] gap-x-4 gap-y-2 text-[13px]">
            <dt className="text-muted">{t("audit.who")}</dt>
            <dd>{selected.actor_name ? `${selected.actor_name} (${selected.actor_email})` : t("audit.system")}</dd>
            <dt className="text-muted">{t("audit.action")}</dt>
            <dd className="font-mono">{selected.action}</dd>
            <dt className="text-muted">{t("audit.store")}</dt>
            <dd>{selected.store_name ?? "—"}</dd>
            <dt className="text-muted">{t("audit.ip")}</dt>
            <dd className="font-mono">{selected.ip_address ?? "—"}</dd>
            <dt className="text-muted">{t("audit.requestId")}</dt>
            <dd className="font-mono break-all">{selected.request_id || "—"}</dd>
            <dt className="text-muted">{t("audit.changes")}</dt>
            <dd>
              {Object.keys(selected.changes).length ? (
                <pre className="overflow-x-auto rounded-md bg-surface p-3 text-xs">{JSON.stringify(selected.changes, null, 2)}</pre>
              ) : (
                "—"
              )}
            </dd>
          </dl>
        )}
      </Modal>
    </>
  );
}
