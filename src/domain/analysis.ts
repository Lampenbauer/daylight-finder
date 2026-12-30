/** End-to-end analysis: source forecasts → hourly slots → windows → days → summary. */
import { DEFAULT_SCORING, type ScoringConfig } from '../config/scoring';
import { buildHourSlots, type AggregationOptions } from './aggregate';
import { summariseDays } from './daily';
import { buildSummary, type ForecastSummary } from './summary';
import { addDays, localDateKey } from './time';
import { applyNowcast } from './nowcast';
import type { DaySummary, DaylightWindow, HourSlot, SourceForecast } from './types';
import { bestWindowPerDay, bestWindows, type WindowOptions } from './windows';

export interface AnalysisInput {
  forecasts: SourceForecast[];
  latitude: number;
  longitude: number;
  now: number;
  horizonDays: number;
  aggregation: AggregationOptions;
  windows: WindowOptions;
  scoring?: ScoringConfig;
  /** Radiation measured by satellite in the last hours, if available. */
  measured?: Array<{ end: number; ghi: number }>;
}

export interface Analysis {
  timezone: string;
  elevation: number;
  slots: HourSlot[];
  days: DaySummary[];
  windowsByDay: Map<string, DaylightWindow>;
  rankedWindows: DaylightWindow[];
  summary: ForecastSummary;
}

/** Longest horizon that can be chosen, and the number of days requested from every source. */
export const MAX_DAYS = 10;

/** Elevation for the clear-sky model: median of the grid-cell elevations reported by the sources. */
function representativeElevation(forecasts: SourceForecast[]): number {
  const e = forecasts.map((f) => f.elevation).filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  return e.length ? e[Math.floor(e.length / 2)]! : 0;
}

export function analyse(input: AnalysisInput): Analysis | null {
  const { forecasts } = input;
  if (forecasts.length === 0) return null;
  const scoring = input.scoring ?? DEFAULT_SCORING;
  const timezone = forecasts[0]!.timezone;
  const elevation = representativeElevation(forecasts);
  // Later days are left out from the start, so that neither the windows nor the headline can name one of them.
  const endKey = addDays(localDateKey(input.now, timezone), input.horizonDays);
  const forecast = buildHourSlots(
    forecasts,
    { latitude: input.latitude, longitude: input.longitude, elevation, timezone, now: input.now, scoring },
    input.aggregation,
  ).filter((s) => s.dateKey < endKey);
  // Whoever chooses a single model wants to see that model.
  const slots =
    input.measured && input.aggregation.method !== 'single' ? applyNowcast(forecast, input.measured, input.now, scoring) : forecast;
  const wOpts = { ...input.windows, scoring };
  const windowsByDay = bestWindowPerDay(slots, wOpts, input.now);
  const rankedWindows = bestWindows(slots, wOpts, 12, input.now);
  const days = summariseDays(
    slots,
    { latitude: input.latitude, longitude: input.longitude, timezone, now: input.now, scoring, aggregation: input.aggregation },
    windowsByDay,
    input.horizonDays,
  );
  const summary = buildSummary(
    slots,
    days,
    { byDay: windowsByDay, ranked: rankedWindows, minHours: wOpts.durationHours },
    input.now,
    timezone,
    scoring,
  );
  return { timezone, elevation, slots, days, windowsByDay, rankedWindows, summary };
}
