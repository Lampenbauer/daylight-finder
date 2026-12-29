/**
 * Shareable URL: `#/<page>?loc=52.52,13.41&days=10&layer=cloud…`
 *
 * Pure encoding and decoding. Values equal to the default are left out, and a missing value in a
 * link means "default" (not "whatever the recipient has set"), so both sides see the same page,
 * each in their own language and colour theme.
 * Everything read from a link is validated; unknown or invalid values fall back to the default.
 * The state lives in the hash, which browsers do not send to the server.
 */
import { GRID_SOURCES } from '../api/grid';
import { FAMILY_ORDER, SOURCE_BY_ID } from '../config/models';
import { GRID_LAYERS, type BBox } from '../domain/gridField';
import type { GeoLocation } from '../domain/types';
import { DEFAULT_LOCATION } from './location';
import { DEFAULT_SETTINGS, HORIZONS, type Settings } from './settings';
import { COMPARE_VARS, DAY_SORTS, DEFAULT_VIEW, TABLE_PANELS, type MapCamera, type ViewState } from './view';

/** Settings that change what is shown. Language, theme and start-up location are up to each person. */
export type SharedSettings = Omit<Settings, 'language' | 'theme' | 'startupLocation'>;

export interface SharedState {
  location: GeoLocation | null;
  dateKey: string | null;
  slotEnd: number | null;
  settings: SharedSettings;
  view: ViewState;
}

const HOUR = 3600;
const r = (v: number, d: number) => String(Math.round(v * 10 ** d) / 10 ** d);

