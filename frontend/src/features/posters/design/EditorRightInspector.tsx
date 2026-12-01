import {
  AlignCenter,
  AlignHorizontalJustifyCenter,
  AlignLeft,
  AlignRight,
  AlignVerticalJustifyCenter,
  Bold,
  Copy,
  FlipHorizontal2,
  FlipVertical2,
  Italic,
  Lock,
  QrCode,
  RotateCcw,
  Trash2,
  Underline,
  Unlock,
} from "lucide-react";
import { useTranslation } from "react-i18next";

import { MOTIF_OPTIONS } from "../motifs";
import { FONTS } from "./fonts";
import type { AlignTarget, DistributeAxis, ZAction } from "./layerOps";
import type { BrandKitContext } from "./presets";
import type {
  EmblemLayer,
  ImageClipMask,
  ImageFilters,
  ImageLayer,
  Layer,
  LayerShadow,
  QrLayer,
  ShapeLayer,
  StrokeDash,
  TextLayer,
} from "./types";

interface EditorRightInspectorProps {
  designWidth: number;
  designHeight: number;
  selected: Layer[];
  primary: Layer | null;
  palette: string[];
  brand: BrandKitContext;
  onPatchSelected: (patch: Partial<Layer>) => void;
  onPatchLayer: (id: string, patch: Partial<Layer>) => void;
  onAlign: (target: AlignTarget) => void;
  onDistribute: (axis: DistributeAxis) => void;
  onZOrder: (action: ZAction) => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onToggleLock: () => void;
  onReplaceImage: (file?: File) => void;
}

function ColorRow({
  label,
  value,
  palette,
  onChange,
  allowNone,
}: {
  label: string;
  value: string | null | undefined;
  palette: string[];
  onChange: (v: string | null) => void;
  allowNone?: boolean;
}) {
  const { t } = useTranslation();
  const swatches = [...new Set([...palette, "#ffffff", "#f7f3ec", "#111827", "#f59e0b", "#b91c1c"].filter(Boolean))];
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-medium text-muted">{label}</span>
        <div className="flex items-center gap-1.5">
          {allowNone && value && (
            <button type="button" onClick={() => onChange(null)} className="text-[10px] font-medium text-muted hover:text-ink">
              {t("posters.designer.none")}
            </button>
          )}
          <input
            type="color"
            value={value && /^#[0-9a-f]{6}$/i.test(value) ? value : "#111827"}
            onChange={(e) => onChange(e.target.value)}
            className="h-6 w-10 cursor-pointer rounded border border-line bg-white p-0.5"
          />
        </div>
      </div>
      <div className="flex flex-wrap gap-1">
        {swatches.map((c) => (
          <button
            key={c}
            type="button"
            onClick={() => onChange(c)}
            aria-label={c}
            className={`size-4 rounded border ${value === c ? "ring-2 ring-brand ring-offset-1" : "border-black/15"}`}
            style={{ backgroundColor: c }}
          />
        ))}
      </div>
    </div>
  );
}

function ShadowControls({
  shadow,
  accent,
  onChange,
}: {
  shadow?: LayerShadow | null;
  accent: string;
  onChange: (s: LayerShadow | null) => void;
}) {
  const { t } = useTranslation();
  const presets: { id: string; label: string; value: LayerShadow | null }[] = [
    { id: "off", label: t("posters.designer.shadowOff"), value: null },
    { id: "soft", label: t("posters.designer.shadowSoft"), value: { color: "#00000055", blur: 12, dx: 0, dy: 6 } },
    { id: "hard", label: t("posters.designer.shadowHard"), value: { color: "#000000cc", blur: 0, dx: 6, dy: 6 } },
    { id: "glow", label: t("posters.designer.shadowGlow"), value: { color: accent || "#f59e0b", blur: 18, dx: 0, dy: 0 } },
  ];

  return (
    <div className="space-y-2 border-t border-line pt-2.5">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-muted">{t("posters.designer.shadowTitle")}</p>
      <div className="grid grid-cols-4 gap-1">
        {presets.map((p) => {
          const active = (!shadow && !p.value) || (shadow && p.value && shadow.blur === p.value.blur && shadow.dx === p.value.dx);
          return (
            <button
              key={p.id}
              type="button"
              onClick={() => onChange(p.value)}
              className={`rounded border py-1 text-[10px] font-semibold ${active ? "border-brand bg-brand-soft text-brand" : "border-line hover:bg-surface"}`}
            >
              {p.label}
            </button>
          );
        })}
      </div>
      {shadow && (
        <div className="space-y-1.5 rounded border border-line bg-surface/50 p-2">
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-muted">{t("posters.designer.colour")}</span>
            <input
              type="color"
              value={shadow.color.slice(0, 7)}
              onChange={(e) => onChange({ ...shadow, color: e.target.value })}
              className="h-5 w-8 cursor-pointer rounded border border-line bg-white p-0"
            />
          </div>
          <div>
            <div className="flex justify-between text-[10px] text-muted">
              <span>{t("posters.designer.blur")}</span>
              <span>{shadow.blur}px</span>
            </div>
            <input
              type="range"
              min={0}
              max={32}
              value={shadow.blur}
              onChange={(e) => onChange({ ...shadow, blur: Number(e.target.value) })}
              className="w-full accent-brand"
            />
          </div>
        </div>
      )}
    </div>
  );
}

