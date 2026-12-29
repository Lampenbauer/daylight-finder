import { describe, expect, it } from 'vitest';
import { drawCells } from './cellField';
import type { BBox } from './gridField';
import { IFS_CELLS, ifsSection, ifsSteps } from './ifsGrid';

const HOUR = 3600;
const at = (iso: string) => Date.parse(iso) / 1000;

describe('grid of IFS', () => {
  it('has as many cells as the files', () => {
    expect(IFS_CELLS).toBe(6_599_680);
  });

  it('places a cell where Open-Meteo reports it', () => {
    const { grid, pick, start, end } = ifsSection([12.4, 52, 14.4, 53])!;
    const i = grid.lat.findIndex((v, k) => Math.abs(v - 52.54833) < 0.001 && Math.abs(grid.lon[k]! - 13.40782) < 0.001);
    expect(i).toBeGreaterThanOrEqual(0);
    // Row 532 follows 532 rows of 20, 24, … points; the cell is the 80th after 0° east.
    expect(start + pick[i]!).toBe(20 * 532 + 4 * ((532 * 531) / 2) + 80);
    expect(Math.max(...pick)).toBeLessThan(end - start);
  });

  it.each<[string, BBox]>([
    ['across 0°', [-2, 51, 2, 53]],
    ['across the date line', [178, -19, 182, -16]],
    ['west of 0°', [-125, 44, -120, 47]],
  ])('covers an area %s without gaps', (_, bbox) => {
    const { grid, pick } = ifsSection(bbox)!;
    expect(new Set(pick).size).toBe(pick.length);
    const out = drawCells(grid, new Uint8Array(pick.length).fill(60), bbox, 240, 160);
    for (const v of out) expect(v).toBeCloseTo(60, 3);
    // Far below the spacing of the cells, too.
    const [w, s] = bbox;
    for (const v of drawCells(grid, new Uint8Array(pick.length).fill(60), [w + 1, s + 1, w + 1.2, s + 1.1], 100, 80)) expect(v).toBeCloseTo(60, 3);
  });

  it('leaves out areas that are too large', () => {
    expect(ifsSection([-60, 20, 60, 70])).toBeNull();
  });
});

describe('forecast steps of IFS', () => {
  const long = { run: at('2026-12-28T00:00Z'), lastTime: at('2027-01-12T00:00Z') };
  const short = { run: at('2026-12-28T06:00Z'), lastTime: at('2027-01-03T06:00Z') };
  const lead = (h: number) => ifsSteps(long.run + h * HOUR, long)!;

  it('are hourly up to 90 hours, then every 3 and every 6 hours', () => {
    expect([1, 90, 91, 144, 145, 360].map((h) => lead(h).rain.hours)).toEqual([1, 1, 3, 3, 6, 6]);
    expect(lead(90).clouds).toEqual([{ time: long.run + 90 * HOUR, share: 1 }]);
    expect(lead(91).rain.time).toBe(long.run + 93 * HOUR);
    const [before, after] = lead(147).clouds;
    expect(before).toEqual({ time: long.run + 144 * HOUR, share: 0.5 });
    expect(after).toEqual({ time: long.run + 150 * HOUR, share: 0.5 });
  });

  it('come from the last long run where the latest one ends', () => {
    expect(ifsSteps(short.lastTime, short)!.run).toBe(short.run);
    expect(ifsSteps(short.lastTime + HOUR, short)!.run).toBe(long.run);
    expect(ifsSteps(long.lastTime, short)!.run).toBe(long.run);
    expect(ifsSteps(long.lastTime + HOUR, short)).toBeNull();
    expect(ifsSteps(long.lastTime + HOUR, long)).toBeNull();
  });

  it('come from an earlier run for earlier hours', () => {
    expect(ifsSteps(long.run, long)!.run).toBe(at('2026-12-27T18:00Z'));
  });
});
