import { ArrowLeftRight, ClipboardCheck, SlidersHorizontal } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate, useSearchParams } from "react-router-dom";

import { Button } from "@/components/ui/Button";
import { Badge, Card } from "@/components/ui/Card";
import { DataTable, Pagination, SearchInput, type Column } from "@/components/ui/DataTable";
import { Input, Select } from "@/components/ui/Form";
import { PageHeader } from "@/components/ui/PageHeader";
import { EmptyState } from "@/components/ui/States";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { useSession } from "@/features/auth/session";
import { sortedCategories, useCategories } from "@/features/catalog/api";
import { cn } from "@/lib/cn";
import { formatCurrency, formatDate, formatDateTime } from "@/lib/format";
import { usesSerials, useBusinessType } from "@/lib/businessType";
import { useList } from "@/lib/useList";
import type { BatchBalance, Movement, StockRow } from "@/types/api";

import { SerialSearchTab } from "./SerialSearch";
import { ProductCell, Qty, daysUntil, isExpired } from "./shared";

type Tab = "stock" | "batches" | "movements" | "serials";

export function StockPage() {
  const { t } = useTranslation();
  const session = useSession();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const tab = (params.get("tab") as Tab) || "stock";
  // IMEI search for mobile shops, or anyone who opens it by link (e.g. ?tab=serials)
  const showSerials = usesSerials(useBusinessType()) || tab === "serials";

  return (
    <>
      <PageHeader
        title={t("inventory.title")}
        description={session.store ? t("inventory.subtitleStore", { store: session.store.name }) : t("inventory.subtitleAll")}
        actions={
          <>
            {session.can("inventory.transfer") && (
              <Button variant="secondary" icon={<ArrowLeftRight className="size-4" />} onClick={() => navigate("/inventory/transfers")}>
                {t("inventory.transfers")}
              </Button>
            )}
            {session.can("inventory.adjust") && (
              <>
                <Button variant="secondary" icon={<ClipboardCheck className="size-4" />} onClick={() => navigate("/inventory/counts")}>
                  {t("inventory.counts")}
                </Button>
                <Button icon={<SlidersHorizontal className="size-4" />} onClick={() => navigate("/inventory/adjustments")}>
                  {t("inventory.adjustments")}
                </Button>
              </>
            )}
          </>
        }
      />
      <div role="tablist" className="mb-4 flex gap-1 overflow-x-auto border-b border-line">
        {(["stock", "batches", "movements", ...(showSerials ? (["serials"] as Tab[]) : [])] as Tab[]).map((x) => (
          <button
            key={x}
            role="tab"
            type="button"
            aria-selected={tab === x}
            onClick={() => setParams({ tab: x })}
            className={cn(
              "-mb-px border-b-2 px-4 py-2.5 text-[13.5px] font-medium whitespace-nowrap",
              tab === x ? "border-brand-500 text-ink" : "border-transparent text-muted hover:text-ink",
            )}
          >
            {t(`inventory.tabs.${x}`)}
          </button>
        ))}
      </div>
      {tab === "stock" && <StockTab />}
      {tab === "batches" && <BatchesTab />}
      {tab === "movements" && <MovementsTab />}
      {tab === "serials" && <SerialSearchTab />}
    </>
  );
}

