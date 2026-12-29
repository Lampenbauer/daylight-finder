/**
 * Coarse map overlay: a regular lat/lon grid of sample points, bilinear interpolation onto a
 * Web-Mercator canvas and per-layer value extraction. Pure functions, no DOM.
 */
import { DEFAULT_SCORING, type ScoringConfig } from '../config/scoring';
import { clearSkyInterval } from './clearSky';
import { clearSkyIndex, hourlyScore } from './score';

export type BBox = [west: number, south: number, east: number, north: number];

export type GridLayer =
  | 'brightness'
  | 'score'
  | 'ghi'
  | 'csi'
  | 'cloud'
  | 'cloudLow'
  | 'cloudMid'
  | 'cloudHigh'
  | 'precip'
  | 'fog'
  | 'sunshine'
  | 'agreement';

export const GRID_LAYERS: GridLayer[] = [
  'brightness',
  'score',
  'ghi',
  'csi',
  'cloud',
  'cloudLow',
  'cloudMid',
  'cloudHigh',
  'precip',
  'fog',
  'sunshine',
  'agreement',
];

export type GridVar = 'ghi' | 'direct' | 'sunshine' | 'cloud' | 'cloudLow' | 'cloudMid' | 'cloudHigh' | 'visibility' | 'precip';

/** Sample data: one series per point and variable on a shared time axis (slot end, Unix s). */
export interface GridData {
  bbox: BBox;
  nx: number;
  ny: number;
  /** Point coordinates, row-major from south-west: index = j * nx + i. */
  lats: number[];
  lons: number[];
  elevations: number[];
  time: number[];
  values: Partial<Record<GridVar, (number | null)[][]>>;
  model: string;
  fetchedAt: number;
}

/** GHI of several model families per point, for the agreement layer. */
export interface AgreementData {
  bbox: BBox;
  nx: number;
  ny: number;
  lats: number[];
  lons: number[];
  elevations: number[];
  time: number[];
  /** ghi[model][point][time] */
  ghi: Array<(number | null)[][]>;
  models: string[];
  fetchedAt: number;
}

const round = (v: number, d = 2) => Math.round(v * 10 ** d) / 10 ** d;

/**
 * Grid bbox for a map view: a slightly shrunken view, at least `minSpan` degrees wide, snapped to
 * a coarse step so that small pans reuse the cached request.
 */
export function gridBBox(view: BBox, minSpan = 1.6): BBox {
  let [w, s, e, n] = view;
  const cx = (w + e) / 2;
  const cy = (s + n) / 2;
  let dx = (e - w) * 0.45;
  let dy = (n - s) * 0.45;
  dx = Math.max(dx, minSpan / 2);
  dy = Math.max(dy, (minSpan * 0.6) / 2);
  // Snap the centre and quantise the half-spans so that small pans and zooms reuse the cache.
  // Each direction has its own step, so that a wide view still gets the right height.
  const stepX = Math.max(0.05, round((dx * 2) / 12, 2));
  const stepY = Math.max(0.05, round((dy * 2) / 12, 2));
  const sx = Math.round(cx / stepX) * stepX;
  const sy = Math.round(cy / stepY) * stepY;
  dx = Math.max(stepX, Math.round(dx / stepX) * stepX);
  dy = Math.max(stepY, Math.round(dy / stepY) * stepY);
  w = Math.max(-180, sx - dx);
  e = Math.min(180, sx + dx);
  s = Math.max(-85, sy - dy);
  n = Math.min(85, sy + dy);
  return [round(w, 3), round(s, 3), round(e, 3), round(n, 3)];
}

/**
 * Columns and rows of the sample grid. Wide map views get a wide grid, so that the points stay
 * about equally far apart; the number of points, and with it the API cost, is nearly the same.
 */
export function gridShape(bbox: BBox): { nx: number; ny: number } {
  const [w, s, e, n] = bbox;
  const width = (e - w) * Math.cos((((s + n) / 2) * Math.PI) / 180);
  return width / (n - s) > 1.4 ? { nx: 10, ny: 5 } : { nx: 7, ny: 7 };
}

export function gridPoints(bbox: BBox, nx: number, ny: number): { lats: number[]; lons: number[] } {
  const [w, s, e, n] = bbox;
  const lats: number[] = [];
  const lons: number[] = [];
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      lats.push(round(s + ((n - s) * j) / (ny - 1), 4));
      lons.push(round(w + ((e - w) * i) / (nx - 1), 4));
    }
  }
  return { lats, lons };
}

export function bboxOverlap(a: BBox, b: BBox): number {
  const w = Math.max(a[0], b[0]);
  const e = Math.min(a[2], b[2]);
  const s = Math.max(a[1], b[1]);
  const n = Math.min(a[3], b[3]);
  if (e <= w || n <= s) return 0;
  const inter = (e - w) * (n - s);
  const areaB = (b[2] - b[0]) * (b[3] - b[1]);
  return inter / areaB;
}

