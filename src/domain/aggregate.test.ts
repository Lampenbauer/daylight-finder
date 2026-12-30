import { describe, expect, it } from 'vitest';
import { buildHourSlots, makeDirectionStat, makeStat } from './aggregate';
import { assessConfidence } from './confidence';
import { summariseDay } from './daily';
import { circularMean } from './stats';
import { synthetic, unix } from '../../tests/synthetic';
import { loadFixtures, FIXTURE_PLACE, FIXTURE_NOW } from '../../tests/fixtures';
import { defaultEnabledFamilies, type FamilyId } from '../config/models';

const DAY = unix('2026-12-03T23:00:00Z'); // local midnight 2026-12-04 (CET)
const ctx = { latitude: 52.52, longitude: 13.41, elevation: 38, timezone: 'Europe/Berlin', now: DAY };
const all: FamilyId[] = ['icon', 'ifs', 'gfs', 'wn3', 'meteofrance', 'aifs', 'bestmatch', 'wn2'];

function noonSlot(slots: ReturnType<typeof buildHourSlots>) {
  return slots.find((s) => s.end === unix('2026-12-04T12:00:00Z'))!;
}

describe('family de-duplication', () => {
  it('counts ICON-D2, ICON-EU and ICON Global as one family, preferring the highest resolution', () => {
    const forecasts = [
      synthetic('icon_d2', DAY, 24, (_t, cs) => ({ ghi: 0.2 * cs })),
      synthetic('icon_eu', DAY, 24, (_t, cs) => ({ ghi: 0.9 * cs })),
      synthetic('icon_global', DAY, 24, (_t, cs) => ({ ghi: 0.9 * cs })),
      synthetic('ifs', DAY, 24, (_t, cs) => ({ ghi: 0.5 * cs })),
      synthetic('gfs', DAY, 24, (_t, cs) => ({ ghi: 0.6 * cs })),
    ];
    const slot = noonSlot(buildHourSlots(forecasts, ctx, { method: 'auto', enabledFamilies: all }));
    expect(slot.consensus.ghi!.n).toBe(3);
    expect(slot.csiByFamily.icon).toBeCloseTo(0.2, 5);
    expect(slot.csi).toBeCloseTo(0.5, 5); // median of 0.2, 0.5, 0.6
  });

  it('falls back to the next nest when the preferred member ends (horizon drop-off)', () => {
    const forecasts = [
      synthetic('icon_d2', DAY, 24, (t, cs) => ({ ghi: t <= unix('2026-12-04T10:00:00Z') ? 0.1 * cs : null })),
      synthetic('icon_global', DAY, 24, (_t, cs) => ({ ghi: 0.8 * cs })),
    ];
    const slots = buildHourSlots(forecasts, ctx, { method: 'auto', enabledFamilies: all });
    expect(slots.find((s) => s.end === unix('2026-12-04T10:00:00Z'))!.csiByFamily.icon).toBeCloseTo(0.1, 5);
    expect(noonSlot(slots).csiByFamily.icon).toBeCloseTo(0.8, 5);
  });

  it('an ensemble mean with 51 members does not outweigh a single deterministic family', () => {
    const forecasts = [
      synthetic('ifs', DAY, 24, (_t, cs) => ({ ghi: 0.3 * cs })),
      synthetic('ifs_ens', DAY, 24, (_t, cs) => ({ ghi: 0.9 * cs, ghiSpread: 0.05 * cs })),
      synthetic('gfs', DAY, 24, (_t, cs) => ({ ghi: 0.7 * cs })),
    ];
    const slot = noonSlot(buildHourSlots(forecasts, ctx, { method: 'mean', enabledFamilies: all }));
    expect(slot.consensus.ghi!.n).toBe(2);
    expect(slot.csi).toBeCloseTo(0.5, 5); // mean(0.3, 0.7): the ensemble only informs uncertainty
  });

  it('excludes Best Match from the consensus (it blends the other models)', () => {
    const forecasts = [
      synthetic('best_match', DAY, 24, (_t, cs) => ({ ghi: cs })),
      synthetic('ifs', DAY, 24, (_t, cs) => ({ ghi: 0.4 * cs })),
    ];
    const slot = noonSlot(buildHourSlots(forecasts, ctx, { method: 'auto', enabledFamilies: all }));
    expect(slot.consensus.ghi!.families).toEqual(['ifs']);
    expect(slot.byFamily.bestmatch?.ghi).toBeGreaterThan(0);
  });
});

describe('missing data', () => {
  it('never turns missing values into zero', () => {
    const forecasts = [
      synthetic('ifs', DAY, 24, (_t, cs) => ({ ghi: 0.5 * cs, visibility: null })),
      synthetic('gfs', DAY, 24, () => ({ ghi: null, visibility: 20000 })),
    ];
    const slot = noonSlot(buildHourSlots(forecasts, ctx, { method: 'auto', enabledFamilies: all }));
    expect(slot.consensus.ghi!.n).toBe(1);
    expect(slot.csi).toBeCloseTo(0.5, 5);
    expect(slot.consensus.visibility!.value).toBe(20000);
    expect(slot.consensus.visibility!.n).toBe(1);
  });

  it('reports insufficient confidence when nothing can be compared', () => {
    expect(assessConfidence({ familyCsi: [0.5], ensembleSpreads: [], leadHours: 5 }).level).toBe('insufficient');
  });
});

