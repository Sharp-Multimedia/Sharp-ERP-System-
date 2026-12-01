/**
 * Self-contained pure TypeScript QR Code matrix encoder (ISO/IEC 18004, byte mode, ECC Level M, versions 1–9).
 * Zero network calls or external runtime dependencies, so QR codes always export sharply inside SVG.
 */

// GF(256) tables with primitive polynomial x^8 + x^4 + x^3 + x^2 + 1 (0x11d)
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255]!;
})();

function gfMul(a: number, b: number): number {
  return a === 0 || b === 0 ? 0 : GF_EXP[GF_LOG[a]! + GF_LOG[b]!]!;
}

function rsGeneratorPoly(ecCount: number): number[] {
  let poly = [1];
  for (let i = 0; i < ecCount; i++) {
    const next = new Array<number>(poly.length + 1).fill(0);
    const root = GF_EXP[i]!;
    for (let j = 0; j < poly.length; j++) {
      next[j]! ^= poly[j]!;
      next[j + 1]! ^= gfMul(poly[j]!, root);
    }
    poly = next;
  }
  return poly;
}

function rsRemainder(data: number[], ecCount: number): number[] {
  const gen = rsGeneratorPoly(ecCount);
  const msg = [...data, ...new Array<number>(ecCount).fill(0)];
  for (let i = 0; i < data.length; i++) {
    const factor = msg[i]!;
    if (factor === 0) continue;
    for (let j = 0; j < gen.length; j++) {
      msg[i + j]! ^= gfMul(gen[j]!, factor);
    }
  }
  return msg.slice(data.length);
}

interface VersionSpec {
  version: number;
  size: number;
  ecPerBlock: number;
  blocks: [count: number, dataWords: number][];
  alignments: number[];
}

// Level M specifications (ISO/IEC 18004)
const SPECS: VersionSpec[] = [
  { version: 1, size: 21, ecPerBlock: 10, blocks: [[1, 16]], alignments: [] },
  { version: 2, size: 25, ecPerBlock: 16, blocks: [[1, 28]], alignments: [6, 18] },
  { version: 3, size: 29, ecPerBlock: 26, blocks: [[1, 44]], alignments: [6, 22] },
  { version: 4, size: 33, ecPerBlock: 18, blocks: [[2, 32]], alignments: [6, 26] },
  { version: 5, size: 37, ecPerBlock: 24, blocks: [[2, 43]], alignments: [6, 30] },
  { version: 6, size: 41, ecPerBlock: 16, blocks: [[4, 27]], alignments: [6, 34] },
  { version: 7, size: 45, ecPerBlock: 18, blocks: [[4, 31]], alignments: [6, 22, 38] },
  { version: 8, size: 49, ecPerBlock: 22, blocks: [[2, 38], [2, 39]], alignments: [6, 24, 42] },
  { version: 9, size: 53, ecPerBlock: 22, blocks: [[3, 36], [2, 37]], alignments: [6, 26, 46] },
];

function bchFormatInfo(mask: number): number {
  // Error correction M = 00 -> 2-bit EC indicator = 00, format = (0 << 3) | mask
  const data = mask & 7;
  let bits = data << 10;
  for (let i = 4; i >= 0; i--) {
    if (bits & (1 << (i + 10))) bits ^= 0x537 << i;
  }
  return (((data << 10) | bits) ^ 0x5412) & 0x7fff;
}

function bchVersionInfo(version: number): number {
  let bits = version << 12;
  for (let i = 5; i >= 0; i--) {
    if (bits & (1 << (i + 12))) bits ^= 0x1f25 << i;
  }
  return (version << 12) | bits;
}

function buildCodewords(bytes: Uint8Array, spec: VersionSpec): number[] {
  const totalData = spec.blocks.reduce((sum, [c, d]) => sum + c * d, 0);
  const bits: number[] = [];
  const pushBits = (val: number, len: number) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1);
  };
  // Mode 0100 (Byte), 8-bit character count for versions 1..9
  pushBits(0b0100, 4);
  pushBits(bytes.length, 8);
  for (const b of bytes) pushBits(b, 8);
  const maxBits = totalData * 8;
  for (let i = 0; i < 4 && bits.length < maxBits; i++) bits.push(0);
  while (bits.length % 8 !== 0) bits.push(0);
  const codewords: number[] = [];
  for (let i = 0; i < bits.length; i += 8) {
    let byte = 0;
    for (let j = 0; j < 8; j++) byte = (byte << 1) | bits[i + j]!;
    codewords.push(byte);
  }
  let padIdx = 0;
  while (codewords.length < totalData) {
    codewords.push(padIdx++ % 2 === 0 ? 0xec : 0x11);
  }

  // Split into blocks + interleave
  const dataBlocks: number[][] = [];
  const ecBlocks: number[][] = [];
  let off = 0;
  for (const [count, len] of spec.blocks) {
    for (let b = 0; b < count; b++) {
      const slice = codewords.slice(off, off + len);
      off += len;
      dataBlocks.push(slice);
      ecBlocks.push(rsRemainder(slice, spec.ecPerBlock));
    }
  }
  const out: number[] = [];
  const maxData = Math.max(...dataBlocks.map((d) => d.length));
  for (let i = 0; i < maxData; i++) {
    for (const blk of dataBlocks) if (i < blk.length) out.push(blk[i]!);
  }
  for (let i = 0; i < spec.ecPerBlock; i++) {
    for (const blk of ecBlocks) out.push(blk[i]!);
  }
  return out;
}

