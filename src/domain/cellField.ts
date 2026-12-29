/**
 * Fields on the native grid of a model (ICON-D2: triangles of about 2 km), drawn onto the raster of
 * the map overlay. Pure functions; the data come from api/mapFields.ts.
 */
import type { BBox } from './gridField';

export interface CellGrid {
  /** Cell centres in degrees, in the order of the model's cells. */
  lat: Float32Array;
  lon: Float32Array;
  /** Reach of a cell (km): about its size, so that neighbours merge into a smooth field. */
  reach: number;
}

/** Marks cells without a value (the outer rim of the model area). */
export const NO_VALUE = 255;

/** Reach of the cells of ICON-D2 (km). */
export const ICON_REACH = 1.3;
/** Degrees per unit of the grid file, see scripts/icon-d2-grid.py. */
const STEP = 0.002;

/** Reads the inflated grid file: differences of latitudes, then of longitudes, low bytes before high bytes. */
export function decodeCellGrid(raw: Uint8Array): CellGrid {
  const n = raw.length / 4;
  if (!Number.isInteger(n) || n === 0) throw new Error('Unexpected size of the cell grid');
  const read = (offset: number) => {
    const out = new Float32Array(n);
    let units = 0;
    for (let i = 0; i < n; i++) {
      units += ((raw[offset + i]! | (raw[offset + n + i]! << 8)) << 16) >> 16;
      out[i] = units * STEP;
    }
    return out;
  };
  return { lat: read(0), lon: read(2 * n), reach: ICON_REACH };
}

const HOUR = 3600;
const RUN_EVERY = 3 * HOUR;

/**
 * The model run to take an hour from: the latest one if it covers the hour. For hours before it,
 * the last run that started at least an hour earlier. Null beyond the end of the forecast.
 */
export function runFor(time: number, latest: { run: number; lastTime: number }, every = RUN_EVERY): number | null {
  if (time > latest.lastTime) return null;
  return Math.min(latest.run, Math.floor((time - HOUR) / every) * every);
}

const D2R = Math.PI / 180;
const mercY = (lat: number) => Math.log(Math.tan(Math.PI / 4 + (lat * D2R) / 2));
const KM_PER_DEGREE = 111.2;

/**
 * Draws cell values onto a width × height raster with rows evenly spaced in Web-Mercator y and row 0
 * in the north, like `interpolateField`. Every pixel is the mean of the cells around it, weighted by
 * a Gaussian of their distance; pixels outside the model area are null.
 */
export function drawCells(grid: CellGrid, values: Uint8Array, bbox: BBox, width: number, height: number): (number | null)[] {
  const [w, s, e, n] = bbox;
  const yN = mercY(n);
  const yS = mercY(s);
  const pxPerLon = width / (e - w);
  // Mercator is conformal: one degree of longitude is as long as cos(lat) degrees of latitude.
  const pxPerKm = pxPerLon / (KM_PER_DEGREE * Math.cos(((s + n) / 2) * D2R));
  const rowsPerY = height / (yN - yS);
  const aspect = rowsPerY / (pxPerLon / D2R);
  const sx = Math.max(0.6, grid.reach * pxPerKm);
  const sy = Math.max(0.6, grid.reach * pxPerKm * aspect);
  const rx = Math.ceil(2.5 * sx);
  const ry = Math.ceil(2.5 * sy);
  const marginLon = (rx + 1) / pxPerLon;
  const marginLat = ((ry + 1) / rowsPerY / D2R) * 1.05;
  const sum = new Float32Array(width * height);
  const weight = new Float32Array(width * height);
  const wx = new Float32Array(2 * rx + 2);
  for (let c = 0; c < values.length; c++) {
    const v = values[c]!;
    if (v === NO_VALUE) continue;
    const lat = grid.lat[c]!;
    if (lat < s - marginLat || lat > n + marginLat) continue;
    const lon = grid.lon[c]!;
    if (lon < w - marginLon || lon > e + marginLon) continue;
    const x = (lon - w) * pxPerLon - 0.5;
    const y = (yN - mercY(lat)) * rowsPerY - 0.5;
    const x0 = Math.max(0, Math.ceil(x - rx));
    const x1 = Math.min(width - 1, Math.floor(x + rx));
    for (let i = x0; i <= x1; i++) wx[i - x0] = Math.exp(-0.5 * ((i - x) / sx) ** 2);
    for (let j = Math.max(0, Math.ceil(y - ry)), last = Math.min(height - 1, Math.floor(y + ry)); j <= last; j++) {
      const wy = Math.exp(-0.5 * ((j - y) / sy) ** 2);
      for (let i = x0, p = j * width + x0; i <= x1; i++, p++) {
        const k = wy * wx[i - x0]!;
        sum[p]! += k * v;
        weight[p]! += k;
      }
    }
  }
  return Array.from(sum, (total, p) => (weight[p]! > 0.15 ? total / weight[p]! : null));
}
