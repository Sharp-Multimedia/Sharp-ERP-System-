import { useCallback, useEffect, useId, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { useTranslation } from "react-i18next";

import type { AspectRatio } from "../types";
import { EditorLeftSidebar, type LeftTab } from "./EditorLeftSidebar";
import { EditorRightInspector } from "./EditorRightInspector";
import { EditorTopBar } from "./EditorTopBar";
import { loadFont } from "./fonts";
import { resizeDesign } from "./fromTemplate";
import {
  alignLayers,
  applyCopiedStyle,
  boundingBoxOf,
  distributeLayers,
  duplicateLayers,
  extractStyle,
  moveLayersZ,
  type AlignTarget,
  type Box,
  type CopiedStyle,
  type DistributeAxis,
  type ZAction,
} from "./layerOps";
import { layoutText, withTextHeight } from "./measure";
import type { BrandKitContext, CanvaLayoutTemplate, ColorPalettePreset } from "./presets";
import { BackgroundFill, LayerNode } from "./render";
import { nextId, type Background, type Design, type ImageLayer, type Layer, type TextLayer } from "./types";

export interface DesignEditorProps {
  initial: Design;
  onChange: (d: Design) => void;
  logoUrl?: string | null;
  motifKey: string;
  /** Colours offered as quick swatches (the template's). */
  palette: string[];
  zoom: number;
  onZoom: (z: number) => void;
  /** Optional rich brand profile & copy context for Brand Kit, Lockups & QR widgets. */
  brand?: Partial<BrandKitContext>;
  /** Optional callback when Magic Resize switches aspect ratio inside Canva mode. */
  onResizeRatio?: (ratio: AspectRatio) => void;
  defaultTab?: LeftTab;
  defaultLayoutCat?: "all" | "offer" | "festival";
}

type Handle = "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w";
const HANDLES: { id: Handle; hx: number; hy: number; cursor: string }[] = [
  { id: "nw", hx: 0, hy: 0, cursor: "nwse-resize" },
  { id: "n", hx: 0.5, hy: 0, cursor: "ns-resize" },
  { id: "ne", hx: 1, hy: 0, cursor: "nesw-resize" },
  { id: "e", hx: 1, hy: 0.5, cursor: "ew-resize" },
  { id: "se", hx: 1, hy: 1, cursor: "nwse-resize" },
  { id: "s", hx: 0.5, hy: 1, cursor: "ns-resize" },
  { id: "sw", hx: 0, hy: 1, cursor: "nesw-resize" },
  { id: "w", hx: 0, hy: 0.5, cursor: "ew-resize" },
];

type Gesture =
  | { kind: "move"; startX: number; startY: number; origins: { id: string; x: number; y: number; w: number; h: number }[]; box: Box }
  | { kind: "resize"; handle: Handle; startX: number; startY: number; origin: Box; items: Layer[] }
  | { kind: "rotate"; id: string; cx: number; cy: number; startAngle: number; origRot: number }
  | { kind: "marquee"; startX: number; startY: number; curX: number; curY: number };

const SNAP_DIST = 9;
const MIN_BOX = 16;

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result || ""));
    r.onerror = rej;
    r.readAsDataURL(file);
  });
}

function fitTextLayer(l: TextLayer, prevW: number): TextLayer {
  if (l.w === prevW) return withTextHeight(l);
  const ratio = l.w / Math.max(1, prevW);
  const scaled: TextLayer = { ...l, fontSize: Math.max(10, Math.round(l.fontSize * ratio)) };
  return withTextHeight(scaled);
}

/**
 * Full-featured Canva-style freeform SVG visual editor:
 * Multi-select, marquee selection, smart layer-to-layer snapping, Magic Resize, QR generator,
 * Brand Kit, typographic lockups, filters, shadows, outlines, pills, and full keyboard workflow.
 */
