/**
 * Weather model registry.
 *
 * Every identifier below was verified against the live Open-Meteo APIs on 2026-12-04
 * (forecast API `models=` values, ensemble API `models=` values and metadata endpoints).
 *
 * Sources are grouped into *families*. A family represents one independent forecasting
 * system and casts exactly one vote in the multi-model consensus, regardless of how many
 * regional nests, resolutions or ensemble members it has.
 */

export type VarKey =
  | 'ghi'
  | 'direct'
  | 'diffuse'
  | 'dni'
  | 'sunshine'
  | 'cloud'
  | 'cloudLow'
  | 'cloudMid'
  | 'cloudHigh'
  | 'visibility'
  | 'rh'
  | 'temp'
  | 'dewpoint'
  | 'precipProb'
  | 'precip'
  | 'weatherCode'
  | 'windSpeed'
  | 'windGusts'
  | 'windDir'
  | 'ghiSpread'
  | 'ghiP10'
  | 'ghiP25'
  | 'ghiP75'
  | 'ghiP90';

/** Open-Meteo hourly variable name for each internal key. */
export const API_VARIABLE: Record<VarKey, string> = {
  ghi: 'shortwave_radiation',
  direct: 'direct_radiation',
  diffuse: 'diffuse_radiation',
  dni: 'direct_normal_irradiance',
  sunshine: 'sunshine_duration',
  cloud: 'cloud_cover',
  cloudLow: 'cloud_cover_low',
  cloudMid: 'cloud_cover_mid',
  cloudHigh: 'cloud_cover_high',
  visibility: 'visibility',
  rh: 'relative_humidity_2m',
  temp: 'temperature_2m',
  dewpoint: 'dew_point_2m',
  precipProb: 'precipitation_probability',
  precip: 'precipitation',
  weatherCode: 'weather_code',
  windSpeed: 'wind_speed_10m',
  windGusts: 'wind_gusts_10m',
  windDir: 'wind_direction_10m',
  ghiSpread: 'shortwave_radiation_spread',
  ghiP10: 'shortwave_radiation_p10',
  ghiP25: 'shortwave_radiation_p25',
  ghiP75: 'shortwave_radiation_p75',
  ghiP90: 'shortwave_radiation_p90',
};

/**
 * How a value relates to its timestamp t:
 * - `preceding-mean`: mean over (t − 1 h, t] (radiation)
 * - `preceding-sum`: sum over (t − 1 h, t] (precipitation, sunshine duration in seconds)
 * - `preceding-prob`: probability for (t − 1 h, t]
 * - `preceding-max`: maximum over (t − 1 h, t] (wind gusts)
 * - `instant`: value at t (clouds, visibility, temperature, wind …)
 */
export const VARIABLE_TIMING: Record<
  VarKey,
  'preceding-mean' | 'preceding-sum' | 'preceding-prob' | 'preceding-max' | 'instant'
> = {
  ghi: 'preceding-mean',
  direct: 'preceding-mean',
  diffuse: 'preceding-mean',
  dni: 'preceding-mean',
  sunshine: 'preceding-sum',
  cloud: 'instant',
  cloudLow: 'instant',
  cloudMid: 'instant',
  cloudHigh: 'instant',
  visibility: 'instant',
  rh: 'instant',
  temp: 'instant',
  dewpoint: 'instant',
  precipProb: 'preceding-prob',
  precip: 'preceding-sum',
  weatherCode: 'preceding-sum',
  windSpeed: 'instant',
  windGusts: 'preceding-max',
  windDir: 'instant',
  ghiSpread: 'preceding-mean',
  ghiP10: 'preceding-mean',
  ghiP25: 'preceding-mean',
  ghiP75: 'preceding-mean',
  ghiP90: 'preceding-mean',
};

export const RADIATION_VARS: VarKey[] = ['ghi', 'direct', 'diffuse', 'dni', 'sunshine'];
export const CLOUD_VARS: VarKey[] = ['cloud', 'cloudLow', 'cloudMid', 'cloudHigh'];

const DETERMINISTIC_VARS: VarKey[] = [
  'ghi',
  'direct',
  'diffuse',
  'dni',
  'sunshine',
  'cloud',
  'cloudLow',
  'cloudMid',
  'cloudHigh',
  'visibility',
  'rh',
  'temp',
  'dewpoint',
  'precipProb',
  'precip',
  'weatherCode',
  'windSpeed',
  'windGusts',
  'windDir',
];

