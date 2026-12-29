import { describe, expect, it } from 'vitest';
import { synthetic, unix } from '../../tests/synthetic';
import type { FamilyId, VarKey } from '../config/models';
import { buildHourSlots } from './aggregate';
import { cloudOpacity, gridCloudiness, sunShare } from './clouds';
import { summariseDay } from './daily';
import type { GridData } from './gridField';
import { dominantLight } from './windows';

const DAY = unix('2026-12-03T23:00:00Z'); // local midnight 2026-12-04 (CET)
const NOON = unix('2026-12-04T12:00:00Z');
const ctx = { latitude: 52.52, longitude: 13.41, elevation: 38, timezone: 'Europe/Berlin', now: DAY };
const families: FamilyId[] = ['ifs'];
type Values = Partial<Record<VarKey, number | null>>;

const slotsOf = (values: (end: number) => Values) =>
  buildHourSlots([synthetic('ifs', DAY, 24, (t, cs) => ({ ghi: 0.9 * cs, sunshine: 3600, ...values(t) }))], ctx, {
    method: 'auto',
    enabledFamilies: families,
  });
const noon = (values: Values) => slotsOf(() => values).find((s) => s.end === NOON)!;
const clearDni = noon({}).sun.csDni;

describe('sun and clouds', () => {
  it('is direct sunshine only if most of the direct radiation gets through', () => {
    // Sunshine duration is a full hour in both cases.
    const clear = noon({ dni: 0.9 * clearDni, cloud: 90 });
    const clouded = noon({ dni: 0.6 * clearDni, cloud: 10 });
    expect(sunShare(clear)).toBeCloseTo(0.9, 5);
    expect(clear.lightType).toBe('direct');
    expect(clouded.lightType).toBe('sunAndClouds');
    expect(clouded.score).toBe(clear.score);
  });

  it('goes by the cloud cover without data on direct radiation', () => {
    expect(sunShare(noon({ cloud: 80 }))).toBeNull();
    expect(noon({ cloud: 80 }).lightType).toBe('sunAndClouds');
    expect(noon({ cloud: 30 }).lightType).toBe('direct');
    expect(noon({}).lightType).toBe('direct');
  });

  it('has no share of direct sun without a clear-sky reference', () => {
    const slot = noon({ dni: 200 });
    expect(sunShare({ ...slot, sun: { ...slot.sun, csDni: Number.NaN } })).toBeNull();
  });

  it('counts hours with sun together when naming a longer time', () => {
    expect(dominantLight(['direct', 'direct', 'sunAndClouds', 'sunAndClouds', 'dull', 'dull', 'dull'])).toBe('sunAndClouds');
    expect(dominantLight(['direct', 'direct', 'sunAndClouds'])).toBe('direct');
    expect(dominantLight(['direct', 'dull', 'dull'])).toBe('dull');
  });

  it('draws high clouds thinner than low ones', () => {
    expect(cloudOpacity(80, 20, 100)).toBeCloseTo(0.8);
    expect(cloudOpacity(0, 0, 100)).toBeCloseTo(0.35);
    expect(cloudOpacity(null, null, null)).toBe(1);
  });
});

describe('cloud cover of a day', () => {
  const day = (cloud: (end: number) => number | null) =>
    summariseDay('2026-12-04', slotsOf((t) => ({ cloud: cloud(t) })), ctx, null).cloudCover;

  it('counts the daylight only, most of all the middle of the day', () => {
    expect(day((t) => (Math.abs(t - NOON) > 6 * 3600 ? 100 : 40))).toBeCloseTo(40);
    expect(day((t) => (Math.abs(t - NOON) <= 3600 ? 100 : 0))).toBeGreaterThan(45);
  });

  it('is unknown if too many hours are missing', () => {
    expect(day((t) => (t < NOON ? null : 50))).toBeNull();
    expect(day(() => null)).toBeNull();
  });
});

describe('clouds of the map', () => {
  const grid = (cloud: number | null, high = 0): GridData => {
    const four = (v: number | null) => [[v], [v], [v], [v]];
    return {
      bbox: [10, 52, 11, 53],
      nx: 2,
      ny: 2,
      lats: [52, 52, 53, 53],
      lons: [10, 11, 10, 11],
      elevations: [0, 0, 0, 0],
      time: [NOON],
      values: { ghi: four(150), cloud: four(cloud), cloudLow: four(high ? 0 : cloud), cloudMid: four(0), cloudHigh: four(high) },
      model: 'test',
      fetchedAt: 0,
    };
  };

  it('count thin high clouds less than low ones', () => {
    for (const v of gridCloudiness(NOON, grid(60))!) expect(v).toBeCloseTo(0.6);
    for (const v of gridCloudiness(NOON, grid(100, 100))!) expect(v).toBeCloseTo(0.35);
  });

  it('are unknown without data or outside the time range', () => {
    expect(gridCloudiness(NOON, grid(null))).toEqual([null, null, null, null]);
    expect(gridCloudiness(NOON + 3600, grid(60))).toBeNull();
  });
});
