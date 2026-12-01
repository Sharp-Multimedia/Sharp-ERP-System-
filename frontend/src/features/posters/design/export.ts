import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { svgElementToFile } from "../posterExport";
import type { AspectRatio } from "../types";
import { embeddedFontCss, loadFont } from "./fonts";
import { DesignSvg, designFonts } from "./render";
import type { Design } from "./types";

const SVG_NS = "http://www.w3.org/2000/svg";

/**
 * A free design as a PNG/JPG file. The design is drawn fresh (no selection handles), its fonts are embedded so the
 * image looks the same on any device, and with `out` it is fitted into another size (e.g. the 1200x628 WhatsApp banner).
 */
export async function designToFile(
  design: Design,
  aspect: AspectRatio,
  filename: string,
  mime: "image/png" | "image/jpeg",
  out?: { w: number; h: number },
): Promise<File> {
  const fonts = designFonts(design);
  await Promise.all(fonts.map(loadFont)); // so text is measured with the real font
  const markup = renderToStaticMarkup(createElement(DesignSvg, { design, uid: "x", outW: out?.w, outH: out?.h }));
  const svg = new DOMParser().parseFromString(markup, "image/svg+xml").documentElement as unknown as SVGSVGElement;
  const css = await embeddedFontCss(fonts);
  if (css) {
    const style = document.createElementNS(SVG_NS, "style");
    style.textContent = css;
    svg.insertBefore(style, svg.firstChild);
  }
  return svgElementToFile(svg, aspect, filename, mime);
}