const ENSEMBLE_MEAN_VARS: VarKey[] = [
  'ghi',
  'ghiSpread',
  'direct',
  'diffuse',
  'sunshine',
  'cloud',
  'cloudLow',
  'cloudMid',
  'cloudHigh',
  'visibility',
  'temp',
  'precip',
  'windSpeed',
  'windGusts',
  'windDir',
];

export type FamilyId =
  | 'icon'
  | 'ifs'
  | 'gfs'
  | 'wn3'
  | 'meteofrance'
  | 'aifs'
  | 'wn2'
  | 'ukmo'
  | 'harmonie'
  | 'bestmatch';

export type ModelKind = 'physical' | 'ai' | 'blend';
export type Endpoint = 'forecast' | 'ensemble';
export type SourceRole = 'deterministic' | 'ensemble-mean' | 'reference';

/** [west, south, east, north] in degrees. */
export type BBox = [number, number, number, number];

export interface FamilyDef {
  id: FamilyId;
  label: string;
  provider: string;
  kind: ModelKind;
  /** Categorical colour slot (light, dark) – fixed per family so identity never changes. */
  color: { light: string; dark: string };
  /** Line style used for secondary encoding. */
  dash?: 'solid' | 'dashed' | 'dotted';
  /** Whether the family counts in the cross-model consensus. */
  independent: boolean;
  /** Relative weight in the consensus (default 1). */
  weight: number;
  defaultEnabled: boolean;
  /** Short note shown in the UI and model table (i18n key). */
  noteKey?: string;
}

export interface SourceDef {
  id: string;
  family: FamilyId;
  label: string;
  /** Model identifier passed to `models=`. */
  apiModel: string;
  endpoint: Endpoint;
  role: SourceRole;
  /** Lower value = preferred representative of the family when several cover the same hour. */
  priority: number;
  kind: ModelKind;
  resolution: string;
  temporal: string;
  horizonDays: number;
  updates: string;
  /** Requests are skipped outside this domain to save API quota. */
  domain?: BBox;
  /** Id for `/data/{metaId}/static/meta.json` (initialisation time). */
  metaId?: string;
  members?: number;
  vars: VarKey[];
  /** Radiation variables are not provided at all (cloud-only source). */
  noRadiation?: boolean;
  noteKey?: string;
}

// Categorical palette, chosen to stay distinguishable on #ffffff and #16181c.
const SLOT = {
  blue: { light: '#257de0', dark: '#338ced' },
  orange: { light: '#f47230', dark: '#e76624' },
  aqua: { light: '#00b894', dark: '#00a888' },
  yellow: { light: '#f2a600', dark: '#d28e05' },
  magenta: { light: '#ee7fac', dark: '#e24d8b' },
  green: { light: '#008a17', dark: '#0aac23' },
  violet: { light: '#6a4ce2', dark: '#9887ef' },
  red: { light: '#ec4647', dark: '#eb6263' },
  gray: { light: '#7a7a7a', dark: '#9c9c9c' },
} as const;

export const FAMILIES: Record<FamilyId, FamilyDef> = {
  icon: {
    id: 'icon',
    label: 'DWD ICON',
    provider: 'Deutscher Wetterdienst',
    kind: 'physical',
    color: SLOT.blue,
    independent: true,
    weight: 1,
    defaultEnabled: true,
  },
  ifs: {
    id: 'ifs',
    label: 'ECMWF IFS',
    provider: 'ECMWF',
    kind: 'physical',
    color: SLOT.orange,
    independent: true,
    weight: 1,
    defaultEnabled: true,
  },
  gfs: {
    id: 'gfs',
    label: 'NOAA GFS',
    provider: 'NOAA NCEP',
    kind: 'physical',
    color: SLOT.aqua,
    independent: true,
    weight: 1,
    defaultEnabled: true,
  },
  wn3: {
    id: 'wn3',
    label: 'WeatherNext 3',
    provider: 'Google DeepMind',
    kind: 'ai',
    color: SLOT.yellow,
    independent: true,
    weight: 1,
    defaultEnabled: true,
  },
  meteofrance: {
    id: 'meteofrance',
    label: 'Météo-France',
    provider: 'Météo-France',
    kind: 'physical',
    color: SLOT.magenta,
    independent: true,
    weight: 1,
    defaultEnabled: true,
  },
  aifs: {
    id: 'aifs',
    label: 'ECMWF AIFS',
    provider: 'ECMWF',
    kind: 'ai',
    color: SLOT.green,
    independent: true,
    weight: 1,
    defaultEnabled: true,
    noteKey: 'note.aifs',
  },
  wn2: {
    id: 'wn2',
    label: 'WeatherNext 2',
    provider: 'Google DeepMind',
    kind: 'ai',
    color: SLOT.violet,
    independent: true,
    weight: 1,
    defaultEnabled: true,
    noteKey: 'note.wn2',
  },
  ukmo: {
    id: 'ukmo',
    label: 'UK Met Office',
    provider: 'UK Met Office',
    kind: 'physical',
    color: SLOT.red,
    independent: true,
    weight: 1,
    defaultEnabled: false,
  },
  harmonie: {
    id: 'harmonie',
    label: 'HARMONIE-AROME',
    provider: 'KNMI / DMI',
    kind: 'physical',
    color: SLOT.violet,
    dash: 'dashed',
    independent: true,
    weight: 1,
    defaultEnabled: false,
    noteKey: 'note.harmonie',
  },
  bestmatch: {
    id: 'bestmatch',
    label: 'Best Match',
    provider: 'Open-Meteo',
    kind: 'blend',
    color: SLOT.gray,
    dash: 'dashed',
    independent: false,
    weight: 0,
    defaultEnabled: true,
    noteKey: 'note.bestmatch',
  },
};