/** Percent-encodes a value but keeps commas and colons readable; also encodes characters that chat apps cut off. */
function enc(v: string): string {
  return encodeURIComponent(v)
    .replace(/[()'!*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)
    .replace(/%2C/g, ',')
    .replace(/%3A/g, ':');
}

const list = (v: readonly string[]) => (v.length ? v.join(',') : 'none');

export function encodeShare(s: SharedState): string {
  const out: string[] = [];
  const put = (key: string, value: string, fallback?: string) => {
    if (value !== fallback) out.push(`${key}=${enc(value)}`);
  };
  const { settings: c, view: v, location: l } = s;
  const d = DEFAULT_SETTINGS;
  const dv = DEFAULT_VIEW;

  if (l) {
    put('loc', `${r(l.lat, 3)},${r(l.lon, 3)}`);
    if (l.name !== DEFAULT_LOCATION.name) {
      put('place', l.name);
      if (l.detail) put('region', l.detail);
    }
  }
  if (s.dateKey) put('day', s.dateKey);
  if (s.slotEnd !== null) put('at', `${new Date((s.slotEnd - HOUR) * 1000).toISOString().slice(0, 16)}Z`);

  put('days', String(c.horizonDays), String(d.horizonDays));
  put('sort', v.daySort, dv.daySort);
  put('models', list(c.enabledFamilies), list(d.enabledFamilies));
  put('mix', c.aggregation, d.aggregation);
  put('single', c.singleSource, d.singleSource);
  put('custom', list(c.customFamilies), list(d.customFamilies));
  put('window', String(c.windowDuration), String(d.windowDuration));
  put('priority', c.windowPriority, d.windowPriority);
  put('minghi', String(c.minGhi), String(d.minGhi));
  put('bounds', c.categories.join(','), d.categories.join(','));
  put('turbidity', String(c.linkeTurbidity), String(d.linkeTurbidity));
  put('unit', c.tempUnit, d.tempUnit);

  put('compare', v.compareVar, dv.compareVar);
  if (v.hiddenFamilies.length) put('hide', v.hiddenFamilies.join(','));
  if (v.tables.length) put('table', v.tables.join(','));

  put('layer', v.mapLayer, dv.mapLayer);
  put('mapmodel', v.mapModel, dv.mapModel);
  put('opacity', String(v.mapOpacity), String(dv.mapOpacity));
  if (v.mapCamera) put('map', `${r(v.mapCamera.lat, 3)},${r(v.mapCamera.lon, 3)},${r(v.mapCamera.zoom, 2)}`);
  if (v.mapArea) put('area', v.mapArea.join(','));
  put('mapstyle', c.mapStyle, d.mapStyle);
  return out.join('&');
}

function numbers(raw: string | null, count: number): number[] | null {
  if (!raw) return null;
  const parts = raw.split(',');
  if (parts.length !== count || parts.some((p) => p.trim() === '')) return null;
  const n = parts.map(Number);
  return n.every(Number.isFinite) ? n : null;
}

const validPoint = (lat: number, lon: number) => Math.abs(lat) <= 90 && Math.abs(lon) <= 180;

/** Returns null when the query carries no shared state at all. */
export function decodeShare(query: string): SharedState | null {
  const p = new URLSearchParams(query);
  if (![...p.keys()].length) return null;
  const d = DEFAULT_SETTINGS;
  const dv = DEFAULT_VIEW;

  const pick = <T extends string | number>(key: string, allowed: readonly T[], fallback: T): T => {
    const raw = p.get(key);
    return allowed.find((a) => String(a) === raw) ?? fallback;
  };
  const subset = <T extends string>(key: string, allowed: readonly T[], fallback: readonly T[]): T[] => {
    const raw = p.get(key);
    if (raw === null) return [...fallback];
    const wanted = raw.split(',');
    const found = allowed.filter((a) => wanted.includes(a));
    return found.length || raw === 'none' ? found : [...fallback];
  };
  const range = (key: string, min: number, max: number, fallback: number): number => {
    const n = numbers(p.get(key), 1)?.[0];
    return n !== undefined && n >= min && n <= max ? n : fallback;
  };

  let location: GeoLocation | null = null;
  const loc = numbers(p.get('loc'), 2);
  if (loc && validPoint(loc[0]!, loc[1]!)) {
    const [lat, lon] = loc as [number, number];
    const place = p.get('place')?.trim().slice(0, 100);
    const isDefault = lat === DEFAULT_LOCATION.lat && lon === DEFAULT_LOCATION.lon;
    if (!place && isDefault) location = DEFAULT_LOCATION;
    else {
      const detail = p.get('region')?.trim().slice(0, 160);
      location = { name: place || `${lat.toFixed(3)}°, ${lon.toFixed(3)}°`, ...(detail ? { detail } : {}), lat, lon };
    }
  }

  const day = p.get('day');
  const dateKey = day && /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : null;
  const at = p.get('at');
  const start = at && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}Z$/.test(at) ? Date.parse(at) / 1000 : NaN;

  const b = numbers(p.get('bounds'), 4);
  const boundsOk = b && b.every((x, i) => Number.isInteger(x) && x >= 1 && x <= 99 && (i === 0 || x > b[i - 1]!));

  const cam = numbers(p.get('map'), 3);
  const mapCamera: MapCamera | null =
    cam && Math.abs(cam[0]!) <= 85 && Math.abs(cam[1]!) <= 180 && cam[2]! >= 0 && cam[2]! <= 22
      ? { lat: cam[0]!, lon: cam[1]!, zoom: cam[2]! }
      : null;
  const a = numbers(p.get('area'), 4);
  const areaOk = a && validPoint(a[1]!, a[0]!) && validPoint(a[3]!, a[2]!) && a[0]! < a[2]! && a[1]! < a[3]!;

  const single = p.get('single');
  return {
    location,
    dateKey,
    slotEnd: Number.isFinite(start) ? start + HOUR : null,
    settings: {
      mapStyle: pick('mapstyle', ['auto', 'positron', 'liberty', 'dark'], d.mapStyle),
      tempUnit: pick('unit', ['c', 'f'], d.tempUnit),
      enabledFamilies: subset('models', FAMILY_ORDER, d.enabledFamilies),
      aggregation: pick('mix', ['auto', 'median', 'mean', 'single', 'custom'], d.aggregation),
      singleSource: single && Object.hasOwn(SOURCE_BY_ID, single) ? single : d.singleSource,
      customFamilies: subset('custom', FAMILY_ORDER, d.customFamilies),
      horizonDays: pick('days', HORIZONS, d.horizonDays),
      windowDuration: pick('window', [1, 2, 3], d.windowDuration),
      windowPriority: pick('priority', ['daylight', 'direct', 'diffuse', 'dry', 'confidence'], d.windowPriority),
      minGhi: range('minghi', 0, 300, d.minGhi),
      categories: boundsOk ? (b as Settings['categories']) : [...d.categories],
      linkeTurbidity: range('turbidity', 2, 5, d.linkeTurbidity),
    },
    view: {
      daySort: pick('sort', DAY_SORTS, dv.daySort),
      compareVar: pick('compare', COMPARE_VARS, dv.compareVar),
      hiddenFamilies: subset('hide', FAMILY_ORDER, []),
      tables: subset('table', TABLE_PANELS, []),
      mapLayer: pick('layer', ['none', ...GRID_LAYERS], dv.mapLayer),
      mapModel: pick('mapmodel', GRID_SOURCES, dv.mapModel),
      mapOpacity: range('opacity', 0.2, 1, dv.mapOpacity),
      mapCamera,
      mapArea: areaOk ? (a as BBox) : null,
    },
  };
}
