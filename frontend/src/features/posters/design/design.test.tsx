import { fireEvent, render, screen } from "@testing-library/react";

import "@/i18n";

import { posterToRenderSpec } from "../posterLayout";
import type { FestivalPoster, StyleVariant } from "../types";
import { DesignEditor } from "./DesignEditor";
import { designFromTemplate, resizeDesign } from "./fromTemplate";
import { alignLayers, applyCopiedStyle, distributeLayers, duplicateLayers, extractStyle, moveLayersZ } from "./layerOps";
import { generateQrMatrix, qrSvgPath } from "./qr";
import { DesignSvg } from "./render";
import type { Design, Layer, QrLayer, ShapeLayer, TextLayer } from "./types";

const MOCK_POSTER: FestivalPoster = {
  id: "p-canva",
  scope: "organization",
  organization: "o1",
  festival: "f1",
  festival_name: "Diwali",
  festival_name_hi: "दीपावली",
  festival_name_mr: "दिवाळी",
  festival_slug: "diwali",
  festival_date: "2026-11-08",
  festival_motif: "diya_mandala",
  days_until: 5,
  template: "t1",
  template_name: "Gallery Arch",
  style_variant: "minimal_arch",
  design_tokens: {
    bgStart: "#f3eee5",
    bgEnd: "#efe6d8",
    surface: "#7c2d12",
    accent: "#b91c1c",
    secondary: "#f59e0b",
    text: "#1c1917",
    muted: "#57534e",
    badgeBg: "#f59e0b",
    badgeText: "#1c1917",
    motifKey: "diya_mandala",
    dark: false,
  },
  title: "Diwali — Gallery Arch",
  brand_name: "Patil Kirana",
  tagline: "Fresh Groceries Daily",
  headline: "Happy Diwali",
  subheadline: "Wishing you warmth & prosperity!",
  offer_badge: "30% OFF",
  offer_text: "Festive Dry Fruit Boxes",
  cta_text: "Shop Today",
  phone: "+91 98765 43210",
  address: "MG Road, Pune",
  website: "/shop/patil",
  aspect_ratio: "1:1",
  custom_tokens: {},
  design: {},
  has_logo: false,
  has_rendered_image: false,
  is_auto_created: true,
  is_customized: false,
  status: "ready",
  last_whatsapp_template: null,
  created_at: "2026-11-01T00:00:00Z",
  updated_at: "2026-11-01T00:00:00Z",
};

describe("Pure TypeScript QR generator", () => {
  it("builds valid ISO finder patterns and deterministic SVG path", () => {
    const m1 = generateQrMatrix("https://sharperp.in/shop/patil");
    const m2 = generateQrMatrix("https://sharperp.in/shop/patil");
    expect(m1.size).toBeGreaterThanOrEqual(21);
    expect(m1.modules).toEqual(m2.modules);

    // Top-left 7x7 finder corners & center 3x3 are dark
    expect(m1.modules[0]![0]).toBe(true);
    expect(m1.modules[6]![6]).toBe(true);
    expect(m1.modules[3]![3]).toBe(true);
    expect(m1.modules[1]![1]).toBe(false);
    // Top-right finder
    expect(m1.modules[0]![m1.size - 1]).toBe(true);
    // Bottom-left finder
    expect(m1.modules[m1.size - 1]![0]).toBe(true);

    const path = qrSvgPath(m1, 0, 0, 4, true);
    expect(path.startsWith("M")).toBe(true);
    expect(path.length).toBeGreaterThan(200);
  });
});

