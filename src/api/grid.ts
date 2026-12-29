/**
 * Multi-location requests for the map overlay. Open-Meteo accepts comma-separated coordinates and
 * returns one result per location; each location counts as a separate (fractional) API call.
 */
import { API_VARIABLE, SOURCE_BY_ID, type SourceDef, type VarKey } from '../config/models';
import { gridPoints, gridShape, type AgreementData, type BBox, type GridData, type GridVar } from '../domain/gridField';
import { fetchJson } from './http';
import { FORECAST_HOST, normaliseResponse } from './openMeteo';

export const GRID_VARS: GridVar[] = ['ghi', 'direct', 'sunshine', 'cloud', 'cloudLow', 'cloudMid', 'cloudHigh', 'visibility', 'precip'];

/** Forecast-API sources offered for the overlay (all verified model ids). */
export const GRID_SOURCES = ['ifs', 'icon_eu', 'gfs', 'best_match'] as const;
/** One model per independent family for the agreement layer. */
export const AGREEMENT_SOURCES = ['ifs', 'gfs', 'icon_global'] as const;

/** Approximate API cost (weighted calls). */
export function gridCost(nVars: number, nModels = 1, points = 50): number {
  return Math.ceil(points * nModels * Math.max(1, nVars) / 10);
}

function url(models: string[], vars: VarKey[], lats: number[], lons: number[], days: number, timezone: string): string {
  const params = new URLSearchParams({
    latitude: lats.join(','),
    longitude: lons.join(','),
    hourly: vars.map((v) => API_VARIABLE[v]).join(','),
    models: models.join(','),
    timezone,
    timeformat: 'unixtime',
    forecast_days: String(Math.max(1, Math.min(16, days))),
  });
  return `${FORECAST_HOST}/v1/forecast?${params.toString()}`;
}

function asArray(raw: unknown): unknown[] {
  return Array.isArray(raw) ? raw : [raw];
}

export async function fetchGrid(
  bbox: BBox,
  sourceId: (typeof GRID_SOURCES)[number],
  days: number,
  timezone: string,
  signal?: AbortSignal,
): Promise<GridData> {
  const source = SOURCE_BY_ID[sourceId]!;
  const { nx, ny } = gridShape(bbox);
  const { lats, lons } = gridPoints(bbox, nx, ny);
  const raw = asArray(await fetchJson(url([source.apiModel], GRID_VARS, lats, lons, days, timezone), { signal, retries: 1 }));
  if (raw.length !== lats.length) throw new Error(`Expected ${lats.length} grid points, got ${raw.length}`);
  const fetchedAt = Math.floor(Date.now() / 1000);
  const def: SourceDef = { ...source, vars: GRID_VARS };
  const points = raw.map((r) => normaliseResponse(def, r, fetchedAt));
  const time = points[0]!.time;
  const values: GridData['values'] = {};
  for (const v of GRID_VARS) {
    values[v] = points.map((p) => (sameAxis(p.time, time) ? (p.values[v] ?? time.map(() => null)) : time.map(() => null)));
  }
  return {
    bbox,
    nx,
    ny,
    lats,
    lons,
    elevations: points.map((p) => p.elevation),
    time,
    values,
    model: source.label,
    fetchedAt,
  };
}

export async function fetchAgreementGrid(bbox: BBox, days: number, timezone: string, signal?: AbortSignal): Promise<AgreementData> {
  const sources = AGREEMENT_SOURCES.map((id) => SOURCE_BY_ID[id]!);
  const { nx, ny } = gridShape(bbox);
  const { lats, lons } = gridPoints(bbox, nx, ny);
  const raw = asArray(
    await fetchJson(url(sources.map((s) => s.apiModel), ['ghi'], lats, lons, days, timezone), { signal, retries: 1 }),
  );
  if (raw.length !== lats.length) throw new Error(`Expected ${lats.length} grid points, got ${raw.length}`);
  const fetchedAt = Math.floor(Date.now() / 1000);
  const perModel = sources.map((s) => raw.map((r) => normaliseResponse({ ...s, vars: ['ghi'] }, r, fetchedAt)));
  const time = perModel[0]![0]!.time;
  return {
    bbox,
    nx,
    ny,
    lats,
    lons,
    elevations: perModel[0]!.map((p) => p.elevation),
    time,
    ghi: perModel.map((pts) => pts.map((p) => (sameAxis(p.time, time) ? (p.values.ghi ?? []) : []))),
    models: sources.map((s) => s.label),
    fetchedAt,
  };
}

function sameAxis(a: number[], b: number[]): boolean {
  return a.length === b.length && a[0] === b[0];
}