function penaltyScore(grid: Uint8Array, size: number): number {
  let score = 0;
  // Rule 1: consecutive runs >= 5
  for (let r = 0; r < size; r++) {
    let hRun = 1;
    let vRun = 1;
    for (let c = 1; c < size; c++) {
      hRun = grid[r * size + c] === grid[r * size + c - 1] ? hRun + 1 : (score += hRun >= 5 ? hRun - 2 : 0, 1);
      vRun = grid[c * size + r] === grid[(c - 1) * size + r] ? vRun + 1 : (score += vRun >= 5 ? vRun - 2 : 0, 1);
    }
    if (hRun >= 5) score += hRun - 2;
    if (vRun >= 5) score += vRun - 2;
  }
  // Rule 2: 2x2 same-colour blocks
  for (let r = 0; r < size - 1; r++) {
    for (let c = 0; c < size - 1; c++) {
      const v = grid[r * size + c];
      if (v === grid[r * size + c + 1] && v === grid[(r + 1) * size + c] && v === grid[(r + 1) * size + c + 1]) score += 3;
    }
  }
  // Rule 4: dark ratio balance
  let dark = 0;
  for (let i = 0; i < grid.length; i++) dark += grid[i]!;
  const pct = (dark * 100) / grid.length;
  score += Math.floor(Math.abs(pct - 50) / 5) * 10;
  return score;
}

function maskBit(mask: number, r: number, c: number): boolean {
  switch (mask) {
    case 0: return (r + c) % 2 === 0;
    case 1: return r % 2 === 0;
    case 2: return c % 3 === 0;
    case 3: return (r + c) % 3 === 0;
    case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    default: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
  }
}

export interface QrMatrix {
  size: number;
  modules: boolean[][];
}

