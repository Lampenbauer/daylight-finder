/**
 * Best daylight windows: contiguous runs of hourly slots with sustained favourable conditions.
 * Data are hourly, so window boundaries fall on full hours and durations are whole hours.
 */
import { DEFAULT_SCORING, type ScoringConfig } from '../config/scoring';
import { confidenceFactor, confidenceRank } from './confidence';
import { relativeQuality } from './score';
import { clamp, finite, mean, mode } from './stats';
import type { ConfidenceLevel, DaylightWindow, HourSlot, LightType } from './types';

export type WindowPriority = 'daylight' | 'direct' | 'diffuse' | 'dry' | 'confidence';

export interface WindowOptions {
  durationHours: number;
  priority: WindowPriority;
  /** Minimum consensus GHI (W/m²) for every hour of the window; 0 disables the filter. */
  minGhi: number;
  scoring?: ScoringConfig;
}

export const DEFAULT_WINDOW_OPTIONS: WindowOptions = { durationHours: 2, priority: 'daylight', minGhi: 0 };

/** Clear-sky GHI peak of each local day, used to normalise absolute irradiance. */
function dailyClearSkyPeak(slots: HourSlot[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const s of slots) m.set(s.dateKey, Math.max(m.get(s.dateKey) ?? 0, s.sun.csGhi));
  return m;
}

/** Utility of a single slot (0…1) for the selected priority, or null when not eligible. */
export function slotUtility(
  slot: HourSlot,
  dayPeak: number,
  opts: WindowOptions,
): number | null {
  const cfg = opts.scoring ?? DEFAULT_SCORING;
  if (!slot.isDaylight || slot.csi === null || slot.score === null) return null;
  const ghi = slot.consensus.ghi?.value;
  if (ghi === undefined) return null;
  if (opts.minGhi > 0 && ghi < opts.minGhi) return null;

  const rel = relativeQuality(slot.csi, cfg);
  const absNorm = dayPeak > 0 ? clamp(ghi / dayPeak, 0, 1.2) : 0;
  const base = 0.5 * absNorm + 0.5 * rel;

  switch (opts.priority) {
    case 'daylight':
      return base * confidenceFactor(slot.confidence);
    case 'direct': {
      const sunshine = slot.consensus.sunshine?.value;
      const direct = slot.consensus.direct?.value;
      const sunFrac =
        sunshine !== undefined ? clamp(sunshine / 3600, 0, 1) : direct !== undefined && ghi > 0 ? clamp(direct / ghi, 0, 1) : 0;
      return (0.7 * sunFrac + 0.3 * rel) * confidenceFactor(slot.confidence);
    }
    case 'diffuse': {
      const diffuse = slot.consensus.diffuse?.value;
      const diffuseShare = diffuse !== undefined && slot.sun.csGhi > 0 ? clamp(diffuse / (0.6 * slot.sun.csGhi), 0, 1) : 0;
      return (0.5 * rel + 0.5 * diffuseShare) * confidenceFactor(slot.confidence);
    }
    case 'dry': {
      const pp = slot.consensus.precipProb?.value;
      const dryFactor = pp === undefined ? 0.9 : 1 - clamp(pp, 0, 100) / 100;
      return base * dryFactor * confidenceFactor(slot.confidence);
    }
    case 'confidence':
      return base * confidenceFactor(slot.confidence, true);
  }
}

function worstConfidence(levels: ConfidenceLevel[]): ConfidenceLevel {
  return levels.reduce((w, l) => (confidenceRank(l) < confidenceRank(w) ? l : w), 'high' as ConfidenceLevel);
}

/** The most frequent kind of light. Hours with sun count together first, so that clouds do not split their majority. */
export function dominantLight(types: LightType[]): LightType {
  const order: LightType[] = ['night', 'twilight', 'direct', 'brightDiffuse', 'dull', 'mixed'];
  const idx = mode(types.map((t) => order.indexOf(t === 'sunAndClouds' ? 'direct' : t)));
  const light = idx === null ? 'mixed' : order[idx]!;
  if (light !== 'direct') return light;
  const clear = types.filter((t) => t === 'direct').length;
  return clear > types.filter((t) => t === 'sunAndClouds').length ? 'direct' : 'sunAndClouds';
}

