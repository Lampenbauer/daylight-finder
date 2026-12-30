/**
 * Geometry of the day arches: one arch per day, all on the same clock and the same W/m² scale so
 * that days can be compared. Coordinates are percentages (0…100) of the arch box, y pointing down.
 */
import { cloudOpacity } from '../../domain/clouds';
import { hourPrecip, RAIN_MIN } from '../../domain/precip';
import type { DaySummary, HourSlot } from '../../domain/types';
import type { RainSpan } from './rainTexture';

export type Point = [x: number, y: number];

const H = 3600;
/** Room above the highest arch for the sun, in percent of the height. */
const HEADROOM = 20;

export interface ArchScale {
  /** Shown part of each day, in seconds after local midnight. */
  from: number;
  to: number;
  /** Highest clear-sky or forecast radiation of all days (W/m²). */
  max: number;
}

export function archScale(days: DaySummary[], slots: HourSlot[]): ArchScale {
  const rises = days.flatMap((d) => (d.sunrise === null ? [] : [d.sunrise - d.start]));
  const sets = days.flatMap((d) => (d.sunset === null ? [] : [d.sunset - d.start]));
  const polarDay = days.some((d) => d.polar === 'day');
  let from = polarDay ? 0 : rises.length ? Math.min(...rises) : 9 * H;
  let to = polarDay ? 24 * H : sets.length ? Math.max(...sets) : 15 * H;
  // The night between two days is compressed to a narrow gap.
  const gap = polarDay ? 0 : Math.max(0.5 * H, (to - from) * 0.07);
  from -= gap;
  to += gap;
  const shown = new Set(days.map((d) => d.dateKey));
  let max = 1;
  for (const s of slots) if (shown.has(s.dateKey)) max = Math.max(max, potentialGhi(s));
  return { from, to, max };
}

export const xOf = (scale: ArchScale, dayStart: number, t: number) =>
  ((t - dayStart - scale.from) / (scale.to - scale.from)) * 100;
export const yOf = (scale: ArchScale, ghi: number) => 100 - (ghi / scale.max) * (100 - HEADROOM);

/**
 * Smooth curve through the points. By default it is monotone (Fritsch–Carlson) and never leaves the
 * range of the hourly values. With `round`, peaks are rounded instead of flattened: the clear-sky
 * curve really is higher at noon than the means of the two hours around it.
 */
export function smoothPath(points: Point[], round = false): string {
  const n = points.length;
  if (n === 0) return '';
  const f = (v: number) => Math.round(v * 100) / 100;
  if (n === 1) return `M${f(points[0]![0])},${f(points[0]![1])}`;
  const dx: number[] = [];
  const slope: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    dx.push(points[i + 1]![0] - points[i]![0]);
    slope.push((points[i + 1]![1] - points[i]![1]) / dx[i]!);
  }
  const m = points.map((_, i) => {
    if (i === 0) return slope[0]!;
    if (i === n - 1) return slope[n - 2]!;
    const a = slope[i - 1]!;
    const b = slope[i]!;
    if (round) return (a * dx[i]! + b * dx[i - 1]!) / (dx[i]! + dx[i - 1]!);
    if (a * b <= 0) return 0;
    const w1 = 2 * dx[i]! + dx[i - 1]!;
    const w2 = dx[i]! + 2 * dx[i - 1]!;
    return (w1 + w2) / (w1 / a + w2 / b);
  });
  let d = `M${f(points[0]![0])},${f(points[0]![1])}`;
  for (let i = 0; i < n - 1; i++) {
    const [x0, y0] = points[i]!;
    const [x1, y1] = points[i + 1]!;
    const h = dx[i]! / 3;
    d += `C${f(x0 + h)},${f(y0 + m[i]! * h)} ${f(x1 - h)},${f(y1 - m[i + 1]! * h)} ${f(x1)},${f(y1)}`;
  }
  return d;
}

/** The clouds at one moment. */
export interface ArchCloud {
  /** Horizontal position (percent). */
  x: number;
  /** Total cloud cover (0…1). */
  cover: number;
  opacity: number;
  score: number;
}

export interface Arch {
  /** Light possible under a clear sky, see `potentialGhi`. */
  potential: string;
  /** Forecast light, as a closed area; null when no radiation is available. */
  light: string | null;
  lightLine: string | null;
  /** Colour stops along the area: position (0…1) and hourly score. */
  stops: Array<{ at: number; score: number | null }>;
  /** Clouds in front of the light, from left to right; empty without cloud data. */
  clouds: ArchCloud[];
  /** The hours with rain or snow. */
  rain: RainSpan[];
  /** Hours that can be selected on the arch: the sun is up for at least a part of them. */
  hours: HourSlot[];
}

