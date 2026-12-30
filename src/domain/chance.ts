/**
 * Chance of bright light: how often it really got bright in the past when the forecast looked like this.
 *
 * Unlike the model agreement, this is a calibrated probability: a logistic regression on archived forecasts and the
 * radiation derived from satellite images afterwards, see scripts/fit-chance.mjs and section 9 of docs/METHODOLOGY.md.
 */
import { DEFAULT_SCORING, type ScoringConfig } from '../config/scoring';
import { clamp, finite, mean } from './stats';
import type { HourSlot } from './types';

export interface ChanceInput {
  /** Mean score of the window, averaged over the model families. */
  score: number;
  /** Days from now to the middle of the window. */
  leadDays: number;
  /** Mean sun elevation (deg). */
  elevation: number;
  /** Scores above this count as bright. */
  threshold: number;
}

/** The archive reaches back seven days; a later window is treated like one in a week. */
const MAX_LEAD_DAYS = 7;
/** Above this elevation (deg) the height of the sun makes no difference. */
const HIGH_SUN = 30;

/** Input of the regression, in the order of `chanceWeights`. */
export function chanceFeatures({ score, leadDays, elevation, threshold }: ChanceInput): number[] {
  const margin = (score - threshold) / 10;
  const lead = Math.min(Math.max(leadDays, 0), MAX_LEAD_DAYS) / MAX_LEAD_DAYS;
  const lowSun = Math.min(1, Math.max(0, 1 - elevation / HIGH_SUN));
  return [1, margin, lead, margin * lead, lowSun, margin * lowSun];
}

/** Probability (0…1) that the mean score of a window is above the threshold. */
export function chanceOf(input: ChanceInput, cfg: ScoringConfig = DEFAULT_SCORING): number {
  const z = chanceFeatures(input).reduce((sum, x, i) => sum + x * cfg.chanceWeights[i]!, 0);
  return 1 / (1 + Math.exp(-z));
}

/**
 * Mean score of the hours, averaged over the model families that cover all of them. The families do not contain the
 * correction with satellite data, so it is added.
 */
function familyScore(hours: HourSlot[]): number | null {
  const families = hours[0]?.consensus.ghi?.families ?? [];
  const scores = families.flatMap((f) => {
    const own = finite(hours.map((s) => s.scoreByFamily[f]));
    return own.length === hours.length ? [mean(own)!] : [];
  });
  if (scores.length === 0) return mean(finite(hours.map((s) => s.score)));
  return clamp(mean(scores)! + mean(hours.map((s) => s.nowcastShift ?? 0))!, 0, 100);
}

/**
 * Chance that these hours are bright on average, in steps of 5 % between 5 and 95 %: finer steps would pretend a
 * precision that the forecast does not have.
 */
export function brightChance(hours: HourSlot[], now: number, cfg: ScoringConfig = DEFAULT_SCORING): number {
  const score = familyScore(hours);
  if (score === null) return 0;
  const middle = (hours[0]!.start + hours.at(-1)!.end) / 2;
  const chance = chanceOf(
    {
      score,
      leadDays: (middle - now) / 86_400,
      elevation: mean(hours.map((s) => s.sun.meanElevation))!,
      threshold: cfg.categories[2],
    },
    cfg,
  );
  return Math.min(95, Math.max(5, Math.round(chance * 20) * 5));
}
