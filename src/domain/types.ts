import type { FamilyId, VarKey } from '../config/models';
import type { ScoreCategory } from '../config/scoring';

export interface GeoLocation {
  name: string;
  /** Region / country line shown below the name. */
  detail?: string;
  lat: number;
  lon: number;
  /** IANA zone, if known before the forecast arrives. */
  timezone?: string;
  countryCode?: string;
  postcode?: string;
}

/** One source's forecast, normalised. All arrays share the `time` axis. */
export interface SourceForecast {
  sourceId: string;
  family: FamilyId;
  /** Retrieval time (Unix s). */
  fetchedAt: number;
  /** Grid cell actually used by the API. */
  latitude: number;
  longitude: number;
  elevation: number;
  timezone: string;
  utcOffsetSeconds: number;
  /** End of each hourly slot (Unix s). */
  time: number[];
  values: Partial<Record<VarKey, (number | null)[]>>;
  /** Variables with at least one non-null value. */
  available: VarKey[];
  /** Last slot with radiation or cloud data (Unix s), i.e. the effective horizon. */
  lastValidTime: number | null;
}

export interface ModelRunInfo {
  initTime: number | null;
  availableTime: number | null;
  updateIntervalSeconds: number | null;
  dataEndTime: number | null;
}

export type SourceStatus =
  | { state: 'loading' }
  | { state: 'ok'; data: SourceForecast; stale: boolean }
  | { state: 'error'; message: string; kind: string }
  | { state: 'skipped'; reason: 'outside-domain' | 'disabled' };

export interface Stat {
  value: number;
  mean: number;
  median: number;
  min: number;
  max: number;
  q1: number | null;
  q3: number | null;
  /** Number of contributing families. */
  n: number;
  families: FamilyId[];
}

export type ConfidenceLevel = 'high' | 'moderate' | 'low' | 'insufficient';

export type AggregationMethod = 'auto' | 'median' | 'mean' | 'single' | 'custom';

export interface SunInfo {
  meanElevation: number;
  maxElevation: number;
  csGhi: number;
  csDni: number;
  csDhi: number;
  /** Share of the slot during which the sun is above the horizon. */
  upFraction: number;
}

export type LightType = 'night' | 'twilight' | 'direct' | 'sunAndClouds' | 'brightDiffuse' | 'dull' | 'mixed';

export interface HourSlot {
  /** Interval (start, end] in Unix seconds. */
  start: number;
  end: number;
  dateKey: string;
  sun: SunInfo;
  isDaylight: boolean;
  /** Representative value per family and variable (null = not available). */
  byFamily: Partial<Record<FamilyId, Partial<Record<VarKey, number | null>>>>;
  /** Per-family clear-sky index. */
  csiByFamily: Partial<Record<FamilyId, number | null>>;
  /** Per-family hourly score. */
  scoreByFamily: Partial<Record<FamilyId, number | null>>;
  consensus: Partial<Record<VarKey, Stat>>;
  csi: number | null;
  /** CSI dispersion statistics across families. */
  csiStat: Stat | null;
  score: number | null;
  scoreStat: Stat | null;
  category: ScoreCategory | null;
  lightType: LightType;
  confidence: ConfidenceLevel;
  /** Dispersion measure behind the confidence level (CSI units). */
  uncertainty: number | null;
  /** Ensemble uncertainty band for GHI (W/m²) when available. */
  ghiBand: { low: number; high: number; source: 'ensemble' | 'models' } | null;
  fog: boolean;
  /** Lead time from now (hours). */
  leadHours: number;
  /** Set if the consensus was corrected with satellite data: by how many points this changed the score. */
  nowcastShift?: number;
}

export interface DaylightWindow {
  start: number;
  end: number;
  dateKey: string;
  hours: number;
  meanScore: number;
  meanGhi: number;
  peakGhi: number;
  meanCsi: number | null;
  sunshineHours: number | null;
  utility: number;
  confidence: ConfidenceLevel;
  lightType: LightType;
}

export type CloudLayer = 'low' | 'mid' | 'high' | 'none' | 'fog';

/** Precipitation (mm, snow as melted water) from sunrise to sunset. */
export interface DayPrecip {
  value: number;
  /** Lowest and highest sum of the model families. */
  min: number;
  max: number;
  n: number;
  /** At least half of it falls as snow. */
  snow: boolean;
}

export interface DaySummary {
  dateKey: string;
  /** Local midnight (Unix s). */
  start: number;
  sunrise: number | null;
  sunset: number | null;
  polar: 'day' | 'night' | null;
  daylightHours: number;
  /** Fraction of the day's daylight slots with radiation data. */
  coverage: number;
  score: number | null;
  category: ScoreCategory | null;
  /** Energy-weighted clear-sky index ΣGHI / ΣGHI_clear. */
  csi: number | null;
  peakGhi: number | null;
  meanDaylightGhi: number | null;
  /** Wh/m² */
  irradiation: number | null;
  clearSkyIrradiation: number;
  sunshineHours: number | null;
  /** Mean total cloud cover (%) while it is light, weighted by the clear-sky radiation. */
  cloudCover: number | null;
  bestWindow: DaylightWindow | null;
  /** Mean score of the best window, shown beside its hours; the score of the day if there is no window. */
  bestScore: number | null;
  bestCategory: ScoreCategory | null;
  predominantLayer: CloudLayer | null;
  tempMin: number | null;
  tempMax: number | null;
  weatherCode: number | null;
  confidence: ConfidenceLevel;
  familiesWithRadiation: number;
  precip: DayPrecip | null;
  /** Highest hourly probability (%) from sunrise to sunset. */
  precipProbMax: number | null;
  /** Highest hourly wind speed and gust of the whole calendar day (km/h). */
  windMax: number | null;
  gustMax: number | null;
  /** Prevailing direction the wind comes from (degrees, speed-weighted vector mean). */
  windDir: number | null;
}
