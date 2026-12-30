/**
 * Multi-model aggregation.
 *
 * 1. Each *family* (independent forecasting system) yields one representative value per hour and
 *    variable: the highest-priority member that covers that hour (e.g. ICON-D2 → ICON-EU →
 *    ICON Global → ICON-EPS mean). Ensemble size therefore never adds weight.
 * 2. The consensus is computed across families (median by default, mean on request).
 * 3. Ensemble spreads / percentiles contribute to the per-hour uncertainty only.
 */
import {
  FAMILIES,
  SOURCE_BY_ID,
  type FamilyId,
  type VarKey,
} from '../config/models';
import { DEFAULT_SCORING, type ScoringConfig } from '../config/scoring';
import { clearSkyInterval } from './clearSky';
import { sunShare } from './clouds';
import { assessConfidence } from './confidence';
import { categoryFor, clearSkyIndex, hourlyScore } from './score';
import { angleDiff, circularMean, finite, mean, mode, quantile, weightedMean, weightedMedian } from './stats';
import { localDateKey } from './time';
import type { AggregationMethod, HourSlot, LightType, SourceForecast, Stat, SunInfo } from './types';

export interface AggregationOptions {
  method: AggregationMethod;
  /** For `single`: the source id to use. */
  singleSource?: string;
  /** For `custom`: the families included in the consensus. */
  customFamilies?: FamilyId[];
  /** Families enabled by the user (others are ignored entirely). */
  enabledFamilies: FamilyId[];
  /** Optional per-family weights (default from registry). */
  weights?: Partial<Record<FamilyId, number>>;
}

export interface AggregationContext {
  latitude: number;
  longitude: number;
  elevation: number;
  timezone: string;
  now: number;
  scoring?: ScoringConfig;
}

const RAD_GROUP: VarKey[] = ['ghi', 'direct', 'diffuse', 'dni', 'sunshine'];
const CLOUD_GROUP: VarKey[] = ['cloud', 'cloudLow', 'cloudMid', 'cloudHigh'];
const WIND_GROUP: VarKey[] = ['windSpeed', 'windDir'];
const SINGLE_VARS: VarKey[] = ['visibility', 'rh', 'temp', 'dewpoint', 'precipProb', 'precip', 'weatherCode', 'windGusts'];
export const CONSENSUS_VARS: VarKey[] = [...RAD_GROUP, ...CLOUD_GROUP, ...WIND_GROUP, ...SINGLE_VARS];

interface IndexedSource {
  forecast: SourceForecast;
  priority: number;
  index: Map<number, number>;
}

function valueAt(src: IndexedSource, key: VarKey, t: number): number | null {
  const i = src.index.get(t);
  if (i === undefined) return null;
  const arr = src.forecast.values[key];
  if (!arr) return null;
  const v = arr[i];
  return v === undefined ? null : v;
}

/** Representative values of one family at time t. */
export function familyValues(members: IndexedSource[], t: number): Partial<Record<VarKey, number | null>> {
  const out: Partial<Record<VarKey, number | null>> = {};
  const pickGroup = (group: VarKey[], keyVar: VarKey) => {
    const src = members.find((m) => valueAt(m, keyVar, t) !== null);
    for (const v of group) out[v] = src ? valueAt(src, v, t) : null;
  };
  pickGroup(RAD_GROUP, 'ghi');
  // Prefer a member with cloud layers; fall back to total cloud only.
  const layered = members.find((m) => valueAt(m, 'cloudLow', t) !== null);
  if (layered) {
    for (const v of CLOUD_GROUP) out[v] = valueAt(layered, v, t);
  } else {
    pickGroup(CLOUD_GROUP, 'cloud');
  }
  pickGroup(WIND_GROUP, 'windSpeed');
  for (const v of SINGLE_VARS) {
    const src = members.find((m) => valueAt(m, v, t) !== null);
    out[v] = src ? valueAt(src, v, t) : null;
  }
  return out;
}