function StockTab() {
  const { t, i18n } = useTranslation();
  const session = useSession();
  const navigate = useNavigate();
  const categories = useCategories();
  const [status, setStatus] = useState("");
  const [category, setCategory] = useState("");
  const list = useList<StockRow>(session.key("inventory", "stock"), "/inventory/stock/", {
    filters: { status, category },
    initialSort: { key: "name", dir: "asc" },
  });
  const data = list.query.data;
  const showValue = data?.results.some((r) => r.stock_value !== null);

  const columns: Column<StockRow>[] = [
    { key: "product", header: t("products.product"), sortKey: "name", cell: (r) => <ProductCell product={r.product} /> },
    {
      key: "sellable",
      header: t("inventory.sellable"),
      sortKey: "sellable",
      className: "text-right",
      headerClassName: "text-right",
      cell: (r) => <Qty value={r.sellable} unit={r.product.base_unit_code} />,
    },
    {
      key: "held",
      header: t("inventory.held"),
      className: "text-right text-muted",
      headerClassName: "text-right",
      cell: (r) =>
        Number(r.quarantine) + Number(r.damaged) > 0 ? (
          <span title={`${t("bucket.quarantine")}: ${r.quarantine} · ${t("bucket.damaged")}: ${r.damaged}`}>
            <Qty value={Number(r.quarantine) + Number(r.damaged)} />
          </span>
        ) : (
          "—"
        ),
    },
    { key: "min", header: t("products.minStock"), className: "text-right text-muted", headerClassName: "text-right", cell: (r) => (Number(r.min_stock) ? <Qty value={r.min_stock} /> : "—") },
    ...(showValue
      ? [
          {
            key: "value",
            header: t("inventory.value"),
            sortKey: "stock_value",
            className: "text-right tabular",
            headerClassName: "text-right",
            cell: (r: StockRow) => (r.stock_value ? formatCurrency(r.stock_value, i18n.language) : "—"),
          },
        ]
      : []),
    { key: "status", header: t("common.status"), cell: (r) => <StatusBadge status={r.status} /> },
  ];

  return (
    <Card>
      <div className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-3">
        <SearchInput value={list.search} onChange={list.setSearch} className="w-full max-w-xs" />
        <Select aria-label={t("products.category")} value={category} onChange={(e) => setCategory(e.target.value)} className="w-auto max-w-[14rem]">
          <option value="">{t("products.allCategories")}</option>
          {sortedCategories(categories.data).map((c) => (
            <option key={c.id} value={c.id}>
              {c.path}
            </option>
          ))}
        </Select>
        <Select aria-label={t("common.status")} value={status} onChange={(e) => setStatus(e.target.value)} className="w-auto">
          <option value="">{t("inventory.allLevels")}</option>
          <option value="low">{t("status.low")}</option>
          <option value="out">{t("status.out")}</option>
          <option value="ok">{t("status.ok")}</option>
        </Select>
      </div>
      <DataTable
        caption={t("inventory.tabs.stock")}
        columns={columns}
        rows={data?.results}
        rowKey={(r) => r.product.id}
        loading={list.query.isFetching}
        error={list.query.error}
        onRetry={() => list.query.refetch()}
        sort={list.sort}
        onSortChange={list.setSort}
        onRowClick={(r) => navigate(`/inventory?tab=movements&product=${r.product.id}`)}
        empty={<EmptyState title={list.search || status ? t("common.noResults") : t("inventory.empty")} hint={t("inventory.emptyHint")} />}
        footer={data && <Pagination page={list.page} pageSize={list.pageSize} count={data.count} onPageChange={list.setPage} />}
      />
    </Card>
  );
}

function BatchesTab() {
  const { t, i18n } = useTranslation();
  const session = useSession();
  const [mode, setMode] = useState<"all" | "expiring" | "expired">("expiring");
  const [days, setDays] = useState("30");
  const filters = mode === "expired" ? { expired: "true" } : mode === "expiring" ? { expiring_within: days } : {};
  const list = useList<BatchBalance>(session.key("inventory", "batches"), "/inventory/batches/", { filters });
  const data = list.query.data;

  const columns: Column<BatchBalance>[] = [
    { key: "product", header: t("products.product"), cell: (b) => <ProductCell product={b.product} /> },
    { key: "batch", header: t("inventory.batch"), cell: (b) => <span className="font-mono text-[13px]">{b.batch_no || "—"}</span> },
    {
      key: "expiry",
      header: t("inventory.expiry"),
      cell: (b) =>
        b.expiry_date ? (
          <span className="flex items-center gap-2">
            {formatDate(b.expiry_date, i18n.language)}
            {isExpired(b.expiry_date) ? (
              <Badge tone="danger">{t("inventory.expired")}</Badge>
            ) : daysUntil(b.expiry_date) <= 30 ? (
              <Badge tone="warning">{t("inventory.daysLeft", { count: daysUntil(b.expiry_date) })}</Badge>
            ) : null}
          </span>
        ) : (
          "—"
        ),
    },
    { key: "bucket", header: t("inventory.bucket"), cell: (b) => t(`bucket.${b.bucket}`) },
    { key: "qty", header: t("inventory.quantity"), className: "text-right", headerClassName: "text-right", cell: (b) => <Qty value={b.quantity} unit={b.product.base_unit_code} /> },
    ...(session.store ? [] : [{ key: "store", header: t("shell.store"), cell: (b: BatchBalance) => b.store_name }]),
  ];

  return (
    <Card>
      <div className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-3">
        <Select aria-label={t("inventory.show")} value={mode} onChange={(e) => setMode(e.target.value as typeof mode)} className="w-auto">
          <option value="expiring">{t("inventory.expiringWithin")}</option>
          <option value="expired">{t("inventory.expiredOnly")}</option>
          <option value="all">{t("inventory.allBatches")}</option>
        </Select>
        {mode === "expiring" && (
          <label className="flex items-center gap-2 text-[13px] text-muted">
            <Input type="number" min={1} max={365} value={days} onChange={(e) => setDays(e.target.value)} className="w-20" aria-label={t("inventory.days")} />
            {t("inventory.days")}
          </label>
        )}
      </div>
      <DataTable
        caption={t("inventory.tabs.batches")}
        columns={columns}
        rows={data?.results}
        rowKey={(b) => b.id}
        loading={list.query.isFetching}
        error={list.query.error}
        onRetry={() => list.query.refetch()}
        empty={<EmptyState title={t("inventory.noBatches")} />}
        footer={data && <Pagination page={list.page} pageSize={list.pageSize} count={data.count} onPageChange={list.setPage} />}
      />
    </Card>
  );
}

