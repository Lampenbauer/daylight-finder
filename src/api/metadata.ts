/**
 * Open-Meteo model metadata (`/data/{model}/static/meta.json`). These calls do not count towards
 * the API request limits. They provide the model initialisation time and availability time.
 */
import { z } from 'zod';
import type { SourceDef } from '../config/models';
import type { ModelRunInfo } from '../domain/types';
import { fetchJson } from './http';
import { ENSEMBLE_HOST, FORECAST_HOST } from './openMeteo';

const metaSchema = z.object({
  last_run_initialisation_time: z.number().optional(),
  last_run_availability_time: z.number().optional(),
  update_interval_seconds: z.number().optional(),
  data_end_time: z.number().optional(),
});

export function metadataUrl(source: SourceDef): string | null {
  if (!source.metaId) return null;
  const host = source.endpoint === 'forecast' ? FORECAST_HOST : ENSEMBLE_HOST;
  return `${host}/data/${source.metaId}/static/meta.json`;
}

/**
 * Parses a metadata response. Returns null when the response is malformed or evidently stale:
 * a model whose data already ended in the past is no longer updated under this metadata path
 * (this happened with the ICON-EPS metadata while the ensemble-mean forecast itself stayed current).
 */
export function parseModelRunInfo(raw: unknown, nowSeconds: number): ModelRunInfo | null {
  const parsed = metaSchema.safeParse(raw);
  if (!parsed.success) return null;
  const m = parsed.data;
  if (m.data_end_time !== undefined && m.data_end_time < nowSeconds) return null;
  return {
    initTime: m.last_run_initialisation_time ?? null,
    availableTime: m.last_run_availability_time ?? null,
    updateIntervalSeconds: m.update_interval_seconds ?? null,
    dataEndTime: m.data_end_time ?? null,
  };
}

export async function fetchModelRunInfo(source: SourceDef, signal?: AbortSignal): Promise<ModelRunInfo | null> {
  const url = metadataUrl(source);
  if (!url) return null;
  const raw = await fetchJson(url, { signal, retries: 1, trackRateLimit: false });
  return parseModelRunInfo(raw, Date.now() / 1000);
}
