import { useQueries, useQuery, type QueryObserverResult } from '@tanstack/react-query';
import { useCallback, useMemo } from 'react';
import { useStore } from 'zustand';
import { SOURCES, sourcesForLocation, type SourceDef } from '../config/models';
import { ApiError, rateLimitStore } from '../api/http';
import { fetchModelRunInfo } from '../api/metadata';
import { fetchSourceForecast } from '../api/openMeteo';
import { fetchSatellite, satelliteCovers } from '../api/satellite';
import { analyse, MAX_DAYS, type Analysis } from '../domain/analysis';
import { solarPosition } from '../domain/solar';
import type { ModelRunInfo, SourceForecast } from '../domain/types';
import { useLocation } from '../state/location';
import { scoringFromSettings, useSettings } from '../state/settings';
import { useNow } from './useNow';

/**
 * Up to 14 days count as a single API call per 10 variables, so every source is always requested
 * for the longest horizon: changing the displayed horizon never triggers a new request.
 */
export const REQUEST_DAYS = MAX_DAYS;
const STALE_MS = 30 * 60 * 1000;
const REFETCH_MS = 60 * 60 * 1000;
const SATELLITE_MS = 15 * 60 * 1000;
/** Forecasts older than this are flagged as possibly outdated. */
export const STALE_AFTER_S = 3 * 3600;

export function coordKey(v: number): number {
  return Math.round(v * 1000) / 1000;
}

export function forecastQueryKey(sourceId: string, lat: number, lon: number) {
  return ['forecast', sourceId, coordKey(lat), coordKey(lon), REQUEST_DAYS] as const;
}

export type SourceState =
  | { state: 'loading'; source: SourceDef }
  | { state: 'ok'; source: SourceDef; data: SourceForecast; refreshError: ApiError | null; fetching: boolean }
  | { state: 'error'; source: SourceDef; error: ApiError }
  | { state: 'skipped'; source: SourceDef; reason: 'outside-domain' | 'disabled' };

function toApiError(e: unknown): ApiError {
  if (e instanceof ApiError) return e;
  return new ApiError('network', e instanceof Error ? e.message : String(e));
}

interface QueryView {
  data: SourceForecast | undefined;
  error: unknown;
  isFetching: boolean;
  isPending: boolean;
  fetchStatus: string;
  refetch: () => Promise<QueryObserverResult<SourceForecast, unknown>>;
}

/** Stable (module-level) combine: the result only changes when a query result changes. */
function combineForecastQueries(results: QueryObserverResult<SourceForecast, unknown>[]): QueryView[] {
  return results.map((r) => ({
    data: r.data,
    error: r.error,
    isFetching: r.isFetching,
    isPending: r.isPending,
    fetchStatus: r.fetchStatus,
    refetch: r.refetch,
  }));
}

export interface ForecastResult {
  sources: SourceState[];
  requested: SourceDef[];
  forecasts: SourceForecast[];
  analysis: Analysis | null;
  isLoading: boolean;
  isFetching: boolean;
  /** Oldest retrieval time among loaded sources (Unix s). */
  retrievedAt: number | null;
  newestRetrievedAt: number | null;
  errors: ApiError[];
  blockedUntil: number | null;
  refetch: () => void;
  now: number;
}