export const FAMILY_ORDER: FamilyId[] = [
  'icon',
  'ifs',
  'gfs',
  'wn3',
  'meteofrance',
  'aifs',
  'wn2',
  'ukmo',
  'harmonie',
  'bestmatch',
];

export const SOURCES: SourceDef[] = [
  // ── DWD ICON ──────────────────────────────────────────────────────────────
  {
    id: 'icon_d2',
    family: 'icon',
    label: 'ICON-D2',
    apiModel: 'dwd_icon_d2',
    endpoint: 'forecast',
    role: 'deterministic',
    priority: 1,
    kind: 'physical',
    resolution: '2 km',
    temporal: '15 min / 1 h',
    horizonDays: 2,
    updates: '3 h',
    domain: [-3.9, 43.2, 20.3, 58.1],
    metaId: 'dwd_icon_d2',
    vars: DETERMINISTIC_VARS,
  },
  {
    id: 'icon_eu',
    family: 'icon',
    label: 'ICON-EU',
    apiModel: 'dwd_icon_eu',
    endpoint: 'forecast',
    role: 'deterministic',
    priority: 2,
    kind: 'physical',
    resolution: '7 km',
    temporal: '1 h',
    horizonDays: 5,
    updates: '3 h',
    domain: [-23.5, 29.5, 62.5, 70.5],
    metaId: 'dwd_icon_eu',
    vars: DETERMINISTIC_VARS,
  },
  {
    id: 'icon_global',
    family: 'icon',
    label: 'ICON Global',
    apiModel: 'dwd_icon_global',
    endpoint: 'forecast',
    role: 'deterministic',
    priority: 3,
    kind: 'physical',
    resolution: '13 km',
    temporal: '1 h / 3 h',
    horizonDays: 7.5,
    updates: '6 h',
    metaId: 'dwd_icon',
    vars: DETERMINISTIC_VARS,
  },
  {
    id: 'icon_eps',
    family: 'icon',
    label: 'ICON-EPS (mean)',
    apiModel: 'dwd_icon_eps_ensemble_mean_seamless',
    endpoint: 'ensemble',
    role: 'ensemble-mean',
    priority: 10,
    kind: 'physical',
    resolution: '2–26 km',
    temporal: '1 h',
    horizonDays: 7.5,
    updates: '3–12 h',
    members: 40,
    vars: ENSEMBLE_MEAN_VARS,
  },
  // ── ECMWF IFS ─────────────────────────────────────────────────────────────
  {
    id: 'ifs',
    family: 'ifs',
    label: 'IFS HRES 9 km',
    apiModel: 'ecmwf_ifs',
    endpoint: 'forecast',
    role: 'deterministic',
    priority: 1,
    kind: 'physical',
    resolution: '9 km',
    temporal: '1 h / 3 h / 6 h',
    horizonDays: 15,
    updates: '6 h',
    metaId: 'ecmwf_ifs',
    vars: DETERMINISTIC_VARS,
  },
  {
    id: 'ifs_ens',
    family: 'ifs',
    label: 'IFS ENS (mean)',
    apiModel: 'ecmwf_ifs025_ensemble_mean',
    endpoint: 'ensemble',
    role: 'ensemble-mean',
    priority: 10,
    kind: 'physical',
    resolution: '0.25°',
    temporal: '3 h',
    horizonDays: 15,
    updates: '6 h',
    metaId: 'ecmwf_ifs025_ensemble_mean',
    members: 51,
    vars: ENSEMBLE_MEAN_VARS,
  },
  // ── ECMWF AIFS ────────────────────────────────────────────────────────────
  {
    id: 'aifs',
    family: 'aifs',
    label: 'AIFS Single',
    apiModel: 'ecmwf_aifs025_single',
    endpoint: 'forecast',
    role: 'deterministic',
    priority: 1,
    kind: 'ai',
    resolution: '0.25°',
    temporal: '6 h',
    horizonDays: 15,
    updates: '6 h',
    metaId: 'ecmwf_aifs025_single',
    vars: DETERMINISTIC_VARS,
  },
  {
    id: 'aifs_ens',
    family: 'aifs',
    label: 'AIFS ENS (mean)',
    apiModel: 'ecmwf_aifs025_ensemble_mean',
    endpoint: 'ensemble',
    role: 'ensemble-mean',
    priority: 10,
    kind: 'ai',
    resolution: '0.25°',
    temporal: '6 h',
    horizonDays: 15,
    updates: '6 h',
    metaId: 'ecmwf_aifs025_ensemble_mean',
    members: 51,
    vars: ENSEMBLE_MEAN_VARS,
  },
  // ── NOAA GFS ──────────────────────────────────────────────────────────────
  {
    id: 'gfs',
    family: 'gfs',
    label: 'GFS',
    apiModel: 'ncep_gfs_seamless',
    endpoint: 'forecast',
    role: 'deterministic',
    priority: 1,
    kind: 'physical',
    resolution: '13–25 km',
    temporal: '1 h / 3 h',
    horizonDays: 16,
    updates: '6 h',
    metaId: 'ncep_gfs025',
    vars: DETERMINISTIC_VARS,
  },
  {
    id: 'gefs',
    family: 'gfs',
    label: 'GEFS (mean)',
    apiModel: 'ncep_gefs_ensemble_mean_seamless',
    endpoint: 'ensemble',
    role: 'ensemble-mean',
    priority: 10,
    kind: 'physical',
    resolution: '0.25° / 0.5°',
    temporal: '3 h',
    horizonDays: 16,
    updates: '6 h',
    metaId: 'ncep_gefs025_ensemble_mean',
    members: 31,
    vars: ENSEMBLE_MEAN_VARS,
  },
  // ── Météo-France ──────────────────────────────────────────────────────────
  {
    id: 'arome',
    family: 'meteofrance',
    label: 'AROME France',
    apiModel: 'meteofrance_arome_france',
    endpoint: 'forecast',
    role: 'deterministic',
    priority: 1,
    kind: 'physical',
    resolution: '2.5 km',
    temporal: '1 h',
    horizonDays: 2,
    updates: '3 h',
    domain: [-12, 37.5, 16, 55.4],
    metaId: 'meteofrance_arome_france0025',
    vars: DETERMINISTIC_VARS,
  },
  {
    id: 'arpege_eu',
    family: 'meteofrance',
    label: 'ARPEGE Europe',
    apiModel: 'meteofrance_arpege_europe',
    endpoint: 'forecast',
    role: 'deterministic',
    priority: 2,
    kind: 'physical',
    resolution: '11 km',
    temporal: '1 h',
    horizonDays: 4,
    updates: '6 h',
    domain: [-32, 20, 42, 72],
    metaId: 'meteofrance_arpege_europe',
    vars: DETERMINISTIC_VARS,
  },
  {
    id: 'arpege_world',
    family: 'meteofrance',
    label: 'ARPEGE World',
    apiModel: 'meteofrance_arpege_world',
    endpoint: 'forecast',
    role: 'deterministic',
    priority: 3,
    kind: 'physical',
    resolution: '25 km',
    temporal: '1 h / 3 h',
    horizonDays: 4,
    updates: '6 h',
    metaId: 'meteofrance_arpege_world025',
    vars: DETERMINISTIC_VARS,
    // Only requested where ARPEGE Europe does not cover the location (see `sourcesForLocation`).
  },
  // ── Google DeepMind ───────────────────────────────────────────────────────
  {
    id: 'wn3',
    family: 'wn3',
    label: 'WeatherNext 3 (mean)',
    apiModel: 'google_weathernext3_ensemble_mean',
    endpoint: 'ensemble',
    role: 'ensemble-mean',
    priority: 1,
    kind: 'ai',
    resolution: '0.1°',
    temporal: '1 h',
    horizonDays: 15,
    updates: '6 h',
    metaId: 'google_weathernext3_ensemble_mean',
    vars: [
      'ghi',
      'ghiP10',
      'ghiP25',
      'ghiP75',
      'ghiP90',
      'direct',
      'diffuse',
      'sunshine',
      'cloud',
      'cloudLow',
      'cloudMid',
      'cloudHigh',
      'temp',
      'dewpoint',
      'windSpeed',
      'windDir',
    ],
  },
  {
    id: 'wn2',
    family: 'wn2',
    label: 'WeatherNext 2 (mean)',
    apiModel: 'google_weathernext2_ensemble_mean',
    endpoint: 'ensemble',
    role: 'ensemble-mean',
    priority: 1,
    kind: 'ai',
    resolution: '0.25°',
    temporal: '6 h (interpolated)',
    horizonDays: 15,
    updates: '12 h',
    metaId: 'google_weathernext2_ensemble_mean',
    members: 64,
    noRadiation: true,
    vars: ['cloud', 'cloudLow', 'cloudMid', 'cloudHigh', 'temp', 'precip', 'windSpeed', 'windDir'],
    noteKey: 'note.wn2',
  },
  // ── Optional extras (off by default) ─────────────────────────────────────
  {
    id: 'ukmo',
    family: 'ukmo',
    label: 'UKMO (seamless)',
    apiModel: 'ukmo_seamless',
    endpoint: 'forecast',
    role: 'deterministic',
    priority: 1,
    kind: 'physical',
    resolution: '2–10 km',
    temporal: '1 h',
    horizonDays: 7,
    updates: '1–6 h',
    metaId: 'ukmo_global_deterministic_10km',
    vars: DETERMINISTIC_VARS,
  },
  {
    id: 'knmi',
    family: 'harmonie',
    label: 'HARMONIE (KNMI)',
    apiModel: 'knmi_harmonie_arome_europe',
    endpoint: 'forecast',
    role: 'deterministic',
    priority: 1,
    kind: 'physical',
    resolution: '5.5 km',
    temporal: '1 h',
    horizonDays: 2.5,
    updates: '1 h',
    metaId: 'knmi_harmonie_arome_europe',
    vars: DETERMINISTIC_VARS,
  },
  {
    id: 'dmi',
    family: 'harmonie',
    label: 'HARMONIE (DMI)',
    apiModel: 'dmi_harmonie_arome_europe',
    endpoint: 'forecast',
    role: 'deterministic',
    priority: 2,
    kind: 'physical',
    resolution: '2 km',
    temporal: '1 h',
    horizonDays: 2.5,
    updates: '3 h',
    metaId: 'dmi_harmonie_arome_europe',
    vars: DETERMINISTIC_VARS,
  },
  // ── Reference ─────────────────────────────────────────────────────────────
  {
    id: 'best_match',
    family: 'bestmatch',
    label: 'Best Match',
    apiModel: 'best_match',
    endpoint: 'forecast',
    role: 'reference',
    priority: 1,
    kind: 'blend',
    resolution: 'varies',
    temporal: '1 h',
    horizonDays: 16,
    updates: '1 h',
    vars: DETERMINISTIC_VARS,
    noteKey: 'note.bestmatch',
  },
];

export const SOURCE_BY_ID: Record<string, SourceDef> = Object.fromEntries(SOURCES.map((s) => [s.id, s]));

export function inBBox(lat: number, lon: number, b: BBox): boolean {
  return lon >= b[0] && lon <= b[2] && lat >= b[1] && lat <= b[3];
}

/**
 * Sources to request for a location and set of enabled families. Regional nests are skipped
 * outside their domain; ARPEGE World is only used where ARPEGE Europe does not apply.
 */
export function sourcesForLocation(lat: number, lon: number, enabledFamilies: FamilyId[]): SourceDef[] {
  const enabled = new Set(enabledFamilies);
  const arpegeEu = SOURCE_BY_ID['arpege_eu']!;
  return SOURCES.filter((s) => {
    if (!enabled.has(s.family)) return false;
    if (s.domain && !inBBox(lat, lon, s.domain)) return false;
    if (s.id === 'arpege_world' && arpegeEu.domain && inBBox(lat, lon, arpegeEu.domain)) return false;
    return true;
  });
}

export function defaultEnabledFamilies(): FamilyId[] {
  return FAMILY_ORDER.filter((f) => FAMILIES[f].defaultEnabled);
}