describe('statistics', () => {
  it('computes median, mean, min, max and IQR only with ≥ 4 families', () => {
    const e = (vals: number[]) => vals.map((value, i) => ({ family: all[i]!, value, weight: 1 }));
    const s3 = makeStat(e([1, 2, 9]), 'median')!;
    expect(s3).toMatchObject({ value: 2, median: 2, mean: 4, min: 1, max: 9, q1: null, q3: null, n: 3 });
    const s4 = makeStat(e([1, 2, 3, 10]), 'mean')!;
    expect(s4.value).toBe(4);
    expect(s4.q1).toBeCloseTo(1.75);
    expect(s4.q3).toBeCloseTo(4.75);
  });
});

describe('confidence', () => {
  it('maps dispersion to agreement levels and lowers it at long lead times', () => {
    expect(assessConfidence({ familyCsi: [0.6, 0.62, 0.61, 0.63], ensembleSpreads: [], leadHours: 10 }).level).toBe('high');
    expect(assessConfidence({ familyCsi: [0.6, 0.62, 0.61, 0.63], ensembleSpreads: [], leadHours: 200 }).level).toBe('moderate');
    expect(assessConfidence({ familyCsi: [0.2, 0.9, 0.5], ensembleSpreads: [], leadHours: 10 }).level).toBe('low');
  });

  it('a single strongly dissenting family lowers high agreement', () => {
    expect(assessConfidence({ familyCsi: [0.4, 0.42, 0.41, 0.43, 0.4, 1.0], ensembleSpreads: [], leadHours: 10 }).level).not.toBe('high');
  });

  it('large ensemble spread lowers agreement even when deterministic models agree', () => {
    expect(assessConfidence({ familyCsi: [0.6, 0.61], ensembleSpreads: [0.3], leadHours: 10 }).level).toBe('low');
  });
});

describe('with recorded real data (Berlin, 2026-12-29)', () => {
  const slots = buildHourSlots(
    loadFixtures(),
    { latitude: FIXTURE_PLACE.lat, longitude: FIXTURE_PLACE.lon, elevation: 38, timezone: 'Europe/Berlin', now: FIXTURE_NOW },
    { method: 'auto', enabledFamilies: defaultEnabledFamilies() },
  );

  it('produces hourly slots with day/night classification and plausible clear-sky values', () => {
    const night = slots.find((s) => s.end === unix('2026-12-29T02:00:00Z'))!;
    expect(night.lightType).toBe('night');
    expect(night.csi).toBeNull();
    const noon = slots.find((s) => s.end === unix('2026-12-29T12:00:00Z'))!;
    expect(noon.sun.csGhi).toBeGreaterThan(180);
    expect(noon.sun.csGhi).toBeLessThan(230);
    expect(noon.consensus.ghi!.n).toBeGreaterThanOrEqual(5);
  });

  it('model count drops when short-range models end', () => {
    const early = slots.find((s) => s.end === unix('2026-12-29T12:00:00Z'))!;
    const late = slots.find((s) => s.end === unix('2027-01-04T12:00:00Z'))!;
    expect(late.consensus.ghi!.n).toBeLessThan(early.consensus.ghi!.n);
  });
});

describe('wind', () => {
  const e = (vals: number[]) => vals.map((value, i) => ({ family: all[i]!, value, weight: 1 }));

  it('averages directions across north', () => {
    expect(makeDirectionStat(e([350, 20, 5]))).toMatchObject({ n: 3 });
    const s = makeDirectionStat(e([340, 20]))!;
    expect(Math.min(s.value, 360 - s.value)).toBeCloseTo(0, 5);
    expect(s.min).toBeCloseTo(340, 5);
    expect(s.max).toBeCloseTo(20, 5);
  });

  it('gives no direction when the models contradict each other or are missing', () => {
    expect(makeDirectionStat(e([0, 180]))).toBeNull();
    expect(circularMean([])).toBeNull();
  });

  it('takes speed and direction from the same family member and summarises the day', () => {
    const forecasts = [
      synthetic('icon_d2', DAY, 24, (_t, cs) => ({ ghi: 0.5 * cs, windSpeed: 20, windDir: 200, windGusts: null })),
      synthetic('icon_eu', DAY, 24, (_t, cs) => ({ ghi: 0.5 * cs, windSpeed: 60, windDir: 20, windGusts: 45 })),
      synthetic('ifs', DAY, 24, (t, cs) => ({ ghi: 0.5 * cs, windSpeed: t === DAY + 7200 ? 40 : 20, windDir: 220 })),
    ];
    const slots = buildHourSlots(forecasts, ctx, { method: 'auto', enabledFamilies: all });
    const c = noonSlot(slots).consensus;
    expect(c.windSpeed).toMatchObject({ value: 20, n: 2 });
    expect(c.windDir!.value).toBeCloseTo(210, 5);
    expect(c.windGusts).toMatchObject({ value: 45, n: 1 });
    const day = summariseDay('2026-12-04', slots.filter((s) => s.dateKey === '2026-12-04'), ctx, null);
    expect(day).toMatchObject({ windMax: 30, gustMax: 45 });
    expect(day.windDir).toBeCloseTo(210, 5);
  });
});