export function DesignEditor({ initial, onChange, logoUrl, motifKey, palette, zoom, onZoom, brand, onResizeRatio, defaultTab = "elements", defaultLayoutCat = "all" }: DesignEditorProps) {
  const { t } = useTranslation();
  const uid = useId().replace(/:/g, "");
  const svgRef = useRef<SVGSVGElement | null>(null);

  const brandCtx: BrandKitContext = useMemo(
    () => ({
      brandName: brand?.brandName ?? "Sharp ERP",
      tagline: brand?.tagline ?? "",
      phone: brand?.phone ?? "",
      address: brand?.address ?? "",
      website: brand?.website ?? "",
      logoUrl: logoUrl ?? brand?.logoUrl ?? null,
      primaryColor: brand?.primaryColor ?? palette[2] ?? "#b91c1c",
      accentColor: brand?.accentColor ?? palette[3] ?? "#f59e0b",
      festivalName: brand?.festivalName ?? "Festival",
      headline: brand?.headline ?? "Festive Celebration",
      subheadline: brand?.subheadline ?? "",
      offerBadge: brand?.offerBadge ?? "30% OFF",
      offerText: brand?.offerText ?? "",
      ctaText: brand?.ctaText ?? "Shop Now",
      motifKey,
    }),
    [brand, logoUrl, motifKey, palette],
  );

  // History stack (up to 80 steps)
  const [hist, setHist] = useState<{ past: Design[]; present: Design; future: Design[] }>({ past: [], present: initial, future: [] });
  const design = hist.present;

  const [tab, setTab] = useState<LeftTab>(defaultTab);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [snap, setSnap] = useState(true);
  const [showGrid, setShowGrid] = useState(false);
  const [showGuides, setShowGuides] = useState(true);
  const [guides, setGuides] = useState<{ x?: number; y?: number }>({});
  const [uploads, setUploads] = useState<string[]>([]);
  const [clipboard, setClipboard] = useState<Layer[]>([]);
  const [copiedStyle, setCopiedStyle] = useState<CopiedStyle | null>(null);
  const [marquee, setMarquee] = useState<{ x: number; y: number; w: number; h: number } | null>(null);

  const gestureRef = useRef<Gesture | null>(null);
  const liveRef = useRef<Design>(design);
  liveRef.current = design;

  useEffect(() => {
    onChange(design);
  }, [design, onChange]);

  useEffect(() => {
    design.layers.forEach((l) => {
      if (l.kind === "text") void loadFont(l.fontFamily);
    });
  }, [design.layers]);

  const commit = useCallback((next: Design | ((prev: Design) => Design)) => {
    setHist((h) => {
      const resolved = typeof next === "function" ? next(h.present) : next;
      if (resolved === h.present) return h;
      return { past: [...h.past.slice(-79), h.present], present: resolved, future: [] };
    });
  }, []);

  const setLive = useCallback((next: Design) => {
    setHist((h) => ({ ...h, present: next }));
  }, []);

  const undo = useCallback(() => {
    setHist((h) => (h.past.length ? { past: h.past.slice(0, -1), present: h.past[h.past.length - 1]!, future: [h.present, ...h.future] } : h));
    setEditingId(null);
  }, []);

  const redo = useCallback(() => {
    setHist((h) => (h.future.length ? { past: [...h.past, h.present], present: h.future[0]!, future: h.future.slice(1) } : h));
    setEditingId(null);
  }, []);

  const selected = useMemo(() => {
    const idSet = new Set(selectedIds);
    return design.layers.filter((l) => idSet.has(l.id));
  }, [design.layers, selectedIds]);

  const primary = selected.length === 1 ? selected[0]! : null;
  const selBox = useMemo(() => boundingBoxOf(selected), [selected]);

  const patchLayer = useCallback(
    (id: string, patch: Partial<Layer>) => {
      if (patch.kind === undefined && "fontFamily" in patch && typeof patch.fontFamily === "string") void loadFont(patch.fontFamily);
      commit((d) => ({
        ...d,
        layers: d.layers.map((l) => {
          if (l.id !== id) return l;
          const merged = { ...l, ...patch } as Layer;
          return merged.kind === "text" ? withTextHeight(merged) : merged;
        }),
      }));
    },
    [commit],
  );

  const patchSelected = useCallback(
    (patch: Partial<Layer>) => {
      const idSet = new Set(selectedIds);
      commit((d) => ({
        ...d,
        layers: d.layers.map((l) => {
          if (!idSet.has(l.id)) return l;
          const merged = { ...l, ...patch } as Layer;
          return merged.kind === "text" ? withTextHeight(merged) : merged;
        }),
      }));
    },
    [commit, selectedIds],
  );

  const addLayers = useCallback(
    (newLayers: Layer[]) => {
      if (!newLayers.length) return;
      newLayers.forEach((l) => {
        if (l.kind === "text") void loadFont(l.fontFamily);
      });
      commit((d) => ({ ...d, layers: [...d.layers, ...newLayers] }));
      setSelectedIds(newLayers.map((l) => l.id));
    },
    [commit],
  );

  const deleteSelected = useCallback(() => {
    if (!selectedIds.length) return;
    const idSet = new Set(selectedIds);
    commit((d) => ({ ...d, layers: d.layers.filter((l) => !idSet.has(l.id) || l.locked) }));
    setSelectedIds([]);
    setEditingId(null);
  }, [commit, selectedIds]);

  const duplicateSelection = useCallback(() => {
    const res = duplicateLayers(design.layers, selectedIds);
    if (!res.newIds.length) return;
    commit((d) => ({ ...d, layers: res.layers }));
    setSelectedIds(res.newIds);
  }, [commit, design.layers, selectedIds]);

  const toggleLockSelection = useCallback(() => {
    if (!selectedIds.length) return;
    const shouldLock = !selected.every((l) => l.locked);
    patchSelected({ locked: shouldLock });
  }, [patchSelected, selected, selectedIds.length]);

  const addTextPreset = (kind: "heading" | "sub" | "body") => {
    const { width, height } = design;
    const size = kind === "heading" ? 72 : kind === "sub" ? 40 : 26;
    const text = kind === "heading" ? t("posters.designer.addHeading") : kind === "sub" ? t("posters.designer.addSubheading") : t("posters.designer.addBody");
    const layer: TextLayer = withTextHeight({
      id: nextId("t"),
      kind: "text",
      name: text,
      x: Math.round(width * 0.14),
      y: Math.round(height / 2 - size),
      w: Math.round(width * 0.72),
      h: size * 1.4,
      rotation: 0,
      opacity: 1,
      text,
      fontFamily: kind === "heading" ? "Playfair Display" : "Inter",
      fontSize: size,
      fontWeight: kind === "heading" ? 700 : 500,
      italic: false,
      underline: false,
      uppercase: false,
      letterSpacing: 0,
      lineHeight: 1.25,
      align: "center",
      color: palette[1] || "#1c1917",
    });
    addLayers([layer]);
  };

  const addPhoto = useCallback(
    (src: string, asBackground = false) => {
      const { width, height } = design;
      const layer: ImageLayer = {
        id: nextId("i"),
        kind: "image",
        name: asBackground ? t("posters.designer.bgPhoto") : t("posters.designer.photo"),
        src,
        fit: asBackground ? "cover" : "contain",
        radius: 0,
        plate: null,
        platePad: 0,
        x: asBackground ? 0 : Math.round(width * 0.25),
        y: asBackground ? 0 : Math.round(height * 0.25),
        w: asBackground ? width : Math.round(width * 0.5),
        h: asBackground ? height : Math.round(height * 0.4),
        rotation: 0,
        opacity: asBackground ? 0.55 : 1,
        locked: asBackground,
      };
      commit((d) => ({ ...d, layers: asBackground ? [layer, ...d.layers] : [...d.layers, layer] }));
      if (!asBackground) setSelectedIds([layer.id]);
    },
    [commit, design, t],
  );

  const handleUpload = async (file?: File, asBg = false) => {
    if (!file) return;
    const url = await readFileAsDataUrl(file);
    setUploads((u) => (u.includes(url) ? u : [url, ...u]));
    addPhoto(url, asBg);
  };

  const handleReplaceImage = async (file?: File) => {
    if (!file || !primary || primary.kind !== "image") return;
    const url = await readFileAsDataUrl(file);
    setUploads((u) => (u.includes(url) ? u : [url, ...u]));
    patchLayer(primary.id, { src: url });
  };

  const applyPalette = (p: ColorPalettePreset) => {
    commit((d) => ({
      ...d,
      background: {
        type: "gradient",
        from: p.bgFrom,
        to: p.bgTo,
        angle: 145,
        pattern: d.background.pattern,
      },
      layers: d.layers.map((l): Layer => {
        if (l.kind === "text") {
          const isAccent = l.uppercase || l.bgFill;
          return l.bgFill
            ? { ...l, bgFill: p.accent, color: p.dark ? "#111827" : "#ffffff" }
            : { ...l, color: isAccent ? p.accent : p.text };
        }
        if (l.kind === "emblem") return { ...l, accent: p.accent, secondary: p.secondary };
        if (l.kind === "shape") {
          return {
            ...l,
            fill: l.fill ? p.accent : null,
            stroke: l.stroke ? p.accent : null,
          };
        }
        return l;
      }),
    }));
  };

  const applyLayout = (layout: CanvaLayoutTemplate) => {
    const ratio: AspectRatio =
      design.width === 1080 && design.height === 1920 ? "9:16" : design.width === 1200 && design.height === 628 ? "1.91:1" : "1:1";
    const built = layout.build(ratio, brandCtx);
    commit(built);
    setSelectedIds([]);
  };

  const handleResizeCanvas = (ratio: AspectRatio) => {
    commit((d) => resizeDesign(d, ratio));
    onResizeRatio?.(ratio);
  };

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (editingId) return;
      const el = document.activeElement;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT")) return;
      const mod = e.ctrlKey || e.metaKey;

      if (mod && e.key.toLowerCase() === "z" && !e.shiftKey) {
        e.preventDefault();
        undo();
        return;
      }
      if ((mod && e.key.toLowerCase() === "y") || (mod && e.shiftKey && e.key.toLowerCase() === "z")) {
        e.preventDefault();
        redo();
        return;
      }
      if (mod && e.key.toLowerCase() === "a") {
        e.preventDefault();
        setSelectedIds(liveRef.current.layers.filter((l) => !l.locked && !l.hidden).map((l) => l.id));
        return;
      }
      if (mod && e.key.toLowerCase() === "c" && !e.altKey && selectedIds.length) {
        e.preventDefault();
        const idSet = new Set(selectedIds);
        setClipboard(structuredClone(liveRef.current.layers.filter((l) => idSet.has(l.id))));
        return;
      }
      if (mod && e.key.toLowerCase() === "x" && selectedIds.length) {
        e.preventDefault();
        const idSet = new Set(selectedIds);
        setClipboard(structuredClone(liveRef.current.layers.filter((l) => idSet.has(l.id))));
        deleteSelected();
        return;
      }
      if (mod && e.key.toLowerCase() === "v" && !e.altKey && clipboard.length) {
        e.preventDefault();
        const clones = clipboard.map((l) => ({ ...structuredClone(l), id: nextId(), locked: false, x: l.x + 24, y: l.y + 24 }));
        addLayers(clones);
        return;
      }
      if (mod && e.key.toLowerCase() === "d" && selectedIds.length) {
        e.preventDefault();
        duplicateSelection();
        return;
      }
      if (e.key === "Escape") {
        setSelectedIds([]);
        return;
      }
      if (!selectedIds.length) return;

      if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        deleteSelected();
        return;
      }
      if (e.key === "[" || e.key === "]") {
        e.preventDefault();
        commit((d) => ({ ...d, layers: moveLayersZ(d.layers, selectedIds, e.key === "]" ? "forward" : "backward") }));
        return;
      }
      const step = e.shiftKey ? 10 : 1;
      const moveMap: Record<string, [number, number]> = {
        ArrowLeft: [-step, 0],
        ArrowRight: [step, 0],
        ArrowUp: [0, -step],
        ArrowDown: [0, step],
      };
      const delta = moveMap[e.key];
      if (delta) {
        e.preventDefault();
        const idSet = new Set(selectedIds);
        commit((d) => ({
          ...d,
          layers: d.layers.map((l) => (idSet.has(l.id) && !l.locked ? { ...l, x: l.x + delta[0], y: l.y + delta[1] } : l)),
        }));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [addLayers, clipboard, commit, deleteSelected, duplicateSelection, editingId, redo, selectedIds, undo]);

  // SVG Pointer math
  const toCanvasPoint = (e: ReactPointerEvent | PointerEvent) => {
    const svg = svgRef.current!;
    const r = svg.getBoundingClientRect();
    return { x: ((e.clientX - r.left) * design.width) / r.width, y: ((e.clientY - r.top) * design.height) / r.height };
  };

  const snapTargets = (excludeIds: Set<string>) => {
    const xs = [0, design.width / 2, design.width];
    const ys = [0, design.height / 2, design.height];
    for (const l of liveRef.current.layers) {
      if (excludeIds.has(l.id) || l.hidden) continue;
      xs.push(l.x, l.x + l.w / 2, l.x + l.w);
      ys.push(l.y, l.y + l.h / 2, l.y + l.h);
    }
    return { xs, ys };
  };

  const findSnap = (val: number, len: number, candidates: number[]) => {
    let bestDelta = Infinity;
    let bestLine: number | undefined;
    for (const anchor of [val, val + len / 2, val + len]) {
      for (const c of candidates) {
        const diff = c - anchor;
        if (Math.abs(diff) < SNAP_DIST && Math.abs(diff) < Math.abs(bestDelta)) {
          bestDelta = diff;
          bestLine = c;
        }
      }
    }
    return bestDelta === Infinity ? { d: 0, line: undefined } : { d: bestDelta, line: bestLine };
  };

  const beginMove = (e: ReactPointerEvent, clickedLayer: Layer) => {
    e.stopPropagation();
    if (clickedLayer.locked) {
      setSelectedIds([clickedLayer.id]);
      return;
    }
    let activeIds = selectedIds;
    if (e.shiftKey) {
      activeIds = selectedIds.includes(clickedLayer.id) ? selectedIds.filter((id) => id !== clickedLayer.id) : [...selectedIds, clickedLayer.id];
      setSelectedIds(activeIds);
    } else if (!selectedIds.includes(clickedLayer.id)) {
      activeIds = [clickedLayer.id];
      setSelectedIds(activeIds);
    }
    const idSet = new Set(activeIds);
    const movers = design.layers.filter((l) => idSet.has(l.id) && !l.locked);
    const box = boundingBoxOf(movers);
    if (!box || !movers.length) return;
    const p = toCanvasPoint(e);
    setHist((h) => ({ past: [...h.past.slice(-79), h.present], present: h.present, future: [] }));
    gestureRef.current = {
      kind: "move",
      startX: p.x,
      startY: p.y,
      origins: movers.map((m) => ({ id: m.id, x: m.x, y: m.y, w: m.w, h: m.h })),
      box,
    };
    (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
  };

  const beginCanvasPointer = (e: ReactPointerEvent) => {
    if (editingId) setEditingId(null);
    const p = toCanvasPoint(e);
    gestureRef.current = { kind: "marquee", startX: p.x, startY: p.y, curX: p.x, curY: p.y };
    setSelectedIds([]);
  };

  const onCanvasMove = (e: ReactPointerEvent) => {
    const g = gestureRef.current;
    if (!g) return;
    const p = toCanvasPoint(e);

    if (g.kind === "marquee") {
      g.curX = p.x;
      g.curY = p.y;
      setMarquee({
        x: Math.min(g.startX, p.x),
        y: Math.min(g.startY, p.y),
        w: Math.abs(p.x - g.startX),
        h: Math.abs(p.y - g.startY),
      });
      return;
    }

    if (g.kind === "move") {
      let dx = p.x - g.startX;
      let dy = p.y - g.startY;
      let gx: number | undefined;
      let gy: number | undefined;
      if (snap) {
        const exclude = new Set(g.origins.map((o) => o.id));
        const targets = snapTargets(exclude);
        const sx = findSnap(g.box.x + dx, g.box.w, targets.xs);
        const sy = findSnap(g.box.y + dy, g.box.h, targets.ys);
        if (sx.line !== undefined) { dx += sx.d; gx = sx.line; }
        if (sy.line !== undefined) { dy += sy.d; gy = sy.line; }
      }
      setGuides({ x: gx, y: gy });
      const origMap = new Map(g.origins.map((o) => [o.id, o]));
      setLive({
        ...liveRef.current,
        layers: liveRef.current.layers.map((l) => {
          const o = origMap.get(l.id);
          return o ? { ...l, x: Math.round(o.x + dx), y: Math.round(o.y + dy) } : l;
        }),
      });
      return;
    }

    if (g.kind === "rotate") {
      const a = Math.atan2(p.y - g.cy, p.x - g.cx) * (180 / Math.PI);
      let rot = g.origRot + (a - g.startAngle);
      for (const snapDeg of [0, 45, 90, 135, 180, -45, -90, -135, -180]) {
        if (Math.abs(rot - snapDeg) < 4) { rot = snapDeg; break; }
      }
      setLive({
        ...liveRef.current,
        layers: liveRef.current.layers.map((l) => (l.id === g.id ? { ...l, rotation: Math.round(rot) } : l)),
      });
      return;
    }

    // Resize single or group bounding box
    const dx = p.x - g.startX;
    const dy = p.y - g.startY;
    const o = g.origin;
    let x = o.x;
    let y = o.y;
    let w = o.w;
    let h = o.h;
    if (g.handle.includes("e")) w = Math.max(MIN_BOX, o.w + dx);
    if (g.handle.includes("s")) h = Math.max(MIN_BOX, o.h + dy);
    if (g.handle.includes("w")) { w = Math.max(MIN_BOX, o.w - dx); x = o.x + o.w - w; }
    if (g.handle.includes("n")) { h = Math.max(MIN_BOX, o.h - dy); y = o.y + o.h - h; }

    // Keep aspect ratio for corner handles on non-single-text boxes or shift held
    const corner = g.handle.length === 2;
    const isSingleText = g.items.length === 1 && g.items[0]?.kind === "text";
    if ((corner && (!isSingleText || e.shiftKey)) || (e.shiftKey && g.items.length === 1)) {
      const aspect = o.w / Math.max(1, o.h);
      if (Math.abs(dx) >= Math.abs(dy)) h = Math.max(MIN_BOX, w / aspect);
      else w = Math.max(MIN_BOX, h * aspect);
      if (g.handle.includes("w")) x = o.x + o.w - w;
      if (g.handle.includes("n")) y = o.y + o.h - h;
    }

    const sx = w / Math.max(1, o.w);
    const sy = h / Math.max(1, o.h);
    const itemMap = new Map(g.items.map((it) => [it.id, it]));
    setLive({
      ...liveRef.current,
      layers: liveRef.current.layers.map((l) => {
        const orig = itemMap.get(l.id);
        if (!orig || orig.locked) return l;
        if (g.items.length === 1) {
          const updated = { ...orig, x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) } as Layer;
          return updated.kind === "text" ? fitTextLayer(updated, orig.w) : updated;
        }
        const nx = Math.round(x + (orig.x - o.x) * sx);
        const ny = Math.round(y + (orig.y - o.y) * sy);
        const nw = Math.max(MIN_BOX, Math.round(orig.w * sx));
        const nh = Math.max(MIN_BOX, Math.round(orig.h * sy));
        const scaled = { ...orig, x: nx, y: ny, w: nw, h: nh } as Layer;
        return scaled.kind === "text" ? fitTextLayer(scaled, orig.w) : scaled;
      }),
    });
  };

  const endGesture = () => {
    const g = gestureRef.current;
    if (g?.kind === "marquee" && marquee && (marquee.w > 6 || marquee.h > 6)) {
      const mRight = marquee.x + marquee.w;
      const mBottom = marquee.y + marquee.h;
      const hits = liveRef.current.layers
        .filter((l) => !l.hidden && !l.locked && l.x < mRight && l.x + l.w > marquee.x && l.y < mBottom && l.y + l.h > marquee.y)
        .map((l) => l.id);
      setSelectedIds(hits);
    }
    setMarquee(null);
    gestureRef.current = null;
    setGuides({});
  };

  const dispW = Math.round(design.width * zoom);
  const dispH = Math.round(design.height * zoom);
  const editingLayer = editingId ? design.layers.find((l): l is TextLayer => l.id === editingId && l.kind === "text") : null;
  const anySelectedLocked = selected.some((l) => l.locked);

  return (
    <div className="flex min-h-0 flex-1 overflow-hidden">
      {/* Left Canva Tool Drawer */}
      <EditorLeftSidebar
        tab={tab}
        onTabChange={setTab}
        defaultLayoutCat={defaultLayoutCat}
        design={design}
        brand={brandCtx}
        palette={palette}
        uploads={uploads}
        selectedIds={selectedIds}
        onApplyLayout={applyLayout}
        onAddLayers={addLayers}
        onAddTextPreset={addTextPreset}
        onAddPhoto={addPhoto}
        onUploadFile={handleUpload}
        onSetBackground={(bg: Background) => commit((d) => ({ ...d, background: bg }))}
        onApplyPalette={applyPalette}
        onSelectIds={setSelectedIds}
        onRenameLayer={(id, name) => patchLayer(id, { name })}
        onToggleHidden={(id) => {
          const target = design.layers.find((l) => l.id === id);
          if (target) patchLayer(id, { hidden: !target.hidden });
        }}
        onToggleLock={(id) => {
          const target = design.layers.find((l) => l.id === id);
          if (target) patchLayer(id, { locked: !target.locked });
        }}
        onMoveLayer={(idx, dir) => {
          const target = design.layers[idx];
          if (!target) return;
          commit((d) => ({ ...d, layers: moveLayersZ(d.layers, [target.id], dir > 0 ? "forward" : "backward") }));
        }}
        onDeleteLayer={(id) => {
          commit((d) => ({ ...d, layers: d.layers.filter((l) => l.id !== id) }));
          setSelectedIds((prev) => prev.filter((x) => x !== id));
        }}
      />

      {/* Center Canvas Column */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden bg-surface-alt/55">
        <EditorTopBar
          designWidth={design.width}
          designHeight={design.height}
          selected={selected}
          primary={primary}
          canUndo={hist.past.length > 0}
          canRedo={hist.future.length > 0}
          copiedStyle={copiedStyle}
          zoom={zoom}
          snap={snap}
          showGrid={showGrid}
          showGuides={showGuides}
          onUndo={undo}
          onRedo={redo}
          onPatchPrimary={(patch) => primary && patchLayer(primary.id, patch)}
          onAlign={(tgt: AlignTarget) => commit((d) => ({ ...d, layers: alignLayers(d.layers, selectedIds, d.width, d.height, tgt) }))}
          onDistribute={(ax: DistributeAxis) => commit((d) => ({ ...d, layers: distributeLayers(d.layers, selectedIds, ax) }))}
          onZOrder={(act: ZAction) => commit((d) => ({ ...d, layers: moveLayersZ(d.layers, selectedIds, act) }))}
          onDuplicate={duplicateSelection}
          onDelete={deleteSelected}
          onToggleLock={toggleLockSelection}
          onCopyStyle={() => primary && setCopiedStyle(extractStyle(primary))}
          onPasteStyle={() => {
            if (!copiedStyle || !selectedIds.length) return;
            const idSet = new Set(selectedIds);
            commit((d) => ({ ...d, layers: d.layers.map((l) => (idSet.has(l.id) ? applyCopiedStyle(l, copiedStyle) : l)) }));
          }}
          onResizeCanvas={handleResizeCanvas}
          onZoom={onZoom}
          onToggleSnap={() => setSnap((v) => !v)}
          onToggleGrid={() => setShowGrid((v) => !v)}
          onToggleGuides={() => setShowGuides((v) => !v)}
        />

        {/* Scrollable Workspace */}
        <div
          className="relative flex flex-1 items-center justify-center overflow-auto p-6"
          onPointerMove={onCanvasMove}
          onPointerUp={endGesture}
        >
          <div className="relative shrink-0 shadow-2xl ring-1 ring-black/15" style={{ width: dispW, height: dispH }}>
            <svg
              ref={svgRef}
              xmlns="http://www.w3.org/2000/svg"
              viewBox={`0 0 ${design.width} ${design.height}`}
              width={dispW}
              height={dispH}
              className="block select-none bg-white"
              onPointerDown={beginCanvasPointer}
            >
              <BackgroundFill bg={design.background} w={design.width} h={design.height} uid={uid} />

              {/* Optional Grid Overlay */}
              {showGrid && (
                <g pointerEvents="none" opacity={0.14}>
                  {Array.from({ length: Math.floor(design.width / 120) }, (_, i) => (i + 1) * 120).map((gx) => (
                    <line key={`gx-${gx}`} x1={gx} x2={gx} y1={0} y2={design.height} stroke="#3b82f6" strokeWidth={1.5} />
                  ))}
                  {Array.from({ length: Math.floor(design.height / 120) }, (_, i) => (i + 1) * 120).map((gy) => (
                    <line key={`gy-${gy}`} x1={0} x2={design.width} y1={gy} y2={gy} stroke="#3b82f6" strokeWidth={1.5} />
                  ))}
                </g>
              )}

              {/* Optional Safe Margin Guides */}
              {showGuides && (
                <rect
                  x={48}
                  y={48}
                  width={design.width - 96}
                  height={design.height - 96}
                  fill="none"
                  stroke="#38bdf8"
                  strokeOpacity={0.35}
                  strokeDasharray="10 8"
                  strokeWidth={2}
                  pointerEvents="none"
                />
              )}

              {/* Interactive Layers */}
              {design.layers.map((l) => (
                <g
                  key={l.id}
                  style={{ cursor: l.locked ? "default" : "move" }}
                  onPointerDown={(e) => beginMove(e, l)}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    if (l.kind === "text" && !l.locked) setEditingId(l.id);
                  }}
                >
                  <LayerNode l={l} uid={uid} />
                  {!l.hidden && (
                    <rect
                      x={l.x}
                      y={l.y}
                      width={l.w}
                      height={l.h}
                      fill="transparent"
                      transform={l.rotation ? `rotate(${l.rotation} ${l.x + l.w / 2} ${l.y + l.h / 2})` : undefined}
                    />
                  )}
                </g>
              ))}

              {/* Smart Snap Guides */}
              {guides.x !== undefined && <line x1={guides.x} x2={guides.x} y1={0} y2={design.height} stroke="#ec4899" strokeWidth={2} strokeDasharray="8 6" pointerEvents="none" />}
              {guides.y !== undefined && <line x1={0} x2={design.width} y1={guides.y} y2={guides.y} stroke="#ec4899" strokeWidth={2} strokeDasharray="8 6" pointerEvents="none" />}

              {/* Marquee Box Selection */}
              {marquee && (
                <rect
                  x={marquee.x}
                  y={marquee.y}
                  width={marquee.w}
                  height={marquee.h}
                  fill="#3b82f6"
                  fillOpacity={0.12}
                  stroke="#2563eb"
                  strokeWidth={2}
                  strokeDasharray="6 4"
                  pointerEvents="none"
                />
              )}

              {/* Selection Frame, 8 Resize Handles & Rotation Knob */}
              {selBox && (
                <g
                  transform={
                    selected.length === 1 && selected[0]!.rotation
                      ? `rotate(${selected[0]!.rotation} ${selBox.x + selBox.w / 2} ${selBox.y + selBox.h / 2})`
                      : undefined
                  }
                >
                  {selected.length > 1 &&
                    selected.map((sl) => (
                      <rect
                        key={`sub-${sl.id}`}
                        x={sl.x}
                        y={sl.y}
                        width={sl.w}
                        height={sl.h}
                        fill="none"
                        stroke="#7c3aed"
                        strokeOpacity={0.45}
                        strokeWidth={1.5 / zoom}
                        pointerEvents="none"
                      />
                    ))}
                  <rect
                    x={selBox.x}
                    y={selBox.y}
                    width={selBox.w}
                    height={selBox.h}
                    fill="none"
                    stroke={anySelectedLocked ? "#f59e0b" : "#7c3aed"}
                    strokeWidth={2.5 / zoom}
                    pointerEvents="none"
                  />
                  {!anySelectedLocked &&
                    HANDLES.map((h) => {
                      const hx = selBox.x + selBox.w * h.hx;
                      const hy = selBox.y + selBox.h * h.hy;
                      const s = 12 / zoom;
                      return (
                        <rect
                          key={h.id}
                          x={hx - s / 2}
                          y={hy - s / 2}
                          width={s}
                          height={s}
                          rx={3 / zoom}
                          fill="#ffffff"
                          stroke="#7c3aed"
                          strokeWidth={2.5 / zoom}
                          style={{ cursor: h.cursor }}
                          onPointerDown={(e) => {
                            e.stopPropagation();
                            const p = toCanvasPoint(e);
                            setHist((hh) => ({ past: [...hh.past.slice(-79), hh.present], present: hh.present, future: [] }));
                            gestureRef.current = {
                              kind: "resize",
                              handle: h.id,
                              startX: p.x,
                              startY: p.y,
                              origin: { ...selBox },
                              items: structuredClone(selected),
                            };
                          }}
                        />
                      );
                    })}
                  {selected.length === 1 && !anySelectedLocked && (
                    <>
                      <line
                        x1={selBox.x + selBox.w / 2}
                        x2={selBox.x + selBox.w / 2}
                        y1={selBox.y + selBox.h}
                        y2={selBox.y + selBox.h + 30 / zoom}
                        stroke="#7c3aed"
                        strokeWidth={2 / zoom}
                        pointerEvents="none"
                      />
                      <circle
                        cx={selBox.x + selBox.w / 2}
                        cy={selBox.y + selBox.h + 38 / zoom}
                        r={9 / zoom}
                        fill="#ffffff"
                        stroke="#7c3aed"
                        strokeWidth={2.5 / zoom}
                        style={{ cursor: "grab" }}
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          const single = selected[0]!;
                          const cx = single.x + single.w / 2;
                          const cy = single.y + single.h / 2;
                          const p = toCanvasPoint(e);
                          setHist((hh) => ({ past: [...hh.past.slice(-79), hh.present], present: hh.present, future: [] }));
                          gestureRef.current = {
                            kind: "rotate",
                            id: single.id,
                            cx,
                            cy,
                            startAngle: Math.atan2(p.y - cy, p.x - cx) * (180 / Math.PI),
                            origRot: single.rotation,
                          };
                        }}
                      />
                    </>
                  )}
                </g>
              )}
            </svg>

            {/* Floating inline text editor on double-click */}
            {editingLayer && (
              <textarea
                autoFocus
                value={editingLayer.text}
                onChange={(e) => patchLayer(editingLayer.id, { text: e.target.value })}
                onBlur={() => setEditingId(null)}
                onKeyDown={(e) => e.key === "Escape" && setEditingId(null)}
                style={{
                  position: "absolute",
                  left: editingLayer.x * zoom,
                  top: editingLayer.y * zoom,
                  width: Math.max(80, editingLayer.w * zoom),
                  minHeight: Math.max(40, layoutText(editingLayer).height * zoom),
                  fontFamily: editingLayer.fontFamily,
                  fontSize: editingLayer.fontSize * zoom,
                  fontWeight: editingLayer.fontWeight,
                  fontStyle: editingLayer.italic ? "italic" : "normal",
                  lineHeight: editingLayer.lineHeight,
                  textAlign: editingLayer.align,
                  color: editingLayer.color,
                  background: "rgba(255,255,255,0.94)",
                  border: "2px solid #7c3aed",
                  borderRadius: 6,
                  padding: 4,
                  outline: "none",
                  resize: "none",
                }}
              />
            )}
          </div>
        </div>
      </div>

      {/* Right Properties & Effects Inspector */}
      <EditorRightInspector
        designWidth={design.width}
        designHeight={design.height}
        selected={selected}
        primary={primary}
        palette={palette}
        brand={brandCtx}
        onPatchSelected={patchSelected}
        onPatchLayer={patchLayer}
        onAlign={(tgt) => commit((d) => ({ ...d, layers: alignLayers(d.layers, selectedIds, d.width, d.height, tgt) }))}
        onDistribute={(ax) => commit((d) => ({ ...d, layers: distributeLayers(d.layers, selectedIds, ax) }))}
        onZOrder={(act) => commit((d) => ({ ...d, layers: moveLayersZ(d.layers, selectedIds, act) }))}
        onDuplicate={duplicateSelection}
        onDelete={deleteSelected}
        onToggleLock={toggleLockSelection}
        onReplaceImage={handleReplaceImage}
      />
    </div>
  );
}
