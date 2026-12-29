/**
 * Interpretation of cloud layers. Layer percentages are *not* additive: each layer's cover is an
 * independent area fraction (total ≤ 100 % while the sum of layers can exceed 100 %).
 */
import { fogFromVisibility, layerValues, type GridData } from './gridField';
import type { CloudLayer, HourSlot } from './types';
import { clamp, finite, mean } from './stats';

/**
 * Relative optical significance for daylight (heuristic): low stratiform cloud is usually thick
 * and attenuates strongly; high cirrus is usually thin.
 */
export const LAYER_WEIGHT = { low: 1, mid: 0.7, high: 0.35 } as const;

/**
 * Share of the clear-sky direct radiation that gets through (0…1): how much of the hour the sun is
 * effectively not behind clouds. Sunshine duration cannot tell, because it already counts in full
 * from 120 W/m² on. Null without data or without a clear-sky reference for direct radiation.
 */
export function sunShare(slot: Pick<HourSlot, 'sun' | 'consensus'>): number | null {
  const dni = slot.consensus.dni?.value;
  if (dni === undefined || !(slot.sun.csDni > 0)) return null;
  return clamp(dni / slot.sun.csDni, 0, 1);
}

/** How opaque the clouds look (0…1): 1 for low cloud, less if mid-level or high clouds dominate. */
export function cloudOpacity(
  low: number | null | undefined,
  mid: number | null | undefined,
  high: number | null | undefined,
): number {
  const l = low ?? 0;
  const m = mid ?? 0;
  const h = high ?? 0;
  const most = Math.max(l, m, h);
  return most > 0 ? Math.max(l * LAYER_WEIGHT.low, m * LAYER_WEIGHT.mid, h * LAYER_WEIGHT.high) / most : 1;
}

/**
 * How much the clouds veil the sky at every point of the map grid (0…1): total cover × opacity.
 * Null per point without cloud data, and null as a whole outside the time range.
 */
export function gridCloudiness(slotEnd: number, data: GridData): (number | null)[] | null {
  const [total, low, mid, high] = (['cloud', 'cloudLow', 'cloudMid', 'cloudHigh'] as const).map((l) => layerValues(l, slotEnd, data, null));
  if (!total) return null;
  return total.map((c, p) => (c === null ? null : clamp(c / 100, 0, 1) * cloudOpacity(low?.[p], mid?.[p], high?.[p])));
}

export interface LayerMeans {
  low: number | null;
  mid: number | null;
  high: number | null;
  total: number | null;
}

export function layerMeans(slots: HourSlot[]): LayerMeans {
  return {
    low: mean(finite(slots.map((s) => s.consensus.cloudLow?.value))),
    mid: mean(finite(slots.map((s) => s.consensus.cloudMid?.value))),
    high: mean(finite(slots.map((s) => s.consensus.cloudHigh?.value))),
    total: mean(finite(slots.map((s) => s.consensus.cloud?.value))),
  };
}

export function predominantLayer(slots: HourSlot[]): CloudLayer | null {
  if (slots.length === 0) return null;
  const fogShare = slots.filter((s) => s.fog).length / slots.length;
  if (fogShare >= 1 / 3) return 'fog';
  const m = layerMeans(slots);
  if (m.low === null && m.mid === null && m.high === null) {
    if (m.total === null) return null;
    return m.total < 20 ? 'none' : null;
  }
  const weighted: Array<[CloudLayer, number]> = [
    ['low', (m.low ?? 0) * LAYER_WEIGHT.low],
    ['mid', (m.mid ?? 0) * LAYER_WEIGHT.mid],
    ['high', (m.high ?? 0) * LAYER_WEIGHT.high],
  ];
  const maxCover = Math.max(m.low ?? 0, m.mid ?? 0, m.high ?? 0);
  if (maxCover < 20) return 'none';
  weighted.sort((a, b) => b[1] - a[1]);
  return weighted[0]![0];
}

/** Thin high cloud letting substantial light through – only claimed when the data support it. */
export function isThinHighCloud(m: LayerMeans, csi: number | null): boolean {
  return (
    m.high !== null &&
    m.high >= 50 &&
    (m.low ?? 0) < 25 &&
    (m.mid ?? 0) < 25 &&
    csi !== null &&
    csi >= 0.6
  );
}

/** Persistent low cloud / fog keeping it dim. */
export function isPersistentLowCloud(m: LayerMeans, csi: number | null): boolean {
  return m.low !== null && m.low >= 80 && csi !== null && csi < 0.4;
}

/**
 * Time (slot start) from which consensus low cloud stays below 50 % for the rest of the given
 * daylight slots, after having been ≥ 70 % before. Null when no such clearing exists.
 */
export function lowCloudClearingTime(daySlots: HourSlot[]): number | null {
  const lows = daySlots.map((s) => s.consensus.cloudLow?.value);
  if (lows.some((v) => v === undefined)) return null;
  const v = lows as number[];
  if (v.length < 3 || v[0]! < 70) return null;
  for (let i = 1; i < v.length; i++) {
    if (v.slice(i).every((x) => x < 50)) return daySlots[i]!.start;
  }
  return null;
}

/** Fog intensity 0–100 from visibility (≤ 1 km → 100, ≥ 10 km → 0, logarithmic) and fog weather codes. */
export function fogIndex(s: HourSlot): number | null {
  const code = s.consensus.weatherCode?.value;
  const codeFog = code === 45 || code === 48 ? 100 : null;
  const v = fogFromVisibility(s.consensus.visibility?.value);
  return v === null ? codeFog : Math.max(v, codeFog ?? 0);
}