/** Generate a QR Code boolean matrix for any UTF-8 text (URL, UPI string, shop link, phone). */
export function generateQrMatrix(text: string): QrMatrix {
  const utf8 = new TextEncoder().encode((text || "https://sharperp.in").trim() || "https://sharperp.in");
  const spec =
    SPECS.find((s) => s.blocks.reduce((sum, [c, d]) => sum + c * d, 0) * 8 - 12 >= utf8.length * 8) ??
    SPECS[SPECS.length - 1]!;
  const maxBytes = Math.floor((spec.blocks.reduce((sum, [c, d]) => sum + c * d, 0) * 8 - 12) / 8);
  const clipped = utf8.length > maxBytes ? utf8.slice(0, maxBytes) : utf8;
  const codewords = buildCodewords(clipped, spec);

  const N = spec.size;
  const fixed = new Uint8Array(N * N);
  const base = new Uint8Array(N * N);

  const setFixed = (r: number, c: number, val: number) => {
    if (r < 0 || c < 0 || r >= N || c >= N) return;
    fixed[r * N + c] = 1;
    base[r * N + c] = val;
  };

  // Finder patterns + separators
  const placeFinder = (tr: number, tc: number) => {
    for (let r = -1; r <= 7; r++) {
      for (let c = -1; c <= 7; c++) {
        const inBox = r >= 0 && r <= 6 && c >= 0 && c <= 6;
        const onDark = inBox && (r === 0 || r === 6 || c === 0 || c === 6 || (r >= 2 && r <= 4 && c >= 2 && c <= 4));
        setFixed(tr + r, tc + c, onDark ? 1 : 0);
      }
    }
  };
  placeFinder(0, 0);
  placeFinder(0, N - 7);
  placeFinder(N - 7, 0);

  // Alignment patterns
  for (const ar of spec.alignments) {
    for (const ac of spec.alignments) {
      if ((ar <= 8 && ac <= 8) || (ar <= 8 && ac >= N - 9) || (ar >= N - 9 && ac <= 8)) continue;
      for (let r = -2; r <= 2; r++) {
        for (let c = -2; c <= 2; c++) {
          setFixed(ar + r, ac + c, Math.abs(r) === 2 || Math.abs(c) === 2 || (r === 0 && c === 0) ? 1 : 0);
        }
      }
    }
  }

  // Timing patterns
  for (let i = 8; i < N - 8; i++) {
    setFixed(6, i, i % 2 === 0 ? 1 : 0);
    setFixed(i, 6, i % 2 === 0 ? 1 : 0);
  }

  // Dark module & reserve format info cells
  setFixed(N - 8, 8, 1);
  for (let i = 0; i <= 8; i++) {
    if (i !== 6) {
      fixed[8 * N + i] = 1;
      fixed[i * N + 8] = 1;
    }
  }
  for (let i = N - 8; i < N; i++) fixed[8 * N + i] = 1;
  for (let i = N - 7; i < N; i++) fixed[i * N + 8] = 1;

  // Version info (v >= 7)
  if (spec.version >= 7) {
    const vBits = bchVersionInfo(spec.version);
    for (let i = 0; i < 18; i++) {
      const bit = (vBits >> i) & 1;
      setFixed(Math.floor(i / 3), N - 11 + (i % 3), bit);
      setFixed(N - 11 + (i % 3), Math.floor(i / 3), bit);
    }
  }

  // Fill data bits in zig-zag order
  const dataBits: number[] = [];
  for (const cw of codewords) {
    for (let b = 7; b >= 0; b--) dataBits.push((cw >> b) & 1);
  }
  let bitIdx = 0;
  let up = true;
  for (let col = N - 1; col > 0; col -= 2) {
    if (col === 6) col--;
    for (let step = 0; step < N; step++) {
      const r = up ? N - 1 - step : step;
      for (const c of [col, col - 1]) {
        if (!fixed[r * N + c]) {
          base[r * N + c] = bitIdx < dataBits.length ? dataBits[bitIdx++]! : 0;
        }
      }
    }
    up = !up;
  }

  // Evaluate all 8 masks and choose the lowest penalty
  let bestGrid = base;
  let bestScore = Infinity;
  for (let mask = 0; mask < 8; mask++) {
    const grid = new Uint8Array(base);
    for (let r = 0; r < N; r++) {
      for (let c = 0; c < N; c++) {
        if (!fixed[r * N + c] && maskBit(mask, r, c)) grid[r * N + c]! ^= 1;
      }
    }
    const fmt = bchFormatInfo(mask);
    const fmtCoordsA: [number, number][] = [
      [8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8],
      [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8],
    ];
    const fmtCoordsB: [number, number][] = [
      [N - 1, 8], [N - 2, 8], [N - 3, 8], [N - 4, 8], [N - 5, 8], [N - 6, 8], [N - 7, 8],
      [8, N - 8], [8, N - 7], [8, N - 6], [8, N - 5], [8, N - 4], [8, N - 3], [8, N - 2], [8, N - 1],
    ];
    for (let i = 0; i < 15; i++) {
      const bit = (fmt >> i) & 1;
      const [ra, ca] = fmtCoordsA[14 - i]!;
      const [rb, cb] = fmtCoordsB[i]!;
      grid[ra * N + ca] = bit;
      grid[rb * N + cb] = bit;
    }

    const score = penaltyScore(grid, N);
    if (score < bestScore) {
      bestScore = score;
      bestGrid = grid;
    }
  }

  const modules: boolean[][] = [];
  for (let r = 0; r < N; r++) {
    const row: boolean[] = [];
    for (let c = 0; c < N; c++) row.push(bestGrid[r * N + c] === 1);
    modules.push(row);
  }
  return { size: N, modules };
}

/** Build a single compound SVG path for all dark QR modules starting at (ox, oy) with module size `cell`. */
export function qrSvgPath(matrix: QrMatrix, ox: number, oy: number, cell: number, rounded = false): string {
  const cmds: string[] = [];
  const r = rounded ? cell * 0.28 : 0;
  for (let row = 0; row < matrix.size; row++) {
    for (let col = 0; col < matrix.size; col++) {
      if (!matrix.modules[row]![col]) continue;
      const x = +(ox + col * cell).toFixed(2);
      const y = +(oy + row * cell).toFixed(2);
      const s = +cell.toFixed(2);
      if (!rounded) {
        cmds.push(`M${x} ${y}h${s}v${s}h-${s}Z`);
      } else {
        const rr = +r.toFixed(2);
        cmds.push(
          `M${x + rr} ${y}h${(s - 2 * rr).toFixed(2)}a${rr} ${rr} 0 0 1 ${rr} ${rr}v${(s - 2 * rr).toFixed(2)}a${rr} ${rr} 0 0 1 -${rr} ${rr}h-${(s - 2 * rr).toFixed(2)}a${rr} ${rr} 0 0 1 -${rr} -${rr}v-${(s - 2 * rr).toFixed(2)}a${rr} ${rr} 0 0 1 ${rr} -${rr}Z`,
        );
      }
    }
  }
  return cmds.join("");
}
