import { Download, FileUp, Package, Plus } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate, useSearchParams } from "react-router-dom";

import { Button } from "@/components/ui/Button";
import { Badge, Card } from "@/components/ui/Card";
import { DataTable, Pagination, SearchInput, type Column } from "@/components/ui/DataTable";
import { Select } from "@/components/ui/Form";
import { PageHeader } from "@/components/ui/PageHeader";
import { EmptyState, errorMessage } from "@/components/ui/States";
import { useToast } from "@/components/ui/Toast";
import { useSession } from "@/features/auth/session";
import { downloadFile } from "@/lib/download";
import { formatCurrency } from "@/lib/format";
import { useList } from "@/lib/useList";
import type { Product, ProductStatus } from "@/types/api";

import { localName, sortedCategories, useCategories } from "./api";

const STATUS_TONE: Record<ProductStatus, "success" | "neutral" | "danger"> = {
  active: "success",
  inactive: "neutral",
  discontinued: "danger",
};

export function ProductsPage() {
  const { t, i18n } = useTranslation();
  const session = useSession();
  const navigate = useNavigate();
  const toast = useToast();
  const [category, setCategory] = useState("");
  const [status, setStatus] = useState("active");
  const categories = useCategories();
  const filters = { category, status };
  const [searchParams] = useSearchParams();
  const list = useList<Product>(session.key("products"), "/products/", {
    filters,
    initialSearch: searchParams.get("search") ?? "",
    initialSort: { key: "name", dir: "asc" },
  });
  const data = list.query.data;
  const canManage = session.can("catalog.manage");
  const lang = i18n.language;

  const exportAs = (format: "csv" | "xlsx") =>
    downloadFile("/products/export/", { format, ...filters, search: list.search }).catch((e) =>
      toast.error(errorMessage(e, t)),
    );

  const columns: Column<Product>[] = [
    {
      key: "name",
      header: t("products.product"),
      sortKey: "name",
      cell: (p) => (
        <div className="flex items-center gap-3">
          {p.image ? (
            <img src={p.image} alt="" className="size-9 rounded-md border border-line object-cover" />
          ) : (
            <span className="flex size-9 items-center justify-center rounded-md bg-surface text-subtle">
              <Package className="size-4" aria-hidden />
            </span>
          )}
          <div className="min-w-0">
            <Link to={`/products/${p.id}`} onClick={(e) => e.stopPropagation()} className="font-semibold hover:text-brand-800">
              {localName(p, lang)}
            </Link>
            {localName(p, lang) !== p.name && <p className="truncate text-xs text-muted">{p.name}</p>}
            {(p.size || p.color || p.track_serials) && (
              <div className="mt-0.5 flex flex-wrap gap-1">
                {p.size && <span className="rounded bg-surface px-1.5 text-[11px] font-medium">{t("products.size")}: {p.size}</span>}
                {p.color && <span className="rounded bg-surface px-1.5 text-[11px] font-medium">{p.color}</span>}
                {p.track_serials && <span className="rounded bg-info-50 px-1.5 text-[11px] font-medium text-info-700">IMEI</span>}
              </div>
            )}
          </div>
        </div>
      ),
    },
    { key: "sku", header: t("products.sku"), sortKey: "sku", cell: (p) => <span className="font-mono text-[13px]">{p.sku}</span> },
    { key: "category", header: t("products.category"), cell: (p) => p.category_name ?? <span className="text-subtle">—</span> },
    {
      key: "price",
      header: t("products.sellingPrice"),
      sortKey: "selling_price",
      className: "text-right tabular",
      headerClassName: "text-right",
      cell: (p) => (
        <div>
          <p className="font-medium">{formatCurrency(p.selling_price, lang)}</p>
          <p className="text-xs text-muted">{t("products.unitPrice", { unit: p.base_unit_code })}</p>
        </div>
      ),
    },
    {
      key: "mrp",
      header: t("products.mrp"),
      className: "text-right tabular text-muted",
      headerClassName: "text-right",
      cell: (p) => (Number(p.mrp) > 0 ? formatCurrency(p.mrp, lang) : "—"),
    },
    { key: "gst", header: t("products.taxRate"), cell: (p) => `${Number(p.tax_rate_value)}%` },
    { key: "status", header: t("products.status"), cell: (p) => <Badge tone={STATUS_TONE[p.status]}>{t(`products.statuses.${p.status}`)}</Badge> },
  ];

  return (
    <>
      <PageHeader
        title={t("products.title")}
        description={t("products.subtitle")}
        actions={
          <>
            <Button variant="secondary" icon={<Download className="size-4" />} onClick={() => exportAs("xlsx")}>
              {t("products.exportXlsx")}
            </Button>
            {session.can("catalog.import") && (
              <Button variant="secondary" icon={<FileUp className="size-4" />} onClick={() => navigate("/products/import")}>
                {t("products.import")}
              </Button>
            )}
            {canManage && (
              <Button icon={<Plus className="size-4" />} onClick={() => navigate("/products/new")}>
                {t("products.new")}
              </Button>
            )}
          </>
        }
      />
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
          <Select aria-label={t("products.status")} value={status} onChange={(e) => setStatus(e.target.value)} className="w-auto">
            <option value="">{t("products.allStatuses")}</option>
            {(["active", "inactive", "discontinued"] as const).map((s) => (
              <option key={s} value={s}>
                {t(`products.statuses.${s}`)}
              </option>
            ))}
          </Select>
          <button type="button" onClick={() => exportAs("csv")} className="ml-auto text-[13px] font-semibold text-brand-700 hover:text-brand-800">
            {t("products.exportCsv")}
          </button>
        </div>
        <DataTable
          caption={t("products.title")}
          columns={columns}
          rows={data?.results}
          rowKey={(p) => p.id}
          loading={list.query.isFetching}
          error={list.query.error}
          onRetry={() => list.query.refetch()}
          sort={list.sort}
          onSortChange={list.setSort}
          onRowClick={(p) => navigate(`/products/${p.id}`)}
          empty={
            list.search || category ? (
              <EmptyState title={t("common.noResults")} />
            ) : (
              <EmptyState
                icon={<Package className="size-5" />}
                title={t("products.empty")}
                hint={t("products.emptyHint")}
                action={
                  canManage && (
                    <div className="flex gap-2">
                      <Button onClick={() => navigate("/products/new")}>{t("products.new")}</Button>
                      <Button variant="secondary" onClick={() => navigate("/products/import")}>
                        {t("products.import")}
                      </Button>
                    </div>
                  )
                }
              />
            )
          }
          footer={data && <Pagination page={list.page} pageSize={list.pageSize} count={data.count} onPageChange={list.setPage} />}
        />
      </Card>
    </>
  );
}