function MovementsTab() {
  const { t, i18n } = useTranslation();
  const session = useSession();
  const [params] = useSearchParams();
  const product = params.get("product") ?? "";
  const [type, setType] = useState("");
  const list = useList<Movement>(session.key("inventory", "movements"), "/inventory/movements/", {
    filters: { movement_type: type, product },
  });
  const data = list.query.data;
  const TYPES = ["opening", "purchase_receipt", "purchase_return", "sale", "sale_return", "sale_cancel", "adjustment_in", "adjustment_out",
    "count_adjustment", "damage", "quarantine", "release", "write_off", "expiry_write_off", "transfer_out", "transfer_in"];

  const columns: Column<Movement>[] = [
    { key: "when", header: t("audit.when"), cell: (m) => <span className="tabular whitespace-nowrap text-muted">{formatDateTime(m.created_at, i18n.language)}</span> },
    { key: "product", header: t("products.product"), cell: (m) => <ProductCell product={m.product} /> },
    { key: "type", header: t("inventory.movementType"), cell: (m) => <span>{t(`movement.${m.movement_type}`)}{m.bucket !== "sellable" && <span className="text-xs text-muted"> · {t(`bucket.${m.bucket}`)}</span>}</span> },
    { key: "batch", header: t("inventory.batch"), cell: (m) => <span className="font-mono text-xs">{m.batch_no || "—"}</span> },
    {
      key: "qty",
      header: t("inventory.change"),
      className: cn("text-right"),
      headerClassName: "text-right",
      cell: (m) => <span className={Number(m.quantity) < 0 ? "text-danger-700" : "text-success-700"}><Qty value={m.quantity} signed /></span>,
    },
    { key: "after", header: t("inventory.balanceAfter"), className: "text-right text-muted", headerClassName: "text-right", cell: (m) => <Qty value={m.balance_after} /> },
    { key: "who", header: t("audit.who"), cell: (m) => <span className="text-[13px]">{m.actor_name ?? "—"}<span className="block text-xs text-muted">{m.reason}</span></span> },
  ];

  return (
    <Card>
      <div className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-3">
        <Select aria-label={t("inventory.movementType")} value={type} onChange={(e) => setType(e.target.value)} className="w-auto">
          <option value="">{t("inventory.allMovements")}</option>
          {TYPES.map((x) => (
            <option key={x} value={x}>
              {t(`movement.${x}`)}
            </option>
          ))}
        </Select>
        {product && <Badge tone="brand">{t("inventory.filteredByProduct")}</Badge>}
      </div>
      <DataTable
        caption={t("inventory.tabs.movements")}
        columns={columns}
        rows={data?.results}
        rowKey={(m) => m.id}
        loading={list.query.isFetching}
        error={list.query.error}
        onRetry={() => list.query.refetch()}
        empty={<EmptyState title={t("inventory.noMovements")} />}
        footer={data && <Pagination page={list.page} pageSize={list.pageSize} count={data.count} onPageChange={list.setPage} />}
      />
    </Card>
  );
}