/** Normalised ensemble GHI standard deviation of a family (σ / clear-sky GHI), if available. */
function ensembleSpread(members: IndexedSource[], t: number, csGhi: number): number | null {
  for (const m of members) {
    const sd = valueAt(m, 'ghiSpread', t);
    if (sd !== null) return sd / csGhi;
    const p10 = valueAt(m, 'ghiP10', t);
    const p90 = valueAt(m, 'ghiP90', t);
    if (p10 !== null && p90 !== null) return (p90 - p10) / 2.5631 / csGhi;
  }
  return null;
}

export function makeStat(
  entries: Array<{ family: FamilyId; value: number; weight: number }>,
  method: 'median' | 'mean',
): Stat | null {
  if (entries.length === 0) return null;
  const values = entries.map((e) => e.value);
  const weights = entries.map((e) => e.weight);
  const sorted = [...values].sort((a, b) => a - b);
  const med = weightedMedian(values, weights)!;
  const avg = weightedMean(values, weights)!;
  const n = entries.length;
  return {
    value: method === 'median' ? med : avg,
    mean: avg,
    median: med,
    min: sorted[0]!,
    max: sorted[n - 1]!,
    q1: n >= 4 ? quantile(sorted, 0.25) : null,
    q3: n >= 4 ? quantile(sorted, 0.75) : null,
    n,
    families: entries.map((e) => e.family),
  };
}

/**
 * Consensus of wind directions: the vector mean. `min` and `max` are the outermost directions
 * counter-clockwise and clockwise of it, so `max` can be numerically smaller than `min`.
 */
export function makeDirectionStat(entries: Array<{ family: FamilyId; value: number; weight: number }>): Stat | null {
  const value = circularMean(entries.map((e) => e.value), entries.map((e) => e.weight));
  if (value === null) return null;
  const diffs = entries.map((e) => angleDiff(e.value, value));
  const turn = (d: number) => (value + d + 360) % 360;
  return {
    value,
    mean: value,
    median: value,
    min: turn(Math.min(...diffs)),
    max: turn(Math.max(...diffs)),
    q1: null,
    q3: null,
    n: entries.length,
    families: entries.map((e) => e.family),
  };
}

export function classifyLight(
  sun: SunInfo,
  csi: number | null,
  consensus: HourSlot['consensus'],
  cfg: ScoringConfig,
): LightType {
  const ghi = consensus.ghi?.value;
  const direct = consensus.direct?.value;
  const sunshine = consensus.sunshine?.value;
  if (sun.upFraction === 0 || sun.maxElevation <= 0) return 'night';
  if (csi === null || ghi === undefined) return 'twilight';
  const directFraction = direct !== undefined && ghi > 0 ? direct / ghi : null;
  if ((sunshine !== undefined && sunshine >= 1800) || (directFraction !== null && directFraction >= 0.5)) {
    const share = sunShare({ sun, consensus });
    const sunny = share !== null ? share >= cfg.sunnyMinSunShare : (consensus.cloud?.value ?? 0) <= cfg.sunnyMaxCloud;
    return sunny ? 'direct' : 'sunAndClouds';
  }
  if (csi >= cfg.diffuseMinCsi && (directFraction === null || directFraction < cfg.diffuseMaxDirectFraction)) {
    return 'brightDiffuse';
  }
  if (csi < 0.35) return 'dull';
  return 'mixed';
}

/** Union of all time stamps (end-of-slot), ascending. */
function timeAxis(forecasts: SourceForecast[]): number[] {
  const set = new Set<number>();
  for (const f of forecasts) for (const t of f.time) set.add(t);
  return [...set].sort((a, b) => a - b);
}

