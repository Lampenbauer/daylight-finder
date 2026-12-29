import { describe, expect, it } from 'vitest';
import { SOURCE_BY_ID } from '../config/models';
import { buildSourceUrl, normaliseResponse } from './openMeteo';
import { loadFixtures } from '../../tests/fixtures';
import { ApiError } from './http';

describe('buildSourceUrl', () => {
  it('builds a forecast URL with unix time, auto time zone and the exact model id', () => {
    const url = new URL(buildSourceUrl(SOURCE_BY_ID['icon_d2']!, { latitude: 52.52, longitude: 13.41, days: 4 }));
    expect(url.origin).toBe('https://api.open-meteo.com');
    expect(url.pathname).toBe('/v1/forecast');
    expect(url.searchParams.get('models')).toBe('dwd_icon_d2');
    expect(url.searchParams.get('timeformat')).toBe('unixtime');
    expect(url.searchParams.get('timezone')).toBe('auto');
    expect(url.searchParams.get('forecast_days')).toBe('4');
    expect(url.searchParams.get('hourly')).toContain('shortwave_radiation');
  });

  it('uses the ensemble API for WeatherNext 3 with percentile variables', () => {
    const url = new URL(buildSourceUrl(SOURCE_BY_ID['wn3']!, { latitude: 52.52, longitude: 13.41, days: 20 }));
    expect(url.origin).toBe('https://ensemble-api.open-meteo.com');
    expect(url.searchParams.get('models')).toBe('google_weathernext3_ensemble_mean');
    expect(url.searchParams.get('hourly')).toContain('shortwave_radiation_p90');
    expect(url.searchParams.get('forecast_days')).toBe('16');
  });
});

describe('normaliseResponse with recorded real responses', () => {
  const all = loadFixtures();

  it('parses every recorded source', () => {
    expect(all.length).toBe(15);
    for (const f of all) {
      expect(f.timezone).toBe('Europe/Berlin');
      expect(f.time.length).toBe(168);
    }
  });

  it('detects variable availability from the data instead of assuming it', () => {
    const byId = Object.fromEntries(all.map((f) => [f.sourceId, f]));
    expect(byId['icon_d2']!.available).toContain('ghi');
    expect(byId['icon_d2']!.available).not.toContain('visibility');
    expect(byId['gfs']!.available).toContain('visibility');
    expect(byId['wn2']!.available).not.toContain('ghi');
    expect(byId['wn3']!.available).toEqual(expect.arrayContaining(['ghi', 'ghiP10', 'ghiP90', 'cloudLow']));
    expect(byId['ifs_ens']!.available).toContain('ghiSpread');
  });

  it('keeps missing values as null and reports the effective horizon', () => {
    const d2 = all.find((f) => f.sourceId === 'icon_d2')!;
    const ghi = d2.values.ghi!;
    expect(ghi.some((v) => v === null)).toBe(true);
    expect(ghi.filter((v) => v === 0).length).toBeLessThan(ghi.filter((v) => v !== null).length);
    // ICON-D2 runs ~48 h: its horizon must end well before the 7-day request window.
    expect(d2.lastValidTime! - d2.time[0]!).toBeLessThan(3 * 86400);
  });
});

describe('response validation', () => {
  const source = SOURCE_BY_ID['gfs']!;
  it('rejects malformed payloads', () => {
    expect(() => normaliseResponse(source, { foo: 1 }, 0)).toThrow(ApiError);
    expect(() =>
      normaliseResponse(source, { latitude: 1, longitude: 1, utc_offset_seconds: 0, timezone: 'GMT', hourly: { time: [2, 1] } }, 0),
    ).toThrow(/Non-monotonic/);
    expect(() =>
      normaliseResponse(
        source,
        { latitude: 1, longitude: 1, utc_offset_seconds: 0, timezone: 'GMT', hourly: { time: [1, 2], shortwave_radiation: [1] } },
        0,
      ),
    ).toThrow(/Length mismatch/);
  });

  it('turns out-of-range values into null and clips tiny negative irradiance to zero', () => {
    const f = normaliseResponse(
      source,
      {
        latitude: 1,
        longitude: 1,
        utc_offset_seconds: 0,
        timezone: 'GMT',
        hourly: { time: [3600, 7200, 10800], shortwave_radiation: [-0.4, 9999, null], cloud_cover: [50, 120, 0] },
      },
      0,
    );
    expect(f.values.ghi).toEqual([0, null, null]);
    expect(f.values.cloud).toEqual([50, null, 0]);
  });
});
