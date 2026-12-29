import { describe, expect, it } from 'vitest';
import { NO_VALUE } from '../domain/cellField';
import { ifsSteps } from '../domain/ifsGrid';
import { encodeCells, fieldFileUrl, ifsFiles, mixIfsCells, stepsPerUnit } from './mapFields';

const at = (iso: string) => Date.parse(iso) / 1000;

describe('files of the ICON-D2 fields', () => {
  const latest = { run: at('2026-12-27T12:00Z'), lastTime: at('2026-12-29T12:00Z') };
  const base = 'https://openmeteo.s3.amazonaws.com/data_spatial/dwd_icon_d2_native';

  it('are addressed by run and hour', () => {
    expect(fieldFileUrl(at('2026-12-28T11:00Z'), latest)).toBe(`${base}/2026/12/27/1200Z/2026-12-28T1100.om`);
    // An hour before the latest run comes from an earlier one, also across midnight.
    expect(fieldFileUrl(at('2026-12-27T00:00Z'), latest)).toBe(`${base}/2026/12/26/2100Z/2026-12-27T0000.om`);
  });

  it('end with the forecast', () => {
    expect(fieldFileUrl(at('2026-12-29T13:00Z'), latest)).toBeNull();
  });
});

describe('values of the cells', () => {
  it('keep steps of 0.05 mm, and mark cells without a value', () => {
    const mm = [0, 0.1, 0.067, 12.5, 60, NaN];
    const cells = encodeCells(mm, 'precipitation');
    expect([...cells]).toEqual([0, 2, 1, 250, 254, NO_VALUE]);
    expect(cells[3]! / stepsPerUnit('precipitation')).toBe(12.5);
  });

  it('keep clouds in whole percent', () => {
    expect([...encodeCells([0, 49.6, 100.2, NaN], 'cloud_cover_low')]).toEqual([0, 50, 100, NO_VALUE]);
  });
});

describe('files of the IFS fields', () => {
  const latest = { run: at('2026-12-28T00:00Z'), lastTime: at('2027-01-12T00:00Z') };
  const base = 'https://openmeteo.s3.amazonaws.com/data_spatial/ecmwf_ifs/2026/12/28/0000Z';
  const steps = ifsSteps(at('2027-01-01T11:00Z'), latest)!;

  it('are blended for clouds', () => {
    const files = ifsFiles('cloud_cover', steps);
    expect(files.map((f) => f.url)).toEqual([`${base}/2027-01-01T0900.om`, `${base}/2027-01-01T1200.om`]);
    const cells = mixIfsCells('cloud_cover', [Float32Array.of(0, 90, NaN), Float32Array.of(60, 90, 50)], files.map((f) => f.share));
    expect([...cells]).toEqual([40, 90, NO_VALUE]);
  });

  it('give the mean amount per hour for rain', () => {
    const files = ifsFiles('precipitation', steps);
    expect(files.map((f) => f.url)).toEqual([`${base}/2027-01-01T1200.om`]);
    expect([...mixIfsCells('precipitation', [Float32Array.of(6, 0)], files.map((f) => f.share))]).toEqual([40, 0]);
  });
});
