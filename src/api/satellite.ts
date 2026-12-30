/**
 * Radiation derived from satellite images by the DWD ("SIS Europe/Africa"), served by Open-Meteo:
 * https://open-meteo.com/en/docs/satellite-radiation-api
 *
 * It says how much light really arrived in the last hours. It only corrects the forecast for now (see
 * `applyNowcast`), so everything also works without it.
 */
import { z } from 'zod';
import { ApiError, fetchJson, type FetchOptions } from './http';
import { roundCoord } from './openMeteo';

const env = (import.meta as { env?: Record<string, string | undefined> }).env ?? {};

export const SATELLITE_HOST = env.VITE_OPEN_METEO_SATELLITE_HOST ?? 'https://satellite-api.open-meteo.com';

/** Mean measured radiation of one hour. */
export interface MeasuredHour {
  /** End of the hour (Unix s). */
  end: number;
  /** W/m² */
  ghi: number;
}

const DEG = Math.PI / 180;
/** The satellite stands above 0° N, 0° E. Seen at a flatter angle (deg) than this, the service returns nothing but zeros. */
const MAX_VIEW_ANGLE = 65;

export function satelliteCovers(latitude: number, longitude: number): boolean {
  return Math.cos(latitude * DEG) * Math.cos(longitude * DEG) >= Math.cos(MAX_VIEW_ANGLE * DEG);
}

export function buildSatelliteUrl(latitude: number, longitude: number): string {
  const params = new URLSearchParams({
    latitude: roundCoord(latitude),
    longitude: roundCoord(longitude),
    hourly: 'shortwave_radiation',
    models: 'dwd_sis_europe_africa_v4',
    timeformat: 'unixtime',
    past_hours: '4',
    forecast_hours: '1',
  });
  return `${SATELLITE_HOST}/v1/archive?${params.toString()}`;
}

const responseSchema = z.object({
  hourly: z.object({
    time: z.array(z.number()),
    shortwave_radiation: z.array(z.number().nullable()),
  }),
});

export function parseSatellite(raw: unknown): MeasuredHour[] {
  const parsed = responseSchema.safeParse(raw);
  if (!parsed.success) throw new ApiError('validation', `Unexpected satellite response: ${parsed.error.issues[0]?.message ?? ''}`);
  const { time, shortwave_radiation: ghi } = parsed.data.hourly;
  return time.flatMap((end, i) => {
    const v = ghi[i];
    return typeof v === 'number' && v >= 0 && v <= 1500 ? [{ end, ghi: v }] : [];
  });
}

/** The last measured hours; empty where the satellite has no data. */
export async function fetchSatellite(latitude: number, longitude: number, options: FetchOptions = {}): Promise<MeasuredHour[]> {
  try {
    return parseSatellite(await fetchJson(buildSatelliteUrl(latitude, longitude), { retries: 1, ...options }));
  } catch (e) {
    if (e instanceof ApiError && e.kind === 'bad-request') return [];
    throw e;
  }
}
