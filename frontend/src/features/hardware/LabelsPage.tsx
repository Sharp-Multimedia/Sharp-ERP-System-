import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import JsBarcode from "jsbarcode";
import { Minus, Plus, Printer, Save, Tags, Trash2 } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/Button";
import { Card, CardBody, CardHeader } from "@/components/ui/Card";
import { Field, Input, Select } from "@/components/ui/Form";
import { PageHeader } from "@/components/ui/PageHeader";
import { EmptyState, InlineAlert, errorMessage } from "@/components/ui/States";
import { useToast } from "@/components/ui/Toast";
import { useSession } from "@/features/auth/session";
import { localName } from "@/features/catalog/api";
import { api } from "@/lib/api";
import { useDebounced } from "@/lib/useList";
import { cn } from "@/lib/cn";
import type { Paginated, Product } from "@/types/api";

type Symbology = "auto" | "EAN13" | "CODE128";
interface LabelFields {
  store_name: boolean;
  product_name: boolean;
  price: boolean;
  mrp: boolean;
  barcode: boolean;
  barcode_text: boolean;
  sku: boolean;
  unit: boolean;
  packed_on: boolean;
  a4_sheet: boolean;
}
interface Template {
  id?: string;
  name: string;
  width_mm: string;
  height_mm: string;
  columns: number;
  gap_mm: string;
  margin_mm: string;
  font_size: number;
  symbology: Symbology;
  fields: LabelFields;
  is_default?: boolean;
}

const DEFAULT_FIELDS: LabelFields = {
  store_name: true, product_name: true, price: true, mrp: true, barcode: true, barcode_text: true,
  sku: false, unit: false, packed_on: false, a4_sheet: false,
};
const PRESETS: { key: string; t: Partial<Template> }[] = [
  { key: "50x25", t: { width_mm: "50", height_mm: "25", columns: 1, gap_mm: "2", fields: { ...DEFAULT_FIELDS } } },
  { key: "38x25", t: { width_mm: "38", height_mm: "25", columns: 1, gap_mm: "2", fields: { ...DEFAULT_FIELDS } } },
  { key: "2up", t: { width_mm: "38", height_mm: "25", columns: 2, gap_mm: "2", fields: { ...DEFAULT_FIELDS } } },
  { key: "100x50", t: { width_mm: "100", height_mm: "50", columns: 1, gap_mm: "3", font_size: 12, fields: { ...DEFAULT_FIELDS, sku: true } } },
  { key: "a4_65", t: { width_mm: "38.1", height_mm: "21.2", columns: 5, gap_mm: "2.5", margin_mm: "1", font_size: 7, fields: { ...DEFAULT_FIELDS, a4_sheet: true } } },
];
const BLANK: Template = { name: "", width_mm: "50", height_mm: "25", columns: 1, gap_mm: "2", margin_mm: "1.5", font_size: 9, symbology: "auto", fields: { ...DEFAULT_FIELDS } };

