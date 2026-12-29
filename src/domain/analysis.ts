/** End-to-end analysis: source forecasts → hourly slots → windows → days → summary. */
import { DEFAULT_SCORING, type ScoringConfig } from '../config/scoring';
import { buildHourSlots, type AggregationOptions } from './aggregate';
import { summariseDays } from './daily';
import { buildSummary, type ForecastSummary } from './summary';
import { addDays, localDateKey } from './time';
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

/** Longest horizon that can be chosen. Later days are neither requested nor searched for a bright spell. */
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
  const endKey = addDays(localDateKey(input.now, timezone), MAX_DAYS);
  const slots = buildHourSlots(
    forecasts,
    { latitude: input.latitude, longitude: input.longitude, elevation, timezone, now: input.now, scoring },
    input.aggregation,
  ).filter((s) => s.dateKey < endKey);
  const wOpts = { ...input.windows, scoring };
  const windowsByDay = bestWindowPerDay(slots, wOpts, input.now);
  const rankedWindows = bestWindows(slots, wOpts, 12, input.now);
  const allDays = summariseDays(
    slots,
    { latitude: input.latitude, longitude: input.longitude, timezone, now: input.now, scoring, aggregation: input.aggregation },
    windowsByDay,
    MAX_DAYS,
  );
  const inHorizon = allDays.slice(0, input.horizonDays);
  const summary = buildSummary(
    slots,
    inHorizon,
    { byDay: windowsByDay, ranked: rankedWindows, minHours: wOpts.durationHours },
    input.now,
    timezone,
    scoring,
  );
  // The headline looks for the next bright spell beyond the chosen horizon as well, up to MAX_DAYS. Its day is
  // always among the shown days, so that the headline can be checked and selected.
  const focusDay = allDays.findIndex((d) => d.dateKey === summary.focus?.dateKey);
  const days = allDays.slice(0, Math.max(input.horizonDays, focusDay + 1));
  return { timezone, elevation, slots, days, windowsByDay, rankedWindows, summary };
}
