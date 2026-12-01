import { useEffect, useId, useState, type Ref } from "react";

import { DesignSvg } from "./design/render";
import { MinimalPoster, type LogoInfo } from "./MinimalPoster";
import { ASPECT_DIMENSIONS } from "./posterLayout";
import type { PosterRenderSpec } from "./posterLayout";

interface Props {
  spec: PosterRenderSpec;
  className?: string;
  idPrefix?: string;
  svgRef?: Ref<SVGSVGElement>;
}

/** Festival poster as SVG in 1:1, 9:16 or 1.91:1. The four designer styles live in MinimalPoster.tsx. */
export function PosterArtwork({ spec, className, idPrefix, svgRef }: Props) {
  const reactId = useId().replace(/[^a-zA-Z0-9]/g, "");
  const logo = useLogoInfo(spec.logoUrl);
  if (spec.design) {
    // A free design keeps its own size; another format shows it fitted (e.g. a square design as a banner).
    const { w, h } = ASPECT_DIMENSIONS[spec.aspectRatio] ?? ASPECT_DIMENSIONS["1:1"];
    return <DesignSvg design={spec.design} uid={idPrefix || `d${reactId}`} svgRef={svgRef} className={className} outW={w} outH={h} />;
  }
  return <MinimalPoster spec={spec} uid={idPrefix || `p${reactId}`} className={className} svgRef={svgRef} logo={logo} />;
}

/** The logo's shape, and whether its corners are solid, so the poster can size it and decide on a white tile. */
export function useLogoInfo(url: string | null | undefined): LogoInfo | null {
  const [info, setInfo] = useState<LogoInfo | null>(null);
  useEffect(() => {
    setInfo(null);
    if (!url) return;
    let alive = true;
    const img = new Image();
    img.onload = () => {
      if (!alive || !img.naturalWidth || !img.naturalHeight) return;
      let opaque = false;
      try {
        const c = document.createElement("canvas");
        c.width = c.height = 16;
        const g = c.getContext("2d");
        if (g) {
          g.drawImage(img, 0, 0, 16, 16);
          const d = g.getImageData(0, 0, 16, 16).data;
          opaque = [0, 15, 240, 255].every((px) => (d[px * 4 + 3] ?? 0) >= 250);
        }
      } catch {
        /* unreadable image: treat as transparent */
      }
      setInfo({ aspect: img.naturalWidth / img.naturalHeight, opaque });
    };
    img.src = url;
    return () => {
      alive = false;
    };
  }, [url]);
  return info;
}
