/**
 * Location search.
 *
 * - Open-Meteo Geocoding API (GeoNames) for place names; returns the IANA time zone.
 * - Photon (komoot, OpenStreetMap data) for postal codes, addresses and reverse geocoding.
 *   Open-Meteo's geocoder often misses postcodes, German ones for example.
 */
import { z } from 'zod';
import type { GeoLocation } from '../domain/types';
import { fetchJson } from './http';

const omSchema = z.object({
  results: z
    .array(
      z.object({
        id: z.number(),
        name: z.string(),
        latitude: z.number(),
        longitude: z.number(),
        timezone: z.string().optional(),
        country: z.string().optional(),
        country_code: z.string().optional(),
        admin1: z.string().optional(),
        admin2: z.string().optional(),
        postcodes: z.array(z.string()).optional(),
      }),
    )
    .optional(),
});

const photonSchema = z.object({
  features: z.array(
    z.object({
      geometry: z.object({ coordinates: z.tuple([z.number(), z.number()]) }),
      properties: z
        .object({
          name: z.string().optional(),
          street: z.string().optional(),
          housenumber: z.string().optional(),
          postcode: z.string().optional(),
          city: z.string().optional(),
          district: z.string().optional(),
          locality: z.string().optional(),
          county: z.string().optional(),
          state: z.string().optional(),
          country: z.string().optional(),
          countrycode: z.string().optional(),
          osm_value: z.string().optional(),
          type: z.string().optional(),
        })
        .passthrough(),
    }),
  ),
});

export function looksLikePostcodeOrAddress(query: string): boolean {
  return /\d/.test(query);
}

export async function searchOpenMeteo(query: string, lang: string, signal?: AbortSignal): Promise<GeoLocation[]> {
  const params = new URLSearchParams({ name: query, count: '8', language: lang, format: 'json' });
  const raw = await fetchJson(`https://geocoding-api.open-meteo.com/v1/search?${params}`, {
    signal,
    trackRateLimit: false,
    retries: 1,
  });
  const parsed = omSchema.safeParse(raw);
  if (!parsed.success) return [];
  return (parsed.data.results ?? []).map((r) => ({
    name: r.name,
    detail: [r.admin1, r.country].filter(Boolean).join(', '),
    lat: r.latitude,
    lon: r.longitude,
    timezone: r.timezone,
    countryCode: r.country_code,
    postcode: r.postcodes?.[0],
  }));
}

type PhotonProps = z.infer<typeof photonSchema>['features'][number]['properties'];

function photonName(p: PhotonProps): { name: string; detail: string } {
  const place = p.city ?? p.locality ?? p.district ?? p.county;
  let name: string;
  if (p.osm_value === 'postcode' || (!p.name && p.postcode)) {
    name = [p.postcode, place].filter(Boolean).join(' ');
  } else if (p.street && p.name && p.name !== p.street) {
    name = p.name;
  } else if (p.street) {
    name = [p.street, p.housenumber].filter(Boolean).join(' ');
  } else {
    name = p.name ?? place ?? '—';
  }
  const detailParts = [p.postcode && !name.includes(p.postcode) ? p.postcode : null, place !== name ? place : null, p.state, p.country];
  return { name, detail: detailParts.filter(Boolean).join(', ') };
}

function photonLang(lang: string): string {
  return ['de', 'en', 'fr'].includes(lang) ? lang : 'default';
}

export async function searchPhoton(
  query: string,
  lang: string,
  signal?: AbortSignal,
  bias?: { lat: number; lon: number },
): Promise<GeoLocation[]> {
  const params = new URLSearchParams({ q: query, limit: '8', lang: photonLang(lang) });
  if (bias) {
    params.set('lat', bias.lat.toFixed(3));
    params.set('lon', bias.lon.toFixed(3));
  }
  const raw = await fetchJson(`https://photon.komoot.io/api/?${params}`, { signal, trackRateLimit: false, retries: 1 });
  const parsed = photonSchema.safeParse(raw);
  if (!parsed.success) return [];
  return parsed.data.features.map((f) => {
    const { name, detail } = photonName(f.properties);
    return {
      name,
      detail,
      lat: f.geometry.coordinates[1],
      lon: f.geometry.coordinates[0],
      countryCode: f.properties.countrycode,
      postcode: f.properties.postcode,
    };
  });
}

function dedupe(list: GeoLocation[]): GeoLocation[] {
  const out: GeoLocation[] = [];
  for (const l of list) {
    if (out.some((o) => Math.abs(o.lat - l.lat) < 0.01 && Math.abs(o.lon - l.lon) < 0.01 && o.name === l.name)) continue;
    out.push(l);
  }
  return out;
}

/** Combined search: postcodes/addresses go to Photon first, names to Open-Meteo first. */
export async function searchLocations(
  query: string,
  lang: string,
  signal?: AbortSignal,
  bias?: { lat: number; lon: number },
): Promise<GeoLocation[]> {
  const q = query.trim();
  if (q.length < 2) return [];
  if (looksLikePostcodeOrAddress(q)) {
    const photon = await searchPhoton(q, lang, signal, bias).catch(() => []);
    if (photon.length > 0) return dedupe(photon);
    return searchOpenMeteo(q, lang, signal);
  }
  const om = await searchOpenMeteo(q, lang, signal).catch(() => [] as GeoLocation[]);
  if (om.length >= 3) return dedupe(om);
  const photon = await searchPhoton(q, lang, signal, bias).catch(() => []);
  return dedupe([...om, ...photon]);
}

/** Reverse geocoding for a map click. Returns null when nothing is found. */
export async function reverseGeocode(
  lat: number,
  lon: number,
  lang: string,
  signal?: AbortSignal,
): Promise<GeoLocation | null> {
  const params = new URLSearchParams({ lat: lat.toFixed(5), lon: lon.toFixed(5), lang: photonLang(lang), limit: '1' });
  const raw = await fetchJson(`https://photon.komoot.io/reverse?${params}`, { signal, trackRateLimit: false, retries: 1 });
  const parsed = photonSchema.safeParse(raw);
  const f = parsed.success ? parsed.data.features[0] : undefined;
  if (!f) return null;
  const { name, detail } = photonName(f.properties);
  return { name, detail, lat, lon, countryCode: f.properties.countrycode, postcode: f.properties.postcode };
}
