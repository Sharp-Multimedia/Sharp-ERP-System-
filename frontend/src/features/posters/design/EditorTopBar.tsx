import {
  AlignCenter,
  AlignHorizontalJustifyCenter,
  AlignLeft,
  AlignRight,
  AlignVerticalJustifyCenter,
  ArrowDownToLine,
  ArrowUpToLine,
  Bold,
  Check,
  Copy,
  FlipHorizontal2,
  FlipVertical2,
  Grid3x3,
  HelpCircle,
  Italic,
  Layers,
  Lock,
  Magnet,
  Maximize2,
  Minus,
  Paintbrush,
  Plus,
  RectangleHorizontal,
  Redo2,
  Trash2,
  Underline,
  Undo2,
  Unlock,
} from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import type { AspectRatio } from "../types";
import { FONTS } from "./fonts";
import type { AlignTarget, CopiedStyle, DistributeAxis, ZAction } from "./layerOps";
import type { Layer, TextLayer } from "./types";

interface EditorTopBarProps {
  designWidth: number;
  designHeight: number;
  selected: Layer[];
  primary: Layer | null;
  canUndo: boolean;
  canRedo: boolean;
  copiedStyle: CopiedStyle | null;
  zoom: number;
  snap: boolean;
  showGrid: boolean;
  showGuides: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onPatchPrimary: (patch: Partial<Layer>) => void;
  onAlign: (target: AlignTarget) => void;
  onDistribute: (axis: DistributeAxis) => void;
  onZOrder: (action: ZAction) => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onToggleLock: () => void;
  onCopyStyle: () => void;
  onPasteStyle: () => void;
  onResizeCanvas: (ratio: AspectRatio) => void;
  onZoom: (z: number) => void;
  onToggleSnap: () => void;
  onToggleGrid: () => void;
  onToggleGuides: () => void;
}

const currentRatio = (w: number, h: number): AspectRatio | "custom" => {
  if (w === 1080 && h === 1080) return "1:1";
  if (w === 1080 && h === 1920) return "9:16";
  if (w === 1200 && h === 628) return "1.91:1";
  return "custom";
};

