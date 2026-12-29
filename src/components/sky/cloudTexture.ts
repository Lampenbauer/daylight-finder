/**
 * The cloud pattern of the day arches: soft noise that is covered up to a threshold.
 * The noise is evenly distributed over 0…1, so a threshold of 0.6 covers 60 % of the area; `fitCover`
 * makes that true for every hour. The pattern shows how much of the sky is covered, not where the
 * single clouds are. It is fixed: the same forecast always gives the same picture.
 */
import { mix } from './skyColors';

/** Edge length of the noise tile, which repeats seamlessly. */
export const NOISE_SIZE = 256;
/** Width of the soft cloud edge, in units of the noise. */
export const CLOUD_EDGE = 0.13;
/** Clouds are lit from above: how far up (tile pixels) the shading looks, and how strongly it reacts. */
export const CLOUD_LIGHT = { reach: 5, gain: 0.32 };

/** Small deterministic random generator (mulberry32). */
function random(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Where clouds are: cells per tile in x and y, and weight. Clouds are wider than high. */
const DRIFT = [
  [3, 5, 1],
  [6, 9, 0.45],
] as const;
/** Their billowing outline: round puffs, cells per tile and weight. */
const PUFFS = [
  [9, 0.42],
  [18, 0.24],
  [37, 0.12],
] as const;

let tile: Uint8Array<ArrayBuffer> | null = null;

/** The noise tile, row by row; every value from 0 to 255 is equally frequent. */
export function cloudNoise(): Uint8Array<ArrayBuffer> {
  if (tile) return tile;
  const n = NOISE_SIZE;
  const raw = new Float32Array(n * n);
  const rnd = random(27);
  const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
  for (const [cx, cy, weight] of DRIFT) {
    const angles = Array.from({ length: cx * cy }, () => rnd() * 2 * Math.PI);
    const corner = (i: number, j: number, dx: number, dy: number) => {
      const a = angles[(j % cy) * cx + (i % cx)]!;
      return Math.cos(a) * dx + Math.sin(a) * dy;
    };
    for (let y = 0; y < n; y++) {
      const v = (y * cy) / n;
      const j = Math.floor(v);
      const fy = v - j;
      for (let x = 0; x < n; x++) {
        const u = (x * cx) / n;
        const i = Math.floor(u);
        const fx = u - i;
        const top = corner(i, j, fx, fy) * (1 - fade(fx)) + corner(i + 1, j, fx - 1, fy) * fade(fx);
        const low = corner(i, j + 1, fx, fy - 1) * (1 - fade(fx)) + corner(i + 1, j + 1, fx - 1, fy - 1) * fade(fx);
        raw[y * n + x]! += weight * (top * (1 - fade(fy)) + low * fade(fy));
      }
    }
  }
  for (const [cells, weight] of PUFFS) {
    const centres = Array.from({ length: cells * cells }, () => [rnd(), rnd()] as const);
    for (let y = 0; y < n; y++) {
      const v = (y * cells) / n;
      const j = Math.floor(v);
      for (let x = 0; x < n; x++) {
        const u = (x * cells) / n;
        const i = Math.floor(u);
        let near = 2;
        for (let dj = -1; dj <= 1; dj++) {
          for (let di = -1; di <= 1; di++) {
            const [px, py] = centres[((j + dj + cells) % cells) * cells + ((i + di + cells) % cells)]!;
            near = Math.min(near, (i + di + px - u) ** 2 + (j + dj + py - v) ** 2);
          }
        }
        raw[y * n + x]! += weight * near;
      }
    }
  }
  const order = Array.from(raw.keys()).sort((a, b) => raw[a]! - raw[b]!);
  const out = new Uint8Array(n * n);
  order.forEach((p, rank) => (out[p] = Math.floor((rank * 256) / order.length)));
  tile = out;
  return out;
}

/** Smoothly interpolated noise (0…1) at any position, in pixels of the tile. */
export function noiseAt(x: number, y: number): number {
  const t = cloudNoise();
  const n = NOISE_SIZE;
  const i = Math.floor(x);
  const j = Math.floor(y);
  const at = (a: number, b: number) => t[(((b % n) + n) % n) * n + (((a % n) + n) % n)]!;
  const fx = x - i;
  const fy = y - j;
  const top = at(i, j) * (1 - fx) + at(i + 1, j) * fx;
  const low = at(i, j + 1) * (1 - fx) + at(i + 1, j + 1) * fx;
  return (top * (1 - fy) + low * fy) / 255;
}

/** How far a point lies inside a cloud: below 0 in the open sky, above 1 beyond the soft edge. */
export function cloudDepth(noise: number, cover: number): number {
  // Shifted so that 0 % is entirely open and 100 % entirely closed in spite of the soft edge.
  return (cover * (1 + CLOUD_EDGE) - noise) / CLOUD_EDGE;
}

/** Opacity of the cloud at a point (0…1) for a cover of 0…1. */
export function cloudAlpha(noise: number, cover: number, opacity = 1): number {
  const t = Math.max(0, Math.min(1, cloudDepth(noise, cover)));
  return opacity * t * t * (3 - 2 * t);
}

/**
 * The noise only covers the right share on average over the whole tile. A single hour sees a small part
 * of it, which can be all cloud or all gap, depending on the size of the picture. This adjusts the cover
 * (0…1, one value per column) so that the clouds of every hour take up the forecast share of its light.
 *
 * `noise` (0…1) and `inside` (0 = not part of the light) are given per pixel, row by row; `ends` are the
 * ends of the hours in columns. The adjustment changes gradually from hour to hour, without visible seams.
 */
export function fitCover(noise: ArrayLike<number>, inside: ArrayLike<number>, covers: number[], ends: number[]): number[] {
  const width = covers.length;
  const hours = ends.map((end, i) => {
    const from = Math.max(0, Math.round(i ? ends[i - 1]! : 0));
    const to = Math.min(width, i === ends.length - 1 ? width : Math.round(end));
    const pixels: number[] = [];
    let wanted = 0;
    // Every other row is enough.
    for (let p = from; p < noise.length; p += 2 * width) {
      for (let q = p; q < p + to - from; q++) {
        if (!inside[q]) continue;
        pixels.push(q);
        wanted += covers[q % width]!;
      }
    }
    return { middle: (from + to) / 2, pixels, wanted };
  }).filter((h) => h.pixels.length > 0);
  if (!hours.length) return covers;

  // One value in the middle of each hour, in between interpolated. It may leave 0…1 to outweigh its neighbours.
  const values = hours.map((h) => h.wanted / h.pixels.length);
  const at = (x: number) => {
    const i = hours.findIndex((h) => h.middle > x + 0.5);
    if (i < 0) return values.at(-1)!;
    if (i === 0) return values[0]!;
    const [a, b] = [hours[i - 1]!.middle, hours[i]!.middle];
    return values[i - 1]! + ((values[i]! - values[i - 1]!) * (x + 0.5 - a)) / (b - a);
  };
  const fitted = covers.map(() => 0);
  const update = () => fitted.forEach((_, x) => (fitted[x] = Math.max(0, Math.min(1, at(x)))));
  // Each hour also changes its neighbours a little, so go through them several times.
  for (let round = 0; round < 6; round++) {
    hours.forEach((h, i) => {
      let low = -1;
      let high = 2;
      for (let step = 0; step < 9; step++) {
        values[i] = (low + high) / 2;
        update();
        const covered = h.pixels.reduce((sum, p) => sum + cloudAlpha(noise[p]!, fitted[p % width]!), 0);
        if (covered < h.wanted) low = values[i]!;
        else high = values[i]!;
      }
      values[i] = high;
    });
  }
  update();
  return fitted;
}

/** Shade of a point (0 = lit from above, 1 = underside), from its depth and the depth a little further up. */
export function cloudShade(depth: number, depthAbove: number): number {
  return Math.max(0, Math.min(1, 0.35 + CLOUD_LIGHT.gain * (depthAbove - depth)));
}

/** Cloud colours on the lit and the shaded side, for scores 0 and 100. */
export const CLOUD_COLORS = {
  lit: ['#8b99ac', '#ffffff'],
  shade: ['#6c7c92', '#c0cad6'],
} as const;

/** Small cloud for the legend (22 × 12 px). */
export const CLOUD_ICON = 'M5,11a3.5,3.5 0 0 1 0,-7a5,5 0 0 1 9,-1a4,4 0 0 1 3,8Z';

/** Clouds are as bright as the light below them, so that a dull hour never looks brighter than a bright one. */
export function cloudColor(score: number | null, part: 'lit' | 'shade'): string {
  const [dull, bright] = CLOUD_COLORS[part];
  return mix(dull, bright, (score ?? 0) / 100);
}
