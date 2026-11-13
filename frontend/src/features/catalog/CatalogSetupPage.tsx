import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus, Trash2 } from "lucide-react";
import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { Button, IconButton } from "@/components/ui/Button";
import { Badge, Card } from "@/components/ui/Card";
import { Field, Input, Select, Switch } from "@/components/ui/Form";
import { ConfirmDialog, Modal } from "@/components/ui/Modal";
import { PageHeader } from "@/components/ui/PageHeader";
import { EmptyState, ErrorState, InlineAlert, LoadingState, errorMessage } from "@/components/ui/States";
import { useToast } from "@/components/ui/Toast";
import { useSession } from "@/features/auth/session";
import { ApiError, api } from "@/lib/api";
import { cn } from "@/lib/cn";

import { sortedCategories, useBrands, useCategories, useTaxRates, useUnits } from "./api";

type Tab = "categories" | "brands" | "units" | "taxRates";
const TABS: Tab[] = ["categories", "brands", "units", "taxRates"];
const ENDPOINT: Record<Tab, string> = { categories: "/categories/", brands: "/brands/", units: "/units/", taxRates: "/tax-rates/" };
const KEY: Record<Tab, string> = { categories: "categories", brands: "brands", units: "units", taxRates: "tax-rates" };

interface Row {
  id: string;
  title: ReactNode;
  meta?: ReactNode;
  active: boolean;
  raw: Record<string, unknown>;
}

export function CatalogSetupPage() {
  const { t } = useTranslation();
  const [tab, setTab] = useState<Tab>("categories");
  return (
    <>
      <PageHeader title={t("catalogSetup.title")} description={t("catalogSetup.subtitle")} />
      <div role="tablist" aria-label={t("catalogSetup.title")} className="mb-4 flex gap-1 overflow-x-auto border-b border-line">
        {TABS.map((x) => (
          <button
            key={x}
            role="tab"
            type="button"
            aria-selected={tab === x}
            onClick={() => setTab(x)}
            className={cn(
              "-mb-px border-b-2 px-4 py-2.5 text-[13.5px] font-medium whitespace-nowrap",
              tab === x ? "border-brand-500 text-ink" : "border-transparent text-muted hover:text-ink",
            )}
          >
            {t(`catalogSetup.${x}`)}
          </button>
        ))}
      </div>
      <TabPanel tab={tab} key={tab} />
    </>
  );
}

function TabPanel({ tab }: { tab: Tab }) {
  const { t } = useTranslation();
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const units = useUnits();
  const taxes = useTaxRates();
  const categories = useCategories();
  const brands = useBrands();
  const [editing, setEditing] = useState<Row | "new" | null>(null);
  const [deleting, setDeleting] = useState<Row | null>(null);
  const canManage = session.can("catalog.manage");

  const query = { categories, brands, units, taxRates: taxes }[tab];
  const rows: Row[] | undefined =
    tab === "categories"
      ? sortedCategories(categories.data).map((c) => ({
          id: c.id,
          title: c.path,
          meta: t("catalogSetup.productCount", { count: c.product_count }),
          active: c.is_active,
          raw: { ...c },
        }))
      : tab === "brands"
        ? brands.data?.map((b) => ({ id: b.id, title: b.name, active: b.is_active, raw: { ...b } }))
        : tab === "units"
          ? units.data?.map((u) => ({
              id: u.id,
              title: (
                <span>
                  <span className="font-mono">{u.code}</span> · {u.name}
                </span>
              ),
              meta: `${t(`catalogSetup.dimensions.${u.dimension}`)}${u.allow_fraction ? ` · ${t("catalogSetup.allowFraction")}` : ""}`,
              active: u.is_active,
              raw: { ...u },
            }))
          : taxes.data?.map((x) => ({
              id: x.id,
              title: x.name,
              meta: `${Number(x.rate)}%${Number(x.cess_rate) ? ` + ${Number(x.cess_rate)}% cess` : ""}`,
              active: x.is_active,
              raw: { ...x },
            }));

  const refresh = () => qc.invalidateQueries({ queryKey: session.key(KEY[tab]) });

  const remove = useMutation({
    mutationFn: (r: Row) => api(`${ENDPOINT[tab]}${r.id}/`, { method: "DELETE" }),
    onSuccess: async () => {
      toast.success(t("catalogSetup.deleted"));
      setDeleting(null);
      await refresh();
    },
    onError: (e) => {
      setDeleting(null);
      toast.error(errorMessage(e, t));
    },
  });

  if (query.isPending) return <LoadingState />;
  if (query.isError) return <ErrorState error={query.error} onRetry={() => query.refetch()} />;

  return (
    <Card>
      {canManage && (
        <div className="flex justify-end border-b border-line px-4 py-3">
          <Button size="sm" icon={<Plus className="size-4" />} onClick={() => setEditing("new")}>
            {t("catalogSetup.newItem")}
          </Button>
        </div>
      )}
      {rows && rows.length === 0 ? (
        <EmptyState title={t("common.noResults")} />
      ) : (
        <ul className="divide-y divide-line">
          {rows?.map((r) => (
            <li key={r.id} className="flex items-center gap-3 px-5 py-3">
              <button
                type="button"
                disabled={!canManage}
                onClick={() => setEditing(r)}
                className="min-w-0 flex-1 text-left disabled:cursor-default"
              >
                <p className="truncate font-medium">{r.title}</p>
                {r.meta && <p className="text-xs text-muted">{r.meta}</p>}
              </button>
              {!r.active && <Badge>{t("common.inactive")}</Badge>}
              {canManage && (
                <IconButton label={t("common.delete")} onClick={() => setDeleting(r)}>
                  <Trash2 className="size-4" />
                </IconButton>
              )}
            </li>
          ))}
        </ul>
      )}
      {editing && <EditModal tab={tab} row={editing === "new" ? null : editing} onClose={() => setEditing(null)} onSaved={refresh} />}
      <ConfirmDialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        onConfirm={() => deleting && remove.mutate(deleting)}
        loading={remove.isPending}
        danger
        title={t("catalogSetup.deleteTitle", { name: typeof deleting?.title === "string" ? deleting.title : String(deleting?.raw.code ?? "") })}
        body={t("catalogSetup.deleteBody")}
        confirmLabel={t("common.delete")}
      />
    </Card>
  );
}

