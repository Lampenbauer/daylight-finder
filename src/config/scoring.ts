/**
 * All tunable parameters of the daylight assessment, in one place.
 * Every value here is an application-defined heuristic unless noted otherwise.
 * See docs/METHODOLOGY.md for the rationale behind each number.
 */
import { DEFAULT_CLEAR_SKY, type ClearSkyOptions } from '../domain/clearSky';

export interface ScoringConfig {
  clearSky: ClearSkyOptions;

  /** CSI is undefined (null) below this mean clear-sky GHI (W/m²) … */
  csiMinClearSkyGhi: number;
  /** … or below this mean solar elevation (deg). */
  csiMinElevation: number;

  /** Weight of relative quality (clear-sky index) vs absolute intensity in the hourly score. */
  relativeWeight: number;
  /** Piecewise-linear map CSI → relative quality 0…1, as [csi, quality] pairs (ascending). */
  relativeCurve: Array<[number, number]>;
  /** Absolute intensity is scored logarithmically between these GHI values (W/m²). */
  absoluteMin: number;
  absoluteMax: number;

  /** Fog/low-visibility adjustment (score points, ≤ 0) and its trigger. */
  fogVisibility: number;
  fogPenalty: number;

  /** Score category upper bounds (inclusive) for 5 categories. */
  categories: [number, number, number, number];

  /** A slot counts as daylight for windows when its mean elevation is at least this (deg). */
  windowMinElevation: number;
  /** Each hour of a window must reach this share of the window's mean utility. */
  windowSustainRatio: number;

  /** Sunshine: DNI threshold used by WMO for sunshine duration (W/m²) – a standard, not a heuristic. */
  sunshineDniThreshold: number;
  /** "Direct sunshine" needs at least this share of the clear-sky direct radiation; below it is "sun and clouds". */
  sunnyMinSunShare: number;
  /** Without direct radiation data, "direct sunshine" allows at most this total cloud cover (%). */
  sunnyMaxCloud: number;
  /** Bright diffuse daylight: CSI at least … */
  diffuseMinCsi: number;
  /** … with direct share of GHI below … */
  diffuseMaxDirectFraction: number;

  /** The summary mentions the chance of rain in the described window from this value on (%). */
  rainMentionProb: number;

  /** Confidence thresholds on the dispersion measure U (in CSI units). */
  confidenceHigh: number;
  confidenceModerate: number;
  /** Lead time (hours) after which confidence is lowered by one level. */
  confidenceLeadHours: number;

  /** How much of the last measured deviation from the forecast still applies one and two hours later – fitted, not a heuristic. */
  nowcastWeights: number[];
  /** The correction does not lift the clear-sky index above this value. */
  nowcastMaxCsi: number;
  /** A measured clear-sky index below this value counts as missing. */
  nowcastMinCsi: number;

  /** Weights of the regression behind the chance of bright light, see `chanceFeatures` – fitted, not a heuristic. */
  chanceWeights: number[];
  /** From this chance on (%), the headline says that it gets bright, … */
  chanceBright: number;
  /** … that it probably does, … */
  chanceLikely: number;
  /** … or where the best chance is. Below it, the headline says that it does not get properly bright. */
  chancePossible: number;
}

export const DEFAULT_SCORING: ScoringConfig = {
  clearSky: DEFAULT_CLEAR_SKY,
  csiMinClearSkyGhi: 20,
  csiMinElevation: 3,
  relativeWeight: 0.85,
  // Typical thick low overcast yields CSI ≈ 0.2–0.45, thin/broken cloud ≈ 0.5–0.8, clear sky ≈ 0.9–1.1.
  relativeCurve: [
    [0, 0],
    [0.2, 0.08],
    [0.35, 0.22],
    [0.5, 0.4],
    [0.65, 0.6],
    [0.8, 0.8],
    [0.92, 0.95],
    [1, 1],
  ],
  absoluteMin: 10,
  absoluteMax: 800,
  fogVisibility: 1000,
  fogPenalty: -10,
  categories: [20, 40, 60, 80],
  windowMinElevation: 5,
  windowSustainRatio: 0.7,
  sunshineDniThreshold: 120,
  sunnyMinSunShare: 0.7,
  sunnyMaxCloud: 50,
  rainMentionProb: 30,
  diffuseMinCsi: 0.5,
  diffuseMaxDirectFraction: 0.3,
  confidenceHigh: 0.12,
  confidenceModerate: 0.25,
  confidenceLeadHours: 120,
  nowcastMaxCsi: 1.1,
  nowcastMinCsi: 0.03,
  // Both from scripts/fit-chance.mjs, 21 December 2025 to 27 December 2026.
  chanceWeights: [-0.237, 1.197, -0.006, -0.453, -1.037, -0.756],
  nowcastWeights: [0.7, 0.45],
  chanceBright: 75,
  chanceLikely: 50,
  chancePossible: 30,
};

export type ScoreCategory = 'veryGloomy' | 'overcastDark' | 'moderate' | 'bright' | 'excellent';

export const SCORE_CATEGORIES: ScoreCategory[] = ['veryGloomy', 'overcastDark', 'moderate', 'bright', 'excellent'];

export function scoreCategory(score: number, bounds = DEFAULT_SCORING.categories): ScoreCategory {
  if (score <= bounds[0]) return 'veryGloomy';
  if (score <= bounds[1]) return 'overcastDark';
  if (score <= bounds[2]) return 'moderate';
  if (score <= bounds[3]) return 'bright';
  return 'excellent';
}
