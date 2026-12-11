/**
 * Pure procedural texture recipes (no three.js, no DOM).
 *
 * Every recipe writes RGBA bytes into Uint8ClampedArrays so it can be unit-tested in Node
 * and then copied into a canvas with putImageData. All noise is value noise whose lattice
 * wraps modulo a period, so every texture tiles seamlessly when repeated on long walls.
 */

export type GpuTier = 'software' | 'compact' | 'desktop';

export interface TextureBuffers {
  width: number;
  height: number;
  /** sRGB colour, RGBA. */
  albedo: Uint8ClampedArray;
  /** Linear roughness in the R/G/B channels (0 = mirror, 255 = chalk), RGBA. */
  roughness: Uint8ClampedArray;
  /** Linear height for bump mapping (128 = flat), RGBA. */
  bump: Uint8ClampedArray;
}

/** Roughness stays in this band so surfaces are never mirror-like or chalky. */
export const ROUGHNESS_MIN = 40;
export const ROUGHNESS_MAX = 240;

/** Deterministic 32-bit PRNG. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash2(ix: number, iy: number, seed: number): number {
  let h = (Math.imul(ix | 0, 374761393) + Math.imul(iy | 0, 668265263) + Math.imul(seed | 0, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

const wrap = (a: number, n: number) => ((a % n) + n) % n;
const smooth = (t: number) => t * t * (3 - 2 * t);
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** Value noise in [0,1) that repeats every `period` lattice units on both axes. */
export function valueNoise2D(x: number, y: number, period: number, seed: number): number {
  const p = Math.max(1, Math.round(period));
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const sx = smooth(x - x0);
  const sy = smooth(y - y0);
  const ax = wrap(x0, p);
  const bx = wrap(x0 + 1, p);
  const ay = wrap(y0, p);
  const by = wrap(y0 + 1, p);
  const v00 = hash2(ax, ay, seed);
  const v10 = hash2(bx, ay, seed);
  const v01 = hash2(ax, by, seed);
  const v11 = hash2(bx, by, seed);
  const top = v00 + (v10 - v00) * sx;
  const bot = v01 + (v11 - v01) * sx;
  return top + (bot - top) * sy;
}

/**
 * Fractal value noise in [0,1]. Octave o samples at 2^o times the frequency with a
 * period of period * 2^o, so the sum still repeats every `period` units.
 */
export function fbm2D(x: number, y: number, period: number, octaves: number, seed: number): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let f = 1;
  for (let o = 0; o < octaves; o++) {
    sum += amp * valueNoise2D(x * f, y * f, period * f, seed + o * 101);
    norm += amp;
    amp *= 0.5;
    f *= 2;
  }
  return norm > 0 ? sum / norm : 0;
}

/** Texture edge length for a GPU tier: software 256/512, compact <= 1024, desktop <= 2048. */
export function chooseTextureSize(tier: GpuTier, base: 512 | 1024 | 2048): number {
  if (tier === 'software') return base >= 1024 ? 512 : 256;
  if (tier === 'compact') return Math.min(base, 1024);
  return Math.min(base, 2048);
}

function makeBuffers(width: number, height: number): TextureBuffers {
  const n = width * height * 4;
  return {
    width,
    height,
    albedo: new Uint8ClampedArray(n),
    roughness: new Uint8ClampedArray(n),
    bump: new Uint8ClampedArray(n),
  };
}

function put(
  b: TextureBuffers,
  i: number,
  r: number,
  g: number,
  bl: number,
  rough: number,
  height: number
): void {
  const o = i * 4;
  b.albedo[o] = r;
  b.albedo[o + 1] = g;
  b.albedo[o + 2] = bl;
  b.albedo[o + 3] = 255;
  const rr = Math.min(ROUGHNESS_MAX, Math.max(ROUGHNESS_MIN, Math.round(rough)));
  b.roughness[o] = rr;
  b.roughness[o + 1] = rr;
  b.roughness[o + 2] = rr;
  b.roughness[o + 3] = 255;
  const hh = Math.round(clamp01(height) * 255);
  b.bump[o] = hh;
  b.bump[o + 1] = hh;
  b.bump[o + 2] = hh;
  b.bump[o + 3] = 255;
}

/** Tint a grey level (0..1) between two RGB colours. */
function mixRgb(a: readonly number[], c: readonly number[], t: number): [number, number, number] {
  const k = clamp01(t);
  return [a[0] + (c[0] - a[0]) * k, a[1] + (c[1] - a[1]) * k, a[2] + (c[2] - a[2]) * k];
}

