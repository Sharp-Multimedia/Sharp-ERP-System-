import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";

import { Select } from "@/components/ui/Form";
import { useSession } from "@/features/auth/session";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/format";
import type { BatchBalance, Bucket, Paginated } from "@/types/api";

/** Batches of one product in one store that hold stock in `bucket`. */
export function useProductBatches(storeId: string, productId: string, bucket: Bucket = "sellable") {
  const session = useSession();
  return useQuery({
    queryKey: session.key("inventory", "batches", storeId, productId, bucket),
    queryFn: () =>
      api<Paginated<BatchBalance>>("/inventory/batches/", {
        query: { store: storeId, product: productId, bucket, page_size: 100 },
        storeId: null,
      }),
    select: (d) => d.results,
    enabled: !!storeId && !!productId,
  });
}

export function BatchSelect({
  storeId,
  productId,
  bucket = "sellable",
  value,
  onChange,
  allowAuto = true,
  id,
}: {
  storeId: string;
  productId: string;
  bucket?: Bucket;
  value: string;
  onChange: (v: string) => void;
  /** Empty value = let the server pick (FEFO). */
  allowAuto?: boolean;
  id?: string;
}) {
  const { t, i18n } = useTranslation();
  const batches = useProductBatches(storeId, productId, bucket);
  return (
    <Select id={id} value={value} onChange={(e) => onChange(e.target.value)} className="h-8 text-[13px]">
      {allowAuto && <option value="">{t("inventory.autoBatch")}</option>}
      {!allowAuto && (
        <option value="" disabled>
          —
        </option>
      )}
      {batches.data?.map((b) => (
        <option key={b.id} value={b.batch}>
          {b.batch_no || t("inventory.defaultBatch")} · {Number(b.quantity)}
          {b.expiry_date ? ` · ${formatDate(b.expiry_date, i18n.language)}` : ""}
        </option>
      ))}
    </Select>
  );
}
