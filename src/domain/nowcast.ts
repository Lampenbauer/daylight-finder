/**
 * Corrects the forecast for the current and the next hour with the light that the satellite has just measured.
 *
 * If it was darker than forecast in the last hour, it mostly still is. The deviation of the clear-sky index is therefore
 * carried over in part. After more than two hours little of it is left. See section 8 of docs/METHODOLOGY.md.
 */
import { DEFAULT_SCORING, type ScoringConfig } from '../config/scoring';
import { classifyLight } from './aggregate';
import { categoryFor, clearSkyIndex, hourlyScore } from './score';
import { clamp } from './stats';
import type { HourSlot, Stat } from './types';

/** Mean measured radiation (W/m²) of the hour that ends at `end` (Unix s). */
interface Measured {
  end: number;
  ghi: number;
}

const withValue = (stat: Stat, value: number): Stat => ({ ...stat, value });

function shifted(slot: HourSlot, shift: number, cfg: ScoringConfig): HourSlot {
  const { ghi: stat, direct, diffuse, dni, sunshine } = slot.consensus;
  if (!stat || slot.csi === null) return slot;
  const csi = clamp(slot.csi + shift, 0, Math.max(cfg.nowcastMaxCsi, slot.csi));
  const ghi = csi * slot.sun.csGhi;
  // Less light means less sun. More light can also come from thinner clouds, so it does not add any sun.
  const sun = stat.value > 0 ? Math.min(1, ghi / stat.value) : 1;
  const consensus: HourSlot['consensus'] = { ...slot.consensus, ghi: withValue(stat, ghi) };
  if (direct) consensus.direct = withValue(direct, direct.value * sun);
  if (dni) consensus.dni = withValue(dni, dni.value * sun);
  if (sunshine) consensus.sunshine = withValue(sunshine, sunshine.value * sun);
  if (diffuse) consensus.diffuse = withValue(diffuse, diffuse.value * sun + Math.max(0, ghi - stat.value));
  const score = hourlyScore({ ghi, csi, fog: slot.fog }, cfg);
  return {
    ...slot,
    consensus,
    csi,
    score,
    category: categoryFor(score, cfg),
    lightType: classifyLight(slot.sun, csi, consensus, cfg),
    nowcastShift: (score ?? 0) - (slot.score ?? 0),
  };
}

export function applyNowcast(slots: HourSlot[], measured: Measured[], now: number, cfg: ScoringConfig = DEFAULT_SCORING): HourSlot[] {
  let last: { end: number; deviation: number } | null = null;
  for (const m of measured) {
    if (m.end > now || (last && m.end <= last.end)) continue;
    const slot = slots.find((s) => s.end === m.end);
    const csi = slot ? clearSkyIndex(m.ghi, slot.sun.csGhi, slot.sun.meanElevation, cfg) : null;
    // Even the thickest clouds let more light through: such a value is a gap in the data.
    if (!slot || slot.csi === null || csi === null || csi < cfg.nowcastMinCsi) continue;
    last = { end: m.end, deviation: csi - slot.csi };
  }
  if (!last) return slots;
  const { end, deviation } = last;
  return slots.map((s) => {
    const weight = s.end > now ? cfg.nowcastWeights[(s.end - end) / 3600 - 1] : undefined;
    return weight === undefined ? s : shifted(s, weight * deviation, cfg);
  });
}
