import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ImagePlus, Layers, Package, Plus, Smartphone, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useFieldArray, useForm, type UseFormReturn } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { useNavigate, useParams } from "react-router-dom";
import { z } from "zod";

import { Button, IconButton } from "@/components/ui/Button";
import { Card, CardBody, CardHeader } from "@/components/ui/Card";
import { Field, Input, Select, Switch, Textarea } from "@/components/ui/Form";
import { PageHeader } from "@/components/ui/PageHeader";
import { ErrorState, InlineAlert, LoadingState, errorMessage } from "@/components/ui/States";
import { useToast } from "@/components/ui/Toast";
import { useSession } from "@/features/auth/session";
import { useStoreOptions } from "@/features/organization/api";
import { ApiError, api } from "@/lib/api";
import { usesExpiry, usesSerials, usesVariants, useBusinessType } from "@/lib/businessType";
import { uploadFile } from "@/lib/download";
import { formatCurrency, formatDateTime } from "@/lib/format";
import { applyServerErrors, msg, translateError, zReq } from "@/lib/forms";
import type { PriceHistoryEntry, Product, StoreProductSettings } from "@/types/api";

import { ProductStockCard } from "./ProductStockCard";
import { DECIMAL_RE, FACTOR_RE, QTY_RE, localName, sortedCategories, useBrands, useCategories, useTaxRates, useUnits } from "./api";

const money = (required = true) =>
  z
    .string()
    .trim()
    .refine((v) => (!required && v === "") || DECIMAL_RE.test(v), msg("validation.positive"));
const quantity = () => z.string().trim().refine((v) => v === "" || QTY_RE.test(v), msg("validation.positive"));

const schema = z
  .object({
    sku: zReq(40).refine((v) => /^[A-Za-z0-9][A-Za-z0-9_\-./]*$/.test(v), msg("validation.code")),
    name: zReq(200),
    name_mr: z.string().trim().max(200),
    name_hi: z.string().trim().max(200),
    category: z.string(),
    brand: z.string(),
    status: z.enum(["active", "inactive", "discontinued"]),
    description: z.string(),
    base_unit: z.string().min(1, msg("validation.required")),
    tax_rate: z.string().min(1, msg("validation.required")),
    hsn_code: z.string().trim().refine((v) => v === "" || /^\d{4,8}$/.test(v), msg("validation.code")),
    mrp: money(false),
    selling_price: money(),
    purchase_price: money(false),
    price_includes_tax: z.boolean(),
    track_batches: z.boolean(),
    track_expiry: z.boolean(),
    track_serials: z.boolean(),
    warranty_months: z.string().trim().refine((v) => v === "" || (/^\d{1,3}$/.test(v) && Number(v) <= 120), msg("validation.positive")),
    size: z.string().trim().max(20),
    color: z.string().trim().max(30),
    design_code: z.string().trim().max(40),
    min_stock: quantity(),
    max_stock: quantity(),
    conversions: z.array(
      z.object({
        unit: z.string().min(1, msg("validation.required")),
        factor: z.string().refine((v) => FACTOR_RE.test(v) && Number(v) > 0, msg("validation.positive")),
        selling_price: money(false),
      }),
    ),
    barcodes: z.array(
      z.object({
        barcode: z.string().trim().refine((v) => /^[0-9A-Za-z-]{3,64}$/.test(v), msg("validation.code")),
        unit: z.string(),
      }),
    ),
  })
  .refine((v) => !v.track_expiry || v.track_batches, { path: ["track_expiry"], message: "products.trackExpiryHelp" });

type Values = z.infer<typeof schema>;

