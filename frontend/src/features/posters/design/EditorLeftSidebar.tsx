import {
  ArrowDown,
  ArrowUp,
  Briefcase,
  Eye,
  EyeOff,
  ImagePlus,
  Layers,
  LayoutTemplate,
  Lock,
  Palette,
  QrCode,
  Search,
  Shapes,
  Sparkles,
  Trash2,
  Type,
  Unlock,
} from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { MOTIF_OPTIONS } from "../motifs";
import { withTextHeight } from "./measure";
import {
  CANVA_LAYOUTS,
  LUXURY_PALETTES,
  TEXT_LOCKUPS,
  brandPaletteFromContext,
  type BrandKitContext,
  type CanvaLayoutTemplate,
  type ColorPalettePreset,
} from "./presets";
import { DesignSvg } from "./render";
import {
  nextId,
  type Background,
  type BackgroundPattern,
  type Design,
  type EmblemLayer,
  type ImageLayer,
  type Layer,
  type PatternKind,
  type QrLayer,
  type ShapeLayer,
  type TextLayer,
} from "./types";

export type LeftTab = "layouts" | "elements" | "text" | "brand" | "uploads" | "background" | "layers";

interface EditorLeftSidebarProps {
  tab: LeftTab;
  onTabChange: (tab: LeftTab) => void;
  defaultLayoutCat?: "all" | "offer" | "festival";
  design: Design;
  brand: BrandKitContext;
  palette: string[];
  uploads: string[];
  selectedIds: string[];
  onApplyLayout: (layout: CanvaLayoutTemplate) => void;
  onAddLayers: (layers: Layer[]) => void;
  onAddTextPreset: (kind: "heading" | "sub" | "body") => void;
  onAddPhoto: (src: string, asBackdrop?: boolean) => void;
  onUploadFile: (file?: File, asBackdrop?: boolean) => void;
  onSetBackground: (bg: Background) => void;
  onApplyPalette: (p: ColorPalettePreset) => void;
  onSelectIds: (ids: string[]) => void;
  onRenameLayer: (id: string, name: string) => void;
  onToggleHidden: (id: string) => void;
  onToggleLock: (id: string) => void;
  onMoveLayer: (idx: number, dir: -1 | 1) => void;
  onDeleteLayer: (id: string) => void;
}

