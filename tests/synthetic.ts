import { SOURCE_BY_ID, type VarKey } from '../src/config/models';
import { clearSkyInterval } from '../src/domain/clearSky';
import type { SourceForecast } from '../src/domain/types';

/** Builds an hourly SourceForecast whose values are produced by `fn(end, csGhi)`. Clearly synthetic: tests only. */
export function synthetic(
  sourceId: string,
  startUnix: number,
  hours: number,
  fn: (end: number, csGhi: number, i: number) => Partial<Record<VarKey, number | null>>,
  lat = 52.52,
  lon = 13.41,
  timezone = 'Europe/Berlin',
): SourceForecast {
  const src = SOURCE_BY_ID[sourceId]!;
  const time = Array.from({ length: hours }, (_, i) => startUnix + 3600 * (i + 1));
  const values: SourceForecast['values'] = {};
  time.forEach((t, i) => {
    const cs = clearSkyInterval(t, 3600, lat, lon, 38).clearSky.ghi;
    const row = fn(t, cs, i);
    for (const [k, v] of Object.entries(row) as Array<[VarKey, number | null]>) {
      (values[k] ??= new Array(hours).fill(null))[i] = v;
    }
  });
  return {
    sourceId,
    family: src.family,
    fetchedAt: startUnix,
    latitude: lat,
    longitude: lon,
    elevation: 38,
    timezone,
    utcOffsetSeconds: 3600,
    time,
    values,
    available: Object.keys(values) as VarKey[],
    lastValidTime: time[time.length - 1]!,
  };
}

export const unix = (iso: string) => Date.parse(iso) / 1000;
