/**
 * Daylight Score: an application-defined heuristic (0–100) describing forecast daylight quality
 * relative to the clear-sky potential at the same place and time, with a minor absolute term.
 */
import { DEFAULT_SCORING, scoreCategory, type ScoreCategory, type ScoringConfig } from '../config/scoring';
import { clamp } from './stats';

/** Clear-sky index; null where the sun is too low for a meaningful ratio. Not clamped (> 1 is kept). */
export function clearSkyIndex(
  ghi: number | null | undefined,
  clearSkyGhi: number,
  meanElevation: number,
  cfg: ScoringConfig = DEFAULT_SCORING,
): number | null {
  if (ghi === null || ghi === undefined || !Number.isFinite(ghi)) return null;
  if (!(clearSkyGhi >= cfg.csiMinClearSkyGhi) || meanElevation < cfg.csiMinElevation) return null;
  return ghi / clearSkyGhi;
}

/** Piecewise-linear relative quality 0…1 from the clear-sky index. */
export function relativeQuality(csi: number, cfg: ScoringConfig = DEFAULT_SCORING): number {
  const curve = cfg.relativeCurve;
  if (csi <= curve[0]![0]) return curve[0]![1];
  for (let i = 1; i < curve.length; i++) {
    const [x1, y1] = curve[i]!;
    const [x0, y0] = curve[i - 1]!;
    if (csi <= x1) return y0 + ((y1 - y0) * (csi - x0)) / (x1 - x0);
  }
  return curve[curve.length - 1]![1];
}

/** Logarithmic absolute-intensity quality 0…1 between `absoluteMin` and `absoluteMax` W/m². */
export function absoluteQuality(ghi: number, cfg: ScoringConfig = DEFAULT_SCORING): number {
  if (ghi <= cfg.absoluteMin) return 0;
  return clamp(Math.log10(ghi / cfg.absoluteMin) / Math.log10(cfg.absoluteMax / cfg.absoluteMin), 0, 1);
}

export interface ScoreInput {
  ghi: number | null | undefined;
  csi: number | null;
  fog?: boolean;
}

export function hourlyScore(input: ScoreInput, cfg: ScoringConfig = DEFAULT_SCORING): number | null {
  const { ghi, csi } = input;
  if (csi === null || ghi === null || ghi === undefined) return null;
  const rel = relativeQuality(csi, cfg);
  const abs = absoluteQuality(ghi, cfg);
  let score = 100 * (cfg.relativeWeight * rel + (1 - cfg.relativeWeight) * abs);
  // Fog is already reflected in GHI; the adjustment only accounts for the reduced visual brightness
  // and contrast when the radiation still looks moderate (bounded, never more than fogPenalty).
  if (input.fog && rel >= 0.3) score += cfg.fogPenalty;
  return Math.round(clamp(score, 0, 100));
}

export function categoryFor(score: number | null, cfg: ScoringConfig = DEFAULT_SCORING): ScoreCategory | null {
  return score === null ? null : scoreCategory(score, cfg.categories);
}
