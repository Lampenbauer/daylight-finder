/**
 * Rain and snow. Amounts are melted water in mm, summed over the preceding hour, so snow is included.
 * They are shown next to the light and never change the Daylight Score.
 */
import { FAMILIES, type FamilyId } from '../config/models';
import { makeStat, type AggregationOptions } from './aggregate';
import type { DayPrecip, HourSlot } from './types';

/** Amounts below this (mm) count as dry; the models give one decimal. */
export const RAIN_MIN = 0.1;

export const isSnow = (code: number) => (code >= 71 && code <= 77) || code === 85 || code === 86;
const isRain = (code: number) => (code >= 51 && code <= 67) || (code >= 80 && code <= 82) || code >= 95;

export interface HourPrecip {
  /** mm in this hour; null without data. */
  amount: number | null;
  /** Range of the models, if there are at least two. */
  range: { min: number; max: number } | null;
  /** Probability (%) of precipitation; null without data. */
  prob: number | null;
  snow: boolean;
}

/** Snow if the consensus weather is snow. If it is dry, the models that expect precipitation decide. */
function snows(slot: HourSlot): boolean {
  const code = slot.consensus.weatherCode;
  if (!code) return false;
  if (isSnow(code.value) || isRain(code.value)) return isSnow(code.value);
  const codes = code.families.flatMap((f) => slot.byFamily[f]?.weatherCode ?? []);
  return codes.filter(isSnow).length > codes.filter(isRain).length;
}

export function hourPrecip(slot: HourSlot): HourPrecip {
  const { precip, precipProb } = slot.consensus;
  return {
    amount: precip?.value ?? null,
    range: precip && precip.n >= 2 ? { min: precip.min, max: precip.max } : null,
    prob: precipProb?.value ?? null,
    snow: snows(slot),
  };
}

/**
 * Precipitation from sunrise to sunset. Every model family is summed up first and the consensus is
 * taken of these sums: models often expect the same shower at different hours, and a sum of hourly
 * medians would then lose it. Only families that cover every hour count.
 */
export function daytimePrecip(slots: HourSlot[], options: Pick<AggregationOptions, 'method' | 'weights'>): DayPrecip | null {
  const hours = slots.filter((s) => s.sun.upFraction > 0);
  if (!hours.length) return null;
  const snowy = hours.filter(snows).reduce((t, s) => t + (s.consensus.precip?.value ?? 0), 0);
  const total = hours.reduce((t, s) => t + (s.consensus.precip?.value ?? 0), 0);
  const snow = total > 0 && snowy >= total / 2;

  if (options.method === 'single') {
    return hours.every((s) => s.consensus.precip) ? { value: total, min: total, max: total, n: 1, snow } : null;
  }
  const families = new Set<FamilyId>(hours.flatMap((s) => s.consensus.precip?.families ?? []));
  const entries = [...families].flatMap((family) => {
    const values = hours.map((s) => s.byFamily[family]?.precip);
    if (!values.every((v) => typeof v === 'number')) return [];
    return { family, value: values.reduce((t, v) => t + v, 0), weight: options.weights?.[family] ?? FAMILIES[family].weight ?? 1 };
  });
  const mean = options.method === 'mean' || (options.method !== 'median' && entries.length < 3);
  const stat = makeStat(entries, mean ? 'mean' : 'median');
  return stat && { value: stat.value, min: stat.min, max: stat.max, n: stat.n, snow };
}
