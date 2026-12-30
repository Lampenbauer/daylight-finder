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
        sun: { csGhi: score === null ? 0 : 200, meanElevation: 30 },
        consensus: {
          ghi: { value: (score ?? 0) * 2, families: [] },
          ...(cloudLow === undefined ? {} : { cloudLow: { value: cloudLow } }),
        },
        csiByFamily: {},
        scoreByFamily: {},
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
    expect(s.answer.key).toBe('summary.likelyBright');
    expect(s.sentences[0]).toMatchObject({ key: 'summary.bestHours', params: { start: time(1, 10), end: time(1, 12) } });
    expect(s.focus).toBe(s.nextBright);
    // Halfway through its first hour it is not bright yet.
    expect(summarise(slots, at(1, 10.5)).answer.key).toBe('summary.likelyBright');
    // In the second hour it is.
    expect(summarise(slots, at(1, 11.5)).answer).toMatchObject({ key: 'summary.brightNow', params: { end: time(1, 12) } });
  });

  it('does not skip a day that is bright on average for a brighter one later', () => {
    const s = summarise(slotsOf([[30, 30, 30], [40, 57, 70, 30], [40, 58, 72, 30], [80, 90, 90, 80]]), at(0, 7));
    expect(s.answer.params).toMatchObject({ start: time(1, 10), end: time(1, 12) });
    expect(s.sentences.at(-1)).toMatchObject({ key: 'summary.bestOverall', params: { start: time(3, 10), end: time(3, 12) } });
  });

  it('words the headline by the chance of bright light', () => {
    // Two equal hours, so that the window has exactly this score.
    const forScore = (score: number) => summarise(slotsOf([[20, score, score, 20]]), at(0, 7));
    const seen = new Map<string, number[]>();
    for (let score = 25; score <= 100; score++) {
      const s = forScore(score);
      const { key } = s.answer;
      seen.set(key, [...(seen.get(key) ?? []), s.chance!]);
      expect(s.sentences.find((m) => m.key === 'summary.chance')!.params).toEqual({ p: { kind: 'num', v: s.chance } });
      // Only an uncertain headline leaves the hours to the text beside it.
      expect(s.keys.includes('summary.bestHours')).toBe(key === 'summary.likelyBright' || key === 'summary.bestChance');
    }
    expect([...seen.keys()]).toEqual(['summary.noBright', 'summary.bestChance', 'summary.likelyBright', 'summary.nextBright']);
    expect(Math.max(...seen.get('summary.noBright')!)).toBe(25);
    expect([seen.get('summary.bestChance')![0], seen.get('summary.bestChance')!.at(-1)]).toEqual([30, 45]);
    expect([seen.get('summary.likelyBright')![0], seen.get('summary.likelyBright')!.at(-1)]).toEqual([50, 70]);
    expect(Math.min(...seen.get('summary.nextBright')!)).toBe(75);
  });

  it('names the best chance if no day is more likely bright than not', () => {
    const s = summarise(slotsOf([[30, 30, 30], [40, 52, 52, 30], [40, 56, 56, 30], [30, 50, 50, 30]]), at(0, 7));
    expect(s.answer).toMatchObject({ key: 'summary.bestChance', params: { day: { dateKey: '2026-12-29' } } });
  });

  it('names the hours that also stand below the arch of that day', () => {
    // From 12 to 14 the score is higher, but from 11 to 13 there is much more light.
    const slots = slotsOf([[20, 40, 58, 66, 62, 20]]);
    const ghi = [50, 300, 600, 600, 100, 50];
    ghi.forEach((v, i) => (slots[9 + i]!.consensus.ghi!.value = v));
    const s = summarise(slots, at(0, 7));
    expect(['summary.likelyBright', 'summary.bestChance']).toContain(s.answer.key);
    expect(s.focus).toEqual(s.bestToday);
    expect(s.focus!.start).toBe(at(0, 11));
    expect(s.keys).not.toContain('summary.bestOverall');
  });

  it('gives no chance for light that is already there', () => {
    const s = summarise(slotsOf([[75, 70, 40]]), at(0, 9.5));
    expect(s.answer.key).toBe('summary.brightNow');
    expect(s.keys).not.toContain('summary.chance');
  });

  it('calls the light under clouds bright only if the headline does', () => {
    const under = (scores: number[]) => {
      const slots = slotsOf([scores]);
      for (const s of slots) s.lightType = 'brightDiffuse';
      return summarise(slots, at(0, 7));
    };
    const bright = under([50, 70, 70, 50]);
    expect(bright.answer.key).toBe('summary.likelyBright');
    expect(bright.keys).toContain('summary.brightDiffuse');
    const dull = under([50, 55, 55, 50]);
    expect(dull.answer.key).toBe('summary.bestChance');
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