/** Board-formed concrete: horizontal board seams, tie-hole grid, large stains, fine grit. */
export function concreteFormwork(
  width: number,
  height: number,
  seed: number,
  opts: { boards?: number; tieCols?: number } = {}
): TextureBuffers {
  const b = makeBuffers(width, height);
  const boards = Math.max(1, opts.boards ?? 6);
  const tieCols = Math.max(1, opts.tieCols ?? 4);
  const boardH = height / boards;
  const tieR = Math.max(1.5, width / 180);
  const dark = [110, 114, 118];
  const light = [146, 149, 152];
  for (let y = 0; y < height; y++) {
    const v = y / height;
    const inBoard = (y % boardH) / boardH;
    const seam = inBoard < 0.012 || inBoard > 0.988;
    const boardIdx = Math.floor(y / boardH);
    for (let x = 0; x < width; x++) {
      const u = x / width;
      const stain = fbm2D(u * 4, v * 4, 4, 4, seed);
      const grain = valueNoise2D(u * 6, v * 96 + boardIdx * 3, 6, seed + 7); // board wood imprint
      const grit = valueNoise2D(u * 256, v * 256, 256, seed + 13);
      let tone = 0.15 + stain * 0.6 + (grain - 0.5) * 0.12 + (grit - 0.5) * 0.14;
      let h = 0.5 + (grit - 0.5) * 0.35 + (grain - 0.5) * 0.2;
      let rough = 205 + (grit - 0.5) * 40 - stain * 25;
      if (seam) {
        tone -= 0.22;
        h = 0.18;
        rough += 15;
      }
      // Tie holes: one row per board, tieCols holes across.
      const cx = (Math.floor(u * tieCols) + 0.5) * (width / tieCols);
      const cy = (boardIdx + 0.5) * boardH;
      const d = Math.hypot(x - cx, y - cy);
      if (d < tieR) {
        tone -= 0.35;
        h = 0.08;
      } else if (d < tieR * 1.8) {
        tone -= 0.08;
      }
      const [r, g, bl] = mixRgb(dark, light, tone);
      put(b, y * width + x, r, g, bl, rough, h);
    }
  }
  return b;
}

/** Epoxy floor: tile seam grid, lighter low-roughness wear lanes, scuffs. */
export function epoxyFloor(
  width: number,
  height: number,
  seed: number,
  opts: { tiles?: number; laneU?: readonly number[]; laneWidth?: number } = {}
): TextureBuffers {
  const b = makeBuffers(width, height);
  const tiles = Math.max(1, opts.tiles ?? 4);
  const lanes = opts.laneU ?? [0.5];
  const laneW = opts.laneWidth ?? 0.08;
  const base = [86, 92, 99];
  const worn = [112, 118, 124];
  const tile = width / tiles;
  for (let y = 0; y < height; y++) {
    const v = y / height;
    for (let x = 0; x < width; x++) {
      const u = x / width;
      let wear = 0;
      for (const l of lanes) {
        let du = Math.abs(u - l);
        du = Math.min(du, 1 - du); // tile-safe distance
        wear = Math.max(wear, Math.exp(-(du * du) / (2 * laneW * laneW)));
      }
      const mottling = fbm2D(u * 8, v * 8, 8, 3, seed);
      wear *= 0.55 + mottling * 0.6;
      const scuff = valueNoise2D(u * 48, v * 6, 48, seed + 5);
      const fine = valueNoise2D(u * 256, v * 256, 256, seed + 9);
      const sx = x % tile;
      const sy = y % tile;
      const seam = sx < 1.5 || sy < 1.5;
      let tone = 0.15 + wear * 0.75 + (mottling - 0.5) * 0.25 + (fine - 0.5) * 0.08;
      let rough = 120 - wear * 55 + (fine - 0.5) * 20 + (scuff > 0.82 ? 40 : 0);
      let h = 0.55 + (fine - 0.5) * 0.1;
      if (scuff > 0.82) tone -= 0.12;
      if (seam) {
        tone -= 0.25;
        rough = 200;
        h = 0.2;
      }
      const [r, g, bl] = mixRgb(base, worn, tone);
      put(b, y * width + x, r, g, bl, rough, h);
    }
  }
  return b;
}

/** Brushed metal: long anisotropic streaks along X. */
export function brushedMetal(width: number, height: number, seed: number): TextureBuffers {
  const b = makeBuffers(width, height);
  for (let y = 0; y < height; y++) {
    const v = y / height;
    for (let x = 0; x < width; x++) {
      const u = x / width;
      const streak = fbm2D(u * 2, v * 128, 2, 3, seed) * 0.7 + valueNoise2D(u * 8, v * 512, 8, seed + 3) * 0.3;
      const tone = 150 + (streak - 0.5) * 50;
      put(b, y * width + x, tone, tone + 2, tone + 5, 90 + (streak - 0.5) * 60, 0.5 + (streak - 0.5) * 0.3);
    }
  }
  return b;
}