const defaults = (p?: Product): Values => ({
  sku: p?.sku ?? "",
  name: p?.name ?? "",
  name_mr: p?.translations.mr ?? "",
  name_hi: p?.translations.hi ?? "",
  category: p?.category ?? "",
  brand: p?.brand ?? "",
  status: p?.status ?? "active",
  description: p?.description ?? "",
  base_unit: p?.base_unit ?? "",
  tax_rate: p?.tax_rate ?? "",
  hsn_code: p?.hsn_code ?? "",
  mrp: p ? p.mrp : "",
  selling_price: p?.selling_price ?? "",
  purchase_price: p?.purchase_price ?? "",
  price_includes_tax: p?.price_includes_tax ?? true,
  track_batches: p?.track_batches ?? false,
  track_expiry: p?.track_expiry ?? false,
  track_serials: p?.track_serials ?? false,
  warranty_months: p ? String(p.warranty_months ?? 0) : "0",
  size: p?.size ?? "",
  color: p?.color ?? "",
  design_code: p?.design_code ?? "",
  min_stock: p ? String(Number(p.min_stock)) : "0",
  max_stock: p ? String(Number(p.max_stock)) : "0",
  conversions: p?.conversions.map((c) => ({ unit: c.unit, factor: String(Number(c.factor)), selling_price: c.selling_price ?? "" })) ?? [],
  barcodes: p?.barcodes.map((b) => ({ barcode: b.barcode, unit: b.unit ?? "" })) ?? [],
});

const FIELDS = Object.keys(defaults());

function toPayload(v: Values, canSeeCost: boolean) {
  return {
    sku: v.sku,
    name: v.name,
    translations: { mr: v.name_mr, hi: v.name_hi },
    category: v.category || null,
    brand: v.brand || null,
    status: v.status,
    description: v.description,
    base_unit: v.base_unit,
    tax_rate: v.tax_rate,
    hsn_code: v.hsn_code,
    mrp: v.mrp || "0",
    selling_price: v.selling_price,
    ...(canSeeCost ? { purchase_price: v.purchase_price || "0" } : {}),
    price_includes_tax: v.price_includes_tax,
    track_batches: v.track_batches,
    track_expiry: v.track_expiry,
    track_serials: v.track_serials,
    warranty_months: Number(v.warranty_months || 0),
    size: v.size,
    color: v.color,
    design_code: v.design_code,
    min_stock: v.min_stock || "0",
    max_stock: v.max_stock || "0",
    conversions: v.conversions.map((c) => ({ unit: c.unit, factor: c.factor, selling_price: c.selling_price || null })),
    barcodes: v.barcodes.map((b) => ({ barcode: b.barcode, unit: b.unit || null })),
  };
}

export function ProductFormPage() {
  const { id } = useParams();
  const session = useSession();
  const product = useQuery({
    queryKey: session.key("products", id),
    queryFn: () => api<Product>(`/products/${id}/`),
    enabled: !!id,
  });
  if (id && product.isPending) return <LoadingState />;
  if (id && product.isError) return <ErrorState error={product.error} onRetry={() => product.refetch()} />;
  return <ProductForm key={product.data?.updated_at ?? "new"} product={product.data} />;
}