function ean13Valid(code: string) {
  if (!/^\d{13}$/.test(code)) return false;
  const d = code.split("").map(Number);
  const sum = d.slice(0, 12).reduce((a, n, i) => a + n * (i % 2 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === d[12];
}

/** SVG barcode; EAN-13 when the code is a valid EAN (or forced), else Code 128. */
function BarcodeSvg({ value, symbology, heightMm, showText }: { value: string; symbology: Symbology; heightMm: number; showText: boolean }) {
  const ref = useRef<SVGSVGElement>(null);
  useLayoutEffect(() => {
    if (!ref.current) return;
    const format = symbology === "CODE128" ? "CODE128" : symbology === "EAN13" || ean13Valid(value) ? "EAN13" : "CODE128";
    try {
      JsBarcode(ref.current, value, { format, displayValue: showText, margin: 0, height: 40, fontSize: 14, textMargin: 1, flat: true });
    } catch {
      JsBarcode(ref.current, value, { format: "CODE128", displayValue: showText, margin: 0, height: 40, fontSize: 14, textMargin: 1 });
    }
    // Stretch to the label width; height comes from the label layout
    ref.current.setAttribute("preserveAspectRatio", "none");
    ref.current.removeAttribute("width");
    ref.current.removeAttribute("height");
  }, [value, symbology, showText]);
  return <svg ref={ref} style={{ width: "100%", height: `${heightMm}mm`, display: "block" }} />;
}

interface QueueItem {
  product: Product;
  copies: number;
}

function Label({ item, tpl, storeName, packedOn }: { item: Product; tpl: Template; storeName: string; packedOn: string }) {
  const { i18n } = useTranslation();
  const f = tpl.fields;
  const w = Number(tpl.width_mm);
  const h = Number(tpl.height_mm);
  const m = Number(tpl.margin_mm);
  const price = Number(item.selling_price ?? item.mrp ?? 0);
  const mrp = Number(item.mrp ?? 0);
  const code = item.barcodes?.[0]?.barcode || item.sku;
  const textLines = [f.store_name, f.product_name, f.price || f.mrp, f.sku || f.unit || f.packed_on].filter(Boolean).length;
  const barcodeH = Math.max(4, h - 2 * m - textLines * (tpl.font_size * 0.42) - (f.barcode_text ? 3 : 0));
  return (
    <div
      className="label-cell flex flex-col overflow-hidden bg-white text-black"
      style={{ width: `${w}mm`, height: `${h}mm`, padding: `${m}mm`, fontSize: `${tpl.font_size}pt`, lineHeight: 1.1, fontFamily: "Arial, sans-serif" }}
    >
      {f.store_name && <div className="truncate text-center font-bold" style={{ fontSize: `${Math.max(5, tpl.font_size - 2)}pt` }}>{storeName}</div>}
      {f.product_name && <div className="line-clamp-1 text-center font-semibold">{localName(item, i18n.language)}</div>}
      {(f.price || f.mrp) && (
        <div className="flex items-baseline justify-center gap-1.5">
          {f.price && <span className="font-bold" style={{ fontSize: `${tpl.font_size + 2}pt` }}>₹{price.toFixed(2)}</span>}
          {f.mrp && mrp > price && <span style={{ fontSize: `${Math.max(5, tpl.font_size - 2)}pt` }}>MRP <s>₹{mrp.toFixed(2)}</s></span>}
        </div>
      )}
      {f.barcode && (
        <div className="mt-auto">
          <BarcodeSvg value={code} symbology={tpl.symbology} heightMm={barcodeH} showText={f.barcode_text} />
        </div>
      )}
      {(f.sku || f.unit || f.packed_on) && (
        <div className="flex justify-between gap-1" style={{ fontSize: `${Math.max(5, tpl.font_size - 3)}pt` }}>
          {f.sku && <span>{item.sku}</span>}
          {f.unit && <span>{item.base_unit_code}</span>}
          {f.packed_on && packedOn && <span>Pkd {new Date(`${packedOn}T00:00:00`).toLocaleDateString("en-IN")}</span>}
        </div>
      )}
    </div>
  );
}

export function LabelsPage() {
  const { t, i18n } = useTranslation();
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const canManage = session.can("label.print");
  const [search, setSearch] = useState("");
  const q = useDebounced(search);
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [tpl, setTpl] = useState<Template>(BLANK);
  const [packedOn, setPackedOn] = useState(new Date().toISOString().slice(0, 10));
  const [error, setError] = useState<string | null>(null);
  const storeName = session.store?.name ?? session.membership?.organization.name ?? "";

  const templates = useQuery({ queryKey: session.key("hardware", "labels"), queryFn: () => api<Template[]>("/hardware/label-templates/") });
  useEffect(() => {
    const d = templates.data?.find((x) => x.is_default) ?? templates.data?.[0];
    if (d && !tpl.id && !tpl.name) setTpl({ ...d, fields: { ...DEFAULT_FIELDS, ...d.fields } });
  }, [templates.data, tpl.id, tpl.name]);

  const products = useQuery({
    queryKey: session.key("products", "labels", q),
    queryFn: () => api<Paginated<Product>>("/products/", { query: { search: q || undefined, page_size: 20, status: "active" } }),
  });

  const save = useMutation({
    mutationFn: (asNew: boolean) => {
      const body = { ...tpl, name: tpl.name || `${tpl.width_mm}×${tpl.height_mm} mm` };
      return asNew || !tpl.id
        ? api<Template>("/hardware/label-templates/", { method: "POST", body: { ...body, id: undefined } })
        : api<Template>(`/hardware/label-templates/${tpl.id}/`, { method: "PATCH", body });
    },
    onSuccess: async (saved) => {
      toast.success(t("hardware.labels.saved", { name: saved.name }));
      setTpl({ ...saved, fields: { ...DEFAULT_FIELDS, ...saved.fields } });
      await qc.invalidateQueries({ queryKey: session.key("hardware", "labels") });
    },
    onError: (e) => setError(errorMessage(e, t)),
  });

  const add = (p: Product) =>
    setQueue((qq) => (qq.some((x) => x.product.id === p.id) ? qq.map((x) => (x.product.id === p.id ? { ...x, copies: x.copies + 1 } : x)) : [...qq, { product: p, copies: 1 }]));
  const labels = useMemo(() => queue.flatMap((x) => Array.from({ length: x.copies }, () => x.product)), [queue]);
  const cols = Math.max(1, tpl.columns);
  const w = Number(tpl.width_mm) || 50;
  const h = Number(tpl.height_mm) || 25;
  const gap = Number(tpl.gap_mm) || 0;
  const a4 = tpl.fields.a4_sheet;
  const rowWidth = cols * w + (cols - 1) * gap;
  const setField = (k: keyof LabelFields, v: boolean) => setTpl((x) => ({ ...x, fields: { ...x.fields, [k]: v } }));

  // Roll printers: one page per row of labels, exactly label-sized. A4 sheets: labels flow on A4.
  const pageCss = a4
    ? `@page { size: A4; margin: 8mm 6mm; }`
    : `@page { size: ${rowWidth}mm ${h}mm; margin: 0; }`;

  return (
    <>
      <PageHeader title={t("hardware.labels.title")} description={t("hardware.labels.subtitle")} />
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_420px]">
        <div className="space-y-4">
          <Card>
            <CardHeader title={t("hardware.labels.pickProducts")} description={t("hardware.labels.pickHelp")} />
            <CardBody className="space-y-3">
              <Input placeholder={t("hardware.labels.searchPlaceholder")} value={search} onChange={(e) => setSearch(e.target.value)} />
              <div className="grid max-h-64 gap-1.5 overflow-y-auto sm:grid-cols-2">
                {products.data?.results.map((p) => (
                  <button key={p.id} type="button" onClick={() => add(p)} className="flex items-center justify-between gap-2 rounded-lg border border-line px-3 py-2 text-left text-[13px] transition hover:border-brand-500 hover:bg-brand-50">
                    <span className="min-w-0">
                      <span className="block truncate font-medium">{localName(p, i18n.language)}</span>
                      <span className="font-mono text-[11px] text-muted">{p.barcodes?.[0]?.barcode || `${p.sku} (${t("hardware.labels.noBarcode")})`}</span>
                    </span>
                    <Plus className="size-4 shrink-0 text-brand-600" />
                  </button>
                ))}
              </div>
              {products.data && products.data.results.length > 0 && (
                <button type="button" className="text-xs font-semibold text-brand-700 hover:underline" onClick={() => products.data!.results.forEach(add)}>
                  {t("hardware.labels.addAllShown", { count: products.data.results.length })}
                </button>
              )}
            </CardBody>
          </Card>

          <Card>
            <CardHeader
              title={t("hardware.labels.queue", { count: labels.length })}
              actions={
                <div className="flex gap-2">
                  {queue.length > 0 && <Button variant="ghost" size="sm" onClick={() => setQueue([])}>{t("hardware.labels.clear")}</Button>}
                  <Button icon={<Printer className="size-4" />} disabled={!labels.length} onClick={() => window.print()}>{t("hardware.labels.print", { count: labels.length })}</Button>
                </div>
              }
            />
            {queue.length === 0 ? (
              <EmptyState title={t("hardware.labels.emptyQueue")} />
            ) : (
              <ul className="divide-y divide-line">
                {queue.map((x) => (
                  <li key={x.product.id} className="flex animate-fade-up items-center justify-between gap-3 px-5 py-2.5 text-[13px]">
                    <span className="min-w-0 truncate font-medium">{localName(x.product, i18n.language)}</span>
                    <span className="flex items-center gap-1.5">
                      <button type="button" aria-label="−" onClick={() => setQueue((qq) => qq.map((y) => (y.product.id === x.product.id ? { ...y, copies: Math.max(1, y.copies - 1) } : y)))} className="flex size-7 items-center justify-center rounded-md border border-line hover:bg-surface"><Minus className="size-3.5" /></button>
                      <Input aria-label={t("hardware.labels.copies")} inputMode="numeric" value={x.copies} onChange={(e) => setQueue((qq) => qq.map((y) => (y.product.id === x.product.id ? { ...y, copies: Math.min(500, Math.max(1, Number(e.target.value.replace(/\D/g, "")) || 1)) } : y)))} className="h-7 w-14 text-center" />
                      <button type="button" aria-label="+" onClick={() => add(x.product)} className="flex size-7 items-center justify-center rounded-md border border-line hover:bg-surface"><Plus className="size-3.5" /></button>
                      <button type="button" aria-label={t("common.remove")} onClick={() => setQueue((qq) => qq.filter((y) => y.product.id !== x.product.id))} className="ml-1 p-1 text-muted hover:text-danger-700"><Trash2 className="size-4" /></button>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card>
            <CardHeader title={t("hardware.labels.preview")} description={a4 ? t("hardware.labels.previewA4") : t("hardware.labels.previewRoll", { w: rowWidth.toFixed(1), h })} />
            <CardBody className="overflow-x-auto bg-surface/60">
              <div className="flex flex-wrap gap-3" style={{ gap: `${gap}mm` }}>
                {(labels.length ? labels.slice(0, cols * 3) : (products.data?.results.slice(0, cols) ?? [])).map((p, i) => (
                  <div key={i} className="shadow-card ring-1 ring-line">
                    <Label item={p} tpl={tpl} storeName={storeName} packedOn={packedOn} />
                  </div>
                ))}
              </div>
            </CardBody>
          </Card>
        </div>

        {/* Layout settings */}
        <Card className="self-start xl:sticky xl:top-4">
          <CardHeader title={t("hardware.labels.layout")} actions={<Tags className="size-4 text-muted" />} />
          <CardBody className="space-y-4">
            {error && <InlineAlert>{error}</InlineAlert>}
            {(templates.data?.length ?? 0) > 0 && (
              <Field label={t("hardware.labels.savedTemplates")}>
                {(p) => (
                  <Select {...p} value={tpl.id ?? ""} onChange={(e) => { const x = templates.data!.find((y) => y.id === e.target.value); if (x) setTpl({ ...x, fields: { ...DEFAULT_FIELDS, ...x.fields } }); }}>
                    <option value="" disabled>—</option>
                    {templates.data!.map((x) => <option key={x.id} value={x.id}>{x.name}{x.is_default ? " ★" : ""}</option>)}
                  </Select>
                )}
              </Field>
            )}
            <div>
              <p className="mb-1.5 text-[13px] font-medium">{t("hardware.labels.presets")}</p>
              <div className="flex flex-wrap gap-1.5">
                {PRESETS.map((pr) => (
                  <button key={pr.key} type="button" onClick={() => setTpl((x) => ({ ...x, ...pr.t, id: undefined, name: "" }))} className="rounded-lg border border-line px-2.5 py-1 text-xs font-semibold transition hover:border-brand-500 hover:bg-brand-50">
                    {t(`hardware.labels.preset.${pr.key}`)}
                  </button>
                ))}
              </div>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <Field label={t("hardware.labels.width")}>{(p) => <Input {...p} inputMode="decimal" value={tpl.width_mm} onChange={(e) => setTpl({ ...tpl, width_mm: e.target.value })} />}</Field>
              <Field label={t("hardware.labels.height")}>{(p) => <Input {...p} inputMode="decimal" value={tpl.height_mm} onChange={(e) => setTpl({ ...tpl, height_mm: e.target.value })} />}</Field>
              <Field label={t("hardware.labels.across")}>{(p) => <Input {...p} inputMode="numeric" value={tpl.columns} onChange={(e) => setTpl({ ...tpl, columns: Math.min(6, Math.max(1, Number(e.target.value) || 1)) })} />}</Field>
              <Field label={t("hardware.labels.gap")}>{(p) => <Input {...p} inputMode="decimal" value={tpl.gap_mm} onChange={(e) => setTpl({ ...tpl, gap_mm: e.target.value })} />}</Field>
              <Field label={t("hardware.labels.margin")}>{(p) => <Input {...p} inputMode="decimal" value={tpl.margin_mm} onChange={(e) => setTpl({ ...tpl, margin_mm: e.target.value })} />}</Field>
              <Field label={t("hardware.labels.font")}>{(p) => <Input {...p} inputMode="numeric" value={tpl.font_size} onChange={(e) => setTpl({ ...tpl, font_size: Math.min(24, Math.max(5, Number(e.target.value) || 9)) })} />}</Field>
            </div>
            <Field label={t("hardware.labels.symbology")}>
              {(p) => (
                <Select {...p} value={tpl.symbology} onChange={(e) => setTpl({ ...tpl, symbology: e.target.value as Symbology })}>
                  <option value="auto">{t("hardware.labels.symAuto")}</option>
                  <option value="EAN13">EAN-13</option>
                  <option value="CODE128">Code 128</option>
                </Select>
              )}
            </Field>
            <div>
              <p className="mb-1.5 text-[13px] font-medium">{t("hardware.labels.show")}</p>
              <div className="grid grid-cols-2 gap-1.5">
                {(Object.keys(DEFAULT_FIELDS) as (keyof LabelFields)[]).map((k) => (
                  <label key={k} className={cn("flex items-center gap-2 rounded-md border px-2 py-1.5 text-xs", tpl.fields[k] ? "border-brand-500 bg-brand-50" : "border-line")}>
                    <input type="checkbox" className="size-3.5 accent-brand-700" checked={tpl.fields[k]} onChange={(e) => setField(k, e.target.checked)} />
                    {t(`hardware.labels.field.${k}`)}
                  </label>
                ))}
              </div>
            </div>
            {tpl.fields.packed_on && <Field label={t("hardware.labels.packedOn")}>{(p) => <Input {...p} type="date" value={packedOn} onChange={(e) => setPackedOn(e.target.value)} />}</Field>}
            {canManage && (
              <div className="space-y-2 border-t border-line pt-3">
                <Field label={t("hardware.labels.templateName")}>{(p) => <Input {...p} value={tpl.name} placeholder={`${tpl.width_mm}×${tpl.height_mm} mm`} onChange={(e) => setTpl({ ...tpl, name: e.target.value })} />}</Field>
                <label className="flex items-center gap-2 text-xs">
                  <input type="checkbox" className="size-3.5 accent-brand-700" checked={!!tpl.is_default} onChange={(e) => setTpl({ ...tpl, is_default: e.target.checked })} />
                  {t("hardware.labels.makeDefault")}
                </label>
                <div className="flex gap-2">
                  <Button size="sm" icon={<Save className="size-4" />} loading={save.isPending} onClick={() => { setError(null); save.mutate(false); }}>{tpl.id ? t("common.save") : t("hardware.labels.saveTemplate")}</Button>
                  {tpl.id && <Button size="sm" variant="secondary" onClick={() => save.mutate(true)}>{t("hardware.labels.saveAsNew")}</Button>}
                </div>
              </div>
            )}
            <p className="text-[11px] text-muted">{t("hardware.labels.printTip")}</p>
          </CardBody>
        </Card>
      </div>

      {/* Print-only output */}
      {createPortal(
        <div className="label-print-root">
          <style>{`${pageCss}
            @media screen { .label-print-root { display: none; } }
            @media print {
              body > *:not(.label-print-root) { display: none !important; }
              .label-print-root { display: block; }
              .label-row { display: flex; gap: ${gap}mm; break-after: page; }
              .label-sheet { display: flex; flex-wrap: wrap; gap: ${gap}mm; }
              .label-cell { break-inside: avoid; }
            }`}</style>
          {a4 ? (
            <div className="label-sheet">{labels.map((p, i) => <Label key={i} item={p} tpl={tpl} storeName={storeName} packedOn={packedOn} />)}</div>
          ) : (
            Array.from({ length: Math.ceil(labels.length / cols) }, (_, r) => (
              <div key={r} className="label-row">
                {labels.slice(r * cols, r * cols + cols).map((p, i) => <Label key={i} item={p} tpl={tpl} storeName={storeName} packedOn={packedOn} />)}
              </div>
            ))
          )}
        </div>,
        document.body,
      )}
    </>
  );
}
