import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { SlidersHorizontal } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";

import { Button } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { Field, Input } from "@/components/ui/Form";
import { errorMessage } from "@/components/ui/States";
import { useToast } from "@/components/ui/Toast";
import { useSession } from "@/features/auth/session";
import { useStoreOptions } from "@/features/organization/api";
import { ApiError, api } from "@/lib/api";
import type { Paginated, Product, StockRow, Store } from "@/types/api";

import { QTY_RE } from "./api";

/**
 * Stock in hand per store, editable right from the product page. Saving never overwrites a
 * number: it posts a normal Increase / Decrease stock adjustment for the difference, so the
 * change shows up in Adjustments and the movement history like any other.
 */
export function ProductStockCard({ product }: { product: Product }) {
  const { t } = useTranslation();
  const session = useSession();
  const navigate = useNavigate();
  const stores = useStoreOptions();
  if (!session.can("inventory.view") || !stores.data || stores.data.length === 0) return null;
  const byBatch = product.track_batches || product.track_serials;

  return (
    <Card>
      <CardHeader
        title={t("products.stockInHand")}
        description={byBatch ? t("products.stockByBatchHelp") : t("products.stockInHandHelp")}
      />
      <ul className="divide-y divide-line">
        {stores.data.map((s) => (
          <StoreStockRow key={s.id} product={product} store={s} byBatch={byBatch} />
        ))}
      </ul>
      {byBatch && session.can("inventory.adjust") && (
        <div className="border-t border-line px-5 py-3">
          <Button variant="secondary" size="sm" icon={<SlidersHorizontal className="size-4" />} onClick={() => navigate("/inventory/adjustments/new")}>
            {t("adjustment.new")}
          </Button>
        </div>
      )}
    </Card>
  );
}

function StoreStockRow({ product, store, byBatch }: { product: Product; store: Store; byBatch: boolean }) {
  const { t } = useTranslation();
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const [draft, setDraft] = useState("");

  const stock = useQuery({
    queryKey: session.key("inventory", "stock", "product", product.id, store.id),
    queryFn: () =>
      api<Paginated<StockRow>>("/inventory/stock/", { query: { product: product.id, store: store.id }, storeId: store.id }),
    select: (d) => Number(d.results[0]?.sellable ?? 0),
  });
  const current = stock.data ?? 0;

  const canAdjust =
    !byBatch &&
    (session.membership?.role.code === "owner" ||
      (session.membership?.stores.find((s) => s.id === store.id)?.permissions.includes("inventory.adjust") ?? false));

  const save = useMutation({
    mutationFn: (target: number) => {
      const diff = target - current;
      return api("/inventory/adjustments/", {
        method: "POST",
        storeId: store.id,
        body: {
          store: store.id,
          kind: diff > 0 ? "increase" : "decrease",
          reason: t("products.stockSetReason", { from: current, to: target }),
          lines: [{ product: product.id, quantity: String(Math.abs(diff)), batch: null }],
        },
      });
    },
    onSuccess: async () => {
      toast.success(t("products.stockUpdated"));
      setDraft("");
      await qc.invalidateQueries({ queryKey: session.key("inventory") });
    },
    onError: (e) => toast.error(e instanceof ApiError ? (Object.values(e.fieldErrors())[0] ?? e.message) : errorMessage(e, t)),
  });

  const valid = draft !== "" && QTY_RE.test(draft) && Number(draft) !== current;
  const qtyLabel = `${stock.isPending ? "…" : current} ${product.base_unit_code}`;

  if (!canAdjust) {
    return (
      <li className="flex items-center justify-between gap-2 px-5 py-3">
        <span className="text-sm text-muted">{store.name}</span>
        <span className="tabular font-semibold">{qtyLabel}</span>
      </li>
    );
  }

  return (
    <li className="px-5 py-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="text-sm text-muted">{store.name}</span>
        <span className="tabular font-semibold">{qtyLabel}</span>
      </div>
      {/* Inside the product form: a div (no nested <form>), and Enter saves stock instead of the product. */}
      <div className="flex items-end gap-2">
        <Field label={t("products.setStockTo")} className="flex-1">
          {(p) => (
            <Input
              {...p}
              inputMode="decimal"
              placeholder={String(current)}
              value={draft}
              disabled={stock.isPending}
              onChange={(e) => setDraft(e.target.value.trim())}
              onKeyDown={(e) => {
                if (e.key !== "Enter") return;
                e.preventDefault();
                if (valid) save.mutate(Number(draft));
              }}
            />
          )}
        </Field>
        <Button variant="secondary" disabled={!valid} loading={save.isPending} onClick={() => save.mutate(Number(draft))}>
          {t("products.updateStock")}
        </Button>
      </div>
    </li>
  );
}