function ProductForm({ product }: { product?: Product }) {
  const { t, i18n } = useTranslation();
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const navigate = useNavigate();
  const units = useUnits();
  const taxes = useTaxRates();
  const categories = useCategories();
  const brands = useBrands();
  const [formError, setFormError] = useState<string | null>(null);
  const canEdit = session.can("catalog.manage");
  const canSeeCost = !product || product.purchase_price !== null;

  const businessType = useBusinessType();
  const showVariants = usesVariants(businessType) || !!(product?.size || product?.color || product?.design_code);
  const showSerials = usesSerials(businessType) || !!product?.track_serials;
  // New clothing/footwear product: create every size x colour as its own item in one go.
  const [multi, setMulti] = useState(!product && usesVariants(businessType));
  const [sizesText, setSizesText] = useState("S, M, L, XL");
  const [colorsText, setColorsText] = useState("");
  const splitList = (txt: string) => [...new Set(txt.split(",").map((x) => x.trim()).filter(Boolean))];
  const sizes = splitList(sizesText);
  const colors = splitList(colorsText);
  const comboCount = Math.max(sizes.length, 1) * Math.max(colors.length, 1);

  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: product
      ? defaults(product)
      : {
          ...defaults(),
          track_batches: usesExpiry(businessType) || usesSerials(businessType),
          track_expiry: usesExpiry(businessType),
          track_serials: usesSerials(businessType),
          warranty_months: usesSerials(businessType) ? "12" : "0",
        },
  });
  const conversions = useFieldArray({ control: form.control, name: "conversions" });
  const barcodes = useFieldArray({ control: form.control, name: "barcodes" });

  // Sensible defaults for a new product once lookups load.
  useEffect(() => {
    if (product) return;
    if (!form.getValues("base_unit") && units.data) form.setValue("base_unit", units.data.find((u) => u.code === "PCS")?.id ?? "");
    if (!form.getValues("tax_rate") && taxes.data) form.setValue("tax_rate", taxes.data.find((x) => Number(x.rate) === 5)?.id ?? "");
  }, [product, units.data, taxes.data, form]);

  const save = useMutation({
    mutationFn: async (v: Values): Promise<Product> => {
      if (product) return api<Product>(`/products/${product.id}/`, { method: "PATCH", body: toPayload(v, canSeeCost) });
      if (multi) {
        const made = await api<Product[]>("/products/variants/", {
          method: "POST",
          body: { ...toPayload(v, canSeeCost), design_code: v.sku, size: "", color: "", sizes, colors },
        });
        await qc.invalidateQueries({ queryKey: session.key("products") });
        toast.success(t("products.variantsCreated", { count: made.length, name: v.name }));
        navigate(`/products?search=${encodeURIComponent(v.sku)}`, { replace: true });
        return made[0]!;
      }
      return api<Product>("/products/", { method: "POST", body: toPayload(v, canSeeCost) });
    },
    onSuccess: async (p) => {
      if (!product && multi) return;
      await qc.invalidateQueries({ queryKey: session.key("products") });
      if (product) {
        toast.success(t("products.saved"));
      } else {
        toast.success(t("products.created", { name: p.name }));
        navigate(`/products/${p.id}`, { replace: true });
      }
    },
    onError: (err) => {
      const unmatched = applyServerErrors(err, form.setError, FIELDS);
      const fe = err instanceof ApiError ? err.fieldErrors() : {};
      setFormError(fe.translations ? Object.values(fe)[0] : unmatched);
      window.scrollTo({ top: 0, behavior: "smooth" });
    },
  });

  const e = form.formState.errors;
  const err = (m?: string) => translateError(m, t);
  const baseUnitId = form.watch("base_unit");
  const baseUnit = units.data?.find((u) => u.id === baseUnitId);
  const packUnits = form.watch("conversions");
  const title = product ? localName(product, i18n.language) : t("products.newTitle");

  return (
    <>
      <PageHeader
        title={title}
        description={product ? <span className="font-mono text-[13px]">{product.sku}</span> : undefined}
        crumbs={[{ label: t("nav.products"), to: "/products" }, { label: product ? product.sku : t("products.new") }]}
      />
      <form
        noValidate
        onSubmit={form.handleSubmit((v) => {
          setFormError(null);
          save.mutate(v);
        })}
      >
        <fieldset disabled={!canEdit} className="grid gap-6 xl:grid-cols-[1fr_360px]">
          <div className="space-y-6">
            {formError && <InlineAlert>{formError}</InlineAlert>}

            <Card>
              <CardHeader title={t("products.basics")} />
              <CardBody className="grid gap-4 sm:grid-cols-2">
                <Field label={t("products.name")} error={err(e.name?.message)} required className="sm:col-span-2">
                  {(p) => <Input {...p} autoFocus={!product} {...form.register("name")} />}
                </Field>
                <Field label={t("products.nameMr")} error={err(e.name_mr?.message)}>
                  {(p) => <Input {...p} lang="mr" {...form.register("name_mr")} />}
                </Field>
                <Field label={t("products.nameHi")} error={err(e.name_hi?.message)}>
                  {(p) => <Input {...p} lang="hi" {...form.register("name_hi")} />}
                </Field>
                <Field label={t("products.sku")} error={err(e.sku?.message)} required>
                  {(p) => <Input {...p} className="font-mono" {...form.register("sku")} />}
                </Field>
                <Field label={t("products.status")}>
                  {(p) => (
                    <Select {...p} {...form.register("status")}>
                      {(["active", "inactive", "discontinued"] as const).map((s) => (
                        <option key={s} value={s}>
                          {t(`products.statuses.${s}`)}
                        </option>
                      ))}
                    </Select>
                  )}
                </Field>
                <Field label={t("products.category")}>
                  {(p) => (
                    <Select {...p} {...form.register("category")}>
                      <option value="">{t("products.noCategory")}</option>
                      {sortedCategories(categories.data).map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.path}
                        </option>
                      ))}
                    </Select>
                  )}
                </Field>
                <Field label={t("products.brand")}>
                  {(p) => (
                    <Select {...p} {...form.register("brand")}>
                      <option value="">{t("products.noBrand")}</option>
                      {brands.data?.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name}
                        </option>
                      ))}
                    </Select>
                  )}
                </Field>
                <Field label={t("products.description")} className="sm:col-span-2">
                  {(p) => <Textarea {...p} {...form.register("description")} />}
                </Field>
              </CardBody>
            </Card>

            {showVariants && (
              <Card>
                <CardHeader title={t("products.variantsTitle")} />
                <CardBody className="space-y-4">
                  {!product && (
                    <Switch
                      checked={multi}
                      onChange={setMulti}
                      label={t("products.variantsMulti")}
                      description={t("products.variantsMultiHelp")}
                      disabled={!canEdit}
                    />
                  )}
                  {multi && !product ? (
                    <>
                      <div className="grid gap-4 sm:grid-cols-2">
                        <Field label={t("products.sizes")} hint={t("products.sizesHint")}>
                          {(p) => <Input {...p} value={sizesText} onChange={(ev) => setSizesText(ev.target.value)} placeholder="S, M, L, XL / 6, 7, 8, 9" />}
                        </Field>
                        <Field label={t("products.colors")} hint={t("products.colorsHint")}>
                          {(p) => <Input {...p} value={colorsText} onChange={(ev) => setColorsText(ev.target.value)} placeholder="Red, Navy Blue, Black" />}
                        </Field>
                      </div>
                      <div className="rounded-lg bg-surface p-3 text-[13px]">
                        <p className="flex items-center gap-2 font-semibold">
                          <Layers className="size-4 text-brand-700" />
                          {comboCount > 100 ? t("products.variantsTooMany") : t("products.variantsPreview", { count: comboCount })}
                        </p>
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {(sizes.length ? sizes : [""]).slice(0, 6).flatMap((sz) =>
                            (colors.length ? colors : [""]).slice(0, 4).map((c) => (
                              <span key={`${sz}-${c}`} className="rounded-full border border-line bg-white px-2 py-0.5 font-mono text-[11px]">
                                {[form.watch("sku") || "CODE", sz, c].filter(Boolean).join("-").toUpperCase().replace(/\s+/g, "")}
                              </span>
                            )),
                          )}
                          {comboCount > 24 && <span className="px-1 text-xs text-muted">+{comboCount - 24}</span>}
                        </div>
                        <p className="mt-2 text-xs text-muted">{t("products.variantsEach")}</p>
                      </div>
                    </>
                  ) : (
                    <div className="grid gap-4 sm:grid-cols-3">
                      <Field label={t("products.size")} error={err(e.size?.message)}>
                        {(p) => <Input {...p} placeholder="M / 32 / 8" {...form.register("size")} />}
                      </Field>
                      <Field label={t("products.color")} error={err(e.color?.message)}>
                        {(p) => <Input {...p} placeholder="Navy Blue" {...form.register("color")} />}
                      </Field>
                      <Field label={t("products.designCode")} hint={t("products.designCodeHint")} error={err(e.design_code?.message)}>
                        {(p) => <Input {...p} className="font-mono" {...form.register("design_code")} />}
                      </Field>
                    </div>
                  )}
                </CardBody>
              </Card>
            )}

            {showSerials && (
              <Card>
                <CardHeader title={t("products.serialsTitle")} />
                <CardBody className="space-y-4">
                  <Switch
                    checked={form.watch("track_serials")}
                    onChange={(v) => {
                      form.setValue("track_serials", v, { shouldDirty: true });
                      if (v) form.setValue("track_batches", true, { shouldDirty: true });
                    }}
                    label={t("products.trackSerials")}
                    description={t("products.trackSerialsHelp")}
                    disabled={!canEdit}
                  />
                  {form.watch("track_serials") && (
                    <Field label={t("products.warrantyMonths")} hint={t("products.warrantyHint")} error={err(e.warranty_months?.message)} className="max-w-xs">
                      {(p) => <Input {...p} inputMode="numeric" {...form.register("warranty_months")} />}
                    </Field>
                  )}
                  <p className="flex items-start gap-2 text-xs text-muted">
                    <Smartphone className="mt-0.5 size-4 shrink-0" /> {t("products.serialsHow")}
                  </p>
                </CardBody>
              </Card>
            )}

            <Card>
              <CardHeader title={t("products.pricing")} />
              <CardBody className="grid gap-4 sm:grid-cols-3">
                <Field label={t("products.sellingPrice")} hint={baseUnit && t("products.unitPrice", { unit: baseUnit.code })} error={err(e.selling_price?.message)} required>
                  {(p) => <Input {...p} inputMode="decimal" className="tabular" {...form.register("selling_price")} />}
                </Field>
                <Field label={t("products.mrp")} error={err(e.mrp?.message)}>
                  {(p) => <Input {...p} inputMode="decimal" className="tabular" {...form.register("mrp")} />}
                </Field>
                <Field label={t("products.purchasePrice")} error={err(e.purchase_price?.message)}>
                  {(p) =>
                    canSeeCost ? (
                      <Input {...p} inputMode="decimal" className="tabular" {...form.register("purchase_price")} />
                    ) : (
                      <Input {...p} disabled value={t("products.costHidden")} />
                    )
                  }
                </Field>
                <Field label={t("products.taxRate")} error={err(e.tax_rate?.message)} required>
                  {(p) => (
                    <Select {...p} {...form.register("tax_rate")}>
                      <option value="" disabled>
                        —
                      </option>
                      {taxes.data?.filter((x) => x.is_active || x.id === product?.tax_rate).map((x) => (
                        <option key={x.id} value={x.id}>
                          {x.name}
                        </option>
                      ))}
                    </Select>
                  )}
                </Field>
                <Field label={t("products.hsn")} error={err(e.hsn_code?.message)}>
                  {(p) => <Input {...p} inputMode="numeric" maxLength={8} {...form.register("hsn_code")} />}
                </Field>
                <div className="sm:col-span-3">
                  <Switch
                    checked={form.watch("price_includes_tax")}
                    onChange={(v) => form.setValue("price_includes_tax", v, { shouldDirty: true })}
                    label={t("products.priceIncludesTax")}
                    description={t("products.priceIncludesTaxHelp")}
                    disabled={!canEdit}
                  />
                </div>
              </CardBody>
            </Card>

            <Card>
              <CardHeader title={t("products.unitsBarcodes")} />
              <CardBody className="space-y-6">
                <Field label={t("products.baseUnit")} hint={t("products.baseUnitHelp")} error={err(e.base_unit?.message)} required className="max-w-xs">
                  {(p) => (
                    <Select {...p} {...form.register("base_unit")}>
                      <option value="" disabled>
                        —
                      </option>
                      {units.data?.filter((u) => u.is_active || u.id === product?.base_unit).map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.code} · {u.name}
                        </option>
                      ))}
                    </Select>
                  )}
                </Field>

                <section>
                  <h3 className="text-sm font-semibold">{t("products.conversions")}</h3>
                  <p className="mb-3 text-xs text-muted">{t("products.conversionsHelp")}</p>
                  <div className="space-y-3">
                    {conversions.fields.map((f, i) => (
                      <div key={f.id} className="grid grid-cols-[1fr_1fr_1fr_auto] items-start gap-3">
                        <Field label={t("products.unit")} error={err(e.conversions?.[i]?.unit?.message)} required>
                          {(p) => (
                            <Select {...p} {...form.register(`conversions.${i}.unit`)}>
                              <option value="" disabled>
                                —
                              </option>
                              {units.data?.filter((u) => u.id !== baseUnitId).map((u) => (
                                <option key={u.id} value={u.id}>
                                  {u.code}
                                </option>
                              ))}
                            </Select>
                          )}
                        </Field>
                        <Field label={t("products.factor")} hint={baseUnit && t("products.factorHint", { base: baseUnit.code })} error={err(e.conversions?.[i]?.factor?.message)} required>
                          {(p) => <Input {...p} inputMode="decimal" {...form.register(`conversions.${i}.factor`)} />}
                        </Field>
                        <Field label={t("products.packPrice")} hint={t("products.packPriceHint")} error={err(e.conversions?.[i]?.selling_price?.message)}>
                          {(p) => <Input {...p} inputMode="decimal" {...form.register(`conversions.${i}.selling_price`)} />}
                        </Field>
                        <IconButton label={t("common.remove")} onClick={() => conversions.remove(i)} className="mt-6">
                          <Trash2 className="size-4" />
                        </IconButton>
                      </div>
                    ))}
                    <Button variant="secondary" size="sm" icon={<Plus className="size-4" />} onClick={() => conversions.append({ unit: "", factor: "", selling_price: "" })}>
                      {t("products.addConversion")}
                    </Button>
                  </div>
                </section>

                <section>
                  <h3 className="text-sm font-semibold">{t("products.barcodes")}</h3>
                  <p className="mb-3 text-xs text-muted">{t("products.barcodesHelp")}</p>
                  <div className="space-y-3">
                    {barcodes.fields.map((f, i) => (
                      <div key={f.id} className="grid grid-cols-[2fr_1fr_auto] items-start gap-3">
                        <Field label={t("products.barcode")} error={err(e.barcodes?.[i]?.barcode?.message)} required>
                          {(p) => <Input {...p} className="font-mono" {...form.register(`barcodes.${i}.barcode`)} />}
                        </Field>
                        <Field label={t("products.barcodeUnit")}>
                          {(p) => (
                            <Select {...p} {...form.register(`barcodes.${i}.unit`)}>
                              <option value="">{baseUnit?.code ?? "—"}</option>
                              {packUnits
                                .filter((c) => c.unit)
                                .map((c) => (
                                  <option key={c.unit} value={c.unit}>
                                    {units.data?.find((u) => u.id === c.unit)?.code}
                                  </option>
                                ))}
                            </Select>
                          )}
                        </Field>
                        <IconButton label={t("common.remove")} onClick={() => barcodes.remove(i)} className="mt-6">
                          <Trash2 className="size-4" />
                        </IconButton>
                      </div>
                    ))}
                    <Button variant="secondary" size="sm" icon={<Plus className="size-4" />} onClick={() => barcodes.append({ barcode: "", unit: "" })}>
                      {t("products.addBarcode")}
                    </Button>
                  </div>
                </section>
              </CardBody>
            </Card>

            <StockSettingsCard form={form} canEdit={canEdit} />

            {canEdit && (
              <div className="sticky bottom-0 -mx-4 flex justify-end gap-2 border-t border-line bg-white/95 px-4 py-3 backdrop-blur sm:mx-0 sm:rounded-lg sm:border">
                <Button variant="secondary" onClick={() => navigate("/products")}>
                  {t("common.cancel")}
                </Button>
                <Button type="submit" loading={save.isPending} disabled={(!!product && !form.formState.isDirty) || (multi && !product && comboCount > 100)}>
                  {product ? t("common.save") : multi ? t("products.createVariants", { count: comboCount }) : t("common.create")}
                </Button>
              </div>
            )}
          </div>

          <div className="space-y-6">
            {product && <ProductStockCard product={product} />}
            {product && <ImageCard product={product} canEdit={canEdit} />}
            {product && <StorePricesCard product={product} />}
            {product && <PriceHistoryCard product={product} />}
          </div>
        </fieldset>
      </form>
    </>
  );
}

