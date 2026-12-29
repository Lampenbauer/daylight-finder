/**
 * Forecast confidence = model agreement (not a calibrated probability).
 *
 * U = max(inter-family dispersion of the clear-sky index, mean normalised ensemble spread)
 */
import { DEFAULT_SCORING, type ScoringConfig } from '../config/scoring';
import type { ConfidenceLevel } from './types';
import { robustSpread } from './stats';

export interface ConfidenceInput {
  /** Clear-sky index per contributing family. */
  familyCsi: number[];
  /** Ensemble GHI standard deviations normalised by clear-sky GHI (one per ensemble family). */
  ensembleSpreads: number[];
  leadHours: number;
}

export interface ConfidenceResult {
  level: ConfidenceLevel;
  uncertainty: number | null;
}

const ORDER: ConfidenceLevel[] = ['high', 'moderate', 'low'];

export function assessConfidence(input: ConfidenceInput, cfg: ScoringConfig = DEFAULT_SCORING): ConfidenceResult {
  // Robust spread (MAD) ignores a single outlier; a quarter of the full range makes sure that one
  // strongly dissenting model family still lowers the agreement level.
  const robust = robustSpread(input.familyCsi);
  const range = input.familyCsi.length >= 2 ? Math.max(...input.familyCsi) - Math.min(...input.familyCsi) : null;
  const inter = robust === null ? null : Math.max(robust, (range ?? 0) / 4);
  const ens = input.ensembleSpreads.length
    ? input.ensembleSpreads.reduce((a, b) => a + b, 0) / input.ensembleSpreads.length
    : null;

  if (inter === null && ens === null) return { level: 'insufficient', uncertainty: null };

  const u = Math.max(inter ?? 0, ens ?? 0);
  let idx = u < cfg.confidenceHigh ? 0 : u < cfg.confidenceModerate ? 1 : 2;
  // A single model family cannot demonstrate agreement: cap at moderate.
  if (input.familyCsi.length < 2) idx = Math.max(idx, 1);
  if (input.leadHours > cfg.confidenceLeadHours) idx = Math.min(2, idx + 1);
  return { level: ORDER[idx]!, uncertainty: u };
}

export function confidenceRank(level: ConfidenceLevel): number {
  return { high: 3, moderate: 2, low: 1, insufficient: 0 }[level];
}

export function confidenceFactor(level: ConfidenceLevel, strong = false): number {
  if (strong) return { high: 1, moderate: 0.75, low: 0.5, insufficient: 0.4 }[level];
  return { high: 1, moderate: 0.95, low: 0.85, insufficient: 0.8 }[level];
}