const ELEMENT_SHAPES: {
  id: string;
  labelKey: string;
  layer: (cx: number, cy: number, accent: string, textCol: string) => Omit<ShapeLayer, "id">;
  preview: ReactNode;
}[] = [
  {
    id: "rect",
    labelKey: "shape_rect",
    layer: (cx, cy, accent) => ({ kind: "shape", name: "Rectangle", shape: "rect", x: cx - 140, y: cy - 90, w: 280, h: 180, rotation: 0, opacity: 1, fill: accent, stroke: null, strokeWidth: 0, radius: 0 }),
    preview: <div className="h-6 w-8 bg-current" />,
  },
  {
    id: "rounded",
    labelKey: "shape_rounded",
    layer: (cx, cy, accent) => ({ kind: "shape", name: "Rounded card", shape: "rect", x: cx - 160, y: cy - 90, w: 320, h: 180, rotation: 0, opacity: 1, fill: accent, stroke: null, strokeWidth: 0, radius: 24 }),
    preview: <div className="h-6 w-8 rounded-md bg-current" />,
  },
  {
    id: "pill",
    labelKey: "shape_pill",
    layer: (cx, cy, accent) => ({ kind: "shape", name: "Pill", shape: "pill", x: cx - 150, y: cy - 42, w: 300, h: 84, rotation: 0, opacity: 1, fill: accent, stroke: null, strokeWidth: 0, radius: 42 }),
    preview: <div className="h-5 w-9 rounded-full bg-current" />,
  },
  {
    id: "outline",
    labelKey: "shape_outline",
    layer: (cx, cy, _accent, textCol) => ({ kind: "shape", name: "Frame box", shape: "rect", x: cx - 160, y: cy - 110, w: 320, h: 220, rotation: 0, opacity: 0.7, fill: null, stroke: textCol, strokeWidth: 3, radius: 0 }),
    preview: <div className="h-6 w-8 border-2 border-current" />,
  },
  {
    id: "ellipse",
    labelKey: "shape_ellipse",
    layer: (cx, cy, accent) => ({ kind: "shape", name: "Circle", shape: "ellipse", x: cx - 110, y: cy - 110, w: 220, h: 220, rotation: 0, opacity: 1, fill: accent, stroke: null, strokeWidth: 0, radius: 0 }),
    preview: <div className="size-6 rounded-full bg-current" />,
  },
  {
    id: "ring",
    labelKey: "shape_ring",
    layer: (cx, cy, accent) => ({ kind: "shape", name: "Ring", shape: "ellipse", x: cx - 115, y: cy - 115, w: 230, h: 230, rotation: 0, opacity: 0.8, fill: null, stroke: accent, strokeWidth: 4, radius: 0 }),
    preview: <div className="size-6 rounded-full border-2 border-current" />,
  },
  {
    id: "star",
    labelKey: "shape_star",
    layer: (cx, cy, accent) => ({ kind: "shape", name: "Star", shape: "star", x: cx - 100, y: cy - 100, w: 200, h: 200, rotation: 0, opacity: 1, fill: accent, stroke: null, strokeWidth: 0, radius: 0, points: 5, innerRatio: 0.44 }),
    preview: <Sparkles className="size-6" />,
  },
  {
    id: "burst",
    labelKey: "shape_burst",
    layer: (cx, cy, accent) => ({ kind: "shape", name: "Sale seal", shape: "burst", x: cx - 110, y: cy - 110, w: 220, h: 220, rotation: 0, opacity: 1, fill: accent, stroke: "#ffffff", strokeWidth: 3, radius: 0, points: 16, innerRatio: 0.8 }),
    preview: (
      <svg viewBox="0 0 24 24" className="size-6 fill-current">
        <polygon points="12,1 14.8,4.6 19.3,3.5 19.8,8.1 23.6,10.8 21.4,14.8 23.1,19.1 18.8,20.7 17.5,24 12,21.5 6.5,24 5.2,20.7 0.9,19.1 2.6,14.8 0.4,10.8 4.2,8.1 4.7,3.5 9.2,4.6" />
      </svg>
    ),
  },
  {
    id: "arch",
    labelKey: "shape_arch",
    layer: (cx, cy, accent) => ({ kind: "shape", name: "Arch frame", shape: "arch", x: cx - 120, y: cy - 150, w: 240, h: 300, rotation: 0, opacity: 0.35, fill: accent, stroke: accent, strokeWidth: 2, radius: 0 }),
    preview: <div className="h-7 w-6 rounded-t-full border-2 border-current bg-current/25" />,
  },
  {
    id: "polygon",
    labelKey: "shape_hexagon",
    layer: (cx, cy, accent) => ({ kind: "shape", name: "Hexagon", shape: "polygon", x: cx - 105, y: cy - 105, w: 210, h: 210, rotation: 0, opacity: 1, fill: accent, stroke: null, strokeWidth: 0, radius: 0, sides: 6 }),
    preview: (
      <svg viewBox="0 0 24 24" className="size-6 fill-current">
        <polygon points="12,2 21,7 21,17 12,22 3,17 3,7" />
      </svg>
    ),
  },
  {
    id: "triangle",
    labelKey: "shape_triangle",
    layer: (cx, cy, accent) => ({ kind: "shape", name: "Triangle", shape: "polygon", x: cx - 105, y: cy - 95, w: 210, h: 190, rotation: 0, opacity: 1, fill: accent, stroke: null, strokeWidth: 0, radius: 0, sides: 3 }),
    preview: (
      <svg viewBox="0 0 24 24" className="size-6 fill-current">
        <polygon points="12,3 22,20 2,20" />
      </svg>
    ),
  },
  {
    id: "diamond",
    labelKey: "shape_diamond",
    layer: (cx, cy, accent) => ({ kind: "shape", name: "Diamond", shape: "diamond", x: cx - 95, y: cy - 95, w: 190, h: 190, rotation: 0, opacity: 1, fill: accent, stroke: null, strokeWidth: 0, radius: 0 }),
    preview: <div className="size-5 rotate-45 bg-current" />,
  },
  {
    id: "arrow",
    labelKey: "shape_arrow",
    layer: (cx, cy, accent) => ({ kind: "shape", name: "Arrow", shape: "arrow", x: cx - 140, y: cy - 40, w: 280, h: 80, rotation: 0, opacity: 1, fill: accent, stroke: null, strokeWidth: 0, radius: 0 }),
    preview: <span className="text-lg font-bold">→</span>,
  },
  {
    id: "heart",
    labelKey: "shape_heart",
    layer: (cx, cy, accent) => ({ kind: "shape", name: "Heart", shape: "heart", x: cx - 90, y: cy - 80, w: 180, h: 160, rotation: 0, opacity: 1, fill: accent, stroke: null, strokeWidth: 0, radius: 0 }),
    preview: <span className="text-base">♥</span>,
  },
  {
    id: "line",
    labelKey: "shape_line",
    layer: (cx, cy, accent) => ({ kind: "shape", name: "Line", shape: "line", x: cx - 170, y: cy - 10, w: 340, h: 20, rotation: 0, opacity: 0.75, fill: null, stroke: accent, strokeWidth: 3, radius: 0 }),
    preview: <div className="h-0.5 w-8 bg-current" />,
  },
  {
    id: "dashed",
    labelKey: "shape_dashed",
    layer: (cx, cy, accent) => ({ kind: "shape", name: "Dashed line", shape: "line", x: cx - 170, y: cy - 10, w: 340, h: 20, rotation: 0, opacity: 0.75, fill: null, stroke: accent, strokeWidth: 3, strokeDash: "dashed", radius: 0 }),
    preview: <div className="h-0 w-8 border-t-2 border-dashed border-current" />,
  },
];

