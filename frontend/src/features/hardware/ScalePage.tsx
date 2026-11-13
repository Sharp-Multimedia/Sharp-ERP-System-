import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Plug, PlugZap, Scale, ScanBarcode, XCircle } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/Button";
import { Card, CardBody, CardHeader } from "@/components/ui/Card";
import { Field, Input, Select } from "@/components/ui/Form";
import { PageHeader } from "@/components/ui/PageHeader";
import { ErrorState, InlineAlert, LoadingState, errorMessage } from "@/components/ui/States";
import { useToast } from "@/components/ui/Toast";
import { useSession } from "@/features/auth/session";
import { ApiError, api } from "@/lib/api";
import { cn } from "@/lib/cn";
import type { Product } from "@/types/api";

import { scaleDevice, useScale, useScaleConfig, type ScaleConfig } from "./scale";

export function ScalePage() {
  const { t } = useTranslation();
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const config = useScaleConfig();
  const [f, setF] = useState<ScaleConfig | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const canManage = session.can("device.manage");
  const live = useScale(config.data);

  useEffect(() => {
    if (config.data && !f) setF(config.data);
  }, [config.data, f]);

  const save = useMutation({
    mutationFn: () => api<ScaleConfig>("/hardware/scale/", { method: "PATCH", body: f }),
    onSuccess: async (c) => {
      toast.success(t("hardware.scale.saved"));
      setF(c);
      setErrors({});
      await qc.invalidateQueries({ queryKey: session.key("hardware", "scale") });
      // Re-open the port with the new serial settings
      if (live.connected) {
        await scaleDevice.disconnect();
        scaleDevice.configure(c);
        void scaleDevice.connect();
      }
    },
    onError: (e) => {
      setErrors(e instanceof ApiError ? e.fieldErrors() : {});
      setError(errorMessage(e, t));
    },
  });

  if (config.isPending) return <LoadingState />;
  if (config.isError) return <ErrorState error={config.error} onRetry={() => config.refetch()} />;
  if (!f) return null;
  const set = <K extends keyof ScaleConfig>(k: K, v: ScaleConfig[K]) => setF({ ...f, [k]: v });

  return (
    <>
      <PageHeader
        title={t("hardware.scale.title")}
        description={t("hardware.scale.subtitle")}
        actions={canManage && <Button loading={save.isPending} onClick={() => { setError(null); save.mutate(); }}>{t("common.save")}</Button>}
      />
      {error && <div className="mb-4"><InlineAlert>{error}</InlineAlert></div>}
      <fieldset disabled={!canManage} className="grid gap-4 xl:grid-cols-2">
        {/* Scale connected to this PC */}
        <Card>
          <CardHeader title={t("hardware.scale.connected")} description={t("hardware.scale.connectedHelp")} actions={<Scale className="size-5 text-muted" />} />
          <CardBody className="space-y-4">
            <Toggle checked={f.serial_enabled} onChange={(v) => set("serial_enabled", v)} label={t("hardware.scale.serialEnabled")} />
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Field label={t("hardware.scale.baud")} error={errors.baud_rate}>
                {(p) => (
                  <Select {...p} value={f.baud_rate} onChange={(e) => set("baud_rate", Number(e.target.value))}>
                    {[1200, 2400, 4800, 9600, 19200, 38400, 57600, 115200].map((b) => <option key={b} value={b}>{b}</option>)}
                  </Select>
                )}
              </Field>
              <Field label={t("hardware.scale.dataBits")}>
                {(p) => <Select {...p} value={f.data_bits} onChange={(e) => set("data_bits", Number(e.target.value))}>{[7, 8].map((b) => <option key={b}>{b}</option>)}</Select>}
              </Field>
              <Field label={t("hardware.scale.parity")}>
                {(p) => (
                  <Select {...p} value={f.parity} onChange={(e) => set("parity", e.target.value as ScaleConfig["parity"])}>
                    <option value="none">{t("hardware.scale.parityNone")}</option>
                    <option value="even">{t("hardware.scale.parityEven")}</option>
                    <option value="odd">{t("hardware.scale.parityOdd")}</option>
                  </Select>
                )}
              </Field>
              <Field label={t("hardware.scale.stopBits")}>
                {(p) => <Select {...p} value={f.stop_bits} onChange={(e) => set("stop_bits", Number(e.target.value))}>{[1, 2].map((b) => <option key={b}>{b}</option>)}</Select>}
              </Field>
              <Field label={t("hardware.scale.readingUnit")}>
                {(p) => (
                  <Select {...p} value={f.reading_unit} onChange={(e) => set("reading_unit", e.target.value as ScaleConfig["reading_unit"])}>
                    <option value="kg">kg</option>
                    <option value="g">g</option>
                  </Select>
                )}
              </Field>
              <Field label={t("hardware.scale.stable")} hint={t("hardware.scale.stableHint")}>
                {(p) => <Input {...p} inputMode="numeric" value={f.stable_readings} onChange={(e) => set("stable_readings", Math.max(1, Number(e.target.value) || 1))} />}
              </Field>
              <Field label={t("hardware.scale.poll")} hint={t("hardware.scale.pollHint")} className="col-span-2">
                {(p) => <Input {...p} value={f.poll_command} placeholder="W  /  \\x05" onChange={(e) => set("poll_command", e.target.value)} className="font-mono" />}
              </Field>
            </div>
            <Toggle checked={f.prompt_for_loose} onChange={(v) => set("prompt_for_loose", v)} label={t("hardware.scale.prompt")} hint={t("hardware.scale.promptHint")} />

            {/* Live test (works even while not allowed to edit) */}
            <fieldset disabled={false}>
              <div className={cn("rounded-2xl border-2 p-4", live.connected ? "border-brand-200 bg-brand-50/40" : "border-dashed border-line")}>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold text-muted uppercase">{t("hardware.scale.liveTest")}</p>
                    <p className={cn("font-mono text-4xl font-bold tabular", live.connected && !live.stable && "animate-pulse")}>
                      {live.kg != null ? `${live.kg.toFixed(3)} kg` : "— kg"}
                    </p>
                    <p className="text-xs text-muted">
                      {live.connected ? (live.stable ? `✓ ${t("hardware.weigh.stable")}` : t("hardware.weigh.settling")) : live.supported ? t("hardware.weigh.notConnected") : t("hardware.weigh.unsupported")}
                      {live.raw && <span className="ml-2 font-mono">“{live.raw}”</span>}
                    </p>
                  </div>
                  {live.supported && (live.connected ? (
                    <Button variant="secondary" icon={<PlugZap className="size-4" />} onClick={() => void scaleDevice.disconnect()}>{t("hardware.scale.disconnect")}</Button>
                  ) : (
                    <Button icon={<Plug className="size-4" />} loading={live.connecting} onClick={() => { scaleDevice.configure(f); void scaleDevice.connect(); }}>{t("hardware.weigh.connect")}</Button>
                  ))}
                </div>
                {live.error && <p className="mt-2 text-xs text-danger-700">{live.error}</p>}
              </div>
            </fieldset>
          </CardBody>
        </Card>

        {/* Stickers from a label-printing scale */}
        <Card>
          <CardHeader title={t("hardware.scale.stickers")} description={t("hardware.scale.stickersHelp")} actions={<ScanBarcode className="size-5 text-muted" />} />
          <CardBody className="space-y-4">
            <Toggle checked={f.embedded_enabled} onChange={(v) => set("embedded_enabled", v)} label={t("hardware.scale.embeddedEnabled")} />
            <div className="grid grid-cols-2 gap-3">
              <Field label={t("hardware.scale.prefixes")} hint={t("hardware.scale.prefixesHint")} error={errors.embedded_prefixes} className="col-span-2">
                {(p) => <Input {...p} value={f.embedded_prefixes} onChange={(e) => set("embedded_prefixes", e.target.value)} className="font-mono" />}
              </Field>
              <Field label={t("hardware.scale.itemCodeLength")} error={errors.item_code_length}>
                {(p) => <Input {...p} inputMode="numeric" value={f.item_code_length} onChange={(e) => set("item_code_length", Number(e.target.value) || 5)} />}
              </Field>
              <Field label={t("hardware.scale.valueType")}>
                {(p) => (
                  <Select {...p} value={f.embedded_value} onChange={(e) => { const v = e.target.value as ScaleConfig["embedded_value"]; setF({ ...f, embedded_value: v, value_decimals: v === "price" ? 2 : 3 }); }}>
                    <option value="weight">{t("hardware.scale.valueWeight")}</option>
                    <option value="price">{t("hardware.scale.valuePrice")}</option>
                  </Select>
                )}
              </Field>
              <Field label={t("hardware.scale.decimals")} hint={t("hardware.scale.decimalsHint")}>
                {(p) => <Input {...p} inputMode="numeric" value={f.value_decimals} onChange={(e) => set("value_decimals", Math.min(4, Math.max(0, Number(e.target.value) || 0)))} />}
              </Field>
            </div>
            <FormatDiagram f={f} />
            <p className="text-xs text-muted">{t("hardware.scale.pluHelp")}</p>
            <StickerTester enabled={f.embedded_enabled} />
          </CardBody>
        </Card>
      </fieldset>
    </>
  );
}

