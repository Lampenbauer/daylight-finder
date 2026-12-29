import { describe, expect, it } from 'vitest';
import {
  addDays,
  localDateKey,
  localDayLengthHours,
  localParts,
  startOfLocalDay,
  utcOffsetMinutes,
  zonedTimeToUnix,
} from './time';

const unix = (iso: string) => Date.parse(iso) / 1000;

describe('time zone helpers', () => {
  it('handles Europe/Berlin offsets in winter and summer', () => {
    expect(utcOffsetMinutes(unix('2026-12-04T12:00:00Z'), 'Europe/Berlin')).toBe(60);
    expect(utcOffsetMinutes(unix('2026-07-04T12:00:00Z'), 'Europe/Berlin')).toBe(120);
  });

  it('has 23 hours on the spring-forward day and 25 on the fall-back day (Berlin 2026)', () => {
    expect(localDayLengthHours('2026-03-29', 'Europe/Berlin')).toBe(23);
    expect(localDayLengthHours('2026-10-25', 'Europe/Berlin')).toBe(25);
    expect(localDayLengthHours('2026-12-04', 'Europe/Berlin')).toBe(24);
  });

  it('local midnight is correct across DST', () => {
    expect(startOfLocalDay('2026-03-29', 'Europe/Berlin')).toBe(unix('2026-03-28T23:00:00Z'));
    expect(startOfLocalDay('2026-03-30', 'Europe/Berlin')).toBe(unix('2026-03-29T22:00:00Z'));
    expect(startOfLocalDay('2026-10-26', 'Europe/Berlin')).toBe(unix('2026-10-25T23:00:00Z'));
  });

  it('resolves ambiguous fall-back times to the earlier instant and gaps forward', () => {
    // 02:30 occurs twice on 2026-10-25 in Berlin: first at 00:30Z (CEST), then at 01:30Z (CET).
    expect(zonedTimeToUnix('2026-10-25', 2, 30, 'Europe/Berlin')).toBe(unix('2026-10-25T00:30:00Z'));
    // 02:30 does not exist on 2026-03-29.
    const gap = zonedTimeToUnix('2026-03-29', 2, 30, 'Europe/Berlin');
    expect(localParts(gap, 'Europe/Berlin').hour).toBe(3);
  });

  it('groups hours into local dates (southern hemisphere, date line)', () => {
    // Auckland is UTC+13 in December.
    expect(localDateKey(unix('2026-12-04T11:30:00Z'), 'Pacific/Auckland')).toBe('2026-12-05');
    expect(localDateKey(unix('2026-12-04T10:30:00Z'), 'Pacific/Auckland')).toBe('2026-12-04');
    expect(localDayLengthHours('2026-04-05', 'Pacific/Auckland')).toBe(25);
  });

  it('adds calendar days', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });
});
