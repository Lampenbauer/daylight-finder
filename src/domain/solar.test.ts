import { describe, expect, it } from 'vitest';
import { solarPosition, sunriseSunset, extraterrestrialNormal } from './solar';

// Reference values generated with pvlib-python 0.16.1 (NREL SPA, `nrel_numpy`).
const REF = [
  { name: 'berlin winter noon', lat: 52.52, lon: 13.41, time: '2026-12-21T11:15:00Z', elevation: 14.005567, apparentElevation: 14.070548, azimuth: 182.503676, eot: 1.954289 },
  { name: 'berlin summer noon', lat: 52.52, lon: 13.41, time: '2026-06-21T11:15:00Z', elevation: 60.887546, apparentElevation: 60.896874, azimuth: 183.22113, eot: -1.807192 },
  { name: 'berlin equinox morning', lat: 52.52, lon: 13.41, time: '2026-03-20T07:00:00Z', elevation: 15.666172, apparentElevation: 15.724345, azimuth: 111.692169, eot: -7.494376 },
  { name: 'equator noon', lat: 0, lon: 0, time: '2026-03-20T12:00:00Z', elevation: 88.140271, apparentElevation: 88.140788, azimuth: 91.40018, eot: -7.433103 },
  { name: 'denver afternoon', lat: 39.74, lon: -104.99, time: '2026-07-04T21:30:00Z', elevation: 54.934648, apparentElevation: 54.944374, azimuth: 252.126049, eot: -4.512267 },
  { name: 'sydney morning', lat: -33.87, lon: 151.21, time: '2026-01-10T22:00:00Z', elevation: 35.762618, apparentElevation: 35.785832, azimuth: 93.951406, eot: -7.669697 },
  { name: 'tromsø polar night', lat: 69.65, lon: 18.96, time: '2026-12-21T11:00:00Z', elevation: -3.144439, apparentElevation: -3.144439, azimuth: 184.087501, eot: 1.959448 },
];

const unix = (iso: string) => Date.parse(iso) / 1000;

describe('solarPosition (NOAA) against pvlib NREL SPA', () => {
  for (const r of REF) {
    it(r.name, () => {
      const p = solarPosition(unix(r.time), r.lat, r.lon);
      expect(p.elevation).toBeCloseTo(r.elevation, 1);
      expect(Math.abs(p.elevation - r.elevation)).toBeLessThan(0.03);
      expect(Math.abs(p.equationOfTime - r.eot)).toBeLessThan(0.05);
      // Azimuth near the zenith is ill-conditioned; only check it when the sun is not overhead.
      if (r.elevation < 85) expect(Math.abs(p.azimuth - r.azimuth)).toBeLessThan(0.1);
      if (r.elevation > 1) expect(Math.abs(p.apparentElevation - r.apparentElevation)).toBeLessThan(0.04);
    });
  }

  it('extra-terrestrial irradiance follows the inverse-square law', () => {
    const jan = solarPosition(unix('2026-01-03T12:00:00Z'), 0, 0);
    const jul = solarPosition(unix('2026-07-04T12:00:00Z'), 0, 0);
    expect(extraterrestrialNormal(jan.radiusVector)).toBeGreaterThan(1400);
    expect(extraterrestrialNormal(jul.radiusVector)).toBeLessThan(1320);
  });
});

describe('sunriseSunset', () => {
  it('Berlin on the winter solstice matches NREL SPA (pvlib)', () => {
    const { sunrise, sunset, polar } = sunriseSunset(unix('2026-12-21T11:15:00Z'), 52.52, 13.41);
    expect(polar).toBeNull();
    // pvlib sun_rise_set_transit_spa: sunrise 08:14:52, sunset 15:53:56 CET.
    expect(Math.abs(sunrise! - unix('2026-12-21T07:14:52Z'))).toBeLessThan(60);
    expect(Math.abs(sunset! - unix('2026-12-21T14:53:56Z'))).toBeLessThan(60);
  });

  it('detects polar night and polar day', () => {
    expect(sunriseSunset(unix('2026-12-21T11:00:00Z'), 78.22, 15.65).polar).toBe('night');
    expect(sunriseSunset(unix('2026-06-21T11:00:00Z'), 78.22, 15.65).polar).toBe('day');
  });
});
