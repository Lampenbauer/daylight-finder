import { describe, expect, it } from 'vitest';
import { clearSkyInstant, clearSkyInterval, haurwitz, ineichen, DEFAULT_CLEAR_SKY, PEREZ_MAX_AIRMASS, relativeAirmassKastenYoung } from './clearSky';

// Reference values: pvlib-python 0.16.1 `clearsky.ineichen(apparent_zenith, airmass_absolute(kastenyoung1989),
// linke_turbidity=3, altitude, dni_extra=1361/R², perez_enhancement=True)` and `clearsky.haurwitz`. All air masses
// are below PEREZ_MAX_AIRMASS, so the limit does not matter here.
const REF = [
  { name: 'berlin winter noon', lat: 52.52, lon: 13.41, alt: 38, time: '2026-12-21T11:15:00Z', zen: 75.929452, dniExtra: 1406.307178, ghi: 209.022736, dni: 563.257639, dhi: 72.085549, haurwitz: 209.421447 },
  { name: 'berlin summer noon', lat: 52.52, lon: 13.41, alt: 38, time: '2026-06-21T11:15:00Z', zen: 29.103126, dniExtra: 1317.948697, ghi: 886.987073, dni: 888.787352, dhi: 110.412957, haurwitz: 896.729569 },
  { name: 'berlin equinox morning', lat: 52.52, lon: 13.41, alt: 38, time: '2026-03-20T07:00:00Z', zen: 74.275655, dniExtra: 1372.425158, ghi: 233.458358, dni: 591.102801, dhi: 73.263901, haurwitz: 239.353016 },
  { name: 'equator noon', lat: 0, lon: 0, alt: 0, time: '2026-03-20T12:00:00Z', zen: 1.859212, dniExtra: 1372.266357, ghi: 1070.634051, dni: 947.879248, dhi: 123.253799, haurwitz: 1034.514975 },
  { name: 'denver afternoon', lat: 39.74, lon: -104.99, alt: 1609, time: '2026-07-04T21:30:00Z', zen: 35.055626, dniExtra: 1316.819625, ghi: 899.075639, dni: 948.681241, dhi: 122.49011, haurwitz: 836.314565 },
  { name: 'sydney morning', lat: -33.87, lon: 151.21, alt: 30, time: '2026-01-10T22:00:00Z', zen: 54.214168, dniExtra: 1407.153688, ghi: 601.232193, dni: 857.459851, dhi: 99.826459, haurwitz: 580.442243 },
];

const unix = (iso: string) => Date.parse(iso) / 1000;

describe('Ineichen–Perez clear-sky model', () => {
  for (const r of REF) {
    it(`matches pvlib for identical inputs: ${r.name}`, () => {
      const cs = ineichen(r.zen, r.alt, 3, r.dniExtra);
      expect(cs.ghi).toBeCloseTo(r.ghi, 3);
      expect(cs.dni).toBeCloseTo(r.dni, 3);
      expect(cs.dhi).toBeCloseTo(r.dhi, 3);
      expect(haurwitz(r.zen).ghi).toBeCloseTo(r.haurwitz, 3);
    });

    it(`end-to-end (own solar position) within 1.5 %: ${r.name}`, () => {
      const cs = clearSkyInstant(unix(r.time), r.lat, r.lon, r.alt);
      expect(Math.abs(cs.ghi - r.ghi) / r.ghi).toBeLessThan(0.015);
    });
  }

  it('returns zeros at night', () => {
    const cs = clearSkyInstant(unix('2026-12-21T11:00:00Z'), 69.65, 18.96, 10);
    expect(cs).toMatchObject({ ghi: 0, dni: 0, dhi: 0 });
  });

  it('higher turbidity lowers clear-sky GHI', () => {
    const clean = ineichen(40, 0, 2, 1361).ghi;
    const hazy = ineichen(40, 0, 5, 1361).ghi;
    expect(hazy).toBeLessThan(clean);
  });
});