/** Powder coat: fine orange-peel texture over a base colour. */
export function powderCoat(
  width: number,
  height: number,
  seed: number,
  color: readonly [number, number, number] = [31, 35, 40]
): TextureBuffers {
  const b = makeBuffers(width, height);
  for (let y = 0; y < height; y++) {
    const v = y / height;
    for (let x = 0; x < width; x++) {
      const u = x / width;
      const peel = fbm2D(u * 64, v * 64, 64, 2, seed);
      const k = 1 + (peel - 0.5) * 0.12;
      put(b, y * width + x, color[0] * k, color[1] * k, color[2] * k, 150 + (peel - 0.5) * 50, peel);
    }
  }
  return b;
}

/** Carpet tiles: tile grid with the pile direction alternating per tile (checkerboard). */
export function carpetTile(
  width: number,
  height: number,
  seed: number,
  opts: { tiles?: number; color?: readonly [number, number, number] } = {}
): TextureBuffers {
  const b = makeBuffers(width, height);
  const tiles = Math.max(1, opts.tiles ?? 4);
  const c = opts.color ?? [58, 65, 80];
  const tile = width / tiles;
  for (let y = 0; y < height; y++) {
    const v = y / height;
    for (let x = 0; x < width; x++) {
      const u = x / width;
      const tx = Math.floor(x / tile);
      const ty = Math.floor(y / tile);
      const vertical = (tx + ty) % 2 === 0;
      const pile = vertical
        ? valueNoise2D(u * 256, v * 24, 256, seed)
        : valueNoise2D(u * 24, v * 256, 24, seed + 1);
      const fleck = valueNoise2D(u * 384, v * 384, 384, seed + 2);
      const shade = (vertical ? 1.04 : 0.96) + (pile - 0.5) * 0.22 + (fleck > 0.9 ? 0.12 : 0);
      const edge = x % tile < 1.2 || y % tile < 1.2;
      const k = edge ? shade * 0.82 : shade;
      put(b, y * width + x, c[0] * k, c[1] * k, c[2] * k, 225 + (pile - 0.5) * 20, edge ? 0.3 : 0.5 + (pile - 0.5) * 0.4);
    }
  }
  return b;
}

/** Wood grain: warped growth rings plus fine streaks along X (walnut by default). */
export function woodGrain(
  width: number,
  height: number,
  seed: number,
  opts: { rings?: number; color?: readonly [number, number, number] } = {}
): TextureBuffers {
  const b = makeBuffers(width, height);
  const rings = Math.max(1, Math.round(opts.rings ?? 14));
  const c = opts.color ?? [107, 74, 53];
  for (let y = 0; y < height; y++) {
    const v = y / height;
    for (let x = 0; x < width; x++) {
      const u = x / width;
      const warp = fbm2D(u * 3, v * 3, 3, 3, seed) - 0.5;
      // Integer ring count over the height keeps the pattern tileable vertically.
      const ring = 0.5 + 0.5 * Math.sin((v + warp * 0.12) * rings * Math.PI * 2);
      const streak = valueNoise2D(u * 4, v * 320, 4, seed + 4);
      const k = 0.78 + ring * 0.22 + (streak - 0.5) * 0.14;
      put(b, y * width + x, c[0] * k, c[1] * k, c[2] * k, 110 + (1 - ring) * 40 + (streak - 0.5) * 20, 0.45 + ring * 0.15 + (streak - 0.5) * 0.2);
    }
  }
  return b;
}

/** Acoustic ceiling tile: fissured speckle with a tile grid (grid lines in texture, not geometry). */
export function acousticCeilingTile(
  width: number,
  height: number,
  seed: number,
  opts: { tiles?: number } = {}
): TextureBuffers {
  const b = makeBuffers(width, height);
  const tiles = Math.max(1, opts.tiles ?? 2);
  const tile = width / tiles;
  const base = [232, 230, 222];
  for (let y = 0; y < height; y++) {
    const v = y / height;
    for (let x = 0; x < width; x++) {
      const u = x / width;
      const speck = valueNoise2D(u * 320, v * 320, 320, seed);
      const fissure = fbm2D(u * 24, v * 24, 24, 3, seed + 2);
      const fiss = Math.abs(fissure - 0.5) < 0.025;
      let k = 1 - (speck > 0.78 ? 0.12 : 0) - (fiss ? 0.18 : 0);
      let h = 0.6 - (speck > 0.78 ? 0.2 : 0) - (fiss ? 0.35 : 0);
      const grid = x % tile < 2 || y % tile < 2;
      if (grid) {
        k = 0.55;
        h = 0.1;
      }
      put(b, y * width + x, base[0] * k, base[1] * k, base[2] * k, grid ? 120 : 228, h);
    }
  }
  return b;
}
