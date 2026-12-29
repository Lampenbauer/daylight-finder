/**
 * The rain pattern of the day arches: short strokes (snow: dots) on a jittered grid. More rain gives
 * more and longer strokes. Like the clouds it is fixed: the same forecast always gives the same picture.
 */
import { RAIN_MIN } from '../../domain/precip';

/** Strokes on the sky, by theme: at least 2.8:1 against every sky of a rainy hour. */
export const RAIN_ON_SKY = { light: '#154a94', dark: '#a9d2ff' } as const;

/** Grid cell per stroke (px); smaller in the narrow arches of a phone, which would otherwise look dry. */
const CELL = { x: 7, y: 13 };
const NARROW = { width: 90, x: 4.5, y: 10 };
/** Sideways drift of a stroke per pixel of its height. */
export const RAIN_SLANT = -0.22;

export interface RainSpan {
  /** Horizontal extent of the hour (percent). */
  from: number;
  to: number;
  /** mm in this hour. */
  amount: number;
  snow: boolean;
}

export interface Drop {
  x: number;
  y: number;
  length: number;
  snow: boolean;
}

/** Strength of rain (0…1) on a logarithmic scale from 0.1 to 5 mm per hour. */
export function rainStrength(amount: number): number {
  if (amount < RAIN_MIN) return 0;
  return Math.min(1, 0.2 + (0.8 * Math.log(amount / RAIN_MIN)) / Math.log(5 / RAIN_MIN));
}

/** Deterministic pseudo-random number (0…1) for a grid cell. */
function hash(i: number, j: number, k: number): number {
  let h = Math.imul(i + 1, 374761393) ^ Math.imul(j + 1, 668265263) ^ Math.imul(k + 1, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** All strokes of a day on a picture of width × height pixels. */
export function rainDrops(spans: RainSpan[], width: number, height: number, seed: number): Drop[] {
  const drops: Drop[] = [];
  const cell = width < NARROW.width ? NARROW : CELL;
  for (let i = 0; i * cell.x < width; i++) {
    for (let j = 0; j * cell.y < height; j++) {
      const x = (i + hash(i, j, seed)) * cell.x;
      const at = (x / width) * 100;
      const span = spans.find((s) => at >= s.from && at < s.to);
      const strength = span ? rainStrength(span.amount) : 0;
      if (!span || hash(i, j, seed + 101) >= strength) continue;
      drops.push({ x, y: (j + hash(i, j, seed + 202)) * cell.y, length: 4 + 6 * strength, snow: span.snow });
    }
  }
  return drops;
}
