import { describe, expect, it } from 'vitest';
import { bboxOverlap, fogFromVisibility, gridBBox, gridPoints, gridShape, interpolateField, layerValues, type GridData } from './gridField';

describe('grid geometry', () => {
  it('builds a south-west-first row-major grid', () => {
    const { lats, lons } = gridPoints([10, 50, 12, 52], 3, 3);
    expect(lats).toEqual([50, 50, 50, 51, 51, 51, 52, 52, 52]);
    expect(lons).toEqual([10, 11, 12, 10, 11, 12, 10, 11, 12]);
  });

  it('uses a wide grid for wide views at about the same cost', () => {
    expect(gridShape([7.5, 51.2, 12.7, 53])).toEqual({ nx: 10, ny: 5 });
    expect(gridShape([9, 51.4, 11.3, 52.8])).toEqual({ nx: 7, ny: 7 });
  });

  it('enforces a minimum span and snaps small pans to the same bbox', () => {
    const a = gridBBox([10.0, 52.0, 10.2, 52.1]);
    expect(a[2] - a[0]).toBeGreaterThanOrEqual(1.5);
    const b = gridBBox([10.01, 52.0, 10.21, 52.1]);
    expect(b).toEqual(a);
  });

  it('keeps the height of a wide view', () => {
    const [w, s, e, n] = gridBBox([6.3, 51.1, 13.9, 53.1]);
    expect((n - s) / 2).toBeCloseTo(0.9, 1);
    expect((e - w) / 7.6).toBeCloseTo(0.9, 1);
    expect(Math.abs((s + n) / 2 - 52.1)).toBeLessThan(0.1);
  });

  it('measures overlap relative to the second box', () => {
    expect(bboxOverlap([0, 0, 2, 2], [1, 1, 3, 3])).toBeCloseTo(0.25);
    expect(bboxOverlap([0, 0, 1, 1], [2, 2, 3, 3])).toBe(0);
  });
});

describe('interpolateField', () => {
  it('reproduces a constant field and skips missing corners', () => {
    const f = interpolateField([5, 5, null, 5], 2, 2, [0, 0, 1, 1], 4, 4);
    for (const v of f) expect(v).toBeCloseTo(5, 9);
  });

  it('interpolates linearly along longitude', () => {
    const f = interpolateField([0, 10, 0, 10], 2, 2, [0, 0, 1, 1], 10, 2);
    expect(f[0]).toBeCloseTo(0.5);
    expect(f[9]).toBeCloseTo(9.5);
  });

  it('returns null where all corners are missing', () => {
    const f = interpolateField([null, null, null, null], 2, 2, [0, 0, 1, 1], 2, 2);
    expect(f.every((v) => v === null)).toBe(true);
  });
});

describe('layerValues', () => {
  const noonUtc = Date.parse('2026-06-21T12:00:00Z') / 1000;
  const data: GridData = {
    bbox: [0, 50, 1, 51],
    nx: 2,
    ny: 2,
    lats: [50, 50, 51, 51],
    lons: [0, 1, 0, 1],
    elevations: [0, 0, 0, 0],
    time: [noonUtc],
    values: { ghi: [[800], [400], [null], [100]], visibility: [[20000], [500], [null], [20000]] },
    model: 'test',
    fetchedAt: 0,
  };

  it('draws night as dark in the brightness layer, but keeps missing data missing', () => {
    const midnight = Date.parse('2026-06-21T23:00:00Z') / 1000;
    const night: GridData = { ...data, time: [midnight], values: { ghi: [[0], [0], [null], [0]] } };
    expect(layerValues('score', midnight, night, null)).toEqual([null, null, null, null]);
    expect(layerValues('brightness', midnight, night, null)).toEqual([0, 0, null, 0]);
    expect(layerValues('brightness', noonUtc, data, null)).toEqual(layerValues('score', noonUtc, data, null));
  });

  it('derives CSI and score per point, keeping missing points null', () => {
    const csi = layerValues('csi', noonUtc, data, null)!;
    expect(csi[0]).toBeGreaterThan(0.85);
    expect(csi[1]).toBeLessThan(csi[0]!);
    expect(csi[2]).toBeNull();
    const score = layerValues('score', noonUtc, data, null)!;
    expect(score[0]).toBeGreaterThan(score[3]!);
  });

  it('returns null for hours outside the grid time axis', () => {
    expect(layerValues('ghi', noonUtc + 3600, data, null)).toBeNull();
  });

  it('maps visibility to a fog index', () => {
    expect(fogFromVisibility(500)).toBe(100);
    expect(fogFromVisibility(20000)).toBe(0);
    expect(fogFromVisibility(3162)).toBeCloseTo(50, 0);
    expect(fogFromVisibility(null)).toBeNull();
  });
});