export function EditorTopBar({
  designWidth,
  designHeight,
  selected,
  primary,
  canUndo,
  canRedo,
  copiedStyle,
  zoom,
  snap,
  showGrid,
  showGuides,
  onUndo,
  onRedo,
  onPatchPrimary,
  onAlign,
  onDistribute,
  onZOrder,
  onDuplicate,
  onDelete,
  onToggleLock,
  onCopyStyle,
  onPasteStyle,
  onResizeCanvas,
  onZoom,
  onToggleSnap,
  onToggleGrid,
  onToggleGuides,
}: EditorTopBarProps) {
  const { t } = useTranslation();
  const [showPositionMenu, setShowPositionMenu] = useState(false);
  const [showShortcuts, setShowShortcuts] = useState(false);

  const anyLocked = selected.some((l) => l.locked);
  const ratio = currentRatio(designWidth, designHeight);

  return (
    <div className="relative flex flex-wrap items-center justify-between gap-2 border-b border-line bg-white px-3 py-1.5 text-xs">
      {/* Undo / Redo + Contextual Properties */}
      <div className="flex flex-wrap items-center gap-1.5">
        <div className="flex items-center gap-0.5 border-r border-line pr-2">
          <button
            type="button"
            disabled={!canUndo}
            onClick={onUndo}
            title={`${t("posters.designer.undo")} (Ctrl+Z)`}
            className="rounded p-1.5 text-ink hover:bg-surface disabled:opacity-35"
          >
            <Undo2 className="size-3.5" />
          </button>
          <button
            type="button"
            disabled={!canRedo}
            onClick={onRedo}
            title={`${t("posters.designer.redo")} (Ctrl+Y)`}
            className="rounded p-1.5 text-ink hover:bg-surface disabled:opacity-35"
          >
            <Redo2 className="size-3.5" />
          </button>
        </div>

        {/* Multi-select quick actions */}
        {selected.length > 1 && (
          <div className="flex items-center gap-1">
            <span className="rounded-full bg-brand-soft px-2 py-0.5 text-[11px] font-semibold text-brand">
              {t("posters.designer.selectedCount", { count: selected.length })}
            </span>
            <button type="button" onClick={() => onAlign("left")} title={t("posters.designer.alignLeft")} className="rounded p-1.5 hover:bg-surface">
              <AlignLeft className="size-3.5" />
            </button>
            <button type="button" onClick={() => onAlign("center")} title={t("posters.designer.alignCenter")} className="rounded p-1.5 hover:bg-surface">
              <AlignHorizontalJustifyCenter className="size-3.5" />
            </button>
            <button type="button" onClick={() => onAlign("right")} title={t("posters.designer.alignRight")} className="rounded p-1.5 hover:bg-surface">
              <AlignRight className="size-3.5" />
            </button>
            <button type="button" onClick={() => onAlign("middle")} title={t("posters.designer.alignMiddle")} className="rounded p-1.5 hover:bg-surface">
              <AlignVerticalJustifyCenter className="size-3.5" />
            </button>
            {selected.length >= 3 && (
              <>
                <button
                  type="button"
                  onClick={() => onDistribute("horizontal")}
                  className="rounded border border-line px-1.5 py-0.5 text-[11px] font-medium hover:bg-surface"
                >
                  {t("posters.designer.distH")}
                </button>
                <button
                  type="button"
                  onClick={() => onDistribute("vertical")}
                  className="rounded border border-line px-1.5 py-0.5 text-[11px] font-medium hover:bg-surface"
                >
                  {t("posters.designer.distV")}
                </button>
              </>
            )}
          </div>
        )}

        {/* Single text quick toolbar */}
        {selected.length === 1 && primary?.kind === "text" && (
          <div className="flex flex-wrap items-center gap-1">
            <select
              aria-label={t("posters.designer.font")}
              value={primary.fontFamily}
              onChange={(e) => onPatchPrimary({ fontFamily: e.target.value })}
              className="h-7 max-w-[130px] rounded border border-line bg-white px-1.5 text-[11px] font-medium text-ink"
            >
              {FONTS.map((f) => (
                <option key={f.family} value={f.family}>{f.label}</option>
              ))}
            </select>
            <div className="flex items-center rounded border border-line">
              <button
                type="button"
                aria-label="Decrease font size"
                onClick={() => onPatchPrimary({ fontSize: Math.max(10, primary.fontSize - 2) })}
                className="px-1.5 py-1 hover:bg-surface"
              >
                <Minus className="size-3" />
              </button>
              <input
                aria-label={t("posters.designer.size")}
                type="number"
                min={10}
                max={320}
                value={Math.round(primary.fontSize)}
                onChange={(e) => onPatchPrimary({ fontSize: Math.max(10, Math.min(320, Number(e.target.value) || 16)) })}
                className="w-10 bg-transparent text-center text-[11px] font-semibold focus:outline-none"
              />
              <button
                type="button"
                aria-label="Increase font size"
                onClick={() => onPatchPrimary({ fontSize: Math.min(320, primary.fontSize + 2) })}
                className="px-1.5 py-1 hover:bg-surface"
              >
                <Plus className="size-3" />
              </button>
            </div>
            <label title={t("posters.designer.colour")} className="flex h-7 cursor-pointer items-center rounded border border-line px-1">
              <input
                type="color"
                value={primary.color}
                onChange={(e) => onPatchPrimary({ color: e.target.value })}
                className="size-4 cursor-pointer rounded border-0 bg-transparent p-0"
              />
            </label>
            <button
              type="button"
              onClick={() => onPatchPrimary({ fontWeight: primary.fontWeight >= 700 ? 400 : 700 })}
              title={t("posters.designer.bold")}
              className={`rounded p-1.5 ${primary.fontWeight >= 700 ? "bg-brand-soft text-brand" : "hover:bg-surface"}`}
            >
              <Bold className="size-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onPatchPrimary({ italic: !primary.italic })}
              title={t("posters.designer.italic")}
              className={`rounded p-1.5 ${primary.italic ? "bg-brand-soft text-brand" : "hover:bg-surface"}`}
            >
              <Italic className="size-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onPatchPrimary({ underline: !primary.underline })}
              title={t("posters.designer.underline")}
              className={`rounded p-1.5 ${primary.underline ? "bg-brand-soft text-brand" : "hover:bg-surface"}`}
            >
              <Underline className="size-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onPatchPrimary({ uppercase: !primary.uppercase })}
              title={t("posters.designer.uppercase")}
              className={`rounded px-1.5 py-1 text-[11px] font-bold ${primary.uppercase ? "bg-brand-soft text-brand" : "hover:bg-surface"}`}
            >
              AA
            </button>
            <div className="flex items-center rounded border border-line p-0.5">
              {(["left", "center", "right"] as const).map((al) => {
                const Icon = al === "left" ? AlignLeft : al === "center" ? AlignCenter : AlignRight;
                return (
                  <button
                    key={al}
                    type="button"
                    onClick={() => onPatchPrimary({ align: al } as Partial<TextLayer>)}
                    className={`rounded p-1 ${(primary.align === al) ? "bg-surface text-ink" : "text-muted hover:text-ink"}`}
                  >
                    <Icon className="size-3" />
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              onClick={() => onPatchPrimary({ bgFill: primary.bgFill ? null : "#111827", color: primary.bgFill ? primary.color : "#ffffff", bgPadding: primary.bgPadding ?? 14, bgRadius: primary.bgRadius ?? 28 })}
              className={`rounded border px-2 py-1 text-[11px] font-semibold ${primary.bgFill ? "border-brand bg-brand-soft text-brand" : "border-line hover:bg-surface"}`}
            >
              {t("posters.designer.textPill")}
            </button>
          </div>
        )}

        {/* Single shape quick toolbar */}
        {selected.length === 1 && primary?.kind === "shape" && (
          <div className="flex items-center gap-1.5">
            {primary.shape !== "line" && (
              <label className="flex h-7 cursor-pointer items-center gap-1 rounded border border-line px-1.5" title={t("posters.designer.fill")}>
                <span className="text-[10px] text-muted">{t("posters.designer.fill")}</span>
                <input
                  type="color"
                  value={primary.fill ?? "#ffffff"}
                  onChange={(e) => onPatchPrimary({ fill: e.target.value })}
                  className="size-4 cursor-pointer border-0 bg-transparent p-0"
                />
              </label>
            )}
            <label className="flex h-7 cursor-pointer items-center gap-1 rounded border border-line px-1.5" title={t("posters.designer.stroke")}>
              <span className="text-[10px] text-muted">{t("posters.designer.stroke")}</span>
              <input
                type="color"
                value={primary.stroke ?? "#000000"}
                onChange={(e) => onPatchPrimary({ stroke: e.target.value, strokeWidth: primary.strokeWidth || 2 })}
                className="size-4 cursor-pointer border-0 bg-transparent p-0"
              />
            </label>
          </div>
        )}

        {/* Single image quick toolbar */}
        {selected.length === 1 && primary?.kind === "image" && (
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => onPatchPrimary({ flipX: !primary.flipX })}
              title={t("posters.designer.flipH")}
              className={`rounded border px-1.5 py-1 text-[11px] ${primary.flipX ? "border-brand bg-brand-soft text-brand" : "border-line hover:bg-surface"}`}
            >
              <FlipHorizontal2 className="size-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onPatchPrimary({ flipY: !primary.flipY })}
              title={t("posters.designer.flipV")}
              className={`rounded border px-1.5 py-1 text-[11px] ${primary.flipY ? "border-brand bg-brand-soft text-brand" : "border-line hover:bg-surface"}`}
            >
              <FlipVertical2 className="size-3.5" />
            </button>
            <select
              aria-label={t("posters.designer.imageMask")}
              value={primary.clipMask ?? "none"}
              onChange={(e) => onPatchPrimary({ clipMask: e.target.value as typeof primary.clipMask })}
              className="h-7 rounded border border-line bg-white px-1.5 text-[11px]"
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
        )}

        {/* Nothing selected -> Magic Resize ratios */}
        {selected.length === 0 && (
          <div className="flex items-center gap-1">
            <span className="text-[11px] font-medium text-muted">{t("posters.designer.magicResize")}:</span>
            {(["1:1", "9:16", "1.91:1"] as AspectRatio[]).map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => onResizeCanvas(r)}
                className={`rounded px-2 py-1 text-[11px] font-semibold transition ${
                  ratio === r ? "bg-brand text-white" : "bg-surface text-ink hover:bg-surface-alt"
                }`}
              >
                {r}
              </button>
            ))}
          </div>
        )}

        {/* Shared Selection Tools: Position dropdown, Copy/Paste style, Duplicate, Lock, Delete */}
        {selected.length > 0 && (
          <div className="relative flex items-center gap-0.5 border-l border-line pl-1.5">
            <button
              type="button"
              onClick={() => setShowPositionMenu((v) => !v)}
              className="inline-flex items-center gap-1 rounded border border-line px-2 py-1 text-[11px] font-medium hover:bg-surface"
            >
              <Layers className="size-3" />
              {t("posters.designer.positionBtn")}
            </button>
            {showPositionMenu && (
              <div
                className="absolute left-0 top-full z-30 mt-1 w-56 rounded-lg border border-line bg-white p-2.5 shadow-xl"
                onMouseLeave={() => setShowPositionMenu(false)}
              >
                <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-muted">{t("posters.designer.alignCanvas")}</p>
                <div className="grid grid-cols-3 gap-1">
                  {(["left", "center", "right", "top", "middle", "bottom"] as AlignTarget[]).map((tgt) => (
                    <button
                      key={tgt}
                      type="button"
                      onClick={() => { onAlign(tgt); setShowPositionMenu(false); }}
                      className="rounded border border-line px-1.5 py-1 text-[11px] capitalize hover:bg-surface"
                    >
                      {t(`posters.designer.align_${tgt}`)}
                    </button>
                  ))}
                </div>
                <p className="mb-1.5 mt-2.5 text-[10px] font-semibold uppercase tracking-wide text-muted">{t("posters.designer.orderTitle")}</p>
                <div className="grid grid-cols-2 gap-1">
                  <button type="button" onClick={() => { onZOrder("front"); setShowPositionMenu(false); }} className="inline-flex items-center gap-1 rounded border border-line px-2 py-1 text-[11px] hover:bg-surface">
                    <ArrowUpToLine className="size-3" /> {t("posters.designer.toFront")}
                  </button>
                  <button type="button" onClick={() => { onZOrder("back"); setShowPositionMenu(false); }} className="inline-flex items-center gap-1 rounded border border-line px-2 py-1 text-[11px] hover:bg-surface">
                    <ArrowDownToLine className="size-3" /> {t("posters.designer.toBack")}
                  </button>
                  <button type="button" onClick={() => { onZOrder("forward"); setShowPositionMenu(false); }} className="rounded border border-line px-2 py-1 text-[11px] hover:bg-surface">
                    {t("posters.designer.forward")}
                  </button>
                  <button type="button" onClick={() => { onZOrder("backward"); setShowPositionMenu(false); }} className="rounded border border-line px-2 py-1 text-[11px] hover:bg-surface">
                    {t("posters.designer.backward")}
                  </button>
                </div>
              </div>
            )}

            {selected.length === 1 && (
              <button
                type="button"
                onClick={onCopyStyle}
                title={t("posters.designer.copyStyle")}
                className="rounded p-1.5 text-ink hover:bg-surface"
              >
                <Paintbrush className="size-3.5" />
              </button>
            )}
            {copiedStyle && (
              <button
                type="button"
                onClick={onPasteStyle}
                className="inline-flex items-center gap-1 rounded bg-brand-soft px-1.5 py-1 text-[11px] font-semibold text-brand"
              >
                <Check className="size-3" /> {t("posters.designer.pasteStyle")}
              </button>
            )}
            <button type="button" onClick={onDuplicate} title={`${t("posters.designer.duplicate")} (Ctrl+D)`} className="rounded p-1.5 hover:bg-surface">
              <Copy className="size-3.5" />
            </button>
            <button
              type="button"
              onClick={onToggleLock}
              title={anyLocked ? t("posters.designer.unlock") : t("posters.designer.lock")}
              className={`rounded p-1.5 ${anyLocked ? "bg-amber-50 text-amber-700" : "hover:bg-surface"}`}
            >
              {anyLocked ? <Lock className="size-3.5" /> : <Unlock className="size-3.5" />}
            </button>
            <button type="button" onClick={onDelete} title={t("posters.designer.delete")} className="rounded p-1.5 text-red-600 hover:bg-red-50">
              <Trash2 className="size-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Right Canvas Controls: Snap, Grid, Safe Guides, Zoom, Shortcuts */}
      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={onToggleSnap}
          title={t("posters.designer.snapToggle")}
          className={`inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium ${snap ? "bg-brand-soft text-brand" : "text-muted hover:bg-surface"}`}
        >
          <Magnet className="size-3.5" />
          <span className="hidden sm:inline">{t("posters.designer.snap")}</span>
        </button>
        <button
          type="button"
          onClick={onToggleGrid}
          title={t("posters.designer.gridToggle")}
          className={`inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium ${showGrid ? "bg-brand-soft text-brand" : "text-muted hover:bg-surface"}`}
        >
          <Grid3x3 className="size-3.5" />
        </button>
        <button
          type="button"
          onClick={onToggleGuides}
          title={t("posters.studio.guides")}
          className={`inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium ${showGuides ? "bg-brand-soft text-brand" : "text-muted hover:bg-surface"}`}
        >
          <RectangleHorizontal className="size-3.5" />
        </button>

        <div className="ml-1 flex items-center gap-0.5 rounded-md border border-line bg-surface px-1 py-0.5">
          <button type="button" onClick={() => onZoom(Math.max(0.25, +(zoom - 0.15).toFixed(2)))} title={t("posters.designer.zoomOut")} className="rounded p-1 hover:bg-white">
            <Minus className="size-3" />
          </button>
          <span className="min-w-[40px] text-center text-[11px] font-semibold tabular-nums">{Math.round(zoom * 100)}%</span>
          <button type="button" onClick={() => onZoom(Math.min(2.5, +(zoom + 0.15).toFixed(2)))} title={t("posters.designer.zoomIn")} className="rounded p-1 hover:bg-white">
            <Plus className="size-3" />
          </button>
          <button type="button" onClick={() => onZoom(0.62)} title={t("posters.designer.fit")} className="rounded p-1 text-muted hover:bg-white hover:text-ink">
            <Maximize2 className="size-3" />
          </button>
        </div>

        <button
          type="button"
          onClick={() => setShowShortcuts((v) => !v)}
          title={t("posters.designer.shortcutsTitle")}
          className="rounded p-1.5 text-muted hover:bg-surface hover:text-ink"
        >
          <HelpCircle className="size-3.5" />
        </button>
        {showShortcuts && (
          <div className="absolute right-3 top-full z-30 mt-1 w-72 rounded-lg border border-line bg-white p-3 text-[11px] shadow-xl">
            <p className="mb-2 font-semibold text-ink">{t("posters.designer.shortcutsTitle")}</p>
            <p className="leading-relaxed text-muted">{t("posters.designer.shortcuts")}</p>
          </div>
        )}
      </div>
    </div>
  );
}