function EditModal({ tab, row, onClose, onSaved }: { tab: Tab; row: Row | null; onClose: () => void; onSaved: () => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const categories = useCategories();
  const init = row?.raw ?? {};
  const [v, setV] = useState<Record<string, unknown>>({
    name: init.name ?? "",
    parent: init.parent ?? "",
    code: init.code ?? "",
    dimension: init.dimension ?? "count",
    allow_fraction: init.allow_fraction ?? false,
    rate: init.rate ?? "",
    cess_rate: init.cess_rate ?? "0",
    is_active: init.is_active ?? true,
  });
  const [error, setError] = useState<string | null>(null);
  const set = (k: string, val: unknown) => setV((s) => ({ ...s, [k]: val }));

  const body = (): Record<string, unknown> => {
    const base = { is_active: v.is_active };
    if (tab === "categories") return { ...base, name: v.name, parent: v.parent || null };
    if (tab === "brands") return { ...base, name: v.name };
    if (tab === "units") return { ...base, code: v.code, name: v.name, dimension: v.dimension, allow_fraction: v.allow_fraction };
    return { ...base, name: v.name, rate: v.rate, cess_rate: v.cess_rate || "0" };
  };

  const save = useMutation({
    mutationFn: () => api(row ? `${ENDPOINT[tab]}${row.id}/` : ENDPOINT[tab], { method: row ? "PATCH" : "POST", body: body() }),
    onSuccess: () => {
      toast.success(t("common.saved"));
      onSaved();
      onClose();
    },
    onError: (e) => setError(e instanceof ApiError ? (Object.values(e.fieldErrors())[0] ?? e.message) : errorMessage(e, t)),
  });

  const text = (k: string, label: string, extra: Record<string, unknown> = {}) => (
    <Field label={label} required>
      {(p) => <Input {...p} value={String(v[k] ?? "")} onChange={(e) => set(k, e.target.value)} {...extra} />}
    </Field>
  );

  return (
    <Modal
      open
      onClose={onClose}
      title={t(`catalogSetup.${tab}`)}
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button loading={save.isPending} onClick={() => save.mutate()}>
            {t("common.save")}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {error && <InlineAlert>{error}</InlineAlert>}
        {tab === "units" && text("code", t("catalogSetup.unitCode"), { className: "font-mono uppercase", maxLength: 10 })}
        {text("name", tab === "taxRates" ? t("catalogSetup.taxName") : t("common.name"), { autoFocus: tab !== "units" })}
        {tab === "categories" && (
          <Field label={t("catalogSetup.parentCategory")}>
            {(p) => (
              <Select {...p} value={String(v.parent)} onChange={(e) => set("parent", e.target.value)}>
                <option value="">{t("catalogSetup.noParent")}</option>
                {sortedCategories(categories.data)
                  .filter((c) => c.id !== row?.id)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.path}
                    </option>
                  ))}
              </Select>
            )}
          </Field>
        )}
        {tab === "units" && (
          <>
            <Field label={t("catalogSetup.dimension")}>
              {(p) => (
                <Select {...p} value={String(v.dimension)} onChange={(e) => set("dimension", e.target.value)}>
                  {(["count", "weight", "volume", "length"] as const).map((d) => (
                    <option key={d} value={d}>
                      {t(`catalogSetup.dimensions.${d}`)}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Switch
              checked={Boolean(v.allow_fraction)}
              onChange={(x) => set("allow_fraction", x)}
              label={t("catalogSetup.allowFraction")}
              description={t("catalogSetup.allowFractionHelp")}
            />
          </>
        )}
        {tab === "taxRates" && (
          <div className="grid grid-cols-2 gap-4">
            {text("rate", t("catalogSetup.rate"), { inputMode: "decimal" })}
            <Field label={t("catalogSetup.cess")}>
              {(p) => <Input {...p} inputMode="decimal" value={String(v.cess_rate)} onChange={(e) => set("cess_rate", e.target.value)} />}
            </Field>
          </div>
        )}
        <Switch checked={Boolean(v.is_active)} onChange={(x) => set("is_active", x)} label={t("common.active")} />
      </div>
    </Modal>
  );
}
