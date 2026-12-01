/**
 * Pure vector festival motif artwork (240×240 viewBox) with per-instance gradient IDs
 * and zero external URLs so each motif renders sharply in inline SVG AND exports cleanly to Canvas.
 */

export const MOTIF_OPTIONS: { key: string; label: string }[] = [
  { key: "diya_mandala", label: "Diwali Diya & Mandala" },
  { key: "kalash_coins", label: "Sacred Kalash & Coins" },
  { key: "gulal_splash", label: "Holi Gulal Splash" },
  { key: "ganesha_lotus", label: "Ganesha Lotus Crest" },
  { key: "garba_dandiya", label: "Navratri Dandiya Wheel" },
  { key: "bow_arrow_gold", label: "Dussehra Golden Bow" },
  { key: "rakhi_silk", label: "Rakhi Silk Medallion" },
  { key: "crescent_lantern", label: "Eid Crescent & Lantern" },
  { key: "kite_sun", label: "Sankranti Kites & Sun" },
  { key: "pongal_pot", label: "Pongal Pot & Sugarcane" },
  { key: "pookalam_boat", label: "Onam Pookalam & Boat" },
  { key: "flute_peacock", label: "Krishna Flute & Feather" },
  { key: "kalash_toran", label: "Gudi Padwa Kalash" },
  { key: "tricolor_chakra", label: "Independence Tricolour" },
  { key: "tricolor_arch", label: "Republic Monument" },
  { key: "holly_star", label: "Christmas Pine & Gifts" },
  { key: "fireworks_star", label: "New Year Fireworks" },
];

function radialRing(cx: number, cy: number, r: number, count: number, color: string, opacity = 0.55, dotR = 3.5): string {
  const dots: string[] = [];
  for (let i = 0; i < count; i++) {
    const a = (Math.PI * 2 * i) / count;
    const x = (cx + Math.cos(a) * r).toFixed(1);
    const y = (cy + Math.sin(a) * r).toFixed(1);
    dots.push(`<circle cx="${x}" cy="${y}" r="${dotR}" fill="${color}" fill-opacity="${opacity}" />`);
  }
  return dots.join("");
}

function petalRing(cx: number, cy: number, r1: number, r2: number, count: number, color: string, opacity = 0.3): string {
  const items: string[] = [];
  for (let i = 0; i < count; i++) {
    const deg = ((360 / count) * i).toFixed(1);
    items.push(
      `<path d="M${cx} ${cy - r2} Q${cx + 12} ${cy - (r1 + r2) / 2} ${cx} ${cy - r1} Q${cx - 12} ${cy - (r1 + r2) / 2} ${cx} ${cy - r2} Z" fill="${color}" fill-opacity="${opacity}" transform="rotate(${deg} ${cx} ${cy})" />`,
    );
  }
  return items.join("");
}

function spokes(cx: number, cy: number, r1: number, r2: number, count: number, color: string, width = 2, opacity = 0.85): string {
  const items: string[] = [];
  for (let i = 0; i < count; i++) {
    const a = (Math.PI * 2 * i) / count;
    const x1 = (cx + Math.cos(a) * r1).toFixed(1);
    const y1 = (cy + Math.sin(a) * r1).toFixed(1);
    const x2 = (cx + Math.cos(a) * r2).toFixed(1);
    const y2 = (cy + Math.sin(a) * r2).toFixed(1);
    items.push(`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${color}" stroke-width="${width}" stroke-opacity="${opacity}" />`);
  }
  return items.join("");
}

