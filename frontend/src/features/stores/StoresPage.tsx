import { Plus, Store as StoreIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate } from "react-router-dom";

import { Button } from "@/components/ui/Button";
import { Badge, Card } from "@/components/ui/Card";
import { DataTable, Pagination, SearchInput, type Column } from "@/components/ui/DataTable";
import { PageHeader } from "@/components/ui/PageHeader";
import { EmptyState } from "@/components/ui/States";
import { useSession } from "@/features/auth/session";
import { useList } from "@/lib/useList";
import type { Store } from "@/types/api";

export function StoresPage() {
  const { t } = useTranslation();
  const session = useSession();
  const navigate = useNavigate();
  const list = useList<Store>(session.key("stores", "list"), "/stores/", {
    initialSort: { key: "name", dir: "asc" },
  });
  const canCreate = session.can("store.manage");
  const data = list.query.data;

  const columns: Column<Store>[] = [
    {
      key: "name",
      header: t("stores.name"),
      sortKey: "name",
      cell: (s) => (
        <div>
          <Link to={`/stores/${s.id}`} className="font-semibold hover:text-brand-800" onClick={(e) => e.stopPropagation()}>
            {s.name}
          </Link>
          {s.city && <p className="text-xs text-muted">{s.city}</p>}
        </div>
      ),
    },
    { key: "code", header: t("stores.code"), sortKey: "code", cell: (s) => <span className="font-mono text-[13px]">{s.code}</span> },
    { key: "type", header: t("stores.type"), cell: (s) => t(`stores.types.${s.store_type}`) },
    {
      key: "counters",
      header: t("stores.counters"),
      cell: (s) => <span className="tabular">{s.counters.filter((c) => c.is_active).length}</span>,
    },
    {
      key: "status",
      header: t("common.status"),
      cell: (s) => (
        <Badge tone={s.is_active ? "success" : "neutral"}>{s.is_active ? t("common.active") : t("common.inactive")}</Badge>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        title={t("stores.title")}
        description={t("stores.subtitle")}
        actions={
          canCreate && (
            <Button icon={<Plus className="size-4" />} onClick={() => navigate("/stores/new")}>
              {t("stores.new")}
            </Button>
          )
        }
      />
      <Card>
        <div className="flex items-center gap-3 border-b border-line px-4 py-3">
          <SearchInput value={list.search} onChange={list.setSearch} className="w-full max-w-xs" />
        </div>
        <DataTable
          caption={t("stores.title")}
          columns={columns}
          rows={data?.results}
          rowKey={(s) => s.id}
          loading={list.query.isFetching}
          error={list.query.error}
          onRetry={() => list.query.refetch()}
          sort={list.sort}
          onSortChange={list.setSort}
          onRowClick={(s) => navigate(`/stores/${s.id}`)}
          empty={
            list.search ? (
              <EmptyState title={t("common.noResults")} />
            ) : (
              <EmptyState
                icon={<StoreIcon className="size-5" />}
                title={t("stores.empty")}
                hint={t("stores.emptyHint")}
                action={canCreate && <Button onClick={() => navigate("/stores/new")}>{t("stores.new")}</Button>}
              />
            )
          }
          footer={
            data && <Pagination page={list.page} pageSize={list.pageSize} count={data.count} onPageChange={list.setPage} />
          }
        />
      </Card>
    </>
  );
}
