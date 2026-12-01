import { useEffect, useState } from "react";

import { buildUrl, tenantHeaderValues } from "@/lib/api";

import { ASPECT_DIMENSIONS, type PosterRenderSpec } from "./posterLayout";
import type { AspectRatio } from "./types";

/** Convert a protected logo endpoint (or object URL) into a self-contained data URL so SVG exports stay untainted. */
export function useProtectedDataUrl(apiPath: string | null | undefined, version?: string): string | null {
  const [dataUrl, setDataUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!apiPath) {
      setDataUrl(null);
      return;
    }
    let alive = true;
    fetch(buildUrl(apiPath), { credentials: "include", headers: tenantHeaderValues() })
      .then((r) => (r.ok ? r.blob() : null))
      .then((blob) => {
        if (!alive || !blob) return;
        const reader = new FileReader();
        reader.onload = () => {
          if (alive && typeof reader.result === "string") setDataUrl(reader.result);
        };
        reader.readAsDataURL(blob);
      })
      .catch(() => {
        if (alive) setDataUrl(null);
      });
    return () => {
      alive = false;
    };
  }, [apiPath, version]);

  return dataUrl;
}

/** Rasterize a rendered `<svg>` DOM element to a crisp PNG or JPEG File at exact studio dimensions. */
export async function svgElementToFile(
  svgNode: SVGSVGElement,
  aspectRatio: AspectRatio,
  filename: string,
  mime: "image/png" | "image/jpeg" = "image/png",
): Promise<File> {
  const { w, h } = ASPECT_DIMENSIONS[aspectRatio] ?? ASPECT_DIMENSIONS["1:1"];
  const clone = svgNode.cloneNode(true) as SVGSVGElement;
  clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  clone.setAttribute("width", String(w));
  clone.setAttribute("height", String(h));
  clone.setAttribute("viewBox", `0 0 ${w} ${h}`);

  const xml = new XMLSerializer().serializeToString(clone);
  const svgBlob = new Blob([xml], { type: "image/svg+xml;charset=utf-8" });
  const svgUrl = URL.createObjectURL(svgBlob);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = reject;
      el.src = svgUrl;
    });

    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas context unavailable");
    if (mime === "image/jpeg") {
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, w, h);
    }
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, 0, 0, w, h);

    const outBlob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, mime, 0.94));
    if (!outBlob) throw new Error("Export failed");
    return new File([outBlob], filename, { type: mime });
  } finally {
    URL.revokeObjectURL(svgUrl);
  }
}

export function triggerFileDownload(file: File | Blob, filename: string) {
  const url = URL.createObjectURL(file);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Print-to-PDF sheet containing the high-resolution SVG poster cleanly centered on the page. */
export function printPosterSheet(svgNode: SVGSVGElement, spec: PosterRenderSpec) {
  const clone = svgNode.cloneNode(true) as SVGSVGElement;
  clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  clone.style.width = "100%";
  clone.style.height = "auto";
  clone.style.maxHeight = "92vh";
  clone.style.display = "block";
  clone.style.margin = "0 auto";

  const win = window.open("", "_blank", "width=900,height=900");
  if (!win) {
    window.print();
    return;
  }
  const safeTitle = spec.headline.replace(/[<>&"]/g, "");
  win.document.write(
    `<!doctype html><html><head><title>${safeTitle}</title><style>@page{margin:10mm}body{margin:0;display:grid;place-items:center;min-height:100vh;background:#fff}</style></head><body>${clone.outerHTML}<script>window.onload=function(){setTimeout(function(){window.print()},120)}</script></body></html>`,
  );
  win.document.close();
}