/** Inner SVG markup for a 240×240 festival motif with scoped gradient IDs. */
/** `halo: false` drops the soft glow disc behind the emblem (used by the minimal styles). */
export function motifInnerMarkup(motifKey: string, accent: string, secondary: string, uid = "m", opts: { halo?: boolean } = {}): string {
  const glowId = `${uid}-glow`;
  const goldId = `${uid}-gold`;
  const glow = `<defs>
    <radialGradient id="${glowId}" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="${accent}" stop-opacity="0.48"/>
      <stop offset="60%" stop-color="${secondary}" stop-opacity="0.16"/>
      <stop offset="100%" stop-color="${accent}" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="${goldId}" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#fff8d6"/>
      <stop offset="45%" stop-color="${accent}"/>
      <stop offset="100%" stop-color="${secondary}"/>
    </linearGradient>
  </defs>
  ${opts.halo === false ? "" : `<circle cx="120" cy="120" r="108" fill="url(#${glowId})"/>`}`;

  switch (motifKey) {
    case "diya_mandala":
      return (
        glow +
        petalRing(120, 120, 44, 96, 16, accent, 0.28) +
        radialRing(120, 120, 98, 20, secondary, 0.72, 3) +
        `<circle cx="120" cy="120" r="80" fill="none" stroke="${accent}" stroke-width="1.5" stroke-opacity="0.5" stroke-dasharray="4 4"/>` +
        `<path d="M120 30 C142 64 148 92 120 112 C92 92 98 64 120 30 Z" fill="${secondary}" fill-opacity="0.9"/>` +
        `<path d="M120 48 C133 72 135 92 120 108 C105 92 107 72 120 48 Z" fill="#fff7cc"/>` +
        `<path d="M46 134 Q120 116 194 134 C180 178 148 196 120 196 C92 196 60 178 46 134 Z" fill="url(#${goldId})" stroke="#fff7cc" stroke-width="2.2"/>` +
        `<path d="M62 142 Q120 158 178 142" fill="none" stroke="#ffffff" stroke-opacity="0.6" stroke-width="2"/>` +
        `<path d="M74 162 Q120 178 166 162" fill="none" stroke="#ffffff" stroke-opacity="0.45" stroke-width="1.8"/>` +
        `<ellipse cx="120" cy="200" rx="48" ry="7" fill="${accent}" fill-opacity="0.35"/>`
      );

    case "kalash_coins":
      return (
        glow +
        petalRing(120, 120, 56, 98, 12, accent, 0.26) +
        `<path d="M120 84 C96 52 72 52 62 72 C82 86 104 92 120 84 Z" fill="#16a34a" stroke="#bbf7d0" stroke-width="1.5"/>` +
        `<path d="M120 84 C144 52 168 52 178 72 C158 86 136 92 120 84 Z" fill="#15803d" stroke="#bbf7d0" stroke-width="1.5"/>` +
        `<path d="M120 80 C106 42 120 30 120 30 C120 30 134 42 120 80 Z" fill="#22c55e" stroke="#bbf7d0" stroke-width="1.5"/>` +
        `<circle cx="120" cy="76" r="22" fill="#78350f" stroke="${accent}" stroke-width="2"/>` +
        `<path d="M88 94 L152 94 L144 108 C176 120 180 176 144 192 L96 192 C60 176 64 120 96 108 Z" fill="url(#${goldId})" stroke="#fff7cc" stroke-width="2"/>` +
        `<rect x="82" y="88" width="76" height="10" rx="5" fill="${accent}" stroke="#fff7cc" stroke-width="1.5"/>` +
        `<circle cx="70" cy="186" r="14" fill="${accent}" stroke="#fffbeb" stroke-width="2"/>` +
        `<circle cx="96" cy="194" r="13" fill="${secondary}" stroke="#fffbeb" stroke-width="2"/>` +
        `<circle cx="158" cy="190" r="14" fill="${accent}" stroke="#fffbeb" stroke-width="2"/>` +
        `<text x="120" y="156" text-anchor="middle" font-size="28" font-weight="800" fill="#ffffff" fill-opacity="0.95">₹</text>`
      );

    case "gulal_splash":
      return (
        glow +
        `<circle cx="90" cy="94" r="54" fill="#ec4899" fill-opacity="0.58"/>` +
        `<circle cx="154" cy="96" r="48" fill="#06b6d4" fill-opacity="0.58"/>` +
        `<circle cx="122" cy="148" r="52" fill="${accent}" fill-opacity="0.65"/>` +
        `<circle cx="78" cy="144" r="30" fill="#8b5cf6" fill-opacity="0.52"/>` +
        `<circle cx="166" cy="150" r="26" fill="#22c55e" fill-opacity="0.55"/>` +
        radialRing(120, 120, 94, 18, "#ffffff", 0.7, 3.2) +
        radialRing(120, 120, 74, 12, secondary, 0.88, 4.2) +
        `<circle cx="120" cy="120" r="38" fill="#ffffff" fill-opacity="0.22" stroke="#ffffff" stroke-width="2"/>` +
        `<path d="M120 92 L128 114 L150 120 L128 126 L120 148 L112 126 L90 120 L112 114 Z" fill="#ffffff" fill-opacity="0.95"/>`
      );

    case "ganesha_lotus":
      return (
        glow +
        petalRing(120, 124, 54, 98, 16, accent, 0.28) +
        `<circle cx="120" cy="120" r="82" fill="none" stroke="${accent}" stroke-width="2" stroke-opacity="0.6"/>` +
        `<path d="M62 178 Q90 156 120 174 Q150 156 178 178 Q150 198 120 194 Q90 198 62 178 Z" fill="url(#${goldId})" fill-opacity="0.92"/>` +
        `<path d="M104 62 L120 34 L136 62 Z" fill="url(#${goldId})" stroke="#fffbeb" stroke-width="1.5"/>` +
        `<path d="M94 74 Q120 62 146 74 L140 86 Q120 78 100 86 Z" fill="${accent}"/>` +
        `<path d="M90 92 C58 84 54 128 84 134 C90 124 92 106 90 92 Z" fill="${secondary}" fill-opacity="0.88" stroke="#fffbeb" stroke-width="1.5"/>` +
        `<path d="M150 92 C182 84 186 128 156 134 C150 124 148 106 150 92 Z" fill="${secondary}" fill-opacity="0.88" stroke="#fffbeb" stroke-width="1.5"/>` +
        `<path d="M92 92 C92 78 148 78 148 92 C148 120 132 128 126 142 C122 154 134 162 146 154 C152 150 156 160 144 168 C124 178 108 164 110 142 C110 126 92 118 92 92 Z" fill="url(#${goldId})" stroke="#fffbeb" stroke-width="2"/>` +
        `<path d="M120 90 L120 104" stroke="#dc2626" stroke-width="3.5" stroke-linecap="round"/>`
      );

    case "garba_dandiya":
      return (
        glow +
        `<circle cx="120" cy="120" r="88" fill="none" stroke="${accent}" stroke-width="2.5" stroke-dasharray="10 6"/>` +
        radialRing(120, 120, 76, 16, "#ffffff", 0.85, 4) +
        petalRing(120, 120, 40, 72, 8, secondary, 0.35) +
        `<g transform="rotate(-34 120 120)">
          <rect x="112" y="34" width="16" height="172" rx="8" fill="url(#${goldId})" stroke="#fffbeb" stroke-width="2"/>
          <line x1="112" y1="68" x2="128" y2="68" stroke="${secondary}" stroke-width="4"/>
          <line x1="112" y1="120" x2="128" y2="120" stroke="${secondary}" stroke-width="4"/>
          <line x1="112" y1="172" x2="128" y2="172" stroke="${secondary}" stroke-width="4"/>
        </g>` +
        `<g transform="rotate(34 120 120)">
          <rect x="112" y="34" width="16" height="172" rx="8" fill="${secondary}" stroke="#fffbeb" stroke-width="2"/>
          <line x1="112" y1="68" x2="128" y2="68" stroke="${accent}" stroke-width="4"/>
          <line x1="112" y1="120" x2="128" y2="120" stroke="${accent}" stroke-width="4"/>
          <line x1="112" y1="172" x2="128" y2="172" stroke="${accent}" stroke-width="4"/>
        </g>` +
        `<circle cx="120" cy="120" r="14" fill="#fffbeb" stroke="${accent}" stroke-width="3"/>`
      );

    case "bow_arrow_gold":
      return (
        glow +
        `<circle cx="120" cy="120" r="76" fill="${accent}" fill-opacity="0.16" stroke="${accent}" stroke-width="2"/>` +
        spokes(120, 120, 78, 98, 16, secondary, 2, 0.65) +
        `<path d="M148 42 C84 68 84 172 148 198" fill="none" stroke="url(#${goldId})" stroke-width="10" stroke-linecap="round"/>` +
        `<line x1="148" y1="44" x2="148" y2="196" stroke="#fffbeb" stroke-width="2" stroke-opacity="0.85"/>` +
        `<line x1="56" y1="120" x2="194" y2="120" stroke="#fffbeb" stroke-width="4" stroke-linecap="round"/>` +
        `<polygon points="204,120 176,106 184,120 176,134" fill="url(#${goldId})"/>` +
        `<polygon points="52,120 72,110 66,120 72,130" fill="${secondary}"/>`
      );

    case "rakhi_silk":
      return (
        glow +
        `<path d="M16 120 Q68 96 120 120 Q172 144 224 120" fill="none" stroke="${secondary}" stroke-width="7" stroke-linecap="round"/>` +
        `<path d="M16 126 Q68 104 120 126 Q172 148 224 126" fill="none" stroke="${accent}" stroke-width="3" stroke-linecap="round"/>` +
        `<circle cx="46" cy="112" r="6" fill="#fffbeb" stroke="${accent}" stroke-width="2"/>` +
        `<circle cx="64" cy="110" r="7" fill="${accent}" stroke="#fffbeb" stroke-width="1.5"/>` +
        `<circle cx="176" cy="130" r="7" fill="${accent}" stroke="#fffbeb" stroke-width="1.5"/>` +
        `<circle cx="194" cy="128" r="6" fill="#fffbeb" stroke="${accent}" stroke-width="2"/>` +
        petalRing(120, 120, 26, 60, 12, secondary, 0.9) +
        radialRing(120, 120, 62, 16, "#fffbeb", 0.95, 4) +
        `<circle cx="120" cy="120" r="34" fill="url(#${goldId})" stroke="#fffbeb" stroke-width="3"/>` +
        `<circle cx="120" cy="120" r="18" fill="${secondary}" stroke="#fffbeb" stroke-width="2"/>`
      );

    case "crescent_lantern":
      return (
        glow +
        radialRing(120, 120, 96, 12, accent, 0.55, 2.5) +
        `<path d="M148 44 A68 68 0 1 0 184 164 A54 54 0 1 1 148 44 Z" fill="url(#${goldId})" stroke="#fffbeb" stroke-width="2"/>` +
        `<line x1="154" y1="40" x2="154" y2="86" stroke="#fffbeb" stroke-width="2"/>` +
        `<polygon points="154,84 134,104 138,144 154,158 170,144 174,104" fill="${secondary}" fill-opacity="0.92" stroke="#fffbeb" stroke-width="2"/>` +
        `<circle cx="154" cy="122" r="9" fill="#fffbeb"/>` +
        `<path d="M98 76 L104 90 L118 96 L104 102 L98 116 L92 102 L78 96 L92 90 Z" fill="#fffbeb"/>`
      );

    case "kite_sun":
      return (
        glow +
        `<circle cx="126" cy="128" r="56" fill="${accent}" fill-opacity="0.35" stroke="${accent}" stroke-width="2"/>` +
        spokes(126, 128, 60, 82, 12, accent, 2.5, 0.72) +
        `<polygon points="104,40 162,92 104,152 46,92" fill="url(#${goldId})" stroke="#fffbeb" stroke-width="2.5"/>` +
        `<line x1="104" y1="40" x2="104" y2="152" stroke="#fffbeb" stroke-width="2"/>` +
        `<path d="M46 92 Q104 72 162 92" fill="none" stroke="#fffbeb" stroke-width="2"/>` +
        `<polygon points="104,152 90,174 118,174" fill="${secondary}" stroke="#fffbeb" stroke-width="1.5"/>` +
        `<polygon points="178,76 208,104 178,136 148,104" fill="${secondary}" stroke="#fffbeb" stroke-width="2"/>` +
        `<path d="M104 174 Q120 202 152 214" fill="none" stroke="#fffbeb" stroke-width="2" stroke-dasharray="4 4"/>`
      );

    case "pongal_pot":
      return (
        glow +
        `<line x1="68" y1="42" x2="88" y2="196" stroke="#22c55e" stroke-width="9" stroke-linecap="round"/>` +
        `<line x1="172" y1="42" x2="152" y2="196" stroke="#16a34a" stroke-width="9" stroke-linecap="round"/>` +
        `<circle cx="120" cy="88" r="38" fill="${accent}" fill-opacity="0.55"/>` +
        `<path d="M74 116 C64 156 84 196 120 196 C156 196 176 156 166 116 Z" fill="#b45309" stroke="${accent}" stroke-width="2.5"/>` +
        `<rect x="78" y="104" width="84" height="14" rx="7" fill="${accent}" stroke="#fffbeb" stroke-width="1.5"/>` +
        `<path d="M84 104 Q102 82 120 96 Q138 82 156 104 Q146 122 134 114 Q120 132 106 114 Q94 122 84 104 Z" fill="#fffbeb"/>` +
        `<path d="M90 148 Q120 162 150 148" fill="none" stroke="#fde047" stroke-width="3"/>`
      );

    case "pookalam_boat":
      return (
        glow +
        petalRing(120, 114, 38, 86, 16, accent, 0.45) +
        petalRing(120, 114, 24, 60, 12, secondary, 0.55) +
        `<circle cx="120" cy="114" r="34" fill="url(#${goldId})" stroke="#fffbeb" stroke-width="2"/>` +
        `<path d="M36 168 Q120 192 204 154 L190 178 Q120 202 48 182 Z" fill="url(#${goldId})" stroke="#fffbeb" stroke-width="2"/>` +
        `<path d="M44 198 Q120 190 196 198" fill="none" stroke="#fffbeb" stroke-opacity="0.6" stroke-width="2.5"/>`
      );

    case "flute_peacock":
      return (
        glow +
        `<ellipse cx="146" cy="86" rx="44" ry="56" transform="rotate(24 146 86)" fill="#059669" fill-opacity="0.85" stroke="${accent}" stroke-width="2"/>` +
        `<ellipse cx="146" cy="84" rx="28" ry="38" transform="rotate(24 146 84)" fill="#1d4ed8"/>` +
        `<ellipse cx="146" cy="84" rx="14" ry="20" transform="rotate(24 146 84)" fill="${accent}"/>` +
        `<circle cx="146" cy="84" r="7" fill="#0f172a"/>` +
        `<g transform="rotate(-28 120 144)">
          <rect x="34" y="136" width="172" height="16" rx="8" fill="url(#${goldId})" stroke="#fffbeb" stroke-width="2"/>
          <circle cx="88" cy="144" r="2.8" fill="#451a03"/>
          <circle cx="108" cy="144" r="2.8" fill="#451a03"/>
          <circle cx="128" cy="144" r="2.8" fill="#451a03"/>
          <circle cx="148" cy="144" r="2.8" fill="#451a03"/>
          <circle cx="168" cy="144" r="2.8" fill="#451a03"/>
        </g>`
      );

    case "kalash_toran":
      return (
        glow +
        `<line x1="120" y1="54" x2="120" y2="206" stroke="${accent}" stroke-width="8" stroke-linecap="round"/>` +
        `<path d="M120 74 L74 102 L82 162 L120 146 L158 162 L166 102 Z" fill="${secondary}" stroke="${accent}" stroke-width="2"/>` +
        `<path d="M84 88 Q120 118 156 88" fill="none" stroke="#22c55e" stroke-width="6" stroke-linecap="round"/>` +
        `<circle cx="102" cy="98" r="7" fill="${accent}"/>` +
        `<circle cx="120" cy="104" r="8" fill="${accent}"/>` +
        `<circle cx="138" cy="98" r="7" fill="${accent}"/>` +
        `<path d="M98 62 C98 42 142 42 142 62 L134 74 L106 74 Z" fill="url(#${goldId})" stroke="#fffbeb" stroke-width="2"/>`
      );

    case "tricolor_chakra":
      return (
        glow +
        `<path d="M36 74 Q120 46 204 74 L204 94 Q120 66 36 94 Z" fill="#f97316"/>` +
        `<path d="M36 96 Q120 68 204 96 L204 144 Q120 116 36 144 Z" fill="#ffffff" fill-opacity="0.96"/>` +
        `<path d="M36 146 Q120 118 204 146 L204 166 Q120 138 36 166 Z" fill="#16a34a"/>` +
        `<circle cx="120" cy="120" r="24" fill="none" stroke="#1e3a8a" stroke-width="3"/>` +
        spokes(120, 120, 4, 23, 24, "#1e3a8a", 1.4, 0.95) +
        `<circle cx="120" cy="120" r="4" fill="#1e3a8a"/>`
      );

    case "tricolor_arch":
      return (
        glow +
        `<path d="M52 192 L52 112 A68 68 0 0 1 188 112 L188 192 Z" fill="none" stroke="${accent}" stroke-width="4"/>` +
        `<path d="M68 192 L68 118 A52 52 0 0 1 172 118 L172 192" fill="none" stroke="#ffffff" stroke-width="3"/>` +
        `<path d="M84 192 L84 124 A36 36 0 0 1 156 124 L156 192" fill="none" stroke="${secondary}" stroke-width="3"/>` +
        `<circle cx="120" cy="116" r="26" fill="#ffffff" stroke="#1e3a8a" stroke-width="3"/>` +
        spokes(120, 116, 4, 24, 24, "#1e3a8a", 1.3, 0.95)
      );

    case "holly_star":
      return (
        glow +
        radialRing(120, 120, 96, 16, "#ffffff", 0.5, 2.8) +
        `<circle cx="120" cy="122" r="82" fill="none" stroke="${accent}" stroke-opacity="0.35" stroke-width="1.8" stroke-dasharray="5 6"/>` +
        `<ellipse cx="120" cy="202" rx="64" ry="10" fill="#000000" fill-opacity="0.18"/>` +
        `<polygon points="120,42 74,104 166,104" fill="#16a34a" stroke="#dcfce7" stroke-width="1.8"/>` +
        `<polygon points="120,76 60,146 180,146" fill="#15803d" stroke="#dcfce7" stroke-width="1.8"/>` +
        `<polygon points="120,112 46,184 194,184" fill="#166534" stroke="#dcfce7" stroke-width="1.8"/>` +
        `<path d="M90 92 Q120 106 150 92" fill="none" stroke="url(#${goldId})" stroke-width="3.5" stroke-linecap="round"/>` +
        `<path d="M74 132 Q120 150 166 132" fill="none" stroke="url(#${goldId})" stroke-width="4" stroke-linecap="round"/>` +
        `<path d="M58 170 Q120 190 182 170" fill="none" stroke="url(#${goldId})" stroke-width="4.5" stroke-linecap="round"/>` +
        `<rect x="108" y="184" width="24" height="20" rx="3" fill="#78350f"/>` +
        `<rect x="64" y="180" width="26" height="22" rx="4" fill="#dc2626" stroke="#fffbeb" stroke-width="1.5"/>` +
        `<line x1="77" y1="180" x2="77" y2="202" stroke="#fde047" stroke-width="3"/>` +
        `<rect x="148" y="182" width="28" height="20" rx="4" fill="${accent}" stroke="#fffbeb" stroke-width="1.5"/>` +
        `<line x1="162" y1="182" x2="162" y2="202" stroke="#b91c1c" stroke-width="3"/>` +
        `<path d="M120 12 L127 32 L147 39 L127 46 L120 66 L113 46 L93 39 L113 32 Z" fill="url(#${goldId})" stroke="#fffbeb" stroke-width="1.5"/>` +
        `<circle cx="106" cy="90" r="5.5" fill="#ef4444" stroke="#fff" stroke-width="1.2"/>` +
        `<circle cx="136" cy="124" r="6.5" fill="#fde047" stroke="#fff" stroke-width="1.2"/>` +
        `<circle cx="94" cy="156" r="6.5" fill="#ef4444" stroke="#fff" stroke-width="1.2"/>` +
        `<circle cx="146" cy="166" r="6.5" fill="#fde047" stroke="#fff" stroke-width="1.2"/>`
      );

    case "fireworks_star":
    default:
      return (
        glow +
        spokes(120, 120, 22, 92, 20, accent, 2.8, 0.9) +
        spokes(120, 120, 34, 74, 20, secondary, 2, 0.78) +
        radialRing(120, 120, 92, 20, "#fffbeb", 0.95, 3.8) +
        `<circle cx="120" cy="120" r="22" fill="url(#${goldId})" stroke="#fffbeb" stroke-width="2"/>` +
        `<path d="M120 88 L126 114 L152 120 L126 126 L120 152 L114 126 L88 120 L114 114 Z" fill="#ffffff"/>`
      );
  }
}

export function motifSvgString(motifKey: string, accent: string, secondary: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 240" width="240" height="240">${motifInnerMarkup(motifKey, accent, secondary)}</svg>`;
}