function makeWindow(run: HourSlot[], utilities: number[]): DaylightWindow {
  const first = run[0]!;
  const last = run[run.length - 1]!;
  const ghis = finite(run.map((s) => s.consensus.ghi?.value));
  const sunshine = run.map((s) => s.consensus.sunshine?.value);
  return {
    start: first.start,
    end: last.end,
    dateKey: first.dateKey,
    hours: run.length,
    meanScore: mean(finite(run.map((s) => s.score))) ?? 0,
    meanGhi: mean(ghis) ?? 0,
    peakGhi: ghis.length ? Math.max(...ghis) : 0,
    meanCsi: mean(finite(run.map((s) => s.csi))),
    sunshineHours: sunshine.every((v) => v !== undefined) ? (sunshine as number[]).reduce((a, b) => a + b, 0) / 3600 : null,
    utility: mean(utilities) ?? 0,
    confidence: worstConfidence(run.map((s) => s.confidence)),
    lightType: dominantLight(run.map((s) => s.lightType)),
  };
}

/** The middle level, the lower one of the two in an even split: one uncertain hour does not speak for a long spell. */
function typicalConfidence(levels: ConfidenceLevel[]): ConfidenceLevel {
  const sorted = [...levels].sort((a, b) => confidenceRank(a) - confidenceRank(b));
  return sorted[Math.floor((sorted.length - 1) / 2)] ?? 'insufficient';
}

/**
 * The next unbroken run of bright hours (score above `threshold`) within one local day. If it is
 * bright right now, the run starts with the current hour and may have any length. A later run has to
 * last at least `minHours`.
 */
export function nextBrightSpell(slots: HourSlot[], now: number, threshold: number, minHours: number): DaylightWindow | null {
  const isBright = (s: HourSlot) => s.score !== null && s.score > threshold;
  const ahead = slots.filter((s) => s.end > now);
  for (let i = 0; i < ahead.length; i++) {
    if (!isBright(ahead[i]!)) continue;
    const run = [ahead[i]!];
    for (let next = ahead[i + 1]; next; next = ahead[i + run.length]) {
      if (!isBright(next) || next.start !== run.at(-1)!.end || next.dateKey !== run[0]!.dateKey) break;
      run.push(next);
    }
    if (run[0]!.start <= now || run.length >= minHours) {
      return { ...makeWindow(run, []), confidence: typicalConfidence(run.map((s) => s.confidence)) };
    }
    i += run.length - 1;
  }
  return null;
}

/** All qualifying windows of exactly `durationHours`, unsorted (one per start slot). */
export function candidateWindows(slots: HourSlot[], opts: WindowOptions, notBefore?: number): DaylightWindow[] {
  const cfg = opts.scoring ?? DEFAULT_SCORING;
  const peaks = dailyClearSkyPeak(slots);
  const utils = slots.map((s) => slotUtility(s, peaks.get(s.dateKey) ?? 0, opts));
  const L = Math.max(1, Math.round(opts.durationHours));
  const out: DaylightWindow[] = [];
  for (let i = 0; i + L <= slots.length; i++) {
    const run = slots.slice(i, i + L);
    if (notBefore !== undefined && run[run.length - 1]!.end <= notBefore) continue;
    // Contiguous hours on one local day.
    if (run.some((s, k) => k > 0 && s.start !== run[k - 1]!.end)) continue;
    if (run.some((s) => s.dateKey !== run[0]!.dateKey)) continue;
    const u = utils.slice(i, i + L);
    if (u.some((v) => v === null)) continue;
    const vals = u as number[];
    const m = mean(vals)!;
    // Sustained: no hour falls far below the window mean.
    if (vals.some((v) => v < cfg.windowSustainRatio * m)) continue;
    out.push(makeWindow(run, vals));
  }
  return out;
}

/** Greedy selection of the best non-overlapping windows. */
export function bestWindows(
  slots: HourSlot[],
  opts: WindowOptions = DEFAULT_WINDOW_OPTIONS,
  limit = 10,
  notBefore?: number,
): DaylightWindow[] {
  const candidates = candidateWindows(slots, opts, notBefore).sort((a, b) => b.utility - a.utility || a.start - b.start);
  const chosen: DaylightWindow[] = [];
  for (const c of candidates) {
    if (chosen.some((w) => c.start < w.end && w.start < c.end)) continue;
    chosen.push(c);
    if (chosen.length >= limit) break;
  }
  return chosen;
}

/** Best window per local day (key = dateKey). */
export function bestWindowPerDay(
  slots: HourSlot[],
  opts: WindowOptions = DEFAULT_WINDOW_OPTIONS,
  notBefore?: number,
): Map<string, DaylightWindow> {
  const map = new Map<string, DaylightWindow>();
  for (const w of candidateWindows(slots, opts, notBefore)) {
    const cur = map.get(w.dateKey);
    if (!cur || w.utility > cur.utility || (w.utility === cur.utility && w.start < cur.start)) map.set(w.dateKey, w);
  }
  return map;
}
