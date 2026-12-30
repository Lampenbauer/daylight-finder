import { describe, expect, it } from 'vitest';
import { synthetic, unix } from '../../tests/synthetic';
import { DEFAULT_SCORING } from '../config/scoring';
import { buildHourSlots } from './aggregate';
import { analyse } from './analysis';
import { brightChance } from './chance';
import { applyNowcast } from './nowcast';

const DAY = unix('2026-04-09T22:00:00Z');
const at = (time: string) => unix(`2026-04-10T${time}:00Z`);
const forecasts = (csi: number) =>
  ['icon_d2', 'ifs', 'gfs'].map((id) =>
    synthetic(id, DAY, 48, (_t, cs) => ({ ghi: csi * cs, direct: 0.4 * csi * cs, diffuse: 0.6 * csi * cs, sunshine: 1800 })),
  );
const place = { latitude: 52.52, longitude: 13.41 };
const NOW = at('10:20');
const slotsAt = (csi: number) =>
  buildHourSlots(forecasts(csi), { ...place, elevation: 38, timezone: 'Europe/Berlin', now: NOW }, { method: 'auto', enabledFamilies: ['icon', 'ifs', 'gfs'] });

describe('correction with satellite data', () => {
  const slots = slotsAt(0.7);
  const slot = (list: typeof slots, time: string) => list.find((s) => s.end === at(time))!;
  /** Measurement of the hour that ends at this time, as a clear-sky index. */
  const measured = (time: string, csi: number) => ({ end: at(time), ghi: csi * slot(slots, time).sun.csGhi });
  const changed = (list: typeof slots) => list.filter((s) => s.nowcastShift !== undefined).map((s) => s.end);

  it('carries over part of the last deviation to the current and the next hour', () => {
    const out = applyNowcast(slots, [measured('09:00', 0.9), measured('10:00', 0.3)], NOW);
    expect(changed(out)).toEqual([at('11:00'), at('12:00')]);
    expect(slot(out, '11:00').csi).toBeCloseTo(0.7 - 0.7 * 0.4, 6);
    expect(slot(out, '12:00').csi).toBeCloseTo(0.7 - 0.45 * 0.4, 6);
    for (const time of ['11:00', '12:00']) {
      const [before, after] = [slot(slots, time), slot(out, time)];
      expect(after.consensus.ghi!.value).toBeCloseTo(after.csi! * after.sun.csGhi, 6);
      expect(after.score!).toBeLessThan(before.score!);
      expect(after.nowcastShift).toBe(after.score! - before.score!);
      expect(after.consensus.direct!.value).toBeLessThan(before.consensus.direct!.value);
      // What the models say stays as it is.
      expect(after.byFamily).toBe(before.byFamily);
      expect(after.scoreByFamily).toBe(before.scoreByFamily);
    }
    // Hours that are over or further ahead are not touched.
    for (const s of out) if (s.nowcastShift === undefined) expect(slots).toContain(s);
  });

  it('makes it brighter without inventing sunshine', () => {
    const [before, after] = [slot(slots, '11:00'), slot(applyNowcast(slots, [measured('10:00', 0.95)], NOW), '11:00')];
    expect(after.score!).toBeGreaterThan(before.score!);
    expect(after.consensus.direct!.value).toBe(before.consensus.direct!.value);
    expect(after.consensus.sunshine!.value).toBe(before.consensus.sunshine!.value);
    expect(after.consensus.diffuse!.value + after.consensus.direct!.value).toBeCloseTo(after.consensus.ghi!.value, 6);
  });

  it('uses a measurement that is two hours old only for the current hour, and no older one', () => {
    const out = applyNowcast(slots, [measured('09:00', 0.3)], NOW);
    expect(changed(out)).toEqual([at('11:00')]);
    expect(slot(out, '11:00').csi).toBeCloseTo(0.7 - 0.45 * 0.4, 6);
    expect(changed(applyNowcast(slots, [measured('08:00', 0.3)], NOW))).toEqual([]);
  });

  it('ignores missing data, gaps reported as zero and hours that are not over', () => {
    expect(applyNowcast(slots, [], NOW)).toBe(slots);
    expect(applyNowcast(slots, [measured('10:00', 0)], NOW)).toBe(slots);
    expect(applyNowcast(slots, [measured('11:00', 0.3)], NOW)).toBe(slots);
    // At night there is nothing to compare with.
    expect(applyNowcast(slots, [{ end: at('01:00'), ghi: 0 }], at('01:20'))).toBe(slots);
    // The last good value counts.
    expect(changed(applyNowcast(slots, [measured('09:00', 0.3), measured('10:00', 0)], NOW))).toEqual([at('11:00')]);
  });

  it('stays within what is possible for extreme values', () => {
    const bright = slot(applyNowcast(slots, [measured('10:00', 3)], NOW), '11:00');
    expect(bright.csi).toBe(DEFAULT_SCORING.nowcastMaxCsi);
    expect(bright.score!).toBeLessThanOrEqual(100);
    const dull = slotsAt(0.05);
    const dark = applyNowcast(slotsAt(1.2), [measured('10:00', 0.04)], NOW);
    for (const s of [...applyNowcast(dull, [measured('10:00', 0.04)], NOW), ...dark]) {
      expect(s.csi ?? 0).toBeGreaterThanOrEqual(0);
      expect(s.consensus.ghi?.value ?? 0).toBeGreaterThanOrEqual(0);
    }
    // A forecast above the limit is not lowered by a measurement that is higher still.
    expect(slot(applyNowcast(slotsAt(1.2), [measured('10:00', 1.3)], NOW), '11:00').csi).toBeCloseTo(1.2, 6);
  });

  it('also moves the chance of bright light', () => {
    const now = (list: typeof slots) => brightChance([slot(list, '11:00'), slot(list, '12:00')], NOW);
    expect(now(applyNowcast(slots, [measured('10:00', 0.2)], NOW))).toBeLessThan(now(slots));
    expect(now(applyNowcast(slots, [measured('10:00', 1)], NOW))).toBeGreaterThan(now(slots));
  });

  it('corrects the analysis, but not the view of a single model', () => {
    const run = (method: 'auto' | 'single') =>
      analyse({
        ...place,
        forecasts: forecasts(0.7),
        now: NOW,
        horizonDays: 2,
        aggregation: { method, singleSource: 'ifs', enabledFamilies: ['icon', 'ifs', 'gfs'] },
        windows: { durationHours: 2, priority: 'daylight', minGhi: 0 },
        measured: [measured('10:00', 0.2)],
      })!;
    expect(changed(run('auto').slots)).toHaveLength(2);
    expect(run('auto').summary.answer.key).not.toBe('summary.brightNow');
    expect(changed(run('single').slots)).toHaveLength(0);
  });
});
