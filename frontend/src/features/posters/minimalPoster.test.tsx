import { render } from "@testing-library/react";

import { PosterArtwork } from "./PosterArtwork";
import { MINIMAL_STYLE_VARIANTS } from "./MinimalPoster";
import { ASPECT_DIMENSIONS, resolvePosterTokens, type PosterRenderSpec } from "./posterLayout";
import type { AspectRatio, StyleVariant } from "./types";

const base = (variant: StyleVariant, aspect: AspectRatio, over: Partial<PosterRenderSpec> = {}): PosterRenderSpec => ({
  styleVariant: variant,
  motifKey: "diya_mandala",
  aspectRatio: aspect,
  tokens: resolvePosterTokens({ bgStart: "#f7f3ec", text: "#1c1917", muted: "#625b53", accent: "#b91c1c", secondary: "#d97706" }),
  brandName: "Shree Ganesh Kirana Store",
  tagline: "Fresh groceries daily",
  festivalName: "Diwali",
  festivalDate: "2026-11-08",
  headline: "Happy Diwali",
  subheadline: "Wishing you & your family a luminous, prosperous Diwali!",
  offerBadge: "UP TO 30% OFF",
  offerText: "Diwali Grand Festive Dhamaka",
  ctaText: "Visit us today",
  phone: "+91 99705 39363",
  address: "Main Road, Pune",
  website: "/shop/ganesh",
  ...over,
});

const variants = [...MINIMAL_STYLE_VARIANTS];
const aspects: AspectRatio[] = ["1:1", "9:16", "1.91:1"];

describe.each(variants)("minimal style %s", (variant) => {
  it.each(aspects)("renders %s flat, with the copy and no ornaments", (aspect) => {
    const { container } = render(<PosterArtwork spec={base(variant, aspect)} />);
    const svg = container.querySelector("svg")!;
    const { w, h } = ASPECT_DIMENSIONS[aspect];
    expect(svg.getAttribute("viewBox")).toBe(`0 0 ${w} ${h}`);
    const text = svg.textContent ?? "";
    expect(text).toMatch(/Happy\s*Diwali/);
    expect(text).toContain("UP TO 30% OFF");
    expect(text).toContain("SHREE GANESH KIRANA STORE");
    // Minimal means no gradients, blur filters or glow behind the emblem
    expect(svg.querySelectorAll("linearGradient[id$='-bg'], filter").length).toBe(0);
    expect(svg.innerHTML).not.toMatch(/r="108" fill="url\(/);
  });

  it("keeps very long copy inside the poster", () => {
    const long = "Mega festive celebration with unbelievable savings on every single product in our store ".repeat(3);
    const { container } = render(<PosterArtwork spec={base(variant, "1:1", { headline: long, subheadline: long, offerText: long, phone: long })} />);
    // The Colour Field watermark is decoration that runs off the page on purpose.
    for (const el of container.querySelectorAll("text:not([data-decor])")) {
      const size = Number(el.getAttribute("font-size"));
      const ls = Number(el.getAttribute("letter-spacing") || 0);
      const chars = (el.textContent ?? "").length;
      // Rough width at the renderer's own measure; must stay inside the 1080 px canvas
      expect(chars * (size * 0.5 + ls)).toBeLessThan(1080);
    }
    expect(container.textContent).toContain("…");
  });

  it("handles Hindi copy", () => {
    const { container } = render(<PosterArtwork spec={base(variant, "9:16", { headline: "दीपावली की हार्दिक शुभकामनाएँ" })} />);
    expect(container.textContent).toContain("दीपावली");
  });
});

describe("store logo", () => {
  const logoUrl = "data:image/png;base64,iVBORw0KGgo=";
  const logoImages = (container: HTMLElement) => [...container.querySelectorAll("image")].filter((i) => i.getAttribute("href") === logoUrl);

  it.each(variants)("%s shows the logo large at the top by default, never cropped", (variant) => {
    for (const aspect of aspects) {
      const { container } = render(<PosterArtwork spec={base(variant, aspect, { logoUrl })} />);
      const [img] = logoImages(container);
      expect(img).toBeDefined();
      expect(img!.getAttribute("preserveAspectRatio")).toBe("xMidYMid meet"); // keeps its real shape
      expect(img!.getAttribute("clip-path")).toBeNull();
      const { h } = ASPECT_DIMENSIONS[aspect];
      expect(Number(img!.getAttribute("y"))).toBeLessThan(h * 0.25);
      expect(Number(img!.getAttribute("height"))).toBeGreaterThanOrEqual(aspect === "1.91:1" ? 40 : 50);
    }
  });

  it.each(variants)("%s puts the logo in the footer when asked", (variant) => {
    const spec = base(variant, "1:1", { logoUrl });
    const { container } = render(<PosterArtwork spec={{ ...spec, tokens: { ...spec.tokens, logoPosition: "corner" } }} />);
    const [img] = logoImages(container);
    expect(Number(img!.getAttribute("y"))).toBeGreaterThan(1080 * 0.8);
  });

  it("puts a white tile behind the logo on dark posters", () => {
    const spec = base("minimal_noir", "1:1", { logoUrl });
    const { container } = render(<PosterArtwork spec={{ ...spec, tokens: { ...spec.tokens, bgStart: "#0f0f10" } }} />);
    const img = logoImages(container)[0]!;
    expect(img.previousElementSibling?.tagName).toBe("rect");
    expect(img.previousElementSibling?.getAttribute("fill")).toBe("#ffffff");
  });
});