describe("designFromTemplate & DesignSvg", () => {
  it.each<StyleVariant>(["minimal_ivory", "minimal_noir", "minimal_arch", "minimal_colorfield"])(
    "decomposes %s into individual editable shape, emblem, and text layers",
    (variant) => {
      const spec = posterToRenderSpec({ ...MOCK_POSTER, style_variant: variant });
      const d = designFromTemplate(spec);
      expect(d.layers.some((l) => l.kind === "emblem")).toBe(true);
      expect(d.layers.some((l) => l.kind === "text")).toBe(true);
      expect(d.layers.some((l) => l.kind === "shape")).toBe(true);
      expect(d.layers.some((l) => l.name === "Template artwork")).toBe(false);
    },
  );

  it("resizes proportionally to 9:16 portrait and 1.91:1 banner", () => {
    const spec = posterToRenderSpec(MOCK_POSTER);
    const base = designFromTemplate(spec);
    const portrait = resizeDesign(base, "9:16");
    expect(portrait.width).toBe(1080);
    expect(portrait.height).toBe(1920);
    const banner = resizeDesign(base, "1.91:1");
    expect(banner.width).toBe(1200);
    expect(banner.height).toBe(628);
  });

  it("renders rich Canva shapes, pill/outlined text, filtered images, patterns, and QR without foreignObject", () => {
    const rich: Design = {
      version: 1,
      width: 1080,
      height: 1080,
      background: {
        type: "gradient",
        from: "#140208",
        to: "#3f0715",
        angle: 135,
        pattern: { kind: "confetti", color: "#fbbf24", opacity: 0.15, scale: 1 },
      },
      layers: [
        {
          id: "s1",
          kind: "shape",
          name: "Burst",
          shape: "burst",
          x: 100,
          y: 100,
          w: 220,
          h: 220,
          rotation: 0,
          opacity: 1,
          fill: "#fbbf24",
          stroke: "#ffffff",
          strokeWidth: 4,
          radius: 0,
          points: 16,
          innerRatio: 0.8,
          shadow: { color: "#000000", blur: 10, dx: 0, dy: 4 },
        },
        {
          id: "t1",
          kind: "text",
          name: "Pill text",
          x: 100,
          y: 400,
          w: 500,
          h: 80,
          rotation: 0,
          opacity: 1,
          text: "FLAT 30% OFF",
          fontFamily: "Poppins",
          fontSize: 36,
          fontWeight: 700,
          italic: false,
          underline: true,
          uppercase: true,
          letterSpacing: 0.08,
          lineHeight: 1.2,
          align: "center",
          color: "#ffffff",
          bgFill: "#b91c1c",
          bgRadius: 24,
          bgPadding: 14,
          stroke: "#000000",
          strokeWidth: 3,
        },
        {
          id: "i1",
          kind: "image",
          name: "Filtered photo",
          x: 620,
          y: 120,
          w: 240,
          h: 240,
          rotation: 0,
          opacity: 1,
          src: "data:image/png;base64,iVBORw0KGgo=",
          fit: "cover",
          radius: 0,
          plate: null,
          platePad: 0,
          flipY: true,
          clipMask: "arch",
          filters: { brightness: 115, contrast: 120, saturate: 140, blur: 1, grayscale: 10 },
        },
        {
          id: "q1",
          kind: "qr",
          name: "Store QR",
          x: 780,
          y: 780,
          w: 180,
          h: 180,
          rotation: 0,
          opacity: 1,
          value: "https://sharperp.in/shop/patil",
          fgColor: "#111827",
          bgColor: "#ffffff",
          radius: 12,
          roundedModules: true,
          label: "SCAN SHOP",
        },
      ],
    };

    const { container } = render(<DesignSvg design={rich} uid="testuid" />);
    const svg = container.querySelector("svg")!;
    expect(svg.querySelectorAll("foreignObject").length).toBe(0);
    expect(svg.querySelector("pattern#testuid-pat")).not.toBeNull();
    expect(svg.querySelector("polygon")).not.toBeNull();
    expect(svg.querySelector("filter#testuid-flt-i1 feColorMatrix")).not.toBeNull();
    expect(svg.querySelector("clipPath#testuid-clip-i1 path")).not.toBeNull();
    expect(svg.textContent).toContain("FLAT 30% OFF");
    expect(svg.textContent).toContain("SCAN SHOP");
  });
});