export function EditorRightInspector({
  designWidth,
  designHeight,
  selected,
  primary,
  palette,
  brand,
  onPatchSelected,
  onPatchLayer,
  onAlign,
  onDistribute,
  onZOrder,
  onDuplicate,
  onDelete,
  onToggleLock,
  onReplaceImage,
}: EditorRightInspectorProps) {
  const { t } = useTranslation();
  const accent = palette[2] || brand.accentColor || "#f59e0b";

  if (selected.length === 0) {
    return (
      <aside className="w-[272px] shrink-0 overflow-y-auto border-l border-line bg-white p-3.5 text-xs">
        <div className="mt-6 space-y-2 rounded-xl border border-line bg-surface/60 p-4 text-center">
          <p className="font-semibold text-ink">{t("posters.designer.nothingSelected")}</p>
          <p className="text-[11px] leading-relaxed text-muted">{t("posters.designer.nothingSelectedHint")}</p>
          <p className="pt-2 text-[10px] font-semibold uppercase tracking-wide text-muted">
            {designWidth} × {designHeight} px
          </p>
        </div>
      </aside>
    );
  }

  // Multi-selection inspector
  if (selected.length > 1 || !primary) {
    const avgOpacity = Math.round((selected.reduce((s, l) => s + l.opacity, 0) / selected.length) * 100);
    const anyLocked = selected.some((l) => l.locked);
    return (
      <aside className="w-[272px] shrink-0 space-y-4 overflow-y-auto border-l border-line bg-white p-3.5 text-xs">
        <div className="flex items-center justify-between">
          <span className="font-semibold text-ink">{t("posters.designer.selectedCount", { count: selected.length })}</span>
          <div className="flex items-center gap-1">
            <button type="button" onClick={onDuplicate} title={t("posters.designer.duplicate")} className="rounded p-1 hover:bg-surface">
              <Copy className="size-3.5" />
            </button>
            <button type="button" onClick={onToggleLock} title={anyLocked ? t("posters.designer.unlock") : t("posters.designer.lock")} className="rounded p-1 hover:bg-surface">
              {anyLocked ? <Lock className="size-3.5 text-amber-600" /> : <Unlock className="size-3.5" />}
            </button>
            <button type="button" onClick={onDelete} title={t("posters.designer.delete")} className="rounded p-1 text-red-600 hover:bg-red-50">
              <Trash2 className="size-3.5" />
            </button>
          </div>
        </div>

        <div className="space-y-2 border-t border-line pt-3">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-muted">{t("posters.designer.alignSelection")}</p>
          <div className="grid grid-cols-3 gap-1">
            {(["left", "center", "right", "top", "middle", "bottom"] as AlignTarget[]).map((tgt) => (
              <button
                key={tgt}
                type="button"
                onClick={() => onAlign(tgt)}
                className="rounded border border-line px-2 py-1 text-[11px] capitalize hover:bg-surface"
              >
                {t(`posters.designer.align_${tgt}`)}
              </button>
            ))}
          </div>
        </div>

        {selected.length >= 3 && (
          <div className="space-y-1.5 border-t border-line pt-3">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-muted">{t("posters.designer.distribute")}</p>
            <div className="grid grid-cols-2 gap-1.5">
              <button type="button" onClick={() => onDistribute("horizontal")} className="rounded border border-line py-1 text-[11px] font-medium hover:bg-surface">
                {t("posters.designer.distH")}
              </button>
              <button type="button" onClick={() => onDistribute("vertical")} className="rounded border border-line py-1 text-[11px] font-medium hover:bg-surface">
                {t("posters.designer.distV")}
              </button>
            </div>
          </div>
        )}

        <div className="border-t border-line pt-3">
          <div className="flex justify-between text-[11px] text-muted">
            <span>{t("posters.designer.opacity")}</span>
            <span>{avgOpacity}%</span>
          </div>
          <input
            type="range"
            min={5}
            max={100}
            value={avgOpacity}
            onChange={(e) => onPatchSelected({ opacity: Number(e.target.value) / 100 })}
            className="w-full accent-brand"
          />
        </div>
      </aside>
    );
  }

  const patch = (p: Partial<Layer>) => onPatchLayer(primary.id, p);

  return (
    <aside className="w-[272px] shrink-0 space-y-3.5 overflow-y-auto border-l border-line bg-white p-3.5 text-xs">
      {/* Header row */}
      <div className="space-y-2 border-b border-line pb-3">
        <div className="flex items-center gap-1.5">
          <input
            aria-label={t("posters.designer.layerName")}
            value={primary.name}
            onChange={(e) => patch({ name: e.target.value })}
            className="min-w-0 flex-1 rounded border border-line bg-surface px-2 py-1 text-xs font-semibold text-ink focus:border-brand focus:bg-white focus:outline-none"
          />
          <button type="button" onClick={onDuplicate} title={t("posters.designer.duplicate")} className="rounded p-1 hover:bg-surface">
            <Copy className="size-3.5" />
          </button>
          <button type="button" onClick={onToggleLock} title={primary.locked ? t("posters.designer.unlock") : t("posters.designer.lock")} className="rounded p-1 hover:bg-surface">
            {primary.locked ? <Lock className="size-3.5 text-amber-600" /> : <Unlock className="size-3.5" />}
          </button>
          <button type="button" onClick={onDelete} title={t("posters.designer.delete")} className="rounded p-1 text-red-600 hover:bg-red-50">
            <Trash2 className="size-3.5" />
          </button>
        </div>

        {/* Quick Arrange & Canvas Align */}
        <div className="grid grid-cols-4 gap-1">
          {(["front", "forward", "backward", "back"] as ZAction[]).map((z) => (
            <button key={z} type="button" onClick={() => onZOrder(z)} className="rounded border border-line py-1 text-[10px] font-medium hover:bg-surface">
              {t(`posters.designer.${z === "front" ? "toFront" : z === "back" ? "toBack" : z}`)}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-4 gap-1">
          <button type="button" onClick={() => onAlign("left")} className="rounded border border-line py-1 text-[10px] hover:bg-surface" title={t("posters.designer.alignLeft")}>
            {t("posters.designer.align_left")}
          </button>
          <button type="button" onClick={() => onAlign("center")} className="inline-flex items-center justify-center rounded border border-line py-1 hover:bg-surface" title={t("posters.designer.alignCenter")}>
            <AlignHorizontalJustifyCenter className="size-3" />
          </button>
          <button type="button" onClick={() => onAlign("middle")} className="inline-flex items-center justify-center rounded border border-line py-1 hover:bg-surface" title={t("posters.designer.alignMiddle")}>
            <AlignVerticalJustifyCenter className="size-3" />
          </button>
          <button type="button" onClick={() => onAlign("right")} className="rounded border border-line py-1 text-[10px] hover:bg-surface" title={t("posters.designer.alignRight")}>
            {t("posters.designer.align_right")}
          </button>
        </div>
      </div>

      {/* TEXT INSPECTOR */}
      {primary.kind === "text" && <TextInspector layer={primary} palette={palette} accent={accent} onPatch={patch} />}

      {/* SHAPE INSPECTOR */}
      {primary.kind === "shape" && <ShapeInspector layer={primary} palette={palette} accent={accent} onPatch={patch} />}

      {/* IMAGE INSPECTOR */}
      {primary.kind === "image" && <ImageInspector layer={primary} palette={palette} accent={accent} onPatch={patch} onReplaceImage={onReplaceImage} />}

      {/* QR INSPECTOR */}
      {primary.kind === "qr" && <QrInspector layer={primary} palette={palette} accent={accent} brandWebsite={brand.website} onPatch={patch} />}

      {/* EMBLEM INSPECTOR */}
      {primary.kind === "emblem" && (
        <div className="space-y-3">
          <div>
            <label className="mb-1 block text-[11px] font-medium text-muted">{t("posters.designer.symbol")}</label>
            <select
              value={primary.motifKey}
              onChange={(e) => patch({ motifKey: e.target.value } as Partial<EmblemLayer>)}
              className="h-8 w-full rounded border border-line bg-white px-2 text-xs"
            >
              {MOTIF_OPTIONS.map((m) => (
                <option key={m.key} value={m.key}>{m.label}</option>
              ))}
            </select>
          </div>
          <ColorRow label={t("posters.designer.mainColour")} value={primary.accent} palette={palette} onChange={(c) => c && patch({ accent: c } as Partial<EmblemLayer>)} />
          <ColorRow label={t("posters.designer.secondColour")} value={primary.secondary} palette={palette} onChange={(c) => c && patch({ secondary: c } as Partial<EmblemLayer>)} />
          <ShadowControls shadow={primary.shadow} accent={accent} onChange={(shadow) => patch({ shadow })} />
        </div>
      )}

      {/* Transform & Opacity (Shared bottom section) */}
      <div className="space-y-2.5 border-t border-line pt-3">
        <div>
          <div className="flex justify-between text-[11px] text-muted">
            <span>{t("posters.designer.opacity")}</span>
            <span>{Math.round(primary.opacity * 100)}%</span>
          </div>
          <input
            type="range"
            min={5}
            max={100}
            value={Math.round(primary.opacity * 100)}
            onChange={(e) => patch({ opacity: Number(e.target.value) / 100 })}
            className="w-full accent-brand"
          />
        </div>
        <div>
          <div className="flex justify-between text-[11px] text-muted">
            <span>{t("posters.designer.rotation")}</span>
            <span>{Math.round(primary.rotation)}°</span>
          </div>
          <input
            type="range"
            min={-180}
            max={180}
            value={Math.round(primary.rotation)}
            onChange={(e) => patch({ rotation: Number(e.target.value) })}
            className="w-full accent-brand"
          />
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          {(["x", "y", "w", "h"] as const).map((k) => (
            <label key={k} className="flex items-center justify-between rounded border border-line bg-surface px-2 py-1">
              <span className="text-[10px] font-semibold uppercase text-muted">{k}</span>
              <input
                type="number"
                value={Math.round(primary[k])}
                onChange={(e) => patch({ [k]: Math.max(k === "w" || k === "h" ? 8 : -2000, Number(e.target.value) || 0) })}
                className="w-16 bg-transparent text-right text-[11px] font-medium focus:outline-none"
              />
            </label>
          ))}
        </div>
      </div>
    </aside>
  );
}

function TextInspector({
  layer,
  palette,
  accent,
  onPatch,
}: {
  layer: TextLayer;
  palette: string[];
  accent: string;
  onPatch: (p: Partial<TextLayer>) => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="space-y-3">
      <textarea
        rows={3}
        value={layer.text}
        onChange={(e) => onPatch({ text: e.target.value })}
        className="w-full rounded border border-line bg-surface p-2 text-xs text-ink focus:border-brand focus:bg-white focus:outline-none"
      />
      <div className="grid grid-cols-2 gap-1.5">
        <select
          value={layer.fontFamily}
          onChange={(e) => onPatch({ fontFamily: e.target.value })}
          className="col-span-2 h-8 rounded border border-line bg-white px-2 text-xs"
        >
          {FONTS.map((f) => (
            <option key={f.family} value={f.family}>{f.label}</option>
          ))}
        </select>
        <label className="space-y-0.5">
          <span className="text-[10px] text-muted">{t("posters.designer.size")}</span>
          <input
            type="number"
            min={10}
            max={320}
            value={Math.round(layer.fontSize)}
            onChange={(e) => onPatch({ fontSize: Math.max(10, Math.min(320, Number(e.target.value) || 16)) })}
            className="h-7 w-full rounded border border-line px-2 text-xs"
          />
        </label>
        <label className="space-y-0.5">
          <span className="text-[10px] text-muted">{t("posters.designer.lineHeight")}</span>
          <input
            type="number"
            step={0.05}
            min={0.8}
            max={2.4}
            value={layer.lineHeight}
            onChange={(e) => onPatch({ lineHeight: Math.max(0.8, Math.min(2.4, Number(e.target.value) || 1.2)) })}
            className="h-7 w-full rounded border border-line px-2 text-xs"
          />
        </label>
      </div>

      <div className="flex flex-wrap items-center gap-1">
        <button type="button" onClick={() => onPatch({ fontWeight: layer.fontWeight >= 700 ? 400 : 700 })} className={`rounded border p-1.5 ${layer.fontWeight >= 700 ? "border-brand bg-brand-soft text-brand" : "border-line"}`}>
          <Bold className="size-3.5" />
        </button>
        <button type="button" onClick={() => onPatch({ italic: !layer.italic })} className={`rounded border p-1.5 ${layer.italic ? "border-brand bg-brand-soft text-brand" : "border-line"}`}>
          <Italic className="size-3.5" />
        </button>
        <button type="button" onClick={() => onPatch({ underline: !layer.underline })} className={`rounded border p-1.5 ${layer.underline ? "border-brand bg-brand-soft text-brand" : "border-line"}`}>
          <Underline className="size-3.5" />
        </button>
        <button type="button" onClick={() => onPatch({ uppercase: !layer.uppercase })} className={`rounded border px-2 py-1 text-[11px] font-bold ${layer.uppercase ? "border-brand bg-brand-soft text-brand" : "border-line"}`}>
          AA
        </button>
        <div className="ml-auto flex rounded border border-line p-0.5">
          {(["left", "center", "right"] as const).map((al) => {
            const Icon = al === "left" ? AlignLeft : al === "center" ? AlignCenter : AlignRight;
            return (
              <button key={al} type="button" onClick={() => onPatch({ align: al })} className={`rounded p-1 ${layer.align === al ? "bg-surface text-ink" : "text-muted"}`}>
                <Icon className="size-3" />
              </button>
            );
          })}
        </div>
      </div>

      <div>
        <div className="flex justify-between text-[10px] text-muted">
          <span>{t("posters.designer.letterSpacing")}</span>
          <span>{Math.round(layer.letterSpacing * 100)}%</span>
        </div>
        <input
          type="range"
          min={-0.05}
          max={0.6}
          step={0.02}
          value={layer.letterSpacing}
          onChange={(e) => onPatch({ letterSpacing: Number(e.target.value) })}
          className="w-full accent-brand"
        />
      </div>

      <ColorRow label={t("posters.designer.colour")} value={layer.color} palette={palette} onChange={(c) => c && onPatch({ color: c })} />

      {/* Text Highlight / Pill Box */}
      <div className="space-y-2 border-t border-line pt-2.5">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-muted">{t("posters.designer.textPill")}</span>
          <button
            type="button"
            onClick={() => onPatch({ bgFill: layer.bgFill ? null : accent, bgPadding: layer.bgPadding ?? 16, bgRadius: layer.bgRadius ?? 28, bgOpacity: layer.bgOpacity ?? 1 })}
            className="text-[11px] font-semibold text-brand"
          >
            {layer.bgFill ? t("posters.designer.remove") : t("posters.designer.enable")}
          </button>
        </div>
        {layer.bgFill && (
          <div className="space-y-1.5 rounded border border-line bg-surface/50 p-2">
            <ColorRow label={t("posters.designer.pillFill")} value={layer.bgFill} palette={palette} onChange={(c) => onPatch({ bgFill: c })} allowNone />
            <div className="grid grid-cols-2 gap-1.5">
              <label className="text-[10px] text-muted">
                {t("posters.designer.padding")}
                <input type="number" min={0} max={64} value={layer.bgPadding ?? 16} onChange={(e) => onPatch({ bgPadding: Number(e.target.value) || 0 })} className="mt-0.5 h-6 w-full rounded border border-line bg-white px-1.5 text-[11px]" />
              </label>
              <label className="text-[10px] text-muted">
                {t("posters.designer.radius")}
                <input type="number" min={0} max={100} value={layer.bgRadius ?? 28} onChange={(e) => onPatch({ bgRadius: Number(e.target.value) || 0 })} className="mt-0.5 h-6 w-full rounded border border-line bg-white px-1.5 text-[11px]" />
              </label>
            </div>
          </div>
        )}
      </div>

      {/* Text Outline Stroke */}
      <div className="space-y-2 border-t border-line pt-2.5">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-muted">{t("posters.designer.textOutline")}</span>
          <button
            type="button"
            onClick={() => onPatch({ stroke: layer.stroke ? null : "#000000", strokeWidth: layer.strokeWidth ?? 4 })}
            className="text-[11px] font-semibold text-brand"
          >
            {layer.stroke ? t("posters.designer.remove") : t("posters.designer.enable")}
          </button>
        </div>
        {layer.stroke && (
          <div className="space-y-1.5 rounded border border-line bg-surface/50 p-2">
            <ColorRow label={t("posters.designer.stroke")} value={layer.stroke} palette={palette} onChange={(c) => onPatch({ stroke: c })} allowNone />
            <div>
              <div className="flex justify-between text-[10px] text-muted">
                <span>{t("posters.designer.strokeWidth")}</span>
                <span>{layer.strokeWidth ?? 4}px</span>
              </div>
              <input type="range" min={1} max={18} value={layer.strokeWidth ?? 4} onChange={(e) => onPatch({ strokeWidth: Number(e.target.value) })} className="w-full accent-brand" />
            </div>
          </div>
        )}
      </div>

      <ShadowControls shadow={layer.shadow} accent={accent} onChange={(shadow) => onPatch({ shadow })} />
    </div>
  );
}

function ShapeInspector({
  layer,
  palette,
  accent,
  onPatch,
}: {
  layer: ShapeLayer;
  palette: string[];
  accent: string;
  onPatch: (p: Partial<ShapeLayer>) => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="space-y-3">
      {layer.shape !== "line" && (
        <>
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium text-muted">{t("posters.designer.gradientFill")}</span>
            <button
              type="button"
              onClick={() =>
                onPatch({
                  fillGradient: layer.fillGradient
                    ? null
                    : { from: layer.fill || accent, to: "#18181b", angle: 135 },
                })
              }
              className="text-[11px] font-semibold text-brand"
            >
              {layer.fillGradient ? t("posters.designer.solidMode") : t("posters.designer.gradientMode")}
            </button>
          </div>
          {layer.fillGradient ? (
            <div className="space-y-1.5 rounded border border-line bg-surface/50 p-2">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-muted">{t("posters.designer.from")}</span>
                <input type="color" value={layer.fillGradient.from} onChange={(e) => onPatch({ fillGradient: { ...layer.fillGradient!, from: e.target.value } })} className="h-5 w-9 cursor-pointer rounded border border-line" />
              </div>
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-muted">{t("posters.designer.to")}</span>
                <input type="color" value={layer.fillGradient.to} onChange={(e) => onPatch({ fillGradient: { ...layer.fillGradient!, to: e.target.value } })} className="h-5 w-9 cursor-pointer rounded border border-line" />
              </div>
              <input type="range" min={0} max={360} value={layer.fillGradient.angle} onChange={(e) => onPatch({ fillGradient: { ...layer.fillGradient!, angle: Number(e.target.value) } })} className="w-full accent-brand" />
            </div>
          ) : (
            <ColorRow label={t("posters.designer.fill")} value={layer.fill} palette={palette} onChange={(c) => onPatch({ fill: c })} allowNone />
          )}
        </>
      )}

      <ColorRow label={t("posters.designer.stroke")} value={layer.stroke} palette={palette} onChange={(c) => onPatch({ stroke: c, strokeWidth: c ? (layer.strokeWidth || 2) : 0 })} allowNone />
      {(layer.stroke || layer.shape === "line") && (
        <div className="grid grid-cols-2 gap-1.5">
          <label className="space-y-0.5">
            <span className="text-[10px] text-muted">{t("posters.designer.strokeWidth")}</span>
            <input type="number" min={1} max={32} value={layer.strokeWidth || 2} onChange={(e) => onPatch({ strokeWidth: Number(e.target.value) || 1 })} className="h-7 w-full rounded border border-line px-2 text-xs" />
          </label>
          <label className="space-y-0.5">
            <span className="text-[10px] text-muted">{t("posters.designer.strokeStyle")}</span>
            <select
              value={layer.strokeDash ?? "solid"}
              onChange={(e) => onPatch({ strokeDash: e.target.value as StrokeDash })}
              className="h-7 w-full rounded border border-line bg-white px-1.5 text-[11px]"
            >
              <option value="solid">{t("posters.designer.dashSolid")}</option>
              <option value="dashed">{t("posters.designer.dashDashed")}</option>
              <option value="dotted">{t("posters.designer.dashDotted")}</option>
            </select>
          </label>
        </div>
      )}

      {layer.shape === "rect" && (
        <div>
          <div className="flex justify-between text-[10px] text-muted">
            <span>{t("posters.designer.radius")}</span>
            <span>{layer.radius}px</span>
          </div>
          <input type="range" min={0} max={Math.round(Math.min(layer.w, layer.h) / 2)} value={layer.radius} onChange={(e) => onPatch({ radius: Number(e.target.value) })} className="w-full accent-brand" />
        </div>
      )}

      {(layer.shape === "star" || layer.shape === "burst") && (
        <div className="grid grid-cols-2 gap-1.5">
          <label className="text-[10px] text-muted">
            {t("posters.designer.starPoints")}
            <input type="number" min={3} max={32} value={layer.points ?? (layer.shape === "burst" ? 16 : 5)} onChange={(e) => onPatch({ points: Math.max(3, Math.min(32, Number(e.target.value) || 5)) })} className="mt-0.5 h-7 w-full rounded border border-line px-2 text-xs" />
          </label>
          <label className="text-[10px] text-muted">
            {t("posters.designer.innerRatio")}
            <input type="number" step={0.05} min={0.2} max={0.95} value={layer.innerRatio ?? (layer.shape === "burst" ? 0.8 : 0.44)} onChange={(e) => onPatch({ innerRatio: Number(e.target.value) || 0.44 })} className="mt-0.5 h-7 w-full rounded border border-line px-2 text-xs" />
          </label>
        </div>
      )}

      {layer.shape === "polygon" && (
        <div>
          <div className="flex justify-between text-[10px] text-muted">
            <span>{t("posters.designer.polygonSides")}</span>
            <span>{layer.sides ?? 6}</span>
          </div>
          <input type="range" min={3} max={12} value={layer.sides ?? 6} onChange={(e) => onPatch({ sides: Number(e.target.value) })} className="w-full accent-brand" />
        </div>
      )}

      <ShadowControls shadow={layer.shadow} accent={accent} onChange={(shadow) => onPatch({ shadow })} />
    </div>
  );
}

function ImageInspector({
  layer,
  palette,
  accent,
  onPatch,
  onReplaceImage,
}: {
  layer: ImageLayer;
  palette: string[];
  accent: string;
  onPatch: (p: Partial<ImageLayer>) => void;
  onReplaceImage: (file?: File) => void;
}) {
  const { t } = useTranslation();
  const f: ImageFilters = layer.filters ?? {};
  const setF = (patch: Partial<ImageFilters>) => onPatch({ filters: { ...f, ...patch } });

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-1.5">
        <button type="button" onClick={() => onPatch({ fit: "contain" })} className={`rounded border py-1 text-[11px] font-medium ${layer.fit === "contain" ? "border-brand bg-brand-soft text-brand" : "border-line"}`}>
          {t("posters.designer.fit_contain")}
        </button>
        <button type="button" onClick={() => onPatch({ fit: "cover" })} className={`rounded border py-1 text-[11px] font-medium ${layer.fit === "cover" ? "border-brand bg-brand-soft text-brand" : "border-line"}`}>
          {t("posters.designer.fit_cover")}
        </button>
      </div>

      <div>
        <label className="mb-1 block text-[11px] font-medium text-muted">{t("posters.designer.imageMask")}</label>
        <select
          value={layer.clipMask ?? "none"}
          onChange={(e) => onPatch({ clipMask: e.target.value as ImageClipMask })}
          className="h-8 w-full rounded border border-line bg-white px-2 text-xs"
        >
          <option value="none">{t("posters.designer.maskNone")}</option>
          <option value="rounded">{t("posters.designer.maskRounded")}</option>
          <option value="circle">{t("posters.designer.maskCircle")}</option>
          <option value="arch">{t("posters.designer.maskArch")}</option>
          <option value="star">{t("posters.designer.maskStar")}</option>
          <option value="diamond">{t("posters.designer.maskDiamond")}</option>
          <option value="hexagon">{t("posters.designer.maskHexagon")}</option>
        </select>
      </div>

      <div className="grid grid-cols-2 gap-1.5">
        <button type="button" onClick={() => onPatch({ flipX: !layer.flipX })} className={`inline-flex items-center justify-center gap-1 rounded border py-1 text-[11px] ${layer.flipX ? "border-brand bg-brand-soft text-brand" : "border-line"}`}>
          <FlipHorizontal2 className="size-3.5" /> {t("posters.designer.flipH")}
        </button>
        <button type="button" onClick={() => onPatch({ flipY: !layer.flipY })} className={`inline-flex items-center justify-center gap-1 rounded border py-1 text-[11px] ${layer.flipY ? "border-brand bg-brand-soft text-brand" : "border-line"}`}>
          <FlipVertical2 className="size-3.5" /> {t("posters.designer.flipV")}
        </button>
      </div>

      <label className="flex cursor-pointer items-center justify-between rounded border border-line bg-surface px-2.5 py-1.5 text-[11px]">
        <span>{t("posters.designer.plate")}</span>
        <input type="checkbox" checked={!!layer.plate} onChange={(e) => onPatch({ plate: e.target.checked ? "#ffffff" : null, platePad: layer.platePad || 10 })} className="accent-brand" />
      </label>
      {layer.plate && (
        <ColorRow label={t("posters.designer.plateColour")} value={layer.plate} palette={palette} onChange={(c) => onPatch({ plate: c })} allowNone />
      )}

      {/* Photo Filter Adjustments */}
      <div className="space-y-2 border-t border-line pt-2.5">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-muted">{t("posters.designer.photoFilters")}</span>
          <button type="button" onClick={() => onPatch({ filters: undefined })} className="inline-flex items-center gap-1 text-[10px] text-muted hover:text-ink">
            <RotateCcw className="size-3" /> {t("posters.designer.resetFilters")}
          </button>
        </div>
        {[
          { key: "brightness" as const, label: t("posters.designer.filterBrightness"), min: 40, max: 160, def: 100, unit: "%" },
          { key: "contrast" as const, label: t("posters.designer.filterContrast"), min: 40, max: 180, def: 100, unit: "%" },
          { key: "saturate" as const, label: t("posters.designer.filterSaturate"), min: 0, max: 200, def: 100, unit: "%" },
          { key: "grayscale" as const, label: t("posters.designer.filterGrayscale"), min: 0, max: 100, def: 0, unit: "%" },
          { key: "blur" as const, label: t("posters.designer.blur"), min: 0, max: 12, def: 0, unit: "px" },
        ].map((ctrl) => {
          const val = f[ctrl.key] ?? ctrl.def;
          return (
            <div key={ctrl.key}>
              <div className="flex justify-between text-[10px] text-muted">
                <span>{ctrl.label}</span>
                <span>{val}{ctrl.unit}</span>
              </div>
              <input
                type="range"
                min={ctrl.min}
                max={ctrl.max}
                value={val}
                onChange={(e) => setF({ [ctrl.key]: Number(e.target.value) })}
                className="w-full accent-brand"
              />
            </div>
          );
        })}
      </div>

      <label className="block cursor-pointer rounded border border-line bg-white py-1.5 text-center text-[11px] font-semibold text-ink hover:bg-surface">
        {t("posters.designer.replace")}
        <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(e) => { onReplaceImage(e.target.files?.[0]); e.target.value = ""; }} />
      </label>

      <ShadowControls shadow={layer.shadow} accent={accent} onChange={(shadow) => onPatch({ shadow })} />
    </div>
  );
}

function QrInspector({
  layer,
  palette,
  accent,
  brandWebsite,
  onPatch,
}: {
  layer: QrLayer;
  palette: string[];
  accent: string;
  brandWebsite: string;
  onPatch: (p: Partial<QrLayer>) => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="space-y-3">
      <div className="space-y-1">
        <div className="flex items-center justify-between">
          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-muted">
            <QrCode className="size-3" /> {t("posters.designer.qrContent")}
          </span>
          {brandWebsite && (
            <button
              type="button"
              onClick={() => onPatch({ value: brandWebsite.startsWith("http") ? brandWebsite : `https://sharperp.in${brandWebsite.startsWith("/") ? "" : "/"}${brandWebsite}` })}
              className="text-[10px] font-semibold text-brand"
            >
              {t("posters.designer.useShopLink")}
            </button>
          )}
        </div>
        <input
          type="text"
          value={layer.value}
          onChange={(e) => onPatch({ value: e.target.value })}
          className="h-8 w-full rounded border border-line bg-surface px-2 text-xs focus:border-brand focus:bg-white focus:outline-none"
        />
      </div>

      <label className="block space-y-1">
        <span className="text-[11px] font-medium text-muted">{t("posters.designer.qrLabel")}</span>
        <input
          type="text"
          value={layer.label ?? ""}
          onChange={(e) => onPatch({ label: e.target.value })}
          placeholder={t("posters.designer.qrLabelPh")}
          className="h-8 w-full rounded border border-line bg-white px-2 text-xs"
        />
      </label>

      <ColorRow label={t("posters.designer.qrFg")} value={layer.fgColor} palette={palette} onChange={(c) => c && onPatch({ fgColor: c })} />
      <ColorRow label={t("posters.designer.qrBg")} value={layer.bgColor} palette={palette} onChange={(c) => c && onPatch({ bgColor: c })} />

      <label className="flex cursor-pointer items-center justify-between rounded border border-line bg-surface px-2.5 py-1.5 text-[11px]">
        <span>{t("posters.designer.qrRoundedDots")}</span>
        <input type="checkbox" checked={!!layer.roundedModules} onChange={(e) => onPatch({ roundedModules: e.target.checked })} className="accent-brand" />
      </label>

      <div>
        <div className="flex justify-between text-[10px] text-muted">
          <span>{t("posters.designer.radius")}</span>
          <span>{layer.radius}px</span>
        </div>
        <input type="range" min={0} max={40} value={layer.radius} onChange={(e) => onPatch({ radius: Number(e.target.value) })} className="w-full accent-brand" />
      </div>

      <ShadowControls shadow={layer.shadow} accent={accent} onChange={(shadow) => onPatch({ shadow })} />
    </div>
  );
}
