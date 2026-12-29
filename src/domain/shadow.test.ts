import { describe, expect, it } from 'vitest';
import { buildShadowMesh, shadowOpacity, shadowState } from './shadow';
import type { HourSlot, Stat } from './types';

const unix = (iso: string) => Date.parse(iso) / 1000;
const stat = (value: number) => ({ value }) as Stat;
function slot(startIso: string, ghi?: number, direct?: number): Pick<HourSlot, 'start' | 'end' | 'consensus'> {
  const start = unix(startIso);
  return {
    start,
    end: start + 3600,
    consensus: { ...(ghi === undefined ? {} : { ghi: stat(ghi) }), ...(direct === undefined ? {} : { direct: stat(direct) }) },
  };
}

describe('building shadows', () => {
  it('point north at winter noon in Berlin and are about 4 times the building height', () => {
    // pvlib (see solar.test.ts): 2026-12-21 11:15 UTC, apparent elevation 14.07°, azimuth 182.5°.
    const s = shadowState(slot('2026-12-21T10:45:00Z', 150, 75), 52.52, 13.41, 0);
    expect(s.direction).toBeCloseTo(2.5, 1);
    expect(s.lengthPerMetre).toBeCloseTo(1 / Math.tan((14.07 * Math.PI) / 180), 1);
    expect(s).toMatchObject({ status: 'visible', directShare: 0.5 });
  });

  it('point south at noon in the southern winter', () => {
    const s = shadowState(slot('2026-06-21T01:30:00Z', 400, 300), -33.87, 151.21, 0);
    expect(Math.abs(s.direction - 180)).toBeLessThan(5);
  });

  it('use the current time within the running hour', () => {
    const now = unix('2026-12-21T09:05:00Z');
    expect(shadowState(slot('2026-12-21T09:00:00Z', 90, 30), 52.52, 13.41, now).time).toBe(now);
  });

  it('disappear at night, under overcast skies and without data', () => {
    expect(shadowState(slot('2026-12-21T20:00:00Z', 0, 0), 52.52, 13.41, 0).status).toBe('night');
    expect(shadowState(slot('2026-12-21T11:00:00Z', 40, 0.4), 52.52, 13.41, 0).status).toBe('clouds');
    expect(shadowState(slot('2026-12-21T11:00:00Z', 40), 52.52, 13.41, 0)).toMatchObject({ status: 'noData', directShare: null });
  });

  it('get darker with the share of direct light', () => {
    expect(shadowOpacity(null)).toBe(0);
    expect(shadowOpacity(0)).toBe(0);
    expect(shadowOpacity(0.1)).toBeLessThan(0.06);
    expect(shadowOpacity(0.5)).toBeCloseTo(0.27, 2);
    expect(shadowOpacity(0.85)).toBeCloseTo(0.58, 2);
  });

  it('build walls, roof and base with the correct heights', () => {
    const ring: Array<[number, number]> = [[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]];
    const mesh = buildShadowMesh([{ polygons: [[ring]], height: 20, minHeight: 3 }]);
    // 2 triangles each for roof and base, 2 for each of the 4 walls.
    expect(mesh.length).toBe((2 + 2 + 8) * 9);
    expect(new Set(mesh.filter((_, i) => i % 3 === 2))).toEqual(new Set([3, 20]));
    expect(buildShadowMesh([{ polygons: [[ring]], height: 3, minHeight: 3 }]).length).toBe(0);
  });
});
