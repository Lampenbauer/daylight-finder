/**
 * Clear-sky irradiance models.
 *
 * - Ineichen & Perez (2002), "A new airmass independent formulation for the Linke turbidity
 *   coefficient", Solar Energy 73(3). Implemented after pvlib-python `clearsky.ineichen`
 *   with `perez_enhancement=True`, but with that term limited (see `PEREZ_MAX_AIRMASS`).
 * - Haurwitz (1945/1946), GHI only, depends solely on the solar zenith angle.
 *
 * Open-Meteo radiation values are means over the *preceding hour*, so the clear-sky reference
 * must be averaged over the same interval (see `clearSkyInterval`).
 */
import { extraterrestrialNormal, solarPosition } from './solar';

const DEG = Math.PI / 180;

export interface ClearSkyIrradiance {
  ghi: number;
  dni: number;
  dhi: number;
}

export type ClearSkyModel = 'ineichen' | 'haurwitz';

export interface ClearSkyOptions {
  model: ClearSkyModel;
  /** Linke turbidity factor (air mass 2). Typical: 2 (very clean) … 3 (rural mid-latitude) … 5+ (hazy). */
  linkeTurbidity: number;
  /** Solar constant used for the extra-terrestrial irradiance (W/m²). */
  solarConstant: number;
  /** Number of sub-samples used to average over an interval. */
  subSamples: number;
}

export const DEFAULT_CLEAR_SKY: ClearSkyOptions = {
  model: 'ineichen',
  linkeTurbidity: 3.0,
  solarConstant: 1361,
  subSamples: 12,
};

/** Kasten & Young (1989) relative optical air mass for an apparent zenith angle in degrees. */
export function relativeAirmassKastenYoung(apparentZenith: number): number {
  if (apparentZenith >= 90) return Number.NaN;
  return 1 / (Math.cos(apparentZenith * DEG) + 0.50572 * (6.07995 + (90 - apparentZenith)) ** -1.6364);
}

/** Standard-atmosphere pressure (Pa) for an altitude in metres (pvlib `alt2pres`). */
export function altitudeToPressure(altitude: number): number {
  return 100 * ((44331.514 - altitude) / 11880.516) ** (1 / 0.1902632);
}

/**
 * The Perez term exp(0.01·AM^1.8) of the GHI formula hardly matters under a high sun. Without it, the light of
 * a low sun is far too weak: by about 30 % at 5–7° elevation. The term grows without bounds towards the horizon,
 * so it is held constant beyond this absolute air mass (about 5° elevation). The limit was chosen by comparison
 * with satellite-based clear-sky radiation of the DWD, see section 4 of docs/METHODOLOGY.md.
 */
export const PEREZ_MAX_AIRMASS = 10;

/** Ineichen–Perez clear-sky GHI/DNI/DHI for a single instant. */
export function ineichen(
  apparentZenith: number,
  altitude: number,
  linkeTurbidity: number,
  dniExtra: number,
): ClearSkyIrradiance {
  const cosZ = Math.max(Math.cos(apparentZenith * DEG), 0);
  if (cosZ <= 0 || apparentZenith >= 90) return { ghi: 0, dni: 0, dhi: 0 };
  const amRel = relativeAirmassKastenYoung(apparentZenith);
  const amAbs = (amRel * altitudeToPressure(altitude)) / 101325;
  const tl = linkeTurbidity;

  const fh1 = Math.exp(-altitude / 8000);
  const fh2 = Math.exp(-altitude / 1250);
  const cg1 = 5.09e-5 * altitude + 0.868;
  const cg2 = 3.92e-5 * altitude + 0.0387;

  const perez = Math.exp(0.01 * Math.min(amAbs, PEREZ_MAX_AIRMASS) ** 1.8);
  const ghi = cg1 * dniExtra * cosZ * Math.max(Math.exp(-cg2 * amAbs * (fh1 + fh2 * (tl - 1))), 0) * perez;

  const b = 0.664 + 0.163 / fh1;
  const bnci = dniExtra * Math.max(b * Math.exp(-0.09 * amAbs * (tl - 1)), 0);
  const bnci2 = ghi * Math.min(Math.max((1 - (0.1 - 0.2 * Math.exp(-tl)) / (0.1 + 0.882 / fh1)) / cosZ, 0), 1e20);
  const dni = Math.min(bnci, bnci2);
  const dhi = ghi - dni * cosZ;
  return { ghi, dni, dhi };
}

