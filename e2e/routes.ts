import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { brightOnSunday, type Hourly } from '../tests/scenario';

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), '..', 'tests', 'fixtures', 'berlin');

/** Open-Meteo `models=` value → recorded fixture file (real responses for Berlin, 2026-12-29). */
const FIXTURE_BY_MODEL: Record<string, string> = {
  dwd_icon_d2: 'icon_d2',
  dwd_icon_eu: 'icon_eu',
  dwd_icon_global: 'icon_global',
  ecmwf_ifs: 'ifs',
  ecmwf_aifs025_single: 'aifs',
  ncep_gfs_seamless: 'gfs',
  meteofrance_arome_france: 'arome',
  meteofrance_arpege_europe: 'arpege_eu',
  best_match: 'best_match',
  dwd_icon_eps_ensemble_mean_seamless: 'icon_eps',
  ecmwf_ifs025_ensemble_mean: 'ifs_ens',
  ecmwf_aifs025_ensemble_mean: 'aifs_ens',
  ncep_gefs_ensemble_mean_seamless: 'gefs',
  google_weathernext3_ensemble_mean: 'wn3',
  google_weathernext2_ensemble_mean: 'wn2',
};

/** The app clock is frozen in the afternoon after the recording. */
export const FIXTURE_TIME = new Date('2026-12-29T14:23:00Z');
/** Location of the fixtures and default of the app, as in links. */
export const PLACE = { lat: 52.52, lon: 13.41 };
/** The day named in the headline: Sunday, the sixth day. */
export const BRIGHT_DAY = '2027-01-03';

/** Link to an hour (its start, UTC) at the location of the fixtures. */
export function linkTo(hour: string, more = ''): string {
  return `./#/?loc=${PLACE.lat},${PLACE.lon}&day=${hour.slice(0, 10)}&at=${hour}${more}`;
}

const json = (body: unknown, status = 200) => ({
  status,
  body: typeof body === 'string' ? body : JSON.stringify(body),
  headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*' },
});

interface Weather {
  /** Direct radiation as a fixed share of the global radiation (clear or overcast sky). */
  directShare?: number;
  /** Precipitation of every hour (mm). */
  rain?: number;
}

/** Recorded weather that gets bright on Sunday (see `brightOnSunday`), steady wind and the given changes. */
function prepare(raw: string, { directShare, rain }: Weather = {}): { hourly: Hourly } {
  const body = JSON.parse(raw) as { hourly: Hourly };
  body.hourly = brightOnSunday(body.hourly);
  const { time } = body.hourly;
  body.hourly.wind_speed_10m = time!.map(() => 23);
  body.hourly.wind_gusts_10m = time!.map(() => 41);
  body.hourly.wind_direction_10m = time!.map((_, i) => (i % 2 ? 235 : 215));
  const ghi = body.hourly.shortwave_radiation;
  if (directShare !== undefined && ghi) body.hourly.direct_radiation = ghi.map((v) => (v === null ? null : v * directShare));
  if (rain !== undefined) {
    const { precipitation, precipitation_probability: chance, weather_code: code } = body.hourly;
    if (precipitation) body.hourly.precipitation = precipitation.map((v) => (v === null ? null : rain));
    if (chance) body.hourly.precipitation_probability = chance.map((v) => (v === null ? null : rain ? 70 : 0));
    if (code) body.hourly.weather_code = code.map((v) => (v === null ? null : rain ? 61 : 3));
  }
  return body;
}

/**
 * Serves every weather request from recorded fixtures so the tests never depend on the live APIs
 * or their quota. Map tiles, cloud fields and geocoding are blocked; the app must cope with that.
 */
export async function useFixtures(page: Page, weather: Weather = {}): Promise<void> {
  await page.clock.setFixedTime(FIXTURE_TIME);

  await page.route(/open-meteo\.com\/v1\/(forecast|ensemble)\?/, (route) => {
    const url = new URL(route.request().url());
    // The map overlay asks for many points at once; there is no recorded fixture for that.
    if ((url.searchParams.get('latitude') ?? '').includes(',')) {
      return route.fulfill(json({ error: true, reason: 'No grid fixture' }, 400));
    }
    const file = FIXTURE_BY_MODEL[url.searchParams.get('models') ?? ''];
    if (!file) return route.fulfill(json({ error: true, reason: 'No fixture for this request' }, 400));
    return route.fulfill(json(prepare(readFileSync(join(FIXTURES, `${file}.json`), 'utf8'), weather)));
  });

  // Without satellite data, which is the case at most places; see `useSatellite`.
  await page.route(/satellite-api\.open-meteo\.com/, (route) =>
    route.fulfill(json({ error: true, reason: 'No data is available for this location' }, 400)),
  );

  // Synthetic model metadata (not recorded): a 06 UTC run, available two hours later.
  const init = Date.parse('2026-12-29T06:00:00Z') / 1000;
  await page.route(/open-meteo\.com\/data\/[^/]+\/static\/meta\.json/, (route) =>
    route.fulfill(
      json({
        last_run_initialisation_time: init,
        last_run_availability_time: init + 7200,
        update_interval_seconds: 10800,
        data_end_time: init + 14 * 86400,
      }),
    ),
  );

  await page.route(/(geocoding-api\.open-meteo\.com|photon\.komoot\.io|openfreemap\.org)/, (route) => route.abort());
  // Without the cloud and rain fields the map falls back to its even veil.
  await page.route(/openmeteo\.s3\.amazonaws\.com/, (route) => route.abort());
}

/** Serves measured radiation (W/m²) for the hours up to `lastEnd` (UTC), or a failure. Call it after `useFixtures`. */
export async function useSatellite(page: Page, lastEnd: string, ghi: number[] | 'fails'): Promise<void> {
  const end = Date.parse(lastEnd) / 1000;
  await page.route(/satellite-api\.open-meteo\.com/, (route) =>
    ghi === 'fails'
      ? route.fulfill(json({ error: true, reason: 'Internal error' }, 500))
      : route.fulfill(json({ hourly: { time: ghi.map((_, i) => end - 3600 * (ghi.length - 1 - i)), shortwave_radiation: ghi } })),
  );
}

/** Serves the map overlay with bright weather and the given cloud cover (%) at every point. Call it after `useFixtures`. */
export async function useSunnyGrid(page: Page, clouds = 0): Promise<void> {
  const body = prepare(readFileSync(join(FIXTURES, 'ifs.json'), 'utf8'), { directShare: 0.8 });
  const { hourly } = body;
  for (const [key, values] of Object.entries(hourly)) {
    if (/^cloud_cover(_low)?$/.test(key)) hourly[key] = values.map(() => clouds);
    else if (key.startsWith('cloud_cover')) hourly[key] = values.map(() => 0);
  }
  for (const key of ['shortwave_radiation', 'direct_radiation']) hourly[key] = hourly[key]!.map((v) => (v ? v * 4 : v));
  await page.route(/open-meteo\.com\/v1\/forecast\?.*latitude=[^&]*(,|%2C)/i, (route) => {
    const points = new URL(route.request().url()).searchParams.get('latitude')!.split(',').length;
    return route.fulfill(json(Array.from({ length: points }, () => body)));
  });
}

/** Collects uncaught exceptions and console errors that are not caused by the blocked map/network. */
export function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  const ignored = /Failed to load resource|ERR_FAILED|openfreemap|WebGL|GPU|AJAXError|net::/i;
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error' && !ignored.test(m.text())) errors.push(m.text());
  });
  return errors;
}

export async function horizontalOverflow(page: Page): Promise<number> {
  return page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
}
