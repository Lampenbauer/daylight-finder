import { describe, expect, it } from 'vitest';
import { analyse, MAX_DAYS } from './analysis';
import { HORIZONS } from '../state/settings';
import { defaultEnabledFamilies } from '../config/models';
import { loadFixtures, FIXTURE_PLACE, FIXTURE_NOW } from '../../tests/fixtures';
import { synthetic, unix } from '../../tests/synthetic';
import { isThinHighCloud, predominantLayer, lowCloudClearingTime } from './clouds';
import { buildHourSlots } from './aggregate';
import { categoryFor } from './score';

const base = {
  latitude: FIXTURE_PLACE.lat,
  longitude: FIXTURE_PLACE.lon,
  horizonDays: 7,
  aggregation: { method: 'auto' as const, enabledFamilies: defaultEnabledFamilies() },
  windows: { durationHours: 2, priority: 'daylight' as const, minGhi: 0 },
};

describe('analysis of recorded real data', () => {
  const a = analyse({ ...base, forecasts: loadFixtures(), now: FIXTURE_NOW })!;

  it('groups days by local date starting today', () => {
    expect(a.timezone).toBe('Europe/Berlin');
    expect(a.days[0]!.dateKey).toBe('2026-12-29');
    expect(a.days).toHaveLength(7);
    for (const d of a.days) {
      expect(d.sunrise).not.toBeNull();
      expect(d.daylightHours).toBeGreaterThan(7);
      expect(d.daylightHours).toBeLessThan(8);
    }
  });

  it('shows and names only the chosen days', () => {
    const over = (horizonDays: number) => analyse({ ...base, horizonDays, forecasts: loadFixtures(true), now: FIXTURE_NOW })!;
    // It gets bright on the sixth day.
    const week = over(7);
    expect(week.summary.focus?.dateKey).toBe('2027-01-03');
    const short = over(4);
    expect(short.days.map((d) => d.dateKey)).toEqual(week.days.slice(0, 4).map((d) => d.dateKey));
    expect(short.summary.nextBright).toBeNull();
    expect(short.summary.answer).toEqual({ key: 'summary.noBright', params: { days: { kind: 'num', v: 4 } } });
    const last = short.days.at(-1)!.dateKey;
    expect(short.slots.at(-1)!.dateKey).toBe(last);
    for (const w of [short.summary.bestUpcoming!, ...short.rankedWindows, ...short.windowsByDay.values()]) {
      expect(w.dateKey <= last).toBe(true);
    }
  });

  it('finds a bright day up to the last chosen day', () => {
    expect(Math.max(...HORIZONS)).toBe(MAX_DAYS);
    const start = unix('2026-12-03T23:00:00Z');
    // Dull until one bright day, counted from today = 0.
    const forecasts = (day: number) =>
      ['icon_global', 'ifs', 'gfs'].map((id) =>
        synthetic(id, start, 14 * 24, (t, cs) => ({ ghi: (Math.floor((t - 1 - start) / 86400) === day ? 1 : 0.1) * cs })),
      );
    for (const horizonDays of HORIZONS) {
      const over = (day: number) => analyse({ ...base, horizonDays, now: start, forecasts: forecasts(day) })!;
      const last = over(horizonDays - 1);
      expect(last.summary.nextBright?.dateKey).toBe(last.days.at(-1)!.dateKey);
      const later = over(horizonDays);
      expect(later.summary.nextBright).toBeNull();
      expect(later.days).toHaveLength(horizonDays);
    }
  });

  it('computes daily irradiation consistent with the hourly data (Wh/m² = Σ hourly mean W/m² × 1 h)', () => {
    const d = a.days[1]!;
    const sum = a.slots.filter((s) => s.dateKey === d.dateKey).reduce((x, s) => x + (s.consensus.ghi?.value ?? 0), 0);
    expect(d.irradiation).toBeCloseTo(sum, 6);
    expect(d.irradiation!).toBeLessThan(d.clearSkyIrradiation);
  });

  it('gives each day the score of the window whose hours stand beside it', () => {
    const withWindow = a.days.filter((d) => d.bestWindow);
    expect(withWindow.length).toBeGreaterThan(4);
    for (const d of withWindow) {
      expect(d.bestScore).toBe(Math.round(d.bestWindow!.meanScore));
      expect(d.bestCategory).toBe(categoryFor(d.bestScore));
    }
    expect(withWindow.some((d) => d.bestScore !== d.score)).toBe(true);
    // Nothing is left of today, so there is only the value of the whole day.
    const over = a.days.filter((d) => !d.bestWindow);
    expect(over.map((d) => d.dateKey)).toEqual(['2026-12-29']);
    expect(over[0]!.bestScore).toBe(over[0]!.score);
  });

  it('does not offer windows that already ended', () => {
    for (const w of a.rankedWindows) expect(w.end).toBeGreaterThan(FIXTURE_NOW);
  });

  it('produces a deterministic summary with the chance of bright light', () => {
    const again = analyse({ ...base, forecasts: loadFixtures(), now: FIXTURE_NOW })!;
    expect(again.summary).toEqual(a.summary);
    const keys = a.summary.sentences.map((m) => m.key);
    // Some hours of Thursday are just above the threshold, but only Friday is more likely bright than not.
    expect(a.summary.focus?.dateKey).toBe('2027-01-01');
    expect(a.summary.bestUpcoming?.dateKey).toBe('2027-01-01');
    expect(a.summary.chance).toBeGreaterThanOrEqual(50);
    expect(keys).toContain('summary.chance');
  });
});

describe('cloud interpretation only claims what the data support', () => {
  const DAY = unix('2026-12-03T23:00:00Z');
  const ctx = { latitude: 52.52, longitude: 13.41, elevation: 38, timezone: 'Europe/Berlin', now: DAY };
  const mk = (row: (cs: number, h: number) => Record<string, number>) =>
    buildHourSlots(
      ['icon_d2', 'ifs', 'gfs'].map((id) => synthetic(id, DAY, 24, (t, cs) => row(cs, (t - DAY) / 3600))),
      ctx,
      { method: 'auto', enabledFamilies: ['icon', 'ifs', 'gfs'] },
    ).filter((s) => s.isDaylight);

  it('thin high cloud with good transmission', () => {
    const slots = mk((cs) => ({ ghi: 0.75 * cs, cloudHigh: 90, cloudMid: 5, cloudLow: 0, cloud: 90 }));
    const csi = slots[2]!.csi;
    expect(isThinHighCloud({ low: 0, mid: 5, high: 90, total: 90 }, csi)).toBe(true);
    expect(predominantLayer(slots)).toBe('high');
  });

  it('does not call high cloud "thin" when radiation is low', () => {
    expect(isThinHighCloud({ low: 0, mid: 5, high: 90, total: 90 }, 0.35)).toBe(false);
  });

  it('detects low cloud clearing during the day', () => {
    const slots = mk((cs, h) => ({ ghi: (h < 12 ? 0.3 : 0.8) * cs, cloudLow: h < 12 ? 95 : 10, cloudMid: 0, cloudHigh: 0, cloud: h < 12 ? 95 : 10 }));
    const t = lowCloudClearingTime(slots);
    expect(t).not.toBeNull();
    expect(predominantLayer(slots)).toBe('low');
  });
});