describe('low sun', () => {
  // Clear-sky radiation (W/m², preceding-hour mean) derived by the DWD from satellite data, from Open-Meteo's satellite
  // API (`dwd_sis_europe_africa_v4`, `shortwave_radiation_clear_sky`) for 2026-12-12: hours (end, UTC) with a sun
  // between 3° and 15°.
  const DWD = [
    { place: 'Hamar', lat: 60.794, lon: 11.068, alt: 134, hours: { 10: 41.3, 11: 77.0, 12: 81.3, 13: 56.3 } },
    { place: 'Rostock', lat: 54.085, lon: 12.132, alt: 17, hours: { 9: 77.3, 10: 149.3, 11: 191.7, 12: 194.5, 13: 158.0, 14: 88.5 } },
    { place: 'Rome', lat: 41.9, lon: 12.5, alt: 58, hours: { 8: 114.7, 15: 127.5 } },
  ];
  for (const { place, lat, lon, alt, hours } of DWD) {
    it(`agrees with satellite-based values within 15 %: ${place}`, () => {
      for (const [hour, ghi] of Object.entries(hours)) {
        const s = clearSkyInterval(unix(`2026-12-12T${hour.padStart(2, '0')}:00:00Z`), 3600, lat, lon, alt);
        expect(s.meanElevation).toBeGreaterThan(3);
        expect(s.meanElevation).toBeLessThan(15);
        expect(Math.abs(s.clearSky.ghi / ghi - 1), `${place}, ${hour} UTC`).toBeLessThan(0.15);
      }
    });
  }

  it('grows steadily with the height of the sun, also where the Perez term is limited', () => {
    const zeniths = Array.from({ length: 891 }, (_, i) => 89.9 - i / 10);
    const airmass = zeniths.map(relativeAirmassKastenYoung);
    expect(airmass[0]).toBeGreaterThan(PEREZ_MAX_AIRMASS);
    const values = zeniths.map((z) => ineichen(z, 0, 3, 1361));
    for (let i = 1; i < values.length; i++) {
      expect(values[i]!.ghi).toBeGreaterThan(values[i - 1]!.ghi);
      expect(values[i]!.ghi - values[i - 1]!.ghi).toBeLessThan(5);
    }
    for (const [i, v] of values.entries()) {
      // Never more than arrives above the atmosphere, and never less diffuse light than none.
      expect(v.ghi).toBeLessThan(1361 * Math.cos((zeniths[i]! * Math.PI) / 180));
      expect(v.dhi).toBeGreaterThanOrEqual(0);
    }
  });
});

describe('clearSkyInterval (preceding-hour mean)', () => {
  it('reproduces the Open-Meteo top-of-atmosphere radiation for Berlin, 2026-12-29 11–12 UTC', () => {
    // Open-Meteo `terrestrial_radiation` (preceding-hour mean, solar constant 1367.7 W/m²) for the
    // DWD ICON-D2 grid cell 52.5126 N / 13.4195 E, slot ending 2026-12-29T12:00Z: 343.0 W/m².
    const s = clearSkyInterval(unix('2026-12-29T12:00:00Z'), 3600, 52.512604, 13.419517, 38, {
      ...DEFAULT_CLEAR_SKY,
      solarConstant: 1367.7,
    });
    expect(Math.abs(s.toaHorizontal - 343.0) / 343.0).toBeLessThan(0.01);
  });

  it('averages over the interval rather than sampling the end point', () => {
    // Slot 05:00–06:00 UTC around sunrise in Berlin (March): the end-point value is clearly higher than the mean.
    const end = unix('2026-03-20T06:00:00Z');
    const mean = clearSkyInterval(end, 3600, 52.52, 13.41, 38).clearSky.ghi;
    const atEnd = clearSkyInstant(end, 52.52, 13.41, 38).ghi;
    expect(mean).toBeLessThan(atEnd);
    expect(mean).toBeGreaterThan(0);
  });

  it('reports sun-up fraction and elevation statistics', () => {
    const s = clearSkyInterval(unix('2026-12-21T12:00:00Z'), 3600, 52.52, 13.41, 38);
    expect(s.sunUpFraction).toBe(1);
    expect(s.meanElevation).toBeGreaterThan(10);
    expect(s.maxElevation).toBeGreaterThanOrEqual(s.meanElevation);
  });
});