function StockSettingsCard({ form, canEdit }: { form: UseFormReturn<Values>; canEdit: boolean }) {
  const { t } = useTranslation();
  const e = form.formState.errors;
  const batches = form.watch("track_batches");
  return (
    <Card>
      <CardHeader title={t("products.stockSettings")} />
      <CardBody className="space-y-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("products.minStock")} hint={t("products.minStockHelp")} error={translateError(e.min_stock?.message, t)}>
            {(p) => <Input {...p} inputMode="decimal" {...form.register("min_stock")} />}
          </Field>
          <Field label={t("products.maxStock")} error={translateError(e.max_stock?.message, t)}>
            {(p) => <Input {...p} inputMode="decimal" {...form.register("max_stock")} />}
          </Field>
        </div>
        <Switch
          checked={batches}
          onChange={(v) => {
            form.setValue("track_batches", v, { shouldDirty: true });
            if (!v) form.setValue("track_expiry", false, { shouldDirty: true });
          }}
          label={t("products.trackBatches")}
          description={form.watch("track_serials") ? t("products.batchesBySerials") : t("products.trackBatchesHelp")}
          disabled={!canEdit || form.watch("track_serials")}
        />
        <Switch
          checked={form.watch("track_expiry")}
          onChange={(v) => {
            form.setValue("track_expiry", v, { shouldDirty: true });
            if (v) form.setValue("track_batches", true, { shouldDirty: true });
          }}
          label={t("products.trackExpiry")}
          description={t("products.trackExpiryHelp")}
          disabled={!canEdit}
        />
      </CardBody>
    </Card>
  );
}

