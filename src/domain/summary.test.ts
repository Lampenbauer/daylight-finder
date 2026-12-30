import { describe, expect, it } from 'vitest';
import { buildSummary } from './summary';
import type { DaySummary, HourSlot } from './types';
import { bestWindowPerDay, bestWindows, type WindowOptions } from './windows';

const TZ = 'Europe/Berlin';
/** Local midnight of Sunday, 27 December 2026 (CET). */
const DAY = Date.parse('2026-12-26T23:00:00Z') / 1000;
const H = 3600;
const at = (day: number, hour: number) => DAY + (day * 24 + hour) * H;
const time = (day: number, hour: number) => ({ kind: 'time', t: at(day, hour) });

/** One list per day: the scores of the hours from 9:00 on. All other hours are dark. */
function slotsOf(days: number[][], lowCloud?: (day: number, hour: number) => number): HourSlot[] {
  return days.flatMap((scores, d) =>
    Array.from({ length: 24 }, (_, h) => {
      const score = scores[h - 9] ?? null;
      const cloudLow = lowCloud?.(d, h);
      return {
        start: at(d, h),
        end: at(d, h + 1),
        dateKey: `2026-12-${27 + d}`,
        score,
        csi: score === null ? null : score / 100,
        isDaylight: score !== null,
        sun: { csGhi: score === null ? 0 : 200 },
        consensus: {
          ghi: { value: (score ?? 0) * 2, families: [] },
          ...(cloudLow === undefined ? {} : { cloudLow: { value: cloudLow } }),
        },
        csiByFamily: {},
        lightType: 'direct',
        confidence: 'high',
      } as unknown as HourSlot;
    }),
  );
}

function summarise(slots: HourSlot[], now: number, hours = 2) {
  const opts: WindowOptions = { durationHours: hours, priority: 'daylight', minGhi: 0 };
  const days = [...new Set(slots.map((s) => s.dateKey))].map((dateKey) => ({ dateKey, score: 50 }) as DaySummary);
  const windows = { byDay: bestWindowPerDay(slots, opts, now), ranked: bestWindows(slots, opts, 12, now), minHours: hours };
  const s = buildSummary(slots, days, windows, now, TZ);
  return { ...s, keys: s.sentences.map((m) => m.key) };
}

