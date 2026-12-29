import { describe, expect, it } from 'vitest';
import { DEFAULT_SCORING, scoreCategory } from '../config/scoring';
import { absoluteQuality, clearSkyIndex, hourlyScore, relativeQuality } from './score';

describe('clear-sky index', () => {
  it('is null at night, at very low sun and with missing data', () => {
    expect(clearSkyIndex(0, 0, -10)).toBeNull();
    expect(clearSkyIndex(5, 12, 2)).toBeNull(); // clear-sky below 20 W/m²
    expect(clearSkyIndex(50, 100, 1)).toBeNull(); // sun below 3°
    expect(clearSkyIndex(null, 300, 30)).toBeNull();
    expect(clearSkyIndex(undefined, 300, 30)).toBeNull();
  });

  it('is not clamped: cloud enhancement above 1 is preserved', () => {
    expect(clearSkyIndex(660, 600, 40)).toBeCloseTo(1.1);
  });

  it('treats zero GHI with a valid sun as CSI 0 (not missing)', () => {
    expect(clearSkyIndex(0, 300, 30)).toBe(0);
  });
});

describe('Daylight Score', () => {
  it('rates a clear winter day in northern Germany as excellent despite low absolute light', () => {
    const s = hourlyScore({ ghi: 180, csi: 1.0 })!;
    expect(s).toBeGreaterThan(80);
    expect(scoreCategory(s)).toBe('excellent');
  });

  it('rates a dull summer overcast lower than a clear winter day', () => {
    const summerOvercast = hourlyScore({ ghi: 250, csi: 0.3 })!;
    const winterClear = hourlyScore({ ghi: 180, csi: 1.0 })!;
    expect(summerOvercast).toBeLessThan(winterClear);
    expect(summerOvercast).toBeLessThanOrEqual(40);
  });

  it('rates winter low overcast as overcast/dark', () => {
    expect(scoreCategory(hourlyScore({ ghi: 70, csi: 0.4 })!)).toBe('overcastDark');
  });

  it('is monotonic in CSI and capped at 100', () => {
    let prev = -1;
    for (let c = 0; c <= 1.3; c += 0.05) {
      const s = hourlyScore({ ghi: 300 * c, csi: c })!;
      expect(s).toBeGreaterThanOrEqual(prev);
      expect(s).toBeLessThanOrEqual(100);
      prev = s;
    }
  });

  it('applies the bounded fog adjustment only while radiation still looks moderate', () => {
    const clear = hourlyScore({ ghi: 200, csi: 0.7 })!;
    const fog = hourlyScore({ ghi: 200, csi: 0.7, fog: true })!;
    expect(clear - fog).toBe(-DEFAULT_SCORING.fogPenalty);
    expect(hourlyScore({ ghi: 20, csi: 0.1, fog: true })).toBe(hourlyScore({ ghi: 20, csi: 0.1 }));
  });

  it('returns null rather than zero when inputs are missing', () => {
    expect(hourlyScore({ ghi: null, csi: 0.5 })).toBeNull();
    expect(hourlyScore({ ghi: 100, csi: null })).toBeNull();
  });

  it('category boundaries follow the documented ranges', () => {
    expect(scoreCategory(20)).toBe('veryGloomy');
    expect(scoreCategory(21)).toBe('overcastDark');
    expect(scoreCategory(60)).toBe('moderate');
    expect(scoreCategory(61)).toBe('bright');
    expect(scoreCategory(81)).toBe('excellent');
  });

  it('component curves stay within 0…1', () => {
    expect(relativeQuality(-1)).toBe(0);
    expect(relativeQuality(2)).toBe(1);
    expect(absoluteQuality(5)).toBe(0);
    expect(absoluteQuality(5000)).toBe(1);
  });
});