function ImageCard({ product, canEdit }: { product: Product; canEdit: boolean }) {
  const { t } = useTranslation();
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const upload = useMutation({
    mutationFn: (f: File) => uploadFile<Product>(`/products/${product.id}/image/`, "image", f),
    onSuccess: async () => {
      toast.success(t("products.imageUploaded"));
      await qc.invalidateQueries({ queryKey: session.key("products") });
    },
    onError: (e) => toast.error(e instanceof ApiError ? (Object.values(e.fieldErrors())[0] ?? e.message) : errorMessage(e, t)),
  });
  return (
    <Card>
      <CardHeader title={t("products.image")} />
      <CardBody className="flex flex-col items-center gap-4">
        {product.image ? (
          <img src={product.image} alt={product.name} className="aspect-square w-full max-w-[220px] rounded-md border border-line object-contain" />
        ) : (
          <div className="flex aspect-square w-full max-w-[220px] items-center justify-center rounded-md bg-surface text-subtle">
            <Package className="size-10" aria-hidden />
          </div>
        )}
        {canEdit && (
          <>
            <input
              ref={input}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="sr-only"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) upload.mutate(f);
                e.target.value = "";
              }}
            />
            <Button variant="secondary" size="sm" icon={<ImagePlus className="size-4" />} loading={upload.isPending} onClick={() => input.current?.click()}>
              {t("products.uploadImage")}
            </Button>
            <p className="text-xs text-muted">{t("products.imageHint")}</p>
          </>
        )}
      </CardBody>
    </Card>
  );
}

