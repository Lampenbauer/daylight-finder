import { describe, expect, it } from 'vitest';
import { ApiError } from './http';
import { buildSatelliteUrl, fetchSatellite, parseSatellite, satelliteCovers } from './satellite';

const answer = (body: unknown, status = 200) => ({ fetchImpl: (async () => new Response(JSON.stringify(body), { status })) as typeof fetch, retries: 0 });

describe('satellite data', () => {
  it('is only requested where the satellite sees enough', () => {
    const covered = { Rostock: [54.09, 12.13], Hamar: [60.79, 11.07], Helsinki: [60.17, 24.94], Rome: [41.9, 12.5], 'Cape Town': [-33.9, 18.4] };
    for (const [lat, lon] of Object.values(covered)) expect(satelliteCovers(lat!, lon!)).toBe(true);
    // The service answers with zeros at the first two and has no data for the others.
    const not = { Chelyabinsk: [55, 60], Kazan: [55, 50], Tromsø: [69.6, 18.9], 'New York': [40.7, -74], Sydney: [-33.9, 151.2] };
    for (const [lat, lon] of Object.values(not)) expect(satelliteCovers(lat!, lon!)).toBe(false);
  });

  it('asks for the last hours in unix time', () => {
    const url = new URL(buildSatelliteUrl(54.08512345, 12.132));
    expect(url.origin).toBe('https://satellite-api.open-meteo.com');
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      latitude: '54.0851',
      longitude: '12.132',
      hourly: 'shortwave_radiation',
      timeformat: 'unixtime',
    });
  });

  it('leaves out missing and impossible values', () => {
    const hourly = { time: [3600, 7200, 10800, 14400], shortwave_radiation: [12.5, null, -4, 9999] };
    expect(parseSatellite({ hourly })).toEqual([{ end: 3600, ghi: 12.5 }]);
    expect(() => parseSatellite({ hourly: { time: 'soon' } })).toThrow(ApiError);
  });

  it('is empty where there is no data, and reports other failures', async () => {
    expect(await fetchSatellite(64, -22, answer({ error: true, reason: 'No data is available for this location' }, 400))).toEqual([]);
    await expect(fetchSatellite(54, 12, answer({ error: true }, 500))).rejects.toMatchObject({ kind: 'server' });
  });
});
