import { Maximize, RotateCw, ZoomIn } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type PointerEvent } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { LoadingState } from "@/components/ui/States";

/** WhatsApp shows image headers at about 1.91:1; 800 × 418 stays sharp and small. */
const OUT_W = 800;
const OUT_H = 418;
const RATIO = OUT_W / OUT_H;
const BACKGROUNDS = ["#ffffff", "#000000", "#f5efe6", "#0f5132", "#7f1d1d"];

interface View {
  zoom: number; // 1 = image just covers the frame
  x: number; // pan offset in frame pixels
  y: number;
  rot: 0 | 90 | 180 | 270;
}

/**
 * Crop & adjust a banner before upload: drag to move, zoom (out until the whole picture fits, edges filled
 * with a background colour), rotate. Draws to a canvas and returns an 800 × 418 JPEG.
 */
export function BannerCropper({ file, onCancel, onDone }: { file: File; onCancel: () => void; onDone: (cropped: File) => void }) {
  const { t } = useTranslation();
  const canvas = useRef<HTMLCanvasElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<{ px: number; py: number; x: number; y: number } | null>(null);
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [frameW, setFrameW] = useState(560);
  const [view, setView] = useState<View>({ zoom: 1, x: 0, y: 0, rot: 0 });
  const [bg, setBg] = useState(BACKGROUNDS[0]);
  const [busy, setBusy] = useState(false);
  const frameH = frameW / RATIO;

  useEffect(() => {
    const url = URL.createObjectURL(file);
    const im = new Image();
    im.onload = () => setImg(im);
    im.src = url;
    return () => URL.revokeObjectURL(url);
  }, [file]);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setFrameW(Math.min(560, Math.max(240, el.clientWidth))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Image size after rotation, and the scale at which it just covers / just fits the frame.
  const dims = useCallback(() => {
    if (!img) return { w: 1, h: 1, cover: 1, contain: 1 };
    const turned = view.rot % 180 !== 0;
    const w = turned ? img.naturalHeight : img.naturalWidth;
    const h = turned ? img.naturalWidth : img.naturalHeight;
    return { w, h, cover: Math.max(frameW / w, frameH / h), contain: Math.min(frameW / w, frameH / h) };
  }, [img, view.rot, frameW, frameH]);

  const minZoom = (() => {
    const d = dims();
    return d.contain / d.cover;
  })();

  const clamp = useCallback(
    (v: View): View => {
      const d = dims();
      const s = d.cover * v.zoom;
      const maxX = Math.abs(d.w * s - frameW) / 2;
      const maxY = Math.abs(d.h * s - frameH) / 2;
      return { ...v, x: Math.max(-maxX, Math.min(maxX, v.x)), y: Math.max(-maxY, Math.min(maxY, v.y)) };
    },
    [dims, frameW, frameH],
  );

  const draw = useCallback(
    (ctx: CanvasRenderingContext2D, outW: number, outH: number) => {
      if (!img) return;
      const k = outW / frameW;
      const s = dims().cover * view.zoom * k;
      ctx.save();
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, outW, outH);
      ctx.translate(outW / 2 + view.x * k, outH / 2 + view.y * k);
      ctx.rotate((view.rot * Math.PI) / 180);
      ctx.scale(s, s);
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
      ctx.restore();
    },
    [img, frameW, dims, view, bg],
  );

  useEffect(() => {
    const c = canvas.current;
    const ctx = c?.getContext("2d");
    if (!c || !ctx) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = Math.round(frameW * dpr);
    c.height = Math.round(frameH * dpr);
    draw(ctx, c.width, c.height);
  }, [draw, frameW, frameH]);

  const onDown = (e: PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { px: e.clientX, py: e.clientY, x: view.x, y: view.y };
  };
  const onMove = (e: PointerEvent<HTMLCanvasElement>) => {
    const d = drag.current;
    if (!d) return;
    setView((v) => clamp({ ...v, x: d.x + e.clientX - d.px, y: d.y + e.clientY - d.py }));
  };
  const onUp = () => {
    drag.current = null;
  };

  const apply = async () => {
    setBusy(true);
    const out = document.createElement("canvas");
    out.width = OUT_W;
    out.height = OUT_H;
    const ctx = out.getContext("2d");
    if (!ctx) return setBusy(false);
    draw(ctx, OUT_W, OUT_H);
    const blob = await new Promise<Blob | null>((r) => out.toBlob(r, "image/jpeg", 0.9));
    setBusy(false);
    if (blob) onDone(new File([blob], `${file.name.replace(/\.[^.]+$/, "") || "banner"}-banner.jpg`, { type: "image/jpeg" }));
  };

  return (
    <Modal open onClose={onCancel} size="lg" title={t("whatsapp.crop.title")} description={t("whatsapp.crop.help")}
      footer={<><Button variant="secondary" onClick={onCancel}>{t("common.cancel")}</Button><Button loading={busy} disabled={!img} onClick={() => void apply()}>{t("whatsapp.crop.apply")}</Button></>}>
      <div ref={box} className="space-y-4">
        {!img ? (
          <LoadingState />
        ) : (
          <canvas
            ref={canvas}
            role="img"
            aria-label={t("whatsapp.crop.title")}
            style={{ width: frameW, height: frameH }}
            className="mx-auto block cursor-grab touch-none rounded-lg shadow-[0_0_0_1px_var(--color-line)] active:cursor-grabbing"
            onPointerDown={onDown}
            onPointerMove={onMove}
            onPointerUp={onUp}
            onPointerCancel={onUp}
          />
        )}
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex min-w-56 flex-1 items-center gap-2 text-[13px]">
            <ZoomIn className="size-4 text-muted" />
            <span className="sr-only">{t("whatsapp.crop.zoom")}</span>
            <input type="range" className="flex-1 accent-[#25D366]" min={minZoom} max={3} step={0.01} value={view.zoom}
              onChange={(e) => setView((v) => clamp({ ...v, zoom: Number(e.target.value) }))} aria-label={t("whatsapp.crop.zoom")} />
          </label>
          <Button size="sm" variant="secondary" icon={<Maximize className="size-4" />} onClick={() => setView((v) => ({ ...v, zoom: minZoom, x: 0, y: 0 }))}>
            {t("whatsapp.crop.fit")}
          </Button>
          <Button size="sm" variant="secondary" icon={<RotateCw className="size-4" />}
            onClick={() => setView((v) => ({ zoom: 1, x: 0, y: 0, rot: ((v.rot + 90) % 360) as View["rot"] }))}>
            {t("whatsapp.crop.rotate")}
          </Button>
        </div>
        <div className="flex items-center gap-2 text-[13px] text-muted">
          <span>{t("whatsapp.crop.background")}</span>
          {BACKGROUNDS.map((c) => (
            <button key={c} type="button" onClick={() => setBg(c)} aria-label={c} aria-pressed={bg === c}
              className={`size-6 rounded-full border ${bg === c ? "ring-2 ring-[#25D366] ring-offset-1" : "border-line-strong"}`} style={{ background: c }} />
          ))}
          <input type="color" value={bg} onChange={(e) => setBg(e.target.value)} className="size-6 cursor-pointer rounded border border-line-strong" aria-label={t("whatsapp.crop.custom")} />
        </div>
      </div>
    </Modal>
  );
}