function Toggle({ checked, onChange, label, hint }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string }) {
  return (
    <label className="flex cursor-pointer items-start gap-3">
      <span className={cn("relative mt-0.5 inline-flex h-5 w-9 shrink-0 rounded-full transition-colors", checked ? "bg-brand-600" : "bg-line-strong")}>
        <input type="checkbox" className="peer sr-only" checked={checked} onChange={(e) => onChange(e.target.checked)} />
        <span className={cn("absolute top-0.5 left-0.5 size-4 rounded-full bg-white shadow transition-transform", checked && "translate-x-4")} />
      </span>
      <span className="text-[13px]">
        <span className="font-medium">{label}</span>
        {hint && <span className="block text-xs text-muted">{hint}</span>}
      </span>
    </label>
  );
}

/** Visual of how the 13 digits split, so the owner can match it to the scale's manual. */
function FormatDiagram({ f }: { f: ScaleConfig }) {
  const { t } = useTranslation();
  const prefix = f.embedded_prefixes.split(",")[0]?.trim() || "21";
  const valueLen = Math.max(1, 12 - prefix.length - f.item_code_length);
  const parts = [
    { label: t("hardware.scale.partPrefix"), digits: prefix, tone: "bg-sky-100 text-sky-800" },
    { label: t("hardware.scale.partItem"), digits: "0".repeat(Math.max(0, f.item_code_length - 3)) + "123".slice(-f.item_code_length), tone: "bg-brand-100 text-brand-800" },
    { label: f.embedded_value === "price" ? t("hardware.scale.valuePrice") : t("hardware.scale.valueWeight"), digits: "01250".padStart(valueLen, "0").slice(-valueLen), tone: "bg-emerald-100 text-emerald-800" },
    { label: t("hardware.scale.partCheck"), digits: "C", tone: "bg-surface text-muted" },
  ];
  const value = Number("01250".padStart(valueLen, "0").slice(-valueLen)) / 10 ** f.value_decimals;
  return (
    <div className="rounded-lg border border-line p-3">
      <div className="flex flex-wrap gap-1 font-mono text-sm">
        {parts.map((p) => (
          <div key={p.label} className="text-center">
            <span className={cn("block rounded px-2 py-1 font-bold tracking-widest", p.tone)}>{p.digits}</span>
            <span className="text-[10px] text-muted">{p.label}</span>
          </div>
        ))}
      </div>
      <p className="mt-2 text-xs text-muted">
        {t("hardware.scale.example", { value: f.embedded_value === "price" ? `₹${value.toFixed(f.value_decimals)}` : `${value.toFixed(f.value_decimals)} kg` })}
      </p>
    </div>
  );
}

