import { describe, expect, it } from 'vitest';
import { FIXTURE_NOW, loadFixtures, FIXTURE_PLACE } from '../../../tests/fixtures';
import { defaultEnabledFamilies } from '../../config/models';
import { analyse } from '../../domain/analysis';
import type { HourSlot } from '../../domain/types';
import { archScale, buildArch, hourAt, smoothPath, sunPoint, xOf } from './arch';
import { contrast, LIGHT_INK, LIGHT_RAMP, lightColor, skyColors } from './skyColors';

const a = analyse({
  latitude: FIXTURE_PLACE.lat,
  longitude: FIXTURE_PLACE.lon,
  horizonDays: 7,
  aggregation: { method: 'auto', enabledFamilies: defaultEnabledFamilies() },
  windows: { durationHours: 2, priority: 'daylight', minGhi: 0 },
  forecasts: loadFixtures(),
  now: FIXTURE_NOW,
})!;

describe('colours of light', () => {
  const luminance = (hex: string) => contrast(hex, '#000000');

  it('get lighter with every step of the score', () => {
    const categories = LIGHT_RAMP.map(luminance);
    for (let i = 1; i < categories.length; i++) expect(categories[i]! - categories[i - 1]!).toBeGreaterThan(0.5);
    // In between, only the rounding to 8-bit colours may cause a tiny step back.
    const scores = Array.from({ length: 101 }, (_, s) => luminance(lightColor(s)));
    for (let i = 1; i < scores.length; i++) expect(scores[i]! - scores[i - 1]!).toBeGreaterThan(-0.02);
  });

  it('keep the score readable on every step', () => {
    for (const c of LIGHT_RAMP) expect(contrast(c, LIGHT_INK)).toBeGreaterThanOrEqual(4.5);
  });

  it('keep text readable on every sky, in both themes', () => {
    const noon = a.slots.find((s) => s.isDaylight)!;
    const skies = (['light', 'dark'] as const).flatMap((theme) => [
      skyColors(null, theme),
      ...a.slots.map((s) => skyColors(s, theme)),
      ...Array.from({ length: 101 }, (_, score) =>
        [0, 0.5, 1].map((share) => {
          const stat = (value: number) => ({ ...noon.consensus.ghi!, value });
          const slot: HourSlot = {
            ...noon,
            score,
            consensus: { ...noon.consensus, direct: stat(100 * share), diffuse: stat(100 * (1 - share)) },
          };
          return skyColors(slot, theme);
        }),
      ).flat(),
    ]);
    for (const s of skies) {
      expect(contrast(s.top, s.ink)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(s.horizon, s.ink)).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe('day arches', () => {
  const scale = archScale(a.days, a.slots);
  const arches = a.days.map((d) => buildArch(d, a.slots.filter((s) => s.dateKey === d.dateKey), scale));

  it('fit every sunrise and sunset into the shown part of the day', () => {
    for (const d of a.days) {
      expect(d.sunrise! - d.start).toBeGreaterThan(scale.from);
      expect(d.sunset! - d.start).toBeLessThan(scale.to);
    }
  });

  it('place the sun on the arch and find the same hour again', () => {
    a.days.forEach((d, i) => {
      for (const s of arches[i]!.hours) {
        const [x, y] = sunPoint(s, d, scale);
        expect(y).toBeGreaterThanOrEqual(0);
        expect(y).toBeLessThanOrEqual(100);
        if (s.sun.upFraction === 1) expect(hourAt(arches[i]!, d, scale, x)).toBe(s);
      }
    });
  });

  it('draw the light only where radiation is available', () => {
    const d = a.days[0]!;
    const slots = a.slots.filter((s) => s.dateKey === d.dateKey);
    expect(arches[0]!.light).not.toBeNull();
    const none = buildArch(d, slots.map((s) => ({ ...s, consensus: {}, score: null })), scale);
    expect(none.light).toBeNull();
    expect(none.potential).not.toBe('');
  });

  it('place the clouds of every hour at its end', () => {
    a.days.forEach((d, i) => {
      const { clouds, hours } = arches[i]!;
      const known = hours.filter((s) => s.consensus.cloud);
      expect(clouds).toHaveLength(known.length);
      clouds.forEach((c, k) => {
        expect(c.x).toBeCloseTo(xOf(scale, d.start, known[k]!.end), 9);
        expect(c.cover).toBeCloseTo(known[k]!.consensus.cloud!.value / 100, 9);
      });
    });
  });

  it('never overshoot the hourly values', () => {
    const path = smoothPath([[0, 100], [10, 20], [20, 20], [30, 100]]);
    const ys = [...path.matchAll(/,(-?[\d.]+)/g)].map((m) => Number(m[1]));
    expect(Math.min(...ys)).toBeGreaterThanOrEqual(20);
    expect(Math.max(...ys)).toBeLessThanOrEqual(100);
  });
});
