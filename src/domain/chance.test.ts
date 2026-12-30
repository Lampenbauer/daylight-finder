import { describe, expect, it } from 'vitest';
import { FIXTURE_NOW } from '../../tests/fixtures';
import { DEFAULT_SCORING } from '../config/scoring';
import { brightChance, chanceFeatures, chanceOf } from './chance';
import type { HourSlot } from './types';

const base = { score: 60, leadDays: 2, elevation: 12, threshold: 60 };

describe('chance of bright light', () => {
  it('has one weight per input', () => {
    expect(DEFAULT_SCORING.chanceWeights).toHaveLength(chanceFeatures(base).length);
  });

  it('grows with the score at every lead time and height of the sun', () => {
    for (const leadDays of [0, 1, 3, 7, 10]) {
      for (const elevation of [5, 12, 30, 60]) {
        let last = 0;
        for (let score = 0; score <= 100; score += 5) {
          const p = chanceOf({ ...base, score, leadDays, elevation });
          expect(p).toBeGreaterThan(last);
          expect(p).toBeLessThan(1);
          last = p;
        }
      }
    }
  });

  it('is less certain in either direction further ahead', () => {
    const at = (score: number, leadDays: number) => chanceOf({ ...base, score, leadDays });
    expect(at(90, 7)).toBeLessThan(at(90, 1));
    expect(at(20, 7)).toBeGreaterThan(at(20, 1));
    // The archive ends after a week.
    expect(at(90, 10)).toBe(at(90, 7));
  });

  it('follows the threshold for bright light in the settings', () => {
    expect(chanceOf({ ...base, score: 70, threshold: 70 })).toBeCloseTo(chanceOf(base), 9);
  });

  const hour = (i: number, score: number | null, byFamily: Record<string, number | null>) =>
    ({
      start: FIXTURE_NOW + i * 3600,
      end: FIXTURE_NOW + (i + 1) * 3600,
      score,
      scoreByFamily: byFamily,
      consensus: { ghi: { families: Object.keys(byFamily) } },
      sun: { meanElevation: 20 },
    }) as unknown as HourSlot;

  it('uses the families that cover the whole window, in steps of 5 % from 5 to 95 %', () => {
    const agreed = brightChance([hour(0, 70, { icon: 70, ifs: 70 }), hour(1, 70, { icon: 70, ifs: 70 })], FIXTURE_NOW);
    // GFS ends after the first hour and must not count.
    const partly = brightChance([hour(0, 70, { icon: 70, ifs: 70, gfs: 0 }), hour(1, 70, { icon: 70, ifs: 70, gfs: null })], FIXTURE_NOW);
    expect(partly).toBe(agreed);
    expect(agreed % 5).toBe(0);
    // One dissenting family lowers the chance, although the consensus stays the same.
    expect(brightChance([hour(0, 70, { icon: 70, ifs: 70, gfs: 10 })], FIXTURE_NOW)).toBeLessThan(agreed);
    expect(brightChance([hour(0, 100, { icon: 100 })], FIXTURE_NOW)).toBe(95);
    expect(brightChance([hour(0, 0, { icon: 0 })], FIXTURE_NOW)).toBe(5);
    // Without values of the families, the consensus counts.
    expect(brightChance([hour(0, 70, {})], FIXTURE_NOW)).toBe(brightChance([hour(0, 70, { icon: 70 })], FIXTURE_NOW));
  });
});
