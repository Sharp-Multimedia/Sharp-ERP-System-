import { Plug, Scale } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Form";
import { Modal } from "@/components/ui/Modal";
import { cn } from "@/lib/cn";

import { scaleDevice, useScale, useScaleConfig } from "./scale";

/**
 * Asks for the quantity of a loose item. Live weight from a connected scale when there is one;
 * typing the weight always works. Returns the quantity in the product's own unit (KG/G/L/ML).
 */
export function WeighModal({
  productName,
  unit,
  price,
  onConfirm,
  onClose,
}: {
  productName: string;
  unit: string;
  price: number;
  onConfirm: (quantity: number) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const config = useScaleConfig();
  const live = useScale(config.data);
  const [manual, setManual] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const inGrams = unit === "G" || unit === "ML";
  const scaleQty = live.kg != null ? (inGrams ? Math.round(live.kg * 1000) : live.kg) : null;
  const manualQty = Number(manual);
  const qty = manual ? manualQty : scaleQty;
  const valid = qty != null && qty > 0;

  useEffect(() => {
    input.current?.focus();
  }, []);

  const confirm = () => valid && onConfirm(Number(qty!.toFixed(3)));

  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title={productName}
      description={t("hardware.weigh.help", { unit })}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>{t("common.cancel")}</Button>
          <Button disabled={!valid} onClick={confirm}>
            {t("hardware.weigh.add", { qty: valid ? `${qty} ${unit}` : "", amount: valid ? (qty! * price).toFixed(2) : "0.00" })}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {config.data?.serial_enabled && (
          <div
            className={cn(
              "rounded-2xl border-2 p-4 text-center transition-colors",
              live.connected ? (live.stable ? "border-success-700/40 bg-success-50" : "border-amber-300 bg-amber-50") : "border-dashed border-line",
            )}
          >
            {live.connected ? (
              <>
                <p className="flex items-center justify-center gap-1.5 text-xs font-semibold text-muted uppercase">
                  <Scale className="size-4" /> {live.stable ? t("hardware.weigh.stable") : t("hardware.weigh.settling")}
                </p>
                <p className={cn("mt-1 font-mono text-5xl font-bold tabular", !live.stable && "animate-pulse")}>
                  {scaleQty != null ? scaleQty.toFixed(inGrams ? 0 : 3) : "—"} <span className="text-2xl">{unit}</span>
                </p>
                {scaleQty != null && <p className="mt-1 text-sm text-muted">₹{(scaleQty * price).toFixed(2)}</p>}
              </>
            ) : (
              <>
                <p className="text-sm text-muted">{live.supported ? t("hardware.weigh.notConnected") : t("hardware.weigh.unsupported")}</p>
                {live.supported && (
                  <Button size="sm" variant="secondary" className="mt-2" icon={<Plug className="size-4" />} loading={live.connecting} onClick={() => void scaleDevice.connect()}>
                    {t("hardware.weigh.connect")}
                  </Button>
                )}
              </>
            )}
            {live.error && <p className="mt-2 text-xs text-danger-700">{live.error}</p>}
          </div>
        )}
        <div>
          <label className="mb-1 block text-[13px] font-medium">{live.connected ? t("hardware.weigh.orType") : t("hardware.weigh.type")}</label>
          <div className="flex items-center gap-2">
            <Input
              ref={input}
              inputMode="decimal"
              value={manual}
              placeholder={inGrams ? "500" : "1.250"}
              onChange={(e) => setManual(e.target.value.replace(/[^\d.]/g, ""))}
              onKeyDown={(e) => e.key === "Enter" && confirm()}
              className="font-mono text-lg"
            />
            <span className="font-semibold text-muted">{unit}</span>
          </div>
          {!inGrams && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {["0.25", "0.5", "1", "2", "5"].map((q) => (
                <button key={q} type="button" onClick={() => setManual(q)} className="rounded-lg border border-line px-2.5 py-1 text-xs font-semibold hover:bg-surface">
                  {q} {unit}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}
