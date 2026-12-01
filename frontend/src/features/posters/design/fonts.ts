/**
 * Fonts for the free design editor. Each is loaded into the page with the FontFace API for editing, and embedded into
 * the SVG as data URLs when exporting, because an SVG drawn as an image cannot reach any other font. Fonts marked
 * `devanagari` also cover Hindi and Marathi. "Georgia" is a device font kept for designs converted from templates.
 */
import bebas400 from "@fontsource/bebas-neue/files/bebas-neue-latin-400-normal.woff2?url";
import corm400i from "@fontsource/cormorant-garamond/files/cormorant-garamond-latin-400-italic.woff2?url";
import corm400 from "@fontsource/cormorant-garamond/files/cormorant-garamond-latin-400-normal.woff2?url";
import corm700i from "@fontsource/cormorant-garamond/files/cormorant-garamond-latin-700-italic.woff2?url";
import corm700 from "@fontsource/cormorant-garamond/files/cormorant-garamond-latin-700-normal.woff2?url";
import dancing400 from "@fontsource/dancing-script/files/dancing-script-latin-400-normal.woff2?url";
import dancing700 from "@fontsource/dancing-script/files/dancing-script-latin-700-normal.woff2?url";
import vibes400 from "@fontsource/great-vibes/files/great-vibes-latin-400-normal.woff2?url";
import mont400i from "@fontsource/montserrat/files/montserrat-latin-400-italic.woff2?url";
import mont400 from "@fontsource/montserrat/files/montserrat-latin-400-normal.woff2?url";
import mont700i from "@fontsource/montserrat/files/montserrat-latin-700-italic.woff2?url";
import mont700 from "@fontsource/montserrat/files/montserrat-latin-700-normal.woff2?url";
import muktaDev400 from "@fontsource/mukta/files/mukta-devanagari-400-normal.woff2?url";
import muktaDev700 from "@fontsource/mukta/files/mukta-devanagari-700-normal.woff2?url";
import mukta400 from "@fontsource/mukta/files/mukta-latin-400-normal.woff2?url";
import mukta700 from "@fontsource/mukta/files/mukta-latin-700-normal.woff2?url";
import notoDev400 from "@fontsource/noto-sans-devanagari/files/noto-sans-devanagari-devanagari-400-normal.woff2?url";
import notoDev700 from "@fontsource/noto-sans-devanagari/files/noto-sans-devanagari-devanagari-700-normal.woff2?url";
import noto400 from "@fontsource/noto-sans-devanagari/files/noto-sans-devanagari-latin-400-normal.woff2?url";
import noto700 from "@fontsource/noto-sans-devanagari/files/noto-sans-devanagari-latin-700-normal.woff2?url";
import playfair400i from "@fontsource/playfair-display/files/playfair-display-latin-400-italic.woff2?url";
import playfair400 from "@fontsource/playfair-display/files/playfair-display-latin-400-normal.woff2?url";
import playfair700i from "@fontsource/playfair-display/files/playfair-display-latin-700-italic.woff2?url";
import playfair700 from "@fontsource/playfair-display/files/playfair-display-latin-700-normal.woff2?url";
import popDev400i from "@fontsource/poppins/files/poppins-devanagari-400-italic.woff2?url";
import popDev400 from "@fontsource/poppins/files/poppins-devanagari-400-normal.woff2?url";
import popDev700i from "@fontsource/poppins/files/poppins-devanagari-700-italic.woff2?url";
import popDev700 from "@fontsource/poppins/files/poppins-devanagari-700-normal.woff2?url";
import pop400i from "@fontsource/poppins/files/poppins-latin-400-italic.woff2?url";
import pop400 from "@fontsource/poppins/files/poppins-latin-400-normal.woff2?url";
import pop700i from "@fontsource/poppins/files/poppins-latin-700-italic.woff2?url";
import pop700 from "@fontsource/poppins/files/poppins-latin-700-normal.woff2?url";
import yatraDev400 from "@fontsource/yatra-one/files/yatra-one-devanagari-400-normal.woff2?url";
import yatra400 from "@fontsource/yatra-one/files/yatra-one-latin-400-normal.woff2?url";
import interItalic from "@fontsource-variable/inter/files/inter-latin-wght-italic.woff2?url";
import inter from "@fontsource-variable/inter/files/inter-latin-wght-normal.woff2?url";

const LATIN = "U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD";
const DEVANAGARI = "U+0900-097F, U+1CD0-1CF9, U+200C-200D, U+20A8, U+20B9, U+20F0, U+25CC, U+A830-A839, U+A8E0-A8FF, U+11B00-11B09";

interface Face {
  url: string;
  weight: string;
  style: "normal" | "italic";
  range: string;
}
export interface FontOption {
  family: string;
  label: string;
  devanagari: boolean;
  bold: boolean;
  italic: boolean;
  /** Fallback stack after the family. */
  fallback: string;
  faces: Face[];
}

const f = (url: string, weight: number | string, style: "normal" | "italic" = "normal", range = LATIN): Face => ({ url, weight: String(weight), style, range });