export function EditorLeftSidebar({
  tab,
  onTabChange,
  defaultLayoutCat = "all",
  design,
  brand,
  palette,
  uploads,
  selectedIds,
  onApplyLayout,
  onAddLayers,
  onAddTextPreset,
  onAddPhoto,
  onUploadFile,
  onSetBackground,
  onApplyPalette,
  onSelectIds,
  onRenameLayer,
  onToggleHidden,
  onToggleLock,
  onMoveLayer,
  onDeleteLayer,
}: EditorLeftSidebarProps) {
  const { t } = useTranslation();
  const [elementSearch, setElementSearch] = useState("");
  const [layoutCat, setLayoutCat] = useState<"all" | "offer" | "festival">(defaultLayoutCat);
  const [layoutSearch, setLayoutSearch] = useState("");
  const [qrValue, setQrValue] = useState(brand.website ? (brand.website.startsWith("http") ? brand.website : `https://sharperp.in${brand.website.startsWith("/") ? "" : "/"}${brand.website}`) : "https://sharperp.in");
  const [qrLabel, setQrLabel] = useState("SCAN SHOP");
  const [editingLayerId, setEditingLayerId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState("");

  const cx = Math.round(design.width / 2);
  const cy = Math.round(design.height / 2);
  const accentCol = palette[2] || brand.accentColor || "#b91c1c";
  const secondaryCol = palette[3] || palette[2] || "#d97706";
  const textCol = palette[1] || "#1c1917";

  const filteredShapes = useMemo(() => {
    const q = elementSearch.trim().toLowerCase();
    if (!q) return ELEMENT_SHAPES;
    return ELEMENT_SHAPES.filter((s) => s.id.includes(q) || t(`posters.designer.${s.labelKey}`).toLowerCase().includes(q));
  }, [elementSearch, t]);

  const filteredMotifs = useMemo(() => {
    const q = elementSearch.trim().toLowerCase();
    if (!q) return MOTIF_OPTIONS;
    return MOTIF_OPTIONS.filter((m) => m.label.toLowerCase().includes(q) || m.key.includes(q));
  }, [elementSearch]);

  const filteredLayouts = useMemo(() => {
    const q = layoutSearch.trim().toLowerCase();
    return CANVA_LAYOUTS.filter((l) => {
      if (layoutCat !== "all" && l.category !== layoutCat) return false;
      if (!q) return true;
      return l.name.toLowerCase().includes(q) || l.tag.toLowerCase().includes(q);
    });
  }, [layoutCat, layoutSearch]);

  const addQrLayer = () => {
    const size = Math.round(Math.min(design.width, design.height) * 0.2);
    const layer: QrLayer = {
      id: nextId("q"),
      kind: "qr",
      name: qrLabel ? `QR · ${qrLabel}` : "QR Code",
      x: cx - Math.round(size / 2),
      y: cy - Math.round(size / 2),
      w: size,
      h: size,
      rotation: 0,
      opacity: 1,
      value: qrValue.trim() || "https://sharperp.in",
      fgColor: "#111827",
      bgColor: "#ffffff",
      radius: 14,
      roundedModules: true,
      label: qrLabel.trim() || undefined,
    };
    onAddLayers([layer]);
  };

  const addBrandText = (label: string, text: string, fontSize = 32, bold = true) => {
    if (!text.trim()) return;
    const layer: TextLayer = withTextHeight({
      id: nextId("t"),
      kind: "text",
      name: label,
      x: Math.round(design.width * 0.14),
      y: cy - 30,
      w: Math.round(design.width * 0.72),
      h: 48,
      rotation: 0,
      opacity: 1,
      text,
      fontFamily: "Inter",
      fontSize,
      fontWeight: bold ? 700 : 400,
      italic: false,
      underline: false,
      uppercase: false,
      letterSpacing: bold ? 1 : 0,
      lineHeight: 1.3,
      align: "center",
      color: textCol,
    });
    onAddLayers([layer]);
  };

  const navItems: { id: LeftTab; label: string; icon: ReactNode }[] = [
    { id: "layouts", label: t("posters.designer.tab_layouts"), icon: <LayoutTemplate className="size-4" /> },
    { id: "elements", label: t("posters.designer.tab_elements"), icon: <Shapes className="size-4" /> },
    { id: "text", label: t("posters.designer.tab_text"), icon: <Type className="size-4" /> },
    { id: "brand", label: t("posters.designer.tab_brand"), icon: <Briefcase className="size-4" /> },
    { id: "uploads", label: t("posters.designer.tab_uploads"), icon: <ImagePlus className="size-4" /> },
    { id: "background", label: t("posters.designer.tab_background"), icon: <Palette className="size-4" /> },
    { id: "layers", label: `${t("posters.designer.tab_layers")}`, icon: <Layers className="size-4" /> },
  ];

  const brandPal = brandPaletteFromContext(brand);

  return (
    <aside className="flex w-[280px] shrink-0 overflow-hidden border-r border-line bg-white">
      {/* Canva-style vertical icon rail */}
      <nav className="flex w-[64px] shrink-0 flex-col gap-1 border-r border-line bg-surface p-1.5" aria-label="Designer tools">
        {navItems.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => onTabChange(item.id)}
            className={`relative flex flex-col items-center gap-1 rounded-lg px-1 py-2 text-[10px] font-medium transition ${
              tab === item.id ? "bg-white text-brand shadow-sm ring-1 ring-line" : "text-muted hover:bg-white/70 hover:text-ink"
            }`}
          >
            {item.icon}
            <span className="truncate max-w-full leading-tight">{item.label}</span>
            {item.id === "layers" && (
              <span className="absolute right-1 top-1 rounded-full bg-surface-alt px-1 text-[9px] font-bold text-ink">
                {design.layers.length}
              </span>
            )}
          </button>
        ))}
      </nav>

      {/* Drawer Content */}
      <div className="flex-1 space-y-3 overflow-y-auto p-3 text-xs">
        {/* 1. LAYOUTS / TEMPLATES */}
        {tab === "layouts" && (
          <div className="space-y-2.5">
            <div>
              <p className="font-semibold text-ink">{t("posters.designer.layoutsTitle")}</p>
              <p className="text-[11px] text-muted">{t("posters.designer.layoutsHint")}</p>
            </div>
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2 size-3.5 text-muted" />
              <input
                type="text"
                value={layoutSearch}
                onChange={(e) => setLayoutSearch(e.target.value)}
                placeholder={t("posters.designer.searchLayouts")}
                className="h-7 w-full rounded-md border border-line bg-surface pl-8 pr-2 text-[11px] focus:border-brand focus:bg-white focus:outline-none"
              />
            </div>
            <div className="grid grid-cols-3 gap-1 rounded-md border border-line bg-surface p-0.5">
              {(["all", "offer", "festival"] as const).map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setLayoutCat(cat)}
                  className={`rounded py-1 text-[10px] font-semibold transition ${
                    layoutCat === cat ? "bg-white text-brand shadow-xs" : "text-muted hover:text-ink"
                  }`}
                >
                  {t(`posters.designer.layoutCat_${cat}`)}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-2">
              {filteredLayouts.map((layout) => {
                const previewDesign = layout.build("1:1", brand);
                return (
                  <button
                    key={layout.id}
                    type="button"
                    onClick={() => onApplyLayout(layout)}
                    className="group overflow-hidden rounded-lg border border-line bg-surface text-left transition hover:border-brand hover:shadow-sm"
                  >
                    <div className="aspect-square w-full overflow-hidden bg-white">
                      <DesignSvg design={previewDesign} uid={`lay-${layout.id}`} className="block h-full w-full" />
                    </div>
                    <div className="p-1.5">
                      <p className="truncate text-[11px] font-semibold text-ink group-hover:text-brand">{layout.name}</p>
                      <span className="inline-block rounded bg-white px-1 py-0.5 text-[9px] font-semibold text-muted ring-1 ring-line">{layout.tag}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* 2. ELEMENTS: SEARCH, QR, SHAPES, FESTIVAL EMBLEMS */}
        {tab === "elements" && (
          <div className="space-y-4">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2 size-3.5 text-muted" />
              <input
                type="text"
                value={elementSearch}
                onChange={(e) => setElementSearch(e.target.value)}
                placeholder={t("posters.designer.searchElements")}
                className="h-8 w-full rounded-md border border-line bg-surface pl-8 pr-2.5 text-xs focus:border-brand focus:bg-white focus:outline-none"
              />
            </div>

            {/* QR Generator Widget */}
            <div className="space-y-2 rounded-lg border border-line bg-surface/60 p-2.5">
              <div className="flex items-center gap-1.5 font-semibold text-ink">
                <QrCode className="size-3.5 text-brand" />
                <span>{t("posters.designer.qrTitle")}</span>
              </div>
              <input
                type="text"
                value={qrValue}
                onChange={(e) => setQrValue(e.target.value)}
                placeholder="https://... or upi://pay?pa=..."
                className="h-7 w-full rounded border border-line bg-white px-2 text-[11px]"
              />
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={qrLabel}
                  onChange={(e) => setQrLabel(e.target.value)}
                  placeholder={t("posters.designer.qrLabelPh")}
                  className="h-7 w-24 rounded border border-line bg-white px-2 text-[11px]"
                />
                <button
                  type="button"
                  onClick={addQrLayer}
                  className="flex-1 rounded bg-brand px-2 py-1 text-[11px] font-semibold text-white hover:opacity-90"
                >
                  {t("posters.designer.addQr")}
                </button>
              </div>
            </div>

            <div>
              <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted">{t("posters.designer.shapes")}</p>
              <div className="grid grid-cols-3 gap-1.5">
                {filteredShapes.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => onAddLayers([{ ...s.layer(cx, cy, accentCol, textCol), id: nextId("s") }])}
                    className="flex flex-col items-center justify-center gap-1 rounded-lg border border-line bg-surface/60 p-2 text-ink hover:border-brand hover:bg-brand-soft/30"
                  >
                    <div className="flex h-7 items-center justify-center text-ink">{s.preview}</div>
                    <span className="truncate max-w-full text-[10px] text-muted">{t(`posters.designer.${s.labelKey}`)}</span>
                  </button>
                ))}
              </div>
            </div>

            <div>
              <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted">{t("posters.designer.emblems")}</p>
              <div className="grid grid-cols-2 gap-1.5">
                {filteredMotifs.map((m) => (
                  <button
                    key={m.key}
                    type="button"
                    onClick={() => {
                      const layer: EmblemLayer = {
                        id: nextId("e"),
                        kind: "emblem",
                        name: m.label,
                        motifKey: m.key,
                        accent: accentCol,
                        secondary: secondaryCol,
                        x: cx - 120,
                        y: cy - 120,
                        w: 240,
                        h: 240,
                        rotation: 0,
                        opacity: 1,
                      };
                      onAddLayers([layer]);
                    }}
                    className="rounded-lg border border-line bg-surface/50 px-2 py-2 text-left text-[11px] font-medium text-ink hover:border-brand hover:bg-brand-soft/30"
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* 3. TEXT & TYPOGRAPHY LOCKUPS */}
        {tab === "text" && (
          <div className="space-y-3">
            <div className="space-y-1.5">
              <button type="button" onClick={() => onAddTextPreset("heading")} className="w-full rounded-lg border border-line bg-surface/70 px-3 py-2.5 text-left text-base font-bold hover:border-brand">
                {t("posters.designer.addHeading")}
              </button>
              <button type="button" onClick={() => onAddTextPreset("sub")} className="w-full rounded-lg border border-line bg-surface/70 px-3 py-2 text-left text-sm font-semibold hover:border-brand">
                {t("posters.designer.addSubheading")}
              </button>
              <button type="button" onClick={() => onAddTextPreset("body")} className="w-full rounded-lg border border-line bg-surface/70 px-3 py-2 text-left text-xs hover:border-brand">
                {t("posters.designer.addBody")}
              </button>
            </div>

            <div>
              <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted">{t("posters.designer.lockupsTitle")}</p>
              <div className="space-y-1.5">
                {TEXT_LOCKUPS.map((lk) => (
                  <button
                    key={lk.id}
                    type="button"
                    onClick={() => onAddLayers(lk.build(design.width, design.height, brand))}
                    className="w-full rounded-lg border border-line bg-surface/50 p-2.5 text-left transition hover:border-brand hover:bg-brand-soft/20"
                  >
                    <p className="font-semibold text-ink">{lk.name}</p>
                    <p className="text-[10px] text-muted">{lk.subLabel}</p>
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* 4. BRAND KIT */}
        {tab === "brand" && (
          <div className="space-y-3.5">
            <div>
              <p className="font-semibold text-ink">{t("posters.designer.brandKitTitle")}</p>
              <p className="text-[11px] text-muted">{t("posters.designer.brandKitHint")}</p>
            </div>

            {brand.logoUrl && (
              <button
                type="button"
                onClick={() => {
                  const layer: ImageLayer = {
                    id: nextId("i"),
                    kind: "image",
                    name: t("posters.designer.logo"),
                    src: brand.logoUrl!,
                    fit: "contain",
                    radius: 10,
                    plate: "#ffffff",
                    platePad: 10,
                    x: cx - 100,
                    y: 72,
                    w: 200,
                    h: 96,
                    rotation: 0,
                    opacity: 1,
                  };
                  onAddLayers([layer]);
                }}
                className="flex w-full items-center gap-2 rounded-lg border border-line bg-surface p-2 text-left font-semibold hover:border-brand"
              >
                <img src={brand.logoUrl} alt={brand.brandName} className="size-8 rounded bg-white object-contain p-0.5 ring-1 ring-line" />
                <span>{t("posters.designer.addLogo")}</span>
              </button>
            )}

            <div className="space-y-1">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-muted">{t("posters.designer.brandCopy")}</p>
              <div className="grid gap-1">
                {brand.brandName && (
                  <button type="button" onClick={() => addBrandText("Brand name", brand.brandName.toUpperCase(), 32, true)} className="truncate rounded border border-line px-2 py-1.5 text-left hover:bg-surface">
                    + {brand.brandName}
                  </button>
                )}
                {brand.tagline && (
                  <button type="button" onClick={() => addBrandText("Tagline", brand.tagline, 22, false)} className="truncate rounded border border-line px-2 py-1.5 text-left hover:bg-surface">
                    + {brand.tagline}
                  </button>
                )}
                {brand.phone && (
                  <button type="button" onClick={() => addBrandText("Phone", brand.phone, 22, true)} className="truncate rounded border border-line px-2 py-1.5 text-left hover:bg-surface">
                    + {brand.phone}
                  </button>
                )}
                {brand.website && (
                  <button type="button" onClick={() => addBrandText("Website", brand.website, 20, false)} className="truncate rounded border border-line px-2 py-1.5 text-left hover:bg-surface">
                    + {brand.website}
                  </button>
                )}
                {brand.address && (
                  <button type="button" onClick={() => addBrandText("Address", brand.address, 19, false)} className="truncate rounded border border-line px-2 py-1.5 text-left hover:bg-surface">
                    + {brand.address}
                  </button>
                )}
              </div>
            </div>

            <div className="space-y-1.5">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-muted">{t("posters.designer.palettesTitle")}</p>
              <div className="grid gap-1.5">
                {[brandPal, ...LUXURY_PALETTES].map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => onApplyPalette(p)}
                    className="flex items-center justify-between rounded-lg border border-line px-2 py-1.5 text-left hover:border-brand hover:bg-surface"
                  >
                    <span className="truncate text-[11px] font-medium text-ink">{p.name}</span>
                    <span className="flex shrink-0 items-center gap-0.5">
                      <span className="size-3.5 rounded-full ring-1 ring-black/10" style={{ backgroundColor: p.bgFrom }} />
                      <span className="size-3.5 rounded-full ring-1 ring-black/10" style={{ backgroundColor: p.accent }} />
                      <span className="size-3.5 rounded-full ring-1 ring-black/10" style={{ backgroundColor: p.text }} />
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* 5. UPLOADS */}
        {tab === "uploads" && (
          <div className="space-y-3">
            <label className="flex cursor-pointer items-center justify-center gap-1.5 rounded-lg border-2 border-dashed border-line bg-surface/60 px-3 py-4 font-semibold text-ink hover:border-brand">
              <ImagePlus className="size-4 text-brand" />
              {t("posters.designer.uploadPhoto")}
              <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(e) => { onUploadFile(e.target.files?.[0]); e.target.value = ""; }} />
            </label>
            <label className="flex cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-line bg-white px-3 py-2 text-[11px] font-medium text-muted hover:bg-surface">
              <ImagePlus className="size-3.5" />
              {t("posters.designer.bgPhotoAdd")}
              <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(e) => { onUploadFile(e.target.files?.[0], true); e.target.value = ""; }} />
            </label>
            <p className="text-[11px] text-muted">{t("posters.designer.uploadHint")}</p>
            {uploads.length > 0 && (
              <div className="grid grid-cols-2 gap-1.5">
                {uploads.map((src, i) => (
                  <div key={i} className="group relative overflow-hidden rounded border border-line bg-surface">
                    <button type="button" onClick={() => onAddPhoto(src, false)} className="block aspect-square w-full">
                      <img src={src} alt="" className="h-full w-full object-contain" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onAddPhoto(src, true)}
                      className="w-full border-t border-line bg-white py-0.5 text-[10px] font-medium text-muted hover:text-brand"
                    >
                      {t("posters.designer.useAsBg")}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* 6. BACKGROUND & PATTERNS */}
        {tab === "background" && (
          <BackgroundControls design={design} palette={palette} onSetBackground={onSetBackground} />
        )}

        {/* 7. LAYERS PANEL */}
        {tab === "layers" && (
          <div className="space-y-1">
            {[...design.layers].reverse().map((l, rIdx) => {
              const idx = design.layers.length - 1 - rIdx;
              const isSelected = selectedIds.includes(l.id);
              const isEditingName = editingLayerId === l.id;
              return (
                <div
                  key={l.id}
                  onClick={(e) => {
                    if (e.shiftKey) {
                      const next = isSelected ? selectedIds.filter((id) => id !== l.id) : [...selectedIds, l.id];
                      onSelectIds(next.length ? next : [l.id]);
                    } else {
                      onSelectIds([l.id]);
                    }
                  }}
                  className={`group flex cursor-pointer items-center gap-1.5 rounded-md border px-2 py-1.5 ${
                    isSelected ? "border-brand bg-brand-soft/40" : "border-transparent hover:bg-surface"
                  }`}
                >
                  <span className="w-5 shrink-0 rounded bg-surface px-1 py-0.5 text-center text-[9px] font-bold uppercase text-muted">
                    {l.kind === "text" ? "T" : l.kind === "qr" ? "QR" : l.kind === "shape" ? "S" : l.kind === "emblem" ? "✦" : "IMG"}
                  </span>
                  {isEditingName ? (
                    <input
                      autoFocus
                      value={editingName}
                      onChange={(e) => setEditingName(e.target.value)}
                      onBlur={() => { if (editingName.trim()) onRenameLayer(l.id, editingName.trim()); setEditingLayerId(null); }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") { if (editingName.trim()) onRenameLayer(l.id, editingName.trim()); setEditingLayerId(null); }
                        if (e.key === "Escape") setEditingLayerId(null);
                      }}
                      onClick={(e) => e.stopPropagation()}
                      className="min-w-0 flex-1 rounded border border-brand bg-white px-1 py-0.5 text-[11px]"
                    />
                  ) : (
                    <span
                      onDoubleClick={(e) => { e.stopPropagation(); setEditingLayerId(l.id); setEditingName(l.name); }}
                      className={`flex-1 truncate text-[11px] font-medium ${l.hidden ? "text-muted line-through" : "text-ink"}`}
                    >
                      {l.name}
                    </span>
                  )}
                  <div className="flex items-center opacity-70 group-hover:opacity-100" onClick={(e) => e.stopPropagation()}>
                    <button type="button" onClick={() => onMoveLayer(idx, 1)} className="rounded p-0.5 hover:bg-white" title={t("posters.designer.forward")}>
                      <ArrowUp className="size-3" />
                    </button>
                    <button type="button" onClick={() => onMoveLayer(idx, -1)} className="rounded p-0.5 hover:bg-white" title={t("posters.designer.backward")}>
                      <ArrowDown className="size-3" />
                    </button>
                    <button type="button" onClick={() => onToggleHidden(l.id)} className="rounded p-0.5 hover:bg-white" title={l.hidden ? t("posters.designer.show") : t("posters.designer.hide")}>
                      {l.hidden ? <EyeOff className="size-3" /> : <Eye className="size-3" />}
                    </button>
                    <button type="button" onClick={() => onToggleLock(l.id)} className="rounded p-0.5 hover:bg-white" title={l.locked ? t("posters.designer.unlock") : t("posters.designer.lock")}>
                      {l.locked ? <Lock className="size-3 text-amber-600" /> : <Unlock className="size-3" />}
                    </button>
                    <button type="button" onClick={() => onDeleteLayer(l.id)} className="rounded p-0.5 text-red-600 hover:bg-red-50" title={t("posters.designer.delete")}>
                      <Trash2 className="size-3" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </aside>
  );
}

function BackgroundControls({
  design,
  palette,
  onSetBackground,
}: {
  design: Design;
  palette: string[];
  onSetBackground: (bg: Background) => void;
}) {
  const { t } = useTranslation();
  const bg = design.background;
  const pat: BackgroundPattern = bg.pattern ?? { kind: "none", color: "#ffffff", opacity: 0.12, scale: 1 };

  const setSolid = (color: string) => onSetBackground({ type: "solid", color, pattern: bg.pattern });
  const setGrad = (patch: Partial<{ from: string; to: string; angle: number }>) => {
    const cur = bg.type === "gradient" ? bg : { type: "gradient" as const, from: bg.color, to: palette[3] || "#1c1917", angle: 145 };
    onSetBackground({ ...cur, ...patch, pattern: bg.pattern });
  };
  const setPat = (patch: Partial<BackgroundPattern>) => {
    onSetBackground({ ...bg, pattern: { ...pat, ...patch } });
  };

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-1 rounded-md border border-line bg-surface p-0.5">
        <button
          type="button"
          onClick={() => setSolid(bg.type === "solid" ? bg.color : bg.from)}
          className={`rounded py-1 font-medium ${bg.type === "solid" ? "bg-white text-ink shadow-xs" : "text-muted"}`}
        >
          {t("posters.designer.bg_solid")}
        </button>
        <button
          type="button"
          onClick={() => setGrad({})}
          className={`rounded py-1 font-medium ${bg.type === "gradient" ? "bg-white text-ink shadow-xs" : "text-muted"}`}
        >
          {t("posters.designer.bg_gradient")}
        </button>
      </div>

      {bg.type === "solid" ? (
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="font-medium text-muted">{t("posters.designer.colour")}</span>
            <input type="color" value={bg.color} onChange={(e) => setSolid(e.target.value)} className="h-7 w-12 cursor-pointer rounded border border-line p-0.5" />
          </div>
          <div className="flex flex-wrap gap-1.5">
            {[...palette, "#ffffff", "#f7f3ec", "#0f0f10", "#111827", "#3f0715", "#042f2e"].map((c, idx) => (
              <button
                key={`${c}-${idx}`}
                type="button"
                onClick={() => setSolid(c)}
                className="size-5 rounded border border-black/15"
                style={{ backgroundColor: c }}
                aria-label={c}
              />
            ))}
          </div>
        </div>
      ) : (
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-muted">{t("posters.designer.from")}</span>
            <input type="color" value={bg.from} onChange={(e) => setGrad({ from: e.target.value })} className="h-7 w-12 cursor-pointer rounded border border-line p-0.5" />
          </div>
          <div className="flex items-center justify-between">
            <span className="text-muted">{t("posters.designer.to")}</span>
            <input type="color" value={bg.to} onChange={(e) => setGrad({ to: e.target.value })} className="h-7 w-12 cursor-pointer rounded border border-line p-0.5" />
          </div>
          <div>
            <div className="flex justify-between text-[11px] text-muted">
              <span>{t("posters.designer.angle")}</span>
              <span>{bg.angle}°</span>
            </div>
            <input type="range" min={0} max={360} value={bg.angle} onChange={(e) => setGrad({ angle: Number(e.target.value) })} className="w-full accent-brand" />
          </div>
        </div>
      )}

      {/* Canva Pattern Texture Overlay */}
      <div className="space-y-2 border-t border-line pt-3">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-muted">{t("posters.designer.patternOverlay")}</p>
        <div className="grid grid-cols-3 gap-1">
          {(["none", "dots", "grid", "diagonal", "confetti"] as PatternKind[]).map((pk) => (
            <button
              key={pk}
              type="button"
              onClick={() => setPat({ kind: pk })}
              className={`rounded border px-1.5 py-1 text-[11px] capitalize ${pat.kind === pk ? "border-brand bg-brand-soft font-semibold text-brand" : "border-line hover:bg-surface"}`}
            >
              {t(`posters.designer.pattern_${pk}`)}
            </button>
          ))}
        </div>
        {pat.kind !== "none" && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-muted">{t("posters.designer.colour")}</span>
              <input type="color" value={pat.color} onChange={(e) => setPat({ color: e.target.value })} className="h-6 w-10 cursor-pointer rounded border border-line p-0.5" />
            </div>
            <div>
              <div className="flex justify-between text-[11px] text-muted">
                <span>{t("posters.designer.opacity")}</span>
                <span>{Math.round(pat.opacity * 100)}%</span>
              </div>
              <input type="range" min={0.03} max={0.5} step={0.01} value={pat.opacity} onChange={(e) => setPat({ opacity: Number(e.target.value) })} className="w-full accent-brand" />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