function StorePricesCard({ product }: { product: Product }) {
  const { t, i18n } = useTranslation();
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const stores = useStoreOptions();
  const settings = useQuery({
    queryKey: session.key("products", product.id, "store-settings"),
    queryFn: () => api<StoreProductSettings[]>(`/products/${product.id}/store-settings/`),
  });
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const save = useMutation({
    mutationFn: ({ store, price }: { store: string; price: string }) =>
      api(`/products/${product.id}/store-settings/${store}/`, { method: "PUT", body: { selling_price: price === "" ? null : price } }),
    onSuccess: async () => {
      toast.success(t("common.saved"));
      await qc.invalidateQueries({ queryKey: session.key("products", product.id) });
    },
    onError: (e) => toast.error(errorMessage(e, t)),
  });

  if (!stores.data || stores.data.length === 0) return null;
  const canEditStore = (storeId: string) =>
    session.membership?.role.code === "owner" ||
    (session.membership?.stores.find((s) => s.id === storeId)?.permissions.includes("catalog.manage") ?? false);

  return (
    <Card>
      <CardHeader title={t("products.storePrices")} description={t("products.storePricesHelp")} />
      <ul className="divide-y divide-line">
        {stores.data.map((s) => {
          const current = settings.data?.find((x) => x.store === s.id)?.selling_price ?? "";
          const draft = drafts[s.id] ?? current;
          const editable = canEditStore(s.id);
          return (
            <li key={s.id} className="flex items-end gap-2 px-5 py-3">
              <Field label={s.name} hint={!current ? `${t("products.useDefault")}: ${formatCurrency(product.selling_price, i18n.language)}` : undefined} className="flex-1">
                {(p) => (
                  <Input
                    {...p}
                    inputMode="decimal"
                    placeholder={product.selling_price}
                    value={draft}
                    disabled={!editable}
                    onChange={(e) => setDrafts((d) => ({ ...d, [s.id]: e.target.value }))}
                  />
                )}
              </Field>
              {editable && (
                <Button
                  size="md"
                  variant="secondary"
                  disabled={draft === current || (draft !== "" && !DECIMAL_RE.test(draft))}
                  loading={save.isPending && save.variables?.store === s.id}
                  onClick={() => save.mutate({ store: s.id, price: draft })}
                  className={draft ? "mb-0" : "mb-5"}
                >
                  {t("common.save")}
                </Button>
              )}
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

function PriceHistoryCard({ product }: { product: Product }) {
  const { t, i18n } = useTranslation();
  const session = useSession();
  const history = useQuery({
    queryKey: session.key("products", product.id, "price-history"),
    queryFn: () => api<PriceHistoryEntry[]>(`/products/${product.id}/price-history/`),
  });
  const label = { mrp: t("products.mrp"), selling_price: t("products.sellingPrice"), purchase_price: t("products.purchasePrice") };
  return (
    <Card>
      <CardHeader title={t("products.priceHistory")} />
      {history.isPending ? (
        <LoadingState />
      ) : history.isError ? (
        <ErrorState error={history.error} onRetry={() => history.refetch()} />
      ) : (
        <ul className="max-h-96 divide-y divide-line overflow-y-auto">
          {history.data.map((h) => (
            <li key={h.id} className="px-5 py-2.5 text-[13px]">
              <div className="flex justify-between gap-2">
                <span className="font-medium">
                  {label[h.field]}
                  {h.store_name && <span className="text-muted"> · {h.store_name}</span>}
                </span>
                <span className="tabular">
                  {h.old_value ? <span className="text-muted line-through">{formatCurrency(h.old_value, i18n.language)}</span> : null}{" "}
                  {h.new_value ? formatCurrency(h.new_value, i18n.language) : "—"}
                </span>
              </div>
              <p className="text-xs text-muted">
                {formatDateTime(h.created_at, i18n.language)} · {h.changed_by_name ?? "—"} · {h.source}
              </p>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
