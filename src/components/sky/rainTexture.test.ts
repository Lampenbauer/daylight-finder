import { describe, expect, it } from 'vitest';
import { rainDrops, rainStrength, type RainSpan } from './rainTexture';

const span = (amount: number, from = 0, to = 100, snow = false): RainSpan => ({ from, to, amount, snow });

describe('rain in the day arches', () => {
  it('gets denser and stronger with the amount, and starts at 0.1 mm', () => {
    expect(rainStrength(0.09)).toBe(0);
    const amounts = [0.1, 0.5, 1, 2, 5];
    const strengths = amounts.map(rainStrength);
    expect(strengths).toEqual([...strengths].sort((a, b) => a - b));
    expect(rainStrength(50)).toBe(1);
    const count = amounts.map((mm) => rainDrops([span(mm)], 200, 200, 5).length);
    for (let i = 1; i < count.length; i++) expect(count[i]!).toBeGreaterThan(count[i - 1]!);
  });

  it('falls only in the hours with rain', () => {
    const drops = rainDrops([span(5, 40, 60)], 200, 200, 5);
    expect(drops.length).toBeGreaterThan(20);
    expect(drops.every((d) => d.x >= 80 && d.x < 120)).toBe(true);
    expect(rainDrops([], 200, 200, 5)).toEqual([]);
  });

  it('is also seen in the narrow arches of a phone', () => {
    expect(rainDrops([span(0.3)], 50, 128, 5).length).toBeGreaterThan(25);
  });

  it('is the same picture every time, and another one on another day', () => {
    expect(rainDrops([span(1)], 200, 200, 5)).toEqual(rainDrops([span(1)], 200, 200, 5));
    expect(rainDrops([span(1)], 200, 200, 5)).not.toEqual(rainDrops([span(1)], 200, 200, 6));
  });
});
