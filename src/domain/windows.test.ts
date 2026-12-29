import { describe, expect, it } from 'vitest';
import { buildHourSlots } from './aggregate';
import type { ConfidenceLevel, HourSlot } from './types';
import { bestWindowPerDay, bestWindows, nextBrightSpell } from './windows';
import { synthetic, unix } from '../../tests/synthetic';
import type { FamilyId } from '../config/models';

const DAY = unix('2026-06-20T22:00:00Z'); // local midnight 2026-06-21 (CEST)
const fams: FamilyId[] = ['icon', 'ifs', 'gfs'];
const ctx = { latitude: 52.52, longitude: 13.41, elevation: 38, timezone: 'Europe/Berlin', now: DAY };

function slotsFor(csiAt: (localHour: number) => number, extra: (h: number) => Record<string, number | null> = () => ({})) {
  const mk = (id: string) =>
    synthetic(id, DAY, 24, (t, cs) => {
      const h = (t - DAY) / 3600; // slot end hour (local)
      return { ghi: csiAt(h) * cs, direct: 0.1 * csiAt(h) * cs, diffuse: 0.9 * csiAt(h) * cs, sunshine: 0, ...extra(h) };
    });
  return buildHourSlots(['icon_d2', 'ifs', 'gfs'].map(mk), ctx, { method: 'auto', enabledFamilies: fams });
}

describe('best daylight windows', () => {
  it('finds a sustained bright period and never recommends night hours', () => {
    const slots = slotsFor((h) => (h > 13 && h <= 16 ? 0.95 : 0.3));
    const [best] = bestWindows(slots, { durationHours: 3, priority: 'daylight', minGhi: 0 });
    expect(best).toBeDefined();
    expect(best!.start).toBe(DAY + 13 * 3600);
    expect(best!.end).toBe(DAY + 16 * 3600);
    for (const w of bestWindows(slots, { durationHours: 1, priority: 'daylight', minGhi: 0 }, 50)) {
      const startHour = (w.start - DAY) / 3600;
      expect(startHour).toBeGreaterThanOrEqual(4);
      expect(startHour).toBeLessThanOrEqual(21);
    }
  });

  it('rejects windows that are not sustained (an isolated peak with a dark hour inside)', () => {
    const slots = slotsFor((h) => (h === 13 || h === 15 ? 1 : h === 14 ? 0.05 : 0.5));
    const [best] = bestWindows(slots, { durationHours: 3, priority: 'daylight', minGhi: 0 });
    expect(best).toBeDefined();
    expect(best!.start <= DAY + 12 * 3600 && best!.end > DAY + 12 * 3600 + 3 * 3600).toBe(false);
  });

  it('honours the minimum intensity filter', () => {
    const slots = slotsFor(() => 0.2);
    expect(bestWindows(slots, { durationHours: 2, priority: 'daylight', minGhi: 400 })).toHaveLength(0);
  });

  it('direct-sun priority prefers hours with sunshine duration', () => {
    const slots = slotsFor(
      (h) => (h > 8 && h <= 10 ? 0.8 : 0.85),
      (h) => ({ sunshine: h > 8 && h <= 10 ? 3600 : 0 }),
    );
    const [best] = bestWindows(slots, { durationHours: 2, priority: 'direct', minGhi: 0 });
    expect(best!.start).toBe(DAY + 8 * 3600);
  });

  it('low-precipitation priority avoids showery hours', () => {
    const slots = slotsFor(() => 0.8, (h) => ({ precipProb: h > 11 && h <= 15 ? 90 : 0 }));
    const [best] = bestWindows(slots, { durationHours: 2, priority: 'dry', minGhi: 0 });
    const s = (best!.start - DAY) / 3600;
    expect(s + 2 <= 11 || s >= 15).toBe(true);
  });

  it('returns at most one window per day, all whole hours, non-overlapping', () => {
    const slots = slotsFor((h) => 0.4 + 0.02 * h);
    const perDay = bestWindowPerDay(slots, { durationHours: 2, priority: 'daylight', minGhi: 0 });
    expect(perDay.size).toBe(1);
    const ranked = bestWindows(slots, { durationHours: 2, priority: 'daylight', minGhi: 0 }, 20);
    for (const w of ranked) expect((w.end - w.start) % 3600).toBe(0);
    for (let i = 0; i < ranked.length; i++)
      for (let j = i + 1; j < ranked.length; j++)
        expect(ranked[i]!.end <= ranked[j]!.start || ranked[j]!.end <= ranked[i]!.start).toBe(true);
  });
});

describe('next bright spell', () => {
  /** Consecutive hours from 0 on; `split` is the first hour of the next local day. */
  const hours = (scores: Array<number | null>, { split = Infinity, confidence = [] as ConfidenceLevel[] } = {}) =>
    scores.map(
      (score, h) =>
        ({
          start: h * 3600,
          end: (h + 1) * 3600,
          dateKey: h < split ? '2026-06-21' : '2026-06-22',
          score,
          csi: 0.9,
          consensus: {},
          lightType: 'direct',
          confidence: confidence[h] ?? 'high',
        }) as unknown as HourSlot,
    );
  const range = (slots: HourSlot[], now: number, minHours: number) => {
    const w = nextBrightSpell(slots, now * 3600, 60, minHours);
    return w && [w.start / 3600, w.end / 3600];
  };

  it('ends at a dull hour and skips later spells that are too short', () => {
    const slots = hours([null, 50, 90, 60, 80, 70, 61, null]);
    expect(range(slots, 0, 1)).toEqual([2, 3]);
    expect(range(slots, 0, 2)).toEqual([4, 7]);
    expect(range(slots, 0, 4)).toBeNull();
  });

  it('starts with the current hour and accepts any length if it is bright now', () => {
    const slots = hours([90, 90, 90, 40, 90, 90]);
    expect(range(slots, 1.5, 2)).toEqual([1, 3]);
    expect(range(slots, 2.5, 2)).toEqual([2, 3]);
    expect(range(slots, 3, 2)).toEqual([4, 6]);
  });

  it('does not cross midnight', () => {
    expect(range(hours([90, 90, 90, 90, 90], { split: 2 }), 0, 1)).toEqual([0, 2]);
  });

  it('takes the middle agreement level, the lower one in an even split', () => {
    const level = (confidence: ConfidenceLevel[]) =>
      nextBrightSpell(hours(confidence.map(() => 90), { confidence }), 0, 60, 1)?.confidence;
    expect(level(['low', 'high', 'high', 'high'])).toBe('high');
    expect(level(['moderate', 'high'])).toBe('moderate');
  });
});