export function useForecast(): ForecastResult {
  const loc = useLocation((s) => s.current);
  const settings = useSettings();
  const blockedUntil = useStore(rateLimitStore, (s) => s.blockedUntil);
  const now = useNow();
  const blocked = blockedUntil !== null && blockedUntil > now;

  const requested = useMemo(
    () => sourcesForLocation(loc.lat, loc.lon, settings.enabledFamilies),
    [loc.lat, loc.lon, settings.enabledFamilies],
  );

  const queries = useQueries({
    combine: combineForecastQueries,
    queries: requested.map((source) => ({
      queryKey: forecastQueryKey(source.id, loc.lat, loc.lon),
      queryFn: ({ signal }: { signal: AbortSignal }) =>
        fetchSourceForecast(source, { latitude: loc.lat, longitude: loc.lon, days: REQUEST_DAYS }, { signal }),
      staleTime: STALE_MS,
      gcTime: 48 * 3600 * 1000,
      refetchInterval: REFETCH_MS,
      refetchIntervalInBackground: false,
      enabled: !blocked,
      retry: (count: number, err: unknown) => err instanceof ApiError && err.kind === 'rate-limit' && count < 2,
      retryDelay: 20_000,
    })),
  });

  const sources: SourceState[] = useMemo(() => {
    const byId = new Map(requested.map((s, i) => [s.id, queries[i]!]));
    const enabled = new Set(settings.enabledFamilies);
    return SOURCES.map((source): SourceState => {
      const q = byId.get(source.id);
      if (!q) {
        return { state: 'skipped', source, reason: enabled.has(source.family) ? 'outside-domain' : 'disabled' };
      }
      if (q.data) {
        return {
          state: 'ok',
          source,
          data: q.data,
          refreshError: q.error ? toApiError(q.error) : null,
          fetching: q.isFetching,
        };
      }
      if (q.error) return { state: 'error', source, error: toApiError(q.error) };
      if (blocked) return { state: 'error', source, error: new ApiError('daily-limit', 'Daily API request limit reached') };
      return { state: 'loading', source };
    });
  }, [requested, settings.enabledFamilies, blocked, queries]);

  const forecasts = useMemo(
    () => sources.flatMap((s) => (s.state === 'ok' ? [s.data] : [])),
    [sources],
  );

  // Only improves the current hours: while it loads, if it fails or where there is none, the plain forecast is shown.
  const satellite = useQuery({
    queryKey: ['satellite', coordKey(loc.lat), coordKey(loc.lon)] as const,
    queryFn: ({ signal }) => fetchSatellite(loc.lat, loc.lon, { signal }),
    enabled: !blocked && satelliteCovers(loc.lat, loc.lon) && solarPosition(now, loc.lat, loc.lon).elevation > 0,
    staleTime: SATELLITE_MS,
    // Empty means that the satellite does not cover this place.
    refetchInterval: (q) => (q.state.data?.length === 0 ? false : SATELLITE_MS),
    refetchIntervalInBackground: false,
    retry: false,
  });
  const measured = satellite.data;

  const { categories, linkeTurbidity } = settings;
  const scoring = useMemo(() => scoringFromSettings({ categories, linkeTurbidity }), [categories, linkeTurbidity]);

  const analysis = useMemo(() => {
    if (forecasts.length === 0) return null;
    return analyse({
      forecasts,
      latitude: loc.lat,
      longitude: loc.lon,
      now,
      horizonDays: settings.horizonDays,
      aggregation: {
        method: settings.aggregation,
        singleSource: settings.singleSource,
        customFamilies: settings.customFamilies,
        enabledFamilies: settings.enabledFamilies,
      },
      windows: {
        durationHours: settings.windowDuration,
        priority: settings.windowPriority,
        minGhi: settings.minGhi,
      },
      scoring,
      measured,
    });
  }, [
    forecasts,
    loc.lat,
    loc.lon,
    now,
    settings.horizonDays,
    settings.aggregation,
    settings.singleSource,
    settings.customFamilies,
    settings.enabledFamilies,
    settings.windowDuration,
    settings.windowPriority,
    settings.minGhi,
    scoring,
    measured,
  ]);

  const fetchedTimes = forecasts.map((f) => f.fetchedAt);
  const errors = sources.flatMap((s) =>
    s.state === 'error' ? [s.error] : s.state === 'ok' && s.refreshError ? [s.refreshError] : [],
  );

  return {
    sources,
    requested,
    forecasts,
    analysis,
    isLoading: queries.some((q) => q.isPending && q.fetchStatus !== 'idle') && forecasts.length === 0,
    isFetching: queries.some((q) => q.isFetching),
    retrievedAt: fetchedTimes.length ? Math.min(...fetchedTimes) : null,
    newestRetrievedAt: fetchedTimes.length ? Math.max(...fetchedTimes) : null,
    errors,
    blockedUntil: blocked ? blockedUntil : null,
    refetch: () => {
      for (const q of queries) void q.refetch();
    },
    now,
  };
}

/** Latest model run per source from the (free) metadata API. */
export function useModelRuns(sources: SourceDef[]): Map<string, ModelRunInfo | null> {
  const combine = useCallback(
    (results: Array<{ data?: ModelRunInfo | null }>) => {
      const m = new Map<string, ModelRunInfo | null>();
      sources.forEach((s, i) => m.set(s.id, results[i]?.data ?? null));
      return m;
    },
    [sources],
  );
  return useQueries({
    combine,
    queries: sources.map((source) => ({
      queryKey: ['meta', source.id] as const,
      queryFn: ({ signal }: { signal: AbortSignal }) => fetchModelRunInfo(source, signal),
      enabled: Boolean(source.metaId),
      staleTime: 15 * 60 * 1000,
      gcTime: 24 * 3600 * 1000,
      retry: false,
    })),
  });
}

export function useSingleModelRun(source: SourceDef | undefined) {
  return useQuery({
    queryKey: ['meta', source?.id ?? 'none'],
    queryFn: ({ signal }) => (source ? fetchModelRunInfo(source, signal) : null),
    enabled: Boolean(source?.metaId),
    staleTime: 15 * 60 * 1000,
    retry: false,
  });
}