/** Fog intensity 0–100 from visibility (≤ 1 km → 100, ≥ 10 km → 0, logarithmic between). */
export function fogFromVisibility(vis: number | null | undefined): number | null {
  if (vis === null || vis === undefined) return null;
  return Math.max(0, Math.min(100, 100 * (4 - Math.log10(Math.max(1, vis)))));
}

/**
 * Value of a layer at every grid point for the slot ending at `slotEnd`.
 * Returns null per point where the value is undefined (night, missing data).
 */
export function layerValues(
  layer: GridLayer,
  slotEnd: number,
  data: GridData | null,
  agreement: AgreementData | null,
  cfg: ScoringConfig = DEFAULT_SCORING,
): (number | null)[] | null {
  if (layer === 'agreement') {
    if (!agreement) return null;
    const ti = agreement.time.indexOf(slotEnd);
    if (ti < 0) return null;
    return agreement.lats.map((lat, p) => {
      const iv = clearSkyInterval(slotEnd, 3600, lat, agreement.lons[p]!, agreement.elevations[p] ?? 0, cfg.clearSky);
      const csis = agreement.ghi
        .map((m) => clearSkyIndex(m[p]?.[ti] ?? null, iv.clearSky.ghi, iv.meanElevation, cfg))
        .filter((v): v is number => v !== null);
      if (csis.length < 2) return null;
      return Math.max(...csis) - Math.min(...csis);
    });
  }
  if (!data) return null;
  const ti = data.time.indexOf(slotEnd);
  if (ti < 0) return null;
  const at = (v: GridVar, p: number) => data.values[v]?.[p]?.[ti] ?? null;
  return data.lats.map((lat, p) => {
    switch (layer) {
      case 'ghi':
        return at('ghi', p);
      case 'sunshine': {
        const s = at('sunshine', p);
        return s === null ? null : s / 60;
      }
      case 'cloud':
      case 'cloudLow':
      case 'cloudMid':
      case 'cloudHigh':
      case 'precip':
        return at(layer, p);
      case 'fog':
        return fogFromVisibility(at('visibility', p));
      case 'brightness':
      case 'csi':
      case 'score': {
        const iv = clearSkyInterval(slotEnd, 3600, lat, data.lons[p]!, data.elevations[p] ?? 0, cfg.clearSky);
        const ghi = at('ghi', p);
        const csi = clearSkyIndex(ghi, iv.clearSky.ghi, iv.meanElevation, cfg);
        if (layer === 'csi') return csi;
        const vis = at('visibility', p);
        const score = hourlyScore({ ghi, csi, fog: vis !== null && vis < cfg.fogVisibility }, cfg);
        // Brightness is the score drawn as light and shade; night and twilight count as dark
        // (0) instead of "no value", so the map visibly darkens after sunset.
        if (layer === 'brightness') return score ?? (ghi === null ? null : 0);
        return score;
      }
    }
  });
}

const D2R = Math.PI / 180;
const mercY = (lat: number) => Math.log(Math.tan(Math.PI / 4 + (lat * D2R) / 2));
const invMercY = (y: number) => (2 * Math.atan(Math.exp(y)) - Math.PI / 2) / D2R;

/**
 * Bilinear interpolation of point values onto a width × height raster whose rows are evenly spaced
 * in Web-Mercator y (so the image aligns with the map). Missing corners are skipped and the
 * remaining weights renormalised; a pixel is null only when all four corners are missing.
 * Row 0 is the northern edge.
 */
export function interpolateField(
  values: (number | null)[],
  nx: number,
  ny: number,
  bbox: BBox,
  width: number,
  height: number,
): (number | null)[] {
  const [, s, , n] = bbox;
  const yN = mercY(n);
  const yS = mercY(s);
  const out: (number | null)[] = new Array(width * height);
  for (let row = 0; row < height; row++) {
    const lat = invMercY(yN + ((yS - yN) * (row + 0.5)) / height);
    const fy = Math.max(0, Math.min(ny - 1, ((lat - s) / (n - s)) * (ny - 1)));
    const j0 = Math.min(ny - 2, Math.floor(fy));
    const ty = fy - j0;
    for (let col = 0; col < width; col++) {
      const fx = Math.max(0, Math.min(nx - 1, ((col + 0.5) / width) * (nx - 1)));
      const i0 = Math.min(nx - 2, Math.floor(fx));
      const tx = fx - i0;
      const corners: Array<[number | null | undefined, number]> = [
        [values[j0 * nx + i0], (1 - tx) * (1 - ty)],
        [values[j0 * nx + i0 + 1], tx * (1 - ty)],
        [values[(j0 + 1) * nx + i0], (1 - tx) * ty],
        [values[(j0 + 1) * nx + i0 + 1], tx * ty],
      ];
      let sum = 0;
      let wsum = 0;
      for (const [v, wgt] of corners) {
        if (v === null || v === undefined) continue;
        sum += v * wgt;
        wsum += wgt;
      }
      out[row * width + col] = wsum > 1e-6 ? sum / wsum : null;
    }
  }
  return out;
}
