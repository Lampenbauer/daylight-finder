import { readFileSync } from 'node:fs';
import { inflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { decodeCellGrid, drawCells, ICON_REACH, NO_VALUE, runFor, type CellGrid } from './cellField';
import type { BBox } from './gridField';

const HOUR = 3600;
const at = (iso: string) => Date.parse(iso) / 1000;

describe('grid file of ICON-D2', () => {
  it('adds up the differences, negative ones included', () => {
    // Latitudes 100, 98 and longitudes 300, 301 in units of 0.002°: low bytes, then high bytes.
    const raw = Uint8Array.from([100, 0xfe, 0, 0xff, 300 & 255, 1, 300 >> 8, 0]);
    const { lat, lon } = decodeCellGrid(raw);
    [0.2, 0.196].forEach((v, i) => expect(lat[i]).toBeCloseTo(v, 5));
    [0.6, 0.602].forEach((v, i) => expect(lon[i]).toBeCloseTo(v, 5));
    expect(() => decodeCellGrid(new Uint8Array(5))).toThrow();
    expect(() => decodeCellGrid(new Uint8Array(0))).toThrow();
  });

  it('holds all cells of the model area', () => {
    const { lat, lon } = decodeCellGrid(inflateRawSync(readFileSync('public/icon-d2-grid.bin')));
    expect(lat.length).toBe(542_040);
    const range = (v: Float32Array) => v.reduce(([a, b], x) => [Math.min(a!, x), Math.max(b!, x)], [Infinity, -Infinity]);
    const [south, north] = range(lat);
    const [west, east] = range(lon);
    expect(south).toBeGreaterThan(42);
    expect(north).toBeLessThan(60);
    expect(west).toBeGreaterThan(-5);
    expect(east).toBeLessThan(22);
    // Berlin has a cell within about 2 km.
    expect(lat.some((v, i) => Math.abs(v - 52.52) < 0.02 && Math.abs(lon[i]! - 13.41) < 0.03)).toBe(true);
  });
});

describe('choice of the model run', () => {
  const latest = { run: at('2026-12-27T12:00Z'), lastTime: at('2026-12-29T12:00Z') };

  it('takes the latest run for the hours it covers', () => {
    expect(runFor(latest.run + HOUR, latest)).toBe(latest.run);
    expect(runFor(latest.lastTime, latest)).toBe(latest.run);
  });

  it('takes an earlier run for earlier hours', () => {
    expect(runFor(at('2026-12-27T12:00Z'), latest)).toBe(at('2026-12-27T09:00Z'));
    expect(runFor(at('2026-12-27T10:00Z'), latest)).toBe(at('2026-12-27T09:00Z'));
    expect(runFor(at('2026-12-27T09:00Z'), latest)).toBe(at('2026-12-27T06:00Z'));
  });

  it('has nothing beyond the end of the forecast', () => {
    expect(runFor(latest.lastTime + HOUR, latest)).toBeNull();
  });
});

describe('drawing of the cells', () => {
  /** Cells every 0.02° × 0.03° (about 2 km) over 51.5–52.5° N and 9–11° E. */
  const cells = (value: (lat: number, lon: number) => number): { grid: CellGrid; values: Uint8Array } => {
    const lat: number[] = [];
    const lon: number[] = [];
    for (let y = 51.5; y <= 52.5; y += 0.02) for (let x = 9; x <= 11; x += 0.03) {
      lat.push(y);
      lon.push(x);
    }
    return { grid: { lat: Float32Array.from(lat), lon: Float32Array.from(lon), reach: ICON_REACH }, values: Uint8Array.from(lat, (y, i) => value(y, lon[i]!)) };
  };
  const inside: BBox = [9.5, 51.8, 10.5, 52.2];

  it('keeps an even field even', () => {
    const { grid, values } = cells(() => 60);
    const out = drawCells(grid, values, inside, 60, 40);
    expect(out).toHaveLength(2400);
    for (const v of out) expect(v).toBeCloseTo(60, 3);
  });

  it('puts clouds where the cells are, with north at the top', () => {
    const { grid, values } = cells((lat, lon) => (lat > 52 && lon < 10 ? 100 : 0));
    const out = drawCells(grid, values, inside, 60, 40);
    const pixel = (x: number, y: number) => out[y * 60 + x]!;
    expect(pixel(10, 5)).toBeCloseTo(100, 0);
    expect(pixel(50, 5)).toBeCloseTo(0, 0);
    expect(pixel(10, 35)).toBeCloseTo(0, 0);
  });

  it('shows the same clouds at the same place in a smaller section', () => {
    const { grid, values } = cells((lat, lon) => (Math.sin(lat * 40) + Math.sin(lon * 25) + 2) * 25);
    const wide = drawCells(grid, values, inside, 400, 270);
    const near = drawCells(grid, values, [9.9, 51.95, 10.1, 52.05], 400, 340);
    // The point 10.0° E, 52.0° N is the centre of both.
    expect(Math.abs(near[170 * 400 + 200]! - wide[Math.round(270 * 0.5015) * 400 + 200]!)).toBeLessThan(3);
  });

  it('is empty outside the model area and ignores cells without a value', () => {
    const { grid, values } = cells(() => 60);
    const out = drawCells(grid, values, [10.5, 51.8, 11.5, 52.2], 60, 40);
    expect(out[20 * 60 + 5]).toBeCloseTo(60, 3);
    expect(out[20 * 60 + 55]).toBeNull();
    expect(drawCells(grid, values.fill(NO_VALUE), inside, 6, 4).every((v) => v === null)).toBe(true);
  });
});