export function buildHourSlots(
  forecasts: SourceForecast[],
  ctx: AggregationContext,
  options: AggregationOptions,
): HourSlot[] {
  const cfg = ctx.scoring ?? DEFAULT_SCORING;
  const enabled = new Set(options.enabledFamilies);

  // Group sources by family, ordered by priority.
  const byFamily = new Map<FamilyId, IndexedSource[]>();
  for (const f of forecasts) {
    if (!enabled.has(f.family)) continue;
    const def = SOURCE_BY_ID[f.sourceId];
    const entry: IndexedSource = {
      forecast: f,
      priority: def?.priority ?? 99,
      index: new Map(f.time.map((t, i) => [t, i])),
    };
    const list = byFamily.get(f.family) ?? [];
    list.push(entry);
    byFamily.set(f.family, list);
  }
  for (const list of byFamily.values()) list.sort((a, b) => a.priority - b.priority);

  // Families entering the consensus.
  let consensusFamilies: FamilyId[] = [...byFamily.keys()].filter((f) => FAMILIES[f].independent);
  if (options.method === 'custom' && options.customFamilies?.length) {
    const custom = new Set(options.customFamilies);
    consensusFamilies = consensusFamilies.filter((f) => custom.has(f));
  }
  const singleSrc = options.method === 'single' && options.singleSource ? options.singleSource : null;
  const singleIndexed = singleSrc
    ? [...byFamily.values()].flat().find((s) => s.forecast.sourceId === singleSrc) ?? null
    : null;

  const weightOf = (f: FamilyId) => options.weights?.[f] ?? FAMILIES[f].weight ?? 1;
  const times = timeAxis(forecasts.filter((f) => enabled.has(f.family)));

  return times.map((end): HourSlot => {
    const start = end - 3600;
    const iv = clearSkyInterval(end, 3600, ctx.latitude, ctx.longitude, ctx.elevation, cfg.clearSky);
    const sun: SunInfo = {
      meanElevation: iv.meanElevation,
      maxElevation: iv.maxElevation,
      csGhi: iv.clearSky.ghi,
      csDni: iv.clearSky.dni,
      csDhi: iv.clearSky.dhi,
      upFraction: iv.sunUpFraction,
    };

    const famVals: HourSlot['byFamily'] = {};
    const csiByFamily: HourSlot['csiByFamily'] = {};
    const scoreByFamily: HourSlot['scoreByFamily'] = {};
    const ensSpreads: number[] = [];

    for (const [family, members] of byFamily) {
      const vals = familyValues(members, end);
      famVals[family] = vals;
      const csi = clearSkyIndex(vals.ghi, sun.csGhi, sun.meanElevation, cfg);
      csiByFamily[family] = csi;
      const famFog = (vals.visibility !== null && vals.visibility !== undefined && vals.visibility < cfg.fogVisibility) ||
        vals.weatherCode === 45 || vals.weatherCode === 48;
      scoreByFamily[family] = hourlyScore({ ghi: vals.ghi, csi, fog: famFog }, cfg);
      if (FAMILIES[family].independent && consensusFamilies.includes(family) && sun.csGhi >= cfg.csiMinClearSkyGhi) {
        const s = ensembleSpread(members, end, sun.csGhi);
        if (s !== null) ensSpreads.push(s);
      }
    }

    // Consensus per variable.
    const consensus: HourSlot['consensus'] = {};
    for (const key of CONSENSUS_VARS) {
      const entries = consensusFamilies
        .map((f) => ({ family: f, value: famVals[f]?.[key], weight: weightOf(f) }))
        .filter((e): e is { family: FamilyId; value: number; weight: number } => typeof e.value === 'number');
      const method: 'median' | 'mean' =
        options.method === 'mean' ? 'mean' : options.method === 'median' ? 'median' : entries.length >= 3 ? 'median' : 'mean';
      let stat = key === 'windDir' ? makeDirectionStat(entries) : makeStat(entries, method);
      if (key === 'weatherCode' && stat) {
        stat = { ...stat, value: mode(entries.map((e) => e.value)) ?? stat.value };
      }
      if (singleIndexed) {
        const v = valueAt(singleIndexed, key, end);
        if (v === null) {
          stat = null;
        } else {
          stat = stat
            ? { ...stat, value: v }
            : { value: v, mean: v, median: v, min: v, max: v, q1: null, q3: null, n: 1, families: [singleIndexed.forecast.family] };
        }
      }
      if (stat) consensus[key] = stat;
    }

    const ghi = consensus.ghi?.value ?? null;
    const csi = clearSkyIndex(ghi, sun.csGhi, sun.meanElevation, cfg);
    const famCsiEntries = consensusFamilies
      .map((f) => ({ family: f, value: csiByFamily[f], weight: weightOf(f) }))
      .filter((e): e is { family: FamilyId; value: number; weight: number } => typeof e.value === 'number');
    const csiStat = makeStat(famCsiEntries, 'median');
    const famScoreEntries = consensusFamilies
      .map((f) => ({ family: f, value: scoreByFamily[f], weight: weightOf(f) }))
      .filter((e): e is { family: FamilyId; value: number; weight: number } => typeof e.value === 'number');
    const scoreStat = makeStat(famScoreEntries, 'median');

    const vis = consensus.visibility?.value;
    const code = consensus.weatherCode?.value;
    const fog = (vis !== undefined && vis < cfg.fogVisibility) || code === 45 || code === 48;
    const score = hourlyScore({ ghi, csi, fog }, cfg);

    const leadHours = (end - ctx.now) / 3600;
    const conf = csi === null
      ? { level: 'insufficient' as const, uncertainty: null }
      : assessConfidence({ familyCsi: famCsiEntries.map((e) => e.value), ensembleSpreads: ensSpreads, leadHours }, cfg);

    const ghiStat = consensus.ghi;
    let ghiBand: HourSlot['ghiBand'] = null;
    if (ghiStat && ghiStat.n >= 4 && ghiStat.q1 !== null && ghiStat.q3 !== null) {
      ghiBand = { low: ghiStat.q1, high: ghiStat.q3, source: 'models' };
    } else if (ghiStat && ghiStat.n >= 2) {
      ghiBand = { low: ghiStat.min, high: ghiStat.max, source: 'models' };
    } else if (singleIndexed || consensusFamilies.length === 1) {
      const fam = singleIndexed ? [singleIndexed] : byFamily.get(consensusFamilies[0]!) ?? [];
      const sd = fam.map((m) => valueAt(m, 'ghiSpread', end)).find((v) => v !== null);
      const p10 = fam.map((m) => valueAt(m, 'ghiP10', end)).find((v) => v !== null);
      const p90 = fam.map((m) => valueAt(m, 'ghiP90', end)).find((v) => v !== null);
      if (p10 != null && p90 != null) ghiBand = { low: p10, high: p90, source: 'ensemble' };
      else if (sd != null && ghi !== null) ghiBand = { low: Math.max(0, ghi - sd), high: ghi + sd, source: 'ensemble' };
    }

    return {
      start,
      end,
      dateKey: localDateKey(start, ctx.timezone),
      sun,
      isDaylight: sun.meanElevation >= cfg.windowMinElevation,
      byFamily: famVals,
      csiByFamily,
      scoreByFamily,
      consensus,
      csi,
      csiStat,
      score,
      scoreStat,
      category: categoryFor(score, cfg),
      lightType: classifyLight(sun, csi, consensus, cfg),
      confidence: conf.level,
      uncertainty: conf.uncertainty,
      ghiBand,
      fog,
      leadHours,
    };
  });
}

/** Families that contributed radiation in at least one daylight slot. */
export function familiesWithRadiation(slots: HourSlot[]): FamilyId[] {
  const set = new Set<FamilyId>();
  for (const s of slots) for (const f of s.consensus.ghi?.families ?? []) set.add(f);
  return [...set];
}

export function meanOf(slots: HourSlot[], pick: (s: HourSlot) => number | null | undefined): number | null {
  return mean(finite(slots.map(pick)));
}