describe("layerOps alignment, distribute, z-order, duplicate & style copy", () => {
  const sample: Layer[] = [
    { id: "a", kind: "shape", name: "A", shape: "rect", x: 50, y: 100, w: 100, h: 100, rotation: 0, opacity: 1, fill: "#111111", stroke: null, strokeWidth: 0, radius: 0 },
    { id: "b", kind: "shape", name: "B", shape: "rect", x: 250, y: 120, w: 100, h: 100, rotation: 0, opacity: 1, fill: "#222222", stroke: null, strokeWidth: 0, radius: 0 },
    { id: "c", kind: "shape", name: "C", shape: "rect", x: 750, y: 200, w: 100, h: 100, rotation: 0, opacity: 1, fill: "#333333", stroke: null, strokeWidth: 0, radius: 0 },
  ];

  it("aligns a single layer to canvas center and distributes 3+ layers evenly", () => {
    const centered = alignLayers(sample, ["a"], 1080, 1080, "center");
    expect(centered[0]!.x).toBe(490);

    const dist = distributeLayers(sample, ["a", "b", "c"], "horizontal");
    // Centers: a=100, c=800 -> middle b center should become 450 -> b.x = 400
    expect(dist[1]!.x).toBe(400);
  });

  it("moves z-order, duplicates, and copies/applies visual styles", () => {
    const front = moveLayersZ(sample, ["a"], "front");
    expect(front.map((l) => l.id)).toEqual(["b", "c", "a"]);

    const dup = duplicateLayers(sample, ["a", "c"]);
    expect(dup.layers.length).toBe(5);
    expect(dup.newIds.length).toBe(2);

    const t1: TextLayer = {
      id: "t1", kind: "text", name: "T1", x: 0, y: 0, w: 200, h: 50, rotation: 0, opacity: 0.9,
      text: "Hello", fontFamily: "Playfair Display", fontSize: 48, fontWeight: 700, italic: true, underline: false,
      uppercase: true, letterSpacing: 2, lineHeight: 1.2, align: "center", color: "#f59e0b", bgFill: "#111827",
    };
    const t2: TextLayer = { ...t1, id: "t2", fontFamily: "Inter", fontSize: 20, italic: false, color: "#000000", bgFill: null };
    const style = extractStyle(t1);
    const styled = applyCopiedStyle(t2, style) as TextLayer;
    expect(styled.fontFamily).toBe("Playfair Display");
    expect(styled.bgFill).toBe("#111827");
    expect(styled.color).toBe("#f59e0b");
  });
});

describe("DesignEditor Canva Studio interactions", () => {
  it("adds QR codes, brand kit items, starbursts, switches layouts, undoes, and magic resizes", () => {
    const base = designFromTemplate(posterToRenderSpec(MOCK_POSTER));
    let latest: Design = base;
    const onResize = vi.fn();

    render(
      <DesignEditor
        initial={base}
        onChange={(d) => { latest = d; }}
        motifKey="diya_mandala"
        palette={["#f3eee5", "#1c1917", "#b91c1c", "#f59e0b", "#57534e", "#7c2d12"]}
        zoom={0.5}
        onZoom={() => {}}
        brand={{
          brandName: "Patil Kirana",
          phone: "+91 98765 43210",
          website: "/shop/patil",
          festivalName: "Diwali",
          headline: "Happy Diwali",
          offerBadge: "30% OFF",
        }}
        onResizeRatio={onResize}
      />,
    );

    const startCount = latest.layers.length;

    // Add QR code from Elements tab
    fireEvent.click(screen.getByRole("button", { name: "Add QR" }));
    expect(latest.layers.length).toBe(startCount + 1);
    expect(latest.layers[latest.layers.length - 1]!.kind).toBe("qr");

    // Add starburst seal from Elements tab
    fireEvent.click(screen.getByRole("button", { name: "Sale seal" }));
    expect((latest.layers[latest.layers.length - 1] as ShapeLayer).shape).toBe("burst");

    // Add item from Brand Kit tab
    fireEvent.click(screen.getByRole("button", { name: "Brand Kit" }));
    fireEvent.click(screen.getByRole("button", { name: /\+ Patil Kirana/i }));
    expect((latest.layers[latest.layers.length - 1] as TextLayer).text).toBe("PATIL KIRANA");

    // Undo restores last added layer
    fireEvent.click(screen.getByTitle(/Undo/));
    expect((latest.layers[latest.layers.length - 1] as ShapeLayer).shape).toBe("burst");

    // Clear selection & Magic Resize to 9:16
    fireEvent.keyDown(window, { key: "Escape" });
    fireEvent.click(screen.getByRole("button", { name: "9:16" }));
    expect(latest.width).toBe(1080);
    expect(latest.height).toBe(1920);
    expect(onResize).toHaveBeenCalledWith("9:16");

    // Apply Canva starter layout & offer templates filter from Templates tab
    fireEvent.click(screen.getByRole("button", { name: "Templates" }));
    fireEvent.click(screen.getByRole("button", { name: "Offers" }));
    expect(screen.getByText("Flash Sale 50% OFF")).toBeInTheDocument();
    expect(screen.getByText("Buy 1 Get 1 Free")).toBeInTheDocument();
    fireEvent.click(screen.getByText("VIP Scan & Save QR"));
    expect(latest.layers.some((l) => l.kind === "qr")).toBe(true);
    const qrLayer = latest.layers.find((l): l is QrLayer => l.kind === "qr");
    expect(qrLayer?.value).toBe("/shop/patil");
  });
});
