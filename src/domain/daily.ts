/** Daily aggregation of hourly slots (local calendar days of the location's time zone). */
import { FAMILIES, type FamilyId } from '../config/models';
import type { AggregationOptions } from './aggregate';
import { DEFAULT_SCORING, type ScoringConfig } from '../config/scoring';
import { assessConfidence } from './confidence';
import { predominantLayer } from './clouds';
import { daytimePrecip } from './precip';
import { absoluteQuality, categoryFor, relativeQuality } from './score';
import { sunriseSunset } from './solar';
import { circularMean, finite, weightedMean } from './stats';
import { addDays, localDateKey, startOfLocalDay } from './time';
import type { DaySummary, DaylightWindow, HourSlot } from './types';

const SEVERITY_ORDER = (code: number) => code; // WMO codes increase roughly with severity.

export interface DailyContext {
  latitude: number;
  longitude: number;
  timezone: string;
  now: number;
  scoring?: ScoringConfig;
  /** How the models are combined; needed for the daily precipitation. */
  aggregation?: Pick<AggregationOptions, 'method' | 'weights'>;
}

export function groupByDate(slots: HourSlot[]): Map<string, HourSlot[]> {
  const map = new Map<string, HourSlot[]>();
  for (const s of slots) {
    const list = map.get(s.dateKey) ?? [];
    list.push(s);
    map.set(s.dateKey, list);
  }
  return map;
}

