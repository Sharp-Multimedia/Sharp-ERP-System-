import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ShoppingCart } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";

import { Button } from "@/components/ui/Button";
import { Card, CardBody } from "@/components/ui/Card";
import { Modal } from "@/components/ui/Modal";
import { PageHeader } from "@/components/ui/PageHeader";
import { EmptyState, ErrorState, InlineAlert, LoadingState, errorMessage } from "@/components/ui/States";
import { useToast } from "@/components/ui/Toast";
import { useSession } from "@/features/auth/session";
import { ProductCell, Qty, StoreSelect } from "@/features/inventory/shared";
import { api } from "@/lib/api";
import type { Product, PurchaseOrder, ReorderRow } from "@/types/api";

import { Money, SupplierSelect } from "./shared";

export function ReorderPage() {
  const { t } = useTranslation();
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const navigate = useNavigate();
  const [store, setStore] = useState(session.store?.id ?? session.membership?.stores[0]?.id ?? "");
  const [selected, setSelected] = useState<Record<string, boolean>>({});
  const [ordering, setOrdering] = useState(false);
  const [supplier, setSupplier] = useState("");

  const rows = useQuery({
    queryKey: session.key("reorder", store),
    queryFn: () => api<ReorderRow[]>("/purchasing/reorder-suggestions/", { query: { store }, storeId: store }),
    enabled: !!store,
  });
  const chosen = (rows.data ?? []).filter((r) => selected[r.product.id] ?? true);

  const createPo = useMutation({
    mutationFn: async () => {
      // Base-unit lines at the last known cost; the buyer can switch to packs on the draft.
      const products = await Promise.all(chosen.map((r) => api<Product>(`/products/${r.product.id}/`)));
      return api<PurchaseOrder>("/purchase-orders/", {
        method: "POST",
        storeId: store,
        body: {
          store, supplier,
          items: chosen.map((r, i) => ({ product: r.product.id, unit: products[i].base_unit, quantity: r.suggested_quantity, unit_cost: r.last_unit_cost })),
        },
      });
    },
    onSuccess: async (po) => {
      toast.success(t("po.saved", { number: po.number }));
      await qc.invalidateQueries({ queryKey: session.key("purchase-orders") });
      navigate(`/purchase-orders/${po.id}`);
    },
    onError: (e) => toast.error(errorMessage(e, t)),
  });

  return (
    <>
      <PageHeader
        title={t("nav.reorder")}
        description={t("reorder.subtitle")}
        actions={session.can("purchase.manage") && chosen.length > 0 && (
          <Button icon={<ShoppingCart className="size-4" />} onClick={() => { setSupplier(chosen.find((r) => r.last_supplier)?.last_supplier?.id ?? ""); setOrdering(true); }}>
            {t("reorder.createPo", { count: chosen.length })}
          </Button>
        )}
      />
      <div className="mb-4 max-w-xs"><StoreSelect value={store} onChange={(v) => { setStore(v); setSelected({}); }} label={t("shell.store")} /></div>
      <Card>
        {rows.isPending ? <LoadingState /> : rows.isError ? <ErrorState error={rows.error} onRetry={() => rows.refetch()} /> : rows.data.length === 0 ? (
          <EmptyState title={t("reorder.allGood")} hint={t("reorder.allGoodHint")} />
        ) : (
          <CardBody className="overflow-x-auto p-0">
            <table className="w-full text-left text-[13px]">
              <thead><tr className="border-b border-line bg-surface/70 text-xs text-muted uppercase">
                <th className="w-10 px-4 py-2.5" /><th className="px-4 py-2.5">{t("products.product")}</th><th className="px-4 py-2.5 text-right">{t("reorder.onHand")}</th><th className="px-4 py-2.5 text-right">{t("products.minStock")}</th><th className="px-4 py-2.5 text-right">{t("reorder.suggested")}</th><th className="px-4 py-2.5">{t("reorder.lastSupplier")}</th><th className="px-4 py-2.5 text-right">{t("reorder.lastCost")}</th>
              </tr></thead>
              <tbody>
                {rows.data.map((r) => (
                  <tr key={r.product.id} className="border-b border-line last:border-0">
                    <td className="px-4 py-2"><input type="checkbox" aria-label={r.product.name} className="size-4 accent-brand-700" checked={selected[r.product.id] ?? true} onChange={(e) => setSelected((s) => ({ ...s, [r.product.id]: e.target.checked }))} /></td>
                    <td className="px-4 py-2"><ProductCell product={r.product} /></td>
                    <td className="px-4 py-2 text-right text-danger-700"><Qty value={r.on_hand} unit={r.product.base_unit_code} /></td>
                    <td className="px-4 py-2 text-right text-muted"><Qty value={r.min_stock} /></td>
                    <td className="px-4 py-2 text-right font-semibold"><Qty value={r.suggested_quantity} unit={r.product.base_unit_code} /></td>
                    <td className="px-4 py-2">{r.last_supplier?.name ?? "—"}</td>
                    <td className="px-4 py-2 text-right"><Money value={r.last_unit_cost} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardBody>
        )}
      </Card>
      <Modal
        open={ordering}
        onClose={() => setOrdering(false)}
        title={t("reorder.createPo", { count: chosen.length })}
        size="sm"
        footer={<><Button variant="secondary" onClick={() => setOrdering(false)}>{t("common.cancel")}</Button><Button disabled={!supplier} loading={createPo.isPending} onClick={() => createPo.mutate()}>{t("po.saveDraft")}</Button></>}
      >
        <div className="space-y-4">
          <SupplierSelect value={supplier} onChange={setSupplier} />
          <InlineAlert tone="info">{t("reorder.draftNote")}</InlineAlert>
        </div>
      </Modal>
    </>
  );
}