function StickerTester({ enabled }: { enabled: boolean }) {
  const { t, i18n } = useTranslation();
  const [code, setCode] = useState("");
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const test = useMutation({
    mutationFn: () => api<Product & { scanned_quantity: string | null; scanned_price: string | null }>("/products/lookup/", { query: { code: code.trim() } }),
    onSuccess: (p) =>
      setResult(
        p.scanned_quantity
          ? { ok: true, text: t("hardware.scale.testOk", { name: p.name, qty: Number(p.scanned_quantity), unit: p.base_unit_code, amount: (Number(p.scanned_quantity) * Number(p.selling_price ?? 0)).toLocaleString(i18n.language, { style: "currency", currency: "INR" }) }) }
          : { ok: false, text: t("hardware.scale.testNormal", { name: p.name }) },
      ),
    onError: () => setResult({ ok: false, text: t("hardware.scale.testFail") }),
  });
  return (
    <div className="rounded-lg bg-surface p-3">
      <p className="mb-1.5 text-[13px] font-medium">{t("hardware.scale.tester")}</p>
      <div className="flex gap-2">
        <Input value={code} inputMode="numeric" placeholder="2100123012508" onChange={(e) => setCode(e.target.value)} onKeyDown={(e) => e.key === "Enter" && code && test.mutate()} className="font-mono" />
        <Button variant="secondary" disabled={!code || !enabled} loading={test.isPending} onClick={() => test.mutate()}>{t("hardware.scale.test")}</Button>
      </div>
      {!enabled && <p className="mt-1 text-xs text-muted">{t("hardware.scale.saveFirst")}</p>}
      {result && (
        <p className={cn("mt-2 flex animate-fade-up items-start gap-1.5 text-[13px]", result.ok ? "text-success-700" : "text-danger-700")}>
          {result.ok ? <CheckCircle2 className="mt-0.5 size-4 shrink-0" /> : <XCircle className="mt-0.5 size-4 shrink-0" />} {result.text}
        </p>
      )}
    </div>
  );
}
