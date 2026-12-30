/**
 * Open-Meteo forecast and ensemble adapters.
 *
 * - Forecast API:  https://api.open-meteo.com/v1/forecast
 * - Ensemble API:  https://ensemble-api.open-meteo.com/v1/ensemble (ensemble means, WeatherNext)
 *
 * One request per source keeps failures isolated and lets the UI render partial results.
 * Requests always use `timeformat=unixtime` so daylight-saving transitions are handled on the
 * client with the returned IANA time zone.
 */
import { z } from 'zod';
import { API_VARIABLE, type SourceDef, type VarKey } from '../config/models';
import type { SourceForecast } from '../domain/types';
import { ApiError, fetchJson, type FetchOptions } from './http';

const env = (import.meta as { env?: Record<string, string | undefined> }).env ?? {};

export const FORECAST_HOST = env.VITE_OPEN_METEO_FORECAST_HOST ?? 'https://api.open-meteo.com';
export const ENSEMBLE_HOST = env.VITE_OPEN_METEO_ENSEMBLE_HOST ?? 'https://ensemble-api.open-meteo.com';

export interface ForecastRequest {
  latitude: number;
  longitude: number;
  /** Number of forecast days including today (1–16). */
  days: number;
  /** IANA zone or "auto". */
  timezone?: string;
}

export function roundCoord(v: number): string {
  return (Math.round(v * 1e4) / 1e4).toString();
}

export function buildSourceUrl(source: SourceDef, req: ForecastRequest): string {
  const host = source.endpoint === 'forecast' ? FORECAST_HOST : ENSEMBLE_HOST;
  const path = source.endpoint === 'forecast' ? '/v1/forecast' : '/v1/ensemble';
  const params = new URLSearchParams({
    latitude: roundCoord(req.latitude),
    longitude: roundCoord(req.longitude),
    hourly: source.vars.map((v) => API_VARIABLE[v]).join(','),
    models: source.apiModel,
    timezone: req.timezone ?? 'auto',
    timeformat: 'unixtime',
    forecast_days: String(Math.max(1, Math.min(16, Math.round(req.days)))),
  });
  return `${host}${path}?${params.toString()}`;
}

const numOrNull = z.union([z.number(), z.null()]);

export const forecastResponseSchema = z.object({
  latitude: z.number(),
  longitude: z.number(),
  elevation: z.number().nullable().optional(),
  utc_offset_seconds: z.number(),
  timezone: z.string(),
  hourly: z
    .object({
      time: z.array(z.number()),
    })
    .catchall(z.array(numOrNull)),
});

export type ForecastResponse = z.infer<typeof forecastResponseSchema>;

/** Physically valid range per variable; values outside are treated as missing. */
const RANGES: Partial<Record<VarKey, [number, number]>> = {
  ghi: [-5, 1500],
  direct: [-5, 1500],
  diffuse: [-5, 1000],
  dni: [-5, 1500],
  sunshine: [0, 3600],
  cloud: [0, 100],
  cloudLow: [0, 100],
  cloudMid: [0, 100],
  cloudHigh: [0, 100],
  visibility: [0, 200000],
  rh: [0, 100],
  temp: [-90, 65],
  dewpoint: [-100, 40],
  precipProb: [0, 100],
  precip: [0, 500],
  weatherCode: [0, 99],
  // km/h (Open-Meteo default unit)
  windSpeed: [0, 400],
  windGusts: [0, 500],
  windDir: [0, 360],
  ghiSpread: [0, 1500],
  ghiP10: [-5, 1500],
  ghiP25: [-5, 1500],
  ghiP75: [-5, 1500],
  ghiP90: [-5, 1500],
};

const NON_NEGATIVE: Set<VarKey> = new Set(['ghi', 'direct', 'diffuse', 'dni', 'ghiP10', 'ghiP25', 'ghiP75', 'ghiP90']);

function sanitize(key: VarKey, arr: (number | null)[]): (number | null)[] {
  const range = RANGES[key];
  return arr.map((v) => {
    if (v === null || !Number.isFinite(v)) return null;
    if (range && (v < range[0] || v > range[1])) return null;
    // Tiny negative irradiance values from interpolation are clipped to zero (not "missing").
    if (NON_NEGATIVE.has(key) && v < 0) return 0;
    return v;
  });
}

/** Find the response key for a variable (plain, or suffixed with the model id). */
function findSeries(hourly: Record<string, unknown>, apiVar: string, apiModel: string): (number | null)[] | null {
  const direct = hourly[apiVar];
  if (Array.isArray(direct)) return direct as (number | null)[];
  const suffixed = hourly[`${apiVar}_${apiModel}`];
  if (Array.isArray(suffixed)) return suffixed as (number | null)[];
  return null;
}

export function normaliseResponse(source: SourceDef, raw: unknown, fetchedAt: number): SourceForecast {
  const parsed = forecastResponseSchema.safeParse(raw);
  if (!parsed.success) {
    throw new ApiError('validation', `Unexpected response format for ${source.label}: ${parsed.error.issues[0]?.message ?? ''}`);
  }
  const r = parsed.data;
  const time = r.hourly.time;
  for (let i = 1; i < time.length; i++) {
    if (!(time[i]! > time[i - 1]!)) throw new ApiError('validation', `Non-monotonic time axis for ${source.label}`);
  }

  const values: SourceForecast['values'] = {};
  const available: VarKey[] = [];
  for (const key of source.vars) {
    const series = findSeries(r.hourly as Record<string, unknown>, API_VARIABLE[key], source.apiModel);
    if (!series) continue;
    if (series.length !== time.length) {
      throw new ApiError('validation', `Length mismatch for ${API_VARIABLE[key]} in ${source.label}`);
    }
    const clean = sanitize(key, series);
    values[key] = clean;
    if (clean.some((v) => v !== null)) available.push(key);
  }

  let lastValidTime: number | null = null;
  const probe = values.ghi ?? values.cloud ?? values.cloudLow;
  if (probe) {
    for (let i = probe.length - 1; i >= 0; i--) {
      if (probe[i] !== null) {
        lastValidTime = time[i]!;
        break;
      }
    }
  }

  return {
    sourceId: source.id,
    family: source.family,
    fetchedAt,
    latitude: r.latitude,
    longitude: r.longitude,
    elevation: r.elevation ?? 0,
    timezone: r.timezone,
    utcOffsetSeconds: r.utc_offset_seconds,
    time,
    values,
    available,
    lastValidTime,
  };
}

export async function fetchSourceForecast(
  source: SourceDef,
  req: ForecastRequest,
  options: FetchOptions = {},
): Promise<SourceForecast> {
  const url = buildSourceUrl(source, req);
  const raw = await fetchJson(url, options);
  return normaliseResponse(source, raw, Math.floor(Date.now() / 1000));
}