/**
 * Light shown as possible (W/m²): the clear-sky value, but never less than the light that is forecast. Snow,
 * bright cloud edges and the uncertainty of the clear-sky model can lift the forecast a little above it.
 */
export const potentialGhi = (s: HourSlot) => Math.max(s.sun.csGhi, s.consensus.ghi?.value ?? 0);

/** Hourly values at the slot midpoints, tied to zero at sunrise and sunset. */
function curve(day: DaySummary, hours: HourSlot[], scale: ArchScale, value: (s: HourSlot) => number | null): Point[] {
  const pts: Point[] = [];
  const x = (t: number) => xOf(scale, day.start, t);
  if (day.sunrise !== null) pts.push([x(day.sunrise), 100]);
  let complete = true;
  for (const s of hours) {
    const mid = s.start + H / 2;
    const v = value(s);
    if (v === null) {
      complete = false;
      continue;
    }
    // Very close to sunrise or sunset the midpoint would fold the curve back.
    if (day.sunrise !== null && mid < day.sunrise + 600) continue;
    if (day.sunset !== null && mid > day.sunset - 600) continue;
    pts.push([x(mid), yOf(scale, v)]);
  }
  if (day.sunset !== null && (complete || value(hours[hours.length - 1]!) !== null)) pts.push([x(day.sunset), 100]);
  return pts;
}

export function buildArch(day: DaySummary, daySlots: HourSlot[], scale: ArchScale): Arch {
  const hours = daySlots.filter((s) => s.sun.upFraction > 0);
  if (!hours.length) return { potential: '', light: null, lightLine: null, stops: [], clouds: [], rain: [], hours };
  const potential = smoothPath(curve(day, hours, scale, potentialGhi), true);
  const pts = curve(day, hours, scale, (s) => s.consensus.ghi?.value ?? null);
  const hasLight = hours.some((s) => s.consensus.ghi !== undefined) && pts.length > 1;
  const lightLine = hasLight ? smoothPath(pts) : null;
  const first = pts[0]?.[0] ?? 0;
  const last = pts[pts.length - 1]?.[0] ?? 100;
  const stops = hours
    .filter((s) => s.consensus.ghi !== undefined)
    .map((s) => ({
      at: Math.max(0, Math.min(1, (xOf(scale, day.start, s.start + H / 2) - first) / Math.max(1e-6, last - first))),
      score: s.score,
    }));
  // Cloud cover is the value at the end of the hour, unlike the radiation, which is the mean of the hour.
  const clouds = hours.flatMap((s) => {
    const c = s.consensus;
    if (!c.cloud) return [];
    return {
      x: xOf(scale, day.start, s.end),
      cover: Math.max(0, Math.min(1, c.cloud.value / 100)),
      opacity: cloudOpacity(c.cloudLow?.value, c.cloudMid?.value, c.cloudHigh?.value),
      score: s.score ?? 0,
    };
  });
  const rain = hours.flatMap((s) => {
    const { amount, snow } = hourPrecip(s);
    if (amount === null || amount < RAIN_MIN) return [];
    return { from: xOf(scale, day.start, s.start), to: xOf(scale, day.start, s.end), amount, snow };
  });
  return {
    potential,
    lightLine,
    light: lightLine ? `${lightLine}L${last.toFixed(2)},100L${first.toFixed(2)},100Z` : null,
    stops,
    clouds,
    rain,
    hours,
  };
}

/** The selectable hour closest to a horizontal position (percent) on a day's arch. */
export function hourAt(arch: Arch, day: DaySummary, scale: ArchScale, xPercent: number): HourSlot | null {
  const t = day.start + scale.from + (xPercent / 100) * (scale.to - scale.from);
  let best: HourSlot | null = null;
  for (const s of arch.hours) {
    if (!best || Math.abs(s.start + H / 2 - t) < Math.abs(best.start + H / 2 - t)) best = s;
  }
  return best;
}

/** Where the sun stands for an hour: on the curve of the possible light, or on the ground at night. */
export function sunPoint(slot: HourSlot, day: DaySummary, scale: ArchScale): Point {
  let t = slot.start + H / 2;
  if (day.sunrise !== null) t = Math.max(t, day.sunrise);
  if (day.sunset !== null) t = Math.min(t, day.sunset);
  const x = Math.max(0, Math.min(100, xOf(scale, day.start, t)));
  return [x, yOf(scale, slot.sun.upFraction > 0 ? potentialGhi(slot) : 0)];
}
