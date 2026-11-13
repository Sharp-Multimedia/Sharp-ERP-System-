import type { UseFormReturn } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { z } from "zod";

import { Field, Input, Select, Switch, Textarea } from "@/components/ui/Form";
import {
  CODE_RE,
  GSTIN_RE,
  PINCODE_RE,
  STATE_CODE_RE,
  msg,
  translateError,
  zOptionalPattern,
  zReq,
} from "@/lib/forms";
import type { Store } from "@/types/api";

export const STORE_TYPES = ["kirana", "supermarket", "hypermarket", "warehouse"] as const;

export const storeSchema = z.object({
  name: zReq(150),
  code: zReq(20).refine((v) => CODE_RE.test(v), msg("validation.code")),
  store_type: z.enum(STORE_TYPES),
  gstin: zOptionalPattern(GSTIN_RE, "validation.gstin"),
  phone: z.string().trim().max(20, msg("validation.maxLength", { count: 20 })),
  email: z.string().trim().refine((v) => v === "" || z.string().email().safeParse(v).success, msg("validation.email")),
  address_line1: z.string().trim().max(200),
  address_line2: z.string().trim().max(200),
  city: z.string().trim().max(100),
  state: z.string().trim().max(100),
  state_code: zOptionalPattern(STATE_CODE_RE, "validation.stateCode"),
  pincode: zOptionalPattern(PINCODE_RE, "validation.pincode"),
  allow_negative_stock: z.boolean(),
  block_expired_sales: z.boolean(),
  near_expiry_days: z
    .number({ invalid_type_error: msg("validation.positive") })
    .int()
    .min(1, msg("validation.positive"))
    .max(365),
  receipt_width: z.union([z.literal(58), z.literal(80)]),
  receipt_footer: z.string().trim().max(300, msg("validation.maxLength", { count: 300 })),
});

export type StoreFormValues = z.infer<typeof storeSchema>;

export const STORE_FIELD_GROUPS = {
  details: ["name", "code", "store_type"],
  address: ["gstin", "phone", "email", "address_line1", "address_line2", "city", "state", "state_code", "pincode"],
  policies: ["allow_negative_stock", "block_expired_sales", "near_expiry_days", "receipt_width", "receipt_footer"],
} as const satisfies Record<string, readonly (keyof StoreFormValues)[]>;

export const storeDefaults = (s?: Store): StoreFormValues => ({
  name: s?.name ?? "",
  code: s?.code ?? "",
  store_type: s?.store_type ?? "kirana",
  gstin: s?.gstin ?? "",
  phone: s?.phone ?? "",
  email: s?.email ?? "",
  address_line1: s?.address_line1 ?? "",
  address_line2: s?.address_line2 ?? "",
  city: s?.city ?? "",
  state: s?.state ?? "",
  state_code: s?.state_code ?? "",
  pincode: s?.pincode ?? "",
  allow_negative_stock: s?.allow_negative_stock ?? false,
  block_expired_sales: s?.block_expired_sales ?? true,
  near_expiry_days: s?.near_expiry_days ?? 30,
  receipt_width: s?.receipt_width ?? 80,
  receipt_footer: s?.receipt_footer ?? "",
});

/** Normalises user input before sending (codes and GSTIN are stored uppercase). */
export const toStorePayload = (v: StoreFormValues) => ({
  ...v,
  code: v.code.toUpperCase(),
  gstin: v.gstin.toUpperCase(),
});

type Form = UseFormReturn<StoreFormValues>;

export function StoreDetailsFields({ form, lockCode = false }: { form: Form; lockCode?: boolean }) {
  const { t } = useTranslation();
  const e = form.formState.errors;
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label={t("stores.name")} error={translateError(e.name?.message, t)} required className="sm:col-span-2">
        {(p) => <Input {...p} autoFocus {...form.register("name")} />}
      </Field>
      <Field label={t("stores.code")} hint={t("stores.wizard.codeHelp")} error={translateError(e.code?.message, t)} required>
        {(p) => <Input {...p} className="uppercase" disabled={lockCode} {...form.register("code")} />}
      </Field>
      <Field label={t("stores.type")} required>
        {(p) => (
          <Select {...p} {...form.register("store_type")}>
            {STORE_TYPES.map((x) => (
              <option key={x} value={x}>
                {t(`stores.types.${x}`)}
              </option>
            ))}
          </Select>
        )}
      </Field>
    </div>
  );
}

export function StoreAddressFields({ form }: { form: Form }) {
  const { t } = useTranslation();
  const e = form.formState.errors;
  const err = (m?: string) => translateError(m, t);
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label={t("stores.gstin")} error={err(e.gstin?.message)}>
        {(p) => <Input {...p} className="uppercase" maxLength={15} {...form.register("gstin")} />}
      </Field>
      <Field label={t("stores.phone")} error={err(e.phone?.message)}>
        {(p) => <Input {...p} type="tel" inputMode="tel" {...form.register("phone")} />}
      </Field>
      <Field label={t("stores.email")} error={err(e.email?.message)} className="sm:col-span-2">
        {(p) => <Input {...p} type="email" {...form.register("email")} />}
      </Field>
      <Field label={t("stores.address1")} className="sm:col-span-2">
        {(p) => <Input {...p} {...form.register("address_line1")} />}
      </Field>
      <Field label={t("stores.address2")} className="sm:col-span-2">
        {(p) => <Input {...p} {...form.register("address_line2")} />}
      </Field>
      <Field label={t("stores.city")}>{(p) => <Input {...p} {...form.register("city")} />}</Field>
      <Field label={t("stores.state")}>{(p) => <Input {...p} {...form.register("state")} />}</Field>
      <Field label={t("stores.stateCode")} error={err(e.state_code?.message)}>
        {(p) => <Input {...p} inputMode="numeric" maxLength={2} {...form.register("state_code")} />}
      </Field>
      <Field label={t("stores.pincode")} error={err(e.pincode?.message)}>
        {(p) => <Input {...p} inputMode="numeric" maxLength={6} {...form.register("pincode")} />}
      </Field>
    </div>
  );
}

export function StorePolicyFields({ form }: { form: Form }) {
  const { t } = useTranslation();
  const e = form.formState.errors;
  const negative = form.watch("allow_negative_stock");
  const expired = form.watch("block_expired_sales");
  return (
    <div className="space-y-5">
      <Switch
        checked={negative}
        onChange={(v) => form.setValue("allow_negative_stock", v, { shouldDirty: true })}
        label={t("stores.allowNegative")}
        description={t("stores.allowNegativeHelp")}
      />
      <Switch
        checked={expired}
        onChange={(v) => form.setValue("block_expired_sales", v, { shouldDirty: true })}
        label={t("stores.blockExpired")}
        description={t("stores.blockExpiredHelp")}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t("stores.nearExpiryDays")} error={translateError(e.near_expiry_days?.message, t)} required>
          {(p) => (
            <Input {...p} type="number" min={1} max={365} {...form.register("near_expiry_days", { valueAsNumber: true })} />
          )}
        </Field>
        <Field label={t("stores.receiptWidth")} required>
          {(p) => (
            <Select {...p} {...form.register("receipt_width", { setValueAs: (v) => Number(v) })}>
              <option value={80}>80 mm</option>
              <option value={58}>58 mm</option>
            </Select>
          )}
        </Field>
      </div>
      <Field label={t("stores.receiptFooter")} error={translateError(e.receipt_footer?.message, t)}>
        {(p) => <Textarea {...p} maxLength={300} {...form.register("receipt_footer")} />}
      </Field>
    </div>
  );
}