export function summariseDay(
  dateKey: string,
  daySlots: HourSlot[],
  ctx: DailyContext,
  bestWindow: DaylightWindow | null,
): DaySummary {
  const cfg = ctx.scoring ?? DEFAULT_SCORING;
  const start = startOfLocalDay(dateKey, ctx.timezone);
  const end = startOfLocalDay(addDays(dateKey, 1), ctx.timezone);
  const rs = sunriseSunset((start + end) / 2, ctx.latitude, ctx.longitude);
  const daylightHours =
    rs.sunrise !== null && rs.sunset !== null
      ? Math.max(0, (rs.sunset - rs.sunrise) / 3600)
      : rs.polar === 'day'
        ? 24
        : 0;

  // Slots where the clear-sky reference is meaningful (CSI defined for at least one family).
  const lit = daySlots.filter((s) => s.sun.csGhi >= cfg.csiMinClearSkyGhi && s.sun.meanElevation >= cfg.csiMinElevation);
  const withGhi = lit.filter((s) => s.consensus.ghi !== undefined);
  const coverage = lit.length ? withGhi.length / lit.length : 0;

  let csi: number | null = null;
  let score: number | null = null;
  let irradiation: number | null = null;
  let peakGhi: number | null = null;
  let meanDaylightGhi: number | null = null;
  const clearSkyIrradiation = daySlots.reduce((a, s) => a + s.sun.csGhi, 0);

  // Require at least 75 % of the day's daylight hours before stating daily totals.
  if (withGhi.length > 0 && coverage >= 0.75) {
    const sumGhi = withGhi.reduce((a, s) => a + s.consensus.ghi!.value, 0);
    const sumCs = withGhi.reduce((a, s) => a + s.sun.csGhi, 0);
    csi = sumCs > 0 ? sumGhi / sumCs : null;
    // Daily irradiation: hourly means × 1 h, over all slots of the day with data.
    // Twilight slots without data are negligible (coverage check above guards daylight gaps).
    irradiation = daySlots.reduce((a, s) => a + (s.consensus.ghi?.value ?? 0), 0);
    peakGhi = Math.max(...withGhi.map((s) => s.consensus.ghi!.value));
    // Clear-sky-weighted mean GHI emphasises the middle of the day.
    meanDaylightGhi = sumCs > 0 ? withGhi.reduce((a, s) => a + s.consensus.ghi!.value * s.sun.csGhi, 0) / sumCs : null;
    if (csi !== null && meanDaylightGhi !== null) {
      score = Math.round(
        100 * (cfg.relativeWeight * relativeQuality(csi, cfg) + (1 - cfg.relativeWeight) * absoluteQuality(meanDaylightGhi, cfg)),
      );
    }
  }

  const sunshineVals = daySlots.map((s) => s.consensus.sunshine?.value);
  const sunshineHours =
    coverage >= 0.75 && lit.every((s) => s.consensus.sunshine !== undefined)
      ? finite(sunshineVals).reduce((a, b) => a + b, 0) / 3600
      : null;

  const clouded = lit.filter((s) => s.consensus.cloud !== undefined);
  const cloudCover =
    clouded.length > 0 && clouded.length >= 0.75 * lit.length
      ? weightedMean(
          clouded.map((s) => s.consensus.cloud!.value),
          clouded.map((s) => s.sun.csGhi),
        )
      : null;

  const temps = finite(daySlots.map((s) => s.consensus.temp?.value));
  const codes = finite(lit.map((s) => s.consensus.weatherCode?.value));
  const pps = finite(daySlots.filter((s) => s.sun.upFraction > 0).map((s) => s.consensus.precipProb?.value));

  const winds = finite(daySlots.map((s) => s.consensus.windSpeed?.value));
  const gusts = finite(daySlots.map((s) => s.consensus.windGusts?.value));
  const directed = daySlots.filter((s) => s.consensus.windSpeed && s.consensus.windDir);

  // Daily confidence from each family's energy-weighted CSI over the day.
  const famCsi: number[] = [];
  const families = new Set<FamilyId>();
  for (const s of lit) for (const f of s.consensus.ghi?.families ?? []) families.add(f);
  for (const f of families) {
    if (!FAMILIES[f].independent) continue;
    const covered = lit.filter((s) => typeof s.byFamily[f]?.ghi === 'number');
    if (covered.length < 0.8 * lit.length || covered.length === 0) continue;
    const g = covered.reduce((a, s) => a + (s.byFamily[f]!.ghi as number), 0);
    const c = covered.reduce((a, s) => a + s.sun.csGhi, 0);
    if (c > 0) famCsi.push(g / c);
  }
  const midday = lit.length ? lit[Math.floor(lit.length / 2)]! : null;
  const spreads = finite(lit.map((s) => s.uncertainty));
  const conf =
    csi === null
      ? { level: 'insufficient' as const }
      : assessConfidence(
          {
            familyCsi: famCsi,
            // Hourly uncertainty already merges model and ensemble spread; use its median as ensemble proxy
            // only when fewer than two families cover the day.
            ensembleSpreads: famCsi.length < 2 && spreads.length ? [spreads.sort((a, b) => a - b)[Math.floor(spreads.length / 2)]!] : [],
            leadHours: midday ? (midday.end - ctx.now) / 3600 : 0,
          },
          cfg,
        );

  const bestScore = bestWindow ? Math.round(bestWindow.meanScore) : score;

  return {
    dateKey,
    start,
    sunrise: rs.sunrise,
    sunset: rs.sunset,
    polar: rs.polar,
    daylightHours,
    coverage,
    score,
    category: categoryFor(score, cfg),
    csi,
    peakGhi,
    meanDaylightGhi,
    irradiation,
    clearSkyIrradiation,
    sunshineHours,
    cloudCover,
    bestWindow,
    bestScore,
    bestCategory: categoryFor(bestScore, cfg),
    predominantLayer: predominantLayer(lit),
    tempMin: temps.length ? Math.min(...temps) : null,
    tempMax: temps.length ? Math.max(...temps) : null,
    weatherCode: codes.length ? Math.max(...codes.map(SEVERITY_ORDER)) : null,
    confidence: conf.level,
    familiesWithRadiation: families.size,
    precip: daytimePrecip(daySlots, ctx.aggregation ?? { method: 'auto' }),
    precipProbMax: pps.length ? Math.max(...pps) : null,
    windMax: winds.length ? Math.max(...winds) : null,
    gustMax: gusts.length ? Math.max(...gusts) : null,
    windDir: circularMean(
      directed.map((s) => s.consensus.windDir!.value),
      directed.map((s) => s.consensus.windSpeed!.value),
    ),
  };
}

export function summariseDays(
  slots: HourSlot[],
  ctx: DailyContext,
  windowsByDay: Map<string, DaylightWindow>,
  maxDays: number,
): DaySummary[] {
  const groups = groupByDate(slots);
  const today = localDateKey(ctx.now, ctx.timezone);
  return [...groups.keys()]
    .filter((k) => k >= today)
    .sort()
    .slice(0, maxDays)
    .map((key) => summariseDay(key, groups.get(key)!, ctx, windowsByDay.get(key) ?? null));
}