/** Haurwitz clear-sky GHI (no DNI/DHI split; those are returned as NaN). */
export function haurwitz(apparentZenith: number): ClearSkyIrradiance {
  const cosZ = Math.cos(apparentZenith * DEG);
  if (cosZ <= 0) return { ghi: 0, dni: Number.NaN, dhi: Number.NaN };
  return { ghi: 1098 * cosZ * Math.exp(-0.059 / cosZ), dni: Number.NaN, dhi: Number.NaN };
}

export function clearSkyInstant(
  unixSeconds: number,
  latitude: number,
  longitude: number,
  altitude: number,
  options: ClearSkyOptions = DEFAULT_CLEAR_SKY,
): ClearSkyIrradiance & { apparentZenith: number; elevation: number } {
  const pos = solarPosition(unixSeconds, latitude, longitude);
  const cs =
    options.model === 'haurwitz'
      ? haurwitz(pos.apparentZenith)
      : ineichen(
          pos.apparentZenith,
          altitude,
          options.linkeTurbidity,
          extraterrestrialNormal(pos.radiusVector, options.solarConstant),
        );
  return { ...cs, apparentZenith: pos.apparentZenith, elevation: pos.elevation };
}

export interface IntervalSun {
  /** Mean clear-sky irradiance over the interval (W/m²). */
  clearSky: ClearSkyIrradiance;
  /** Mean geometric solar elevation over the interval (deg). */
  meanElevation: number;
  /** Maximum geometric solar elevation within the interval (deg). */
  maxElevation: number;
  /** Mean top-of-atmosphere irradiance on a horizontal plane (W/m²), for cross-checks. */
  toaHorizontal: number;
  /** Fraction of sub-samples with the sun above the horizon (0…1). */
  sunUpFraction: number;
}

/**
 * Average solar geometry and clear-sky irradiance over the interval (end − duration, end].
 * Uses mid-point sub-samples so the result matches a backward-averaged forecast value.
 */
export function clearSkyInterval(
  endUnix: number,
  durationSeconds: number,
  latitude: number,
  longitude: number,
  altitude: number,
  options: ClearSkyOptions = DEFAULT_CLEAR_SKY,
): IntervalSun {
  const n = Math.max(1, options.subSamples);
  let ghi = 0;
  let dni = 0;
  let dhi = 0;
  let elev = 0;
  let maxElev = -90;
  let toa = 0;
  let up = 0;
  for (let i = 0; i < n; i++) {
    const t = endUnix - durationSeconds + ((i + 0.5) * durationSeconds) / n;
    const pos = solarPosition(t, latitude, longitude);
    const e0 = extraterrestrialNormal(pos.radiusVector, options.solarConstant);
    const cs =
      options.model === 'haurwitz'
        ? haurwitz(pos.apparentZenith)
        : ineichen(pos.apparentZenith, altitude, options.linkeTurbidity, e0);
    ghi += cs.ghi;
    dni += Number.isFinite(cs.dni) ? cs.dni : 0;
    dhi += Number.isFinite(cs.dhi) ? cs.dhi : 0;
    elev += pos.elevation;
    maxElev = Math.max(maxElev, pos.elevation);
    toa += Math.max(0, Math.sin(pos.elevation * DEG)) * e0;
    if (pos.elevation > 0) up++;
  }
  const isHaurwitz = options.model === 'haurwitz';
  return {
    clearSky: {
      ghi: ghi / n,
      dni: isHaurwitz ? Number.NaN : dni / n,
      dhi: isHaurwitz ? Number.NaN : dhi / n,
    },
    meanElevation: elev / n,
    maxElevation: maxElev,
    toaHorizontal: toa / n,
    sunUpFraction: up / n,
  };
}