export const FONTS: FontOption[] = [
  { family: "Inter", label: "Inter", devanagari: false, bold: true, italic: true, fallback: "sans-serif", faces: [f(inter, "100 900"), f(interItalic, "100 900", "italic")] },
  { family: "Poppins", label: "Poppins · हिंदी", devanagari: true, bold: true, italic: true, fallback: "sans-serif",
    faces: [f(pop400, 400), f(pop700, 700), f(pop400i, 400, "italic"), f(pop700i, 700, "italic"), f(popDev400, 400, "normal", DEVANAGARI), f(popDev700, 700, "normal", DEVANAGARI), f(popDev400i, 400, "italic", DEVANAGARI), f(popDev700i, 700, "italic", DEVANAGARI)] },
  { family: "Montserrat", label: "Montserrat", devanagari: false, bold: true, italic: true, fallback: "sans-serif", faces: [f(mont400, 400), f(mont700, 700), f(mont400i, 400, "italic"), f(mont700i, 700, "italic")] },
  { family: "Mukta", label: "Mukta · हिंदी", devanagari: true, bold: true, italic: false, fallback: "sans-serif",
    faces: [f(mukta400, 400), f(mukta700, 700), f(muktaDev400, 400, "normal", DEVANAGARI), f(muktaDev700, 700, "normal", DEVANAGARI)] },
  { family: "Noto Sans Devanagari", label: "Noto Sans · हिंदी", devanagari: true, bold: true, italic: false, fallback: "sans-serif",
    faces: [f(noto400, 400), f(noto700, 700), f(notoDev400, 400, "normal", DEVANAGARI), f(notoDev700, 700, "normal", DEVANAGARI)] },
  { family: "Playfair Display", label: "Playfair Display", devanagari: false, bold: true, italic: true, fallback: "serif", faces: [f(playfair400, 400), f(playfair700, 700), f(playfair400i, 400, "italic"), f(playfair700i, 700, "italic")] },
  { family: "Cormorant Garamond", label: "Cormorant Garamond", devanagari: false, bold: true, italic: true, fallback: "serif", faces: [f(corm400, 400), f(corm700, 700), f(corm400i, 400, "italic"), f(corm700i, 700, "italic")] },
  { family: "Georgia", label: "Georgia (device font)", devanagari: false, bold: true, italic: true, fallback: "\"Noto Serif Devanagari\", serif", faces: [] },
  { family: "Yatra One", label: "Yatra One · हिंदी", devanagari: true, bold: false, italic: false, fallback: "cursive", faces: [f(yatra400, 400), f(yatraDev400, 400, "normal", DEVANAGARI)] },
  { family: "Bebas Neue", label: "Bebas Neue", devanagari: false, bold: false, italic: false, fallback: "sans-serif", faces: [f(bebas400, 400)] },
  { family: "Dancing Script", label: "Dancing Script", devanagari: false, bold: true, italic: false, fallback: "cursive", faces: [f(dancing400, 400), f(dancing700, 700)] },
  { family: "Great Vibes", label: "Great Vibes", devanagari: false, bold: false, italic: false, fallback: "cursive", faces: [f(vibes400, 400)] },
];

export const fontOption = (family: string) => FONTS.find((x) => x.family === family);

/** CSS font-family value for a layer, with a Devanagari fallback so Hindi/Marathi never shows boxes. */
export function fontStack(family: string) {
  const opt = fontOption(family);
  return `"${family}", "Noto Sans Devanagari", ${opt?.fallback ?? "sans-serif"}`;
}

const loaded = new Map<string, Promise<void>>();

/** Load a family into the page (for editing and measuring). Resolves once usable; never rejects. */
export function loadFont(family: string): Promise<void> {
  const opt = fontOption(family);
  if (!opt || !opt.faces.length || typeof FontFace === "undefined" || typeof document === "undefined") return Promise.resolve();
  let p = loaded.get(family);
  if (!p) {
    p = Promise.all(
      opt.faces.map((face) => {
        const ff = new FontFace(family, `url(${face.url}) format("woff2")`, { weight: face.weight, style: face.style, unicodeRange: face.range });
        return ff.load().then((ok) => void document.fonts.add(ok)).catch(() => undefined);
      }),
    ).then(() => undefined);
    loaded.set(family, p);
  }
  return p;
}

const dataUrls = new Map<string, Promise<string>>();
function toDataUrl(url: string) {
  let p = dataUrls.get(url);
  if (!p) {
    p = fetch(url)
      .then((r) => r.blob())
      .then(
        (b) =>
          new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result));
            reader.onerror = () => reject(reader.error);
            reader.readAsDataURL(b);
          }),
      );
    dataUrls.set(url, p);
  }
  return p;
}

/** @font-face rules with the font files inlined, for the families a design uses (for exporting to PNG/JPG). */
export async function embeddedFontCss(families: Iterable<string>): Promise<string> {
  const rules: string[] = [];
  for (const family of new Set(families)) {
    for (const face of fontOption(family)?.faces ?? []) {
      try {
        const src = await toDataUrl(face.url);
        rules.push(`@font-face{font-family:"${family}";src:url(${src}) format("woff2");font-weight:${face.weight};font-style:${face.style};unicode-range:${face.range};}`);
      } catch {
        /* the device font will be used instead */
      }
    }
  }
  return rules.join("\n");
}
