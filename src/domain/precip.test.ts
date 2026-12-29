import { describe, expect, it } from 'vitest';
import { synthetic, unix } from '../../tests/synthetic';
import type { FamilyId, VarKey } from '../config/models';
import { buildHourSlots, type AggregationOptions } from './aggregate';
import { summariseDay } from './daily';
import { daytimePrecip, hourPrecip, isSnow } from './precip';

const DAY = unix('2026-12-03T23:00:00Z'); // local midnight 2026-12-04 (CET)
const at = (hour: number) => DAY + hour * 3600;
const ctx = { latitude: 52.52, longitude: 13.41, elevation: 38, timezone: 'Europe/Berlin', now: DAY };
const families: FamilyId[] = ['icon', 'ifs', 'gfs'];
type Values = Partial<Record<VarKey, number | null>>;

/** One model per family; `hour` is the local hour in which the slot starts. */
function slotsOf(models: Array<(hour: number) => Values>, options: Partial<AggregationOptions> = {}) {
  return buildHourSlots(
    models.map((values, i) =>
      synthetic(['icon_d2', 'ifs', 'gfs'][i]!, DAY, 24, (t, cs) => ({ ghi: 0.5 * cs, ...values((t - DAY) / 3600 - 1) })),
    ),
    ctx,
    { method: 'auto', enabledFamilies: families, ...options },
  );
}
const shower = (hour: number, mm: number) => (h: number) => ({ precip: h === hour ? mm : 0 });

describe('precipitation of a day', () => {
  it('keeps a shower that every model expects at another hour', () => {
    const slots = slotsOf([shower(10, 3), shower(12, 2), shower(14, 4)]);
    expect(slots.every((s) => s.consensus.precip!.value === 0)).toBe(true);
    expect(daytimePrecip(slots, { method: 'auto' })).toMatchObject({ value: 3, min: 2, max: 4, n: 3 });
    expect(daytimePrecip(slots, { method: 'mean' })!.value).toBeCloseTo(3, 5);
  });

  it('counts from sunrise to sunset only', () => {
    const slots = slotsOf([shower(3, 5), shower(3, 5), shower(22, 5)]);
    expect(daytimePrecip(slots, { method: 'auto' })!.value).toBe(0);
  });

  it('leaves out models with gaps, and is unknown without any model', () => {
    const slots = slotsOf([shower(10, 1), shower(10, 2), (h) => ({ precip: h < 12 ? 9 : null })]);
    expect(daytimePrecip(slots, { method: 'auto' })).toMatchObject({ value: 1.5, n: 2 });
    expect(daytimePrecip(slotsOf([() => ({})]), { method: 'auto' })).toBeNull();
  });

  it('follows a single chosen model', () => {
    const options = { method: 'single', singleSource: 'ifs' } as const;
    const slots = slotsOf([shower(10, 3), shower(12, 2), shower(14, 4)], options);
    expect(daytimePrecip(slots, options)).toMatchObject({ value: 2, n: 1 });
  });

  it('is part of the daily summary, together with the highest chance in daylight', () => {
    const slots = slotsOf([(h) => ({ precip: h === 11 ? 1.2 : 0, precipProb: h === 11 ? 60 : h === 2 ? 95 : 5 })]);
    const day = summariseDay('2026-12-04', slots, ctx, null);
    expect(day.precip!.value).toBeCloseTo(1.2, 5);
    expect(day.precipProbMax).toBe(60);
  });
});

describe('rain or snow', () => {
  it('knows the weather codes of snow', () => {
    expect([71, 73, 75, 77, 85, 86].every(isSnow)).toBe(true);
    expect([0, 51, 61, 67, 80, 82, 95].some(isSnow)).toBe(false);
  });

  it('asks the models with precipitation if the consensus weather is dry', () => {
    const code = (...codes: number[]) => slotsOf(codes.map((weatherCode) => () => ({ weatherCode, precip: 0.3 }))).find((s) => s.end === at(12))!;
    expect(hourPrecip(code(73, 73, 61)).snow).toBe(true);
    expect(hourPrecip(code(3, 3, 71)).snow).toBe(true);
    expect(hourPrecip(code(3, 3, 61)).snow).toBe(false);
    expect(hourPrecip(code(3, 3, 3)).snow).toBe(false);
  });

  it('calls a day snowy if at least half of the water falls as snow', () => {
    const day = (snowHours: number) =>
      daytimePrecip(slotsOf([(h) => ({ precip: h >= 10 && h < 14 ? 1 : 0, weatherCode: h < 10 + snowHours ? 73 : 61 })]), { method: 'auto' })!.snow;
    expect(day(1)).toBe(false);
    expect(day(2)).toBe(true);
  });
});