describe('summary text', () => {
  it('names the whole bright spell, and the best window within it separately', () => {
    const s = summarise(slotsOf([[90, 93, 94, 95, 94, 92]]), at(0, 7));
    expect(s.answer.key).toBe('summary.nextBright');
    expect(s.answer.params).toMatchObject({ start: time(0, 9), end: time(0, 15) });
    expect(s.focus).toBe(s.nextBright);

    expect(s.keys).not.toContain('summary.best');
    expect(s.keys.at(-1)).toBe('summary.bestOverall');
    expect(s.sentences.at(-1)!.params).toMatchObject({ start: time(0, 11), end: time(0, 13) });
  });

  it('uses a single description when the bright spell is also the best window', () => {
    const s = summarise(slotsOf([[30, 90, 90, 30]]), at(0, 7));
    expect(s.keys[0]).toBe('summary.best');
    expect(s.keys).not.toContain('summary.bestOverall');
  });

  it('says until when it stays bright if it is bright right now', () => {
    const s = summarise(slotsOf([[75, 70, 40], [90, 95, 95]]), at(0, 9.5));
    expect(s.answer.key).toBe('summary.brightNow');
    expect(s.answer.params?.end).toEqual(time(0, 11));
    expect(s.keys.at(-1)).toBe('summary.bestOverall');
  });

  it('does not call it bright now when only the next hours are', () => {
    // The window from 10 to 12 is bright on average, but its first hour is not.
    const s = summarise(slotsOf([[50, 55, 90, 85, 50]]), at(0, 10.5));
    expect(s.answer.key).toBe('summary.nextBright');
    expect(s.answer.params).toMatchObject({ start: time(0, 11), end: time(0, 13) });
  });

  it('mentions clearing low cloud only while it is still ahead', () => {
    const slots = slotsOf([[20, 20, 75, 80, 80, 75]], (_, h) => (h < 11 ? 95 : 10));
    const before = summarise(slots, at(0, 8));
    expect(before.sentences.find((m) => m.key === 'summary.clearing')?.params?.time).toEqual(time(0, 11));
    expect(summarise(slots, at(0, 12.5)).keys).not.toContain('summary.clearing');
  });

  it('mentions the clouds in front of the sun', () => {
    const slots = slotsOf([[30, 90, 90, 30]]);
    expect(summarise(slots, at(0, 7)).keys).toContain('summary.direct');
    for (const s of slots) s.lightType = 'sunAndClouds';
    const { keys } = summarise(slots, at(0, 7));
    expect(keys).toContain('summary.sunAndClouds');
    expect(keys).not.toContain('summary.direct');
  });

  it('names a window that is bright on average when one of its hours is just below the threshold', () => {
    const slots = slotsOf([[30, 30, 30], [40, 57, 70, 30]]);
    const s = summarise(slots, at(0, 7));
    expect(s.answer).toMatchObject({ key: 'summary.nextBright', params: { start: time(1, 10), end: time(1, 12) } });
    expect(s.focus).toBe(s.nextBright);
    // Halfway through its first hour it is not bright yet.
    expect(summarise(slots, at(1, 10.5)).answer.key).toBe('summary.nextBright');
    // In the second hour it is.
    expect(summarise(slots, at(1, 11.5)).answer).toMatchObject({ key: 'summary.brightNow', params: { end: time(1, 12) } });
    // Exactly on the threshold is not bright.
    expect(summarise(slotsOf([[40, 60, 60, 30]]), at(0, 7)).answer.key).toBe('summary.noBright');
  });

  it('does not skip a day that is bright on average for a brighter one later', () => {
    const s = summarise(slotsOf([[30, 30, 30], [40, 57, 70, 30], [40, 58, 72, 30], [80, 90, 90, 80]]), at(0, 7));
    expect(s.answer.params).toMatchObject({ start: time(1, 10), end: time(1, 12) });
    expect(s.sentences.at(-1)).toMatchObject({ key: 'summary.bestOverall', params: { start: time(3, 10), end: time(3, 12) } });
  });

  it('calls the light under clouds bright only if the headline does', () => {
    const under = (scores: number[]) => {
      const slots = slotsOf([scores]);
      for (const s of slots) s.lightType = 'brightDiffuse';
      return summarise(slots, at(0, 7));
    };
    const bright = under([50, 70, 70, 50]);
    expect(bright.answer.key).toBe('summary.nextBright');
    expect(bright.keys).toContain('summary.brightDiffuse');
    const dull = under([50, 55, 55, 50]);
    expect(dull.answer.key).toBe('summary.noBright');
    expect(dull.keys).toContain('summary.someDiffuse');
    expect(dull.keys).not.toContain('summary.brightDiffuse');
  });

  it('falls back to the best window when no spell is bright', () => {
    const s = summarise(slotsOf([[30, 35, 35, 30]]), at(0, 7));
    expect(s.nextBright).toBeNull();
    expect(s.focus).toBe(s.bestUpcoming);
    expect(s.answer.key).toBe('summary.noBright');
    expect(s.keys).toContain('summary.best');
  });

  it('mentions the chance of rain in the described window from 30 % on', () => {
    const withRisk = (risk: (hour: number) => number) => {
      const slots = slotsOf([[90, 93, 94, 95, 94, 92]]);
      slots.forEach((s, h) => (s.consensus.precipProb = { value: risk(h) } as never));
      return summarise(slots, at(0, 7)).sentences.find((m) => m.key === 'summary.rainRisk');
    };
    expect(withRisk((h) => (h === 13 ? 62.4 : 10))!.params).toEqual({ p: { kind: 'num', v: 62 } });
    expect(withRisk(() => 29)).toBeUndefined();
    // Rain in the evening does not matter for the window.
    expect(withRisk((h) => (h > 16 ? 90 : 0))).toBeUndefined();
  });
});
