/**
 * Solar position after the NOAA Solar Calculator (Meeus, "Astronomical Algorithms").
 * Accuracy is roughly ±0.01° in elevation for the years 1800–2100, which is far better than
 * needed for hourly clear-sky irradiance.
 *
 * All times are Unix seconds (UTC). Angles in degrees unless noted.
 */

const DEG = Math.PI / 180;
const RAD = 180 / Math.PI;

export interface SolarPosition {
  /** Geometric elevation above the horizon, without refraction (deg). */
  elevation: number;
  /** Apparent elevation including atmospheric refraction (deg). */
  apparentElevation: number;
  /** Apparent zenith angle = 90° − apparent elevation (deg). */
  apparentZenith: number;
  /** Azimuth clockwise from north (deg). */
  azimuth: number;
  /** Solar declination (deg). */
  declination: number;
  /** Equation of time (minutes). */
  equationOfTime: number;
  /** Sun–earth distance in astronomical units. */
  radiusVector: number;
}

function mod(a: number, n: number): number {
  return ((a % n) + n) % n;
}

export function julianDay(unixSeconds: number): number {
  return unixSeconds / 86400 + 2440587.5;
}

export function solarPosition(unixSeconds: number, latitude: number, longitude: number): SolarPosition {
  const jd = julianDay(unixSeconds);
  const jc = (jd - 2451545) / 36525;

  const l0 = mod(280.46646 + jc * (36000.76983 + jc * 0.0003032), 360);
  const m = 357.52911 + jc * (35999.05029 - 0.0001537 * jc);
  const e = 0.016708634 - jc * (0.000042037 + 0.0000001267 * jc);
  const c =
    Math.sin(m * DEG) * (1.914602 - jc * (0.004817 + 0.000014 * jc)) +
    Math.sin(2 * m * DEG) * (0.019993 - 0.000101 * jc) +
    Math.sin(3 * m * DEG) * 0.000289;
  const trueLong = l0 + c;
  const trueAnom = m + c;
  const radiusVector = (1.000001018 * (1 - e * e)) / (1 + e * Math.cos(trueAnom * DEG));
  const omega = 125.04 - 1934.136 * jc;
  const appLong = trueLong - 0.00569 - 0.00478 * Math.sin(omega * DEG);
  const meanObliq = 23 + (26 + (21.448 - jc * (46.815 + jc * (0.00059 - jc * 0.001813))) / 60) / 60;
  const obliq = meanObliq + 0.00256 * Math.cos(omega * DEG);
  const declination = Math.asin(Math.sin(obliq * DEG) * Math.sin(appLong * DEG)) * RAD;

  const y = Math.tan((obliq / 2) * DEG) ** 2;
  const equationOfTime =
    4 *
    RAD *
    (y * Math.sin(2 * l0 * DEG) -
      2 * e * Math.sin(m * DEG) +
      4 * e * y * Math.sin(m * DEG) * Math.cos(2 * l0 * DEG) -
      0.5 * y * y * Math.sin(4 * l0 * DEG) -
      1.25 * e * e * Math.sin(2 * m * DEG));

  const minutesUtc = mod(unixSeconds / 60, 1440);
  const trueSolarTime = mod(minutesUtc + equationOfTime + 4 * longitude, 1440);
  const hourAngle = trueSolarTime / 4 < 0 ? trueSolarTime / 4 + 180 : trueSolarTime / 4 - 180;

  const latR = latitude * DEG;
  const decR = declination * DEG;
  const cosZen = Math.min(
    1,
    Math.max(-1, Math.sin(latR) * Math.sin(decR) + Math.cos(latR) * Math.cos(decR) * Math.cos(hourAngle * DEG)),
  );
  const zenith = Math.acos(cosZen) * RAD;
  const elevation = 90 - zenith;

  // NOAA refraction approximation.
  let refraction: number;
  if (elevation > 85) {
    refraction = 0;
  } else {
    const te = Math.tan(elevation * DEG);
    if (elevation > 5) {
      refraction = 58.1 / te - 0.07 / te ** 3 + 0.000086 / te ** 5;
    } else if (elevation > -0.575) {
      refraction =
        1735 + elevation * (-518.2 + elevation * (103.4 + elevation * (-12.79 + elevation * 0.711)));
    } else {
      refraction = -20.772 / te;
    }
    refraction /= 3600;
  }
  const apparentElevation = elevation + refraction;

  // Azimuth (clockwise from north).
  const sinZen = Math.sin(zenith * DEG);
  let azimuth: number;
  if (Math.abs(sinZen) < 1e-9 || Math.abs(Math.cos(latR)) < 1e-9) {
    azimuth = 180;
  } else {
    const azDen = Math.cos(latR) * sinZen;
    const azArg = Math.min(1, Math.max(-1, (Math.sin(latR) * cosZen - Math.sin(decR)) / azDen));
    const az = Math.acos(azArg) * RAD;
    azimuth = hourAngle > 0 ? mod(az + 180, 360) : mod(540 - az, 360);
  }

  return {
    elevation,
    apparentElevation,
    apparentZenith: 90 - apparentElevation,
    azimuth,
    declination,
    equationOfTime,
    radiusVector,
  };
}

/** Extra-terrestrial normal irradiance (W/m²) for a given solar constant. */
export function extraterrestrialNormal(radiusVector: number, solarConstant = 1361): number {
  return solarConstant / (radiusVector * radiusVector);
}

/**
 * Sunrise and sunset (Unix seconds) for the solar day containing `noonGuess`, defined as the
 * moments when the geometric centre of the sun is at −0.833° (standard refraction + semi-diameter).
 * Returns null values for polar day / polar night.
 */
export function sunriseSunset(
  noonGuessUnix: number,
  latitude: number,
  longitude: number,
): { sunrise: number | null; sunset: number | null; polar: 'day' | 'night' | null } {
  const target = -0.833;
  const step = 600; // 10 min scan, then bisection
  const start = noonGuessUnix - 12 * 3600;
  const end = noonGuessUnix + 12 * 3600;
  const f = (t: number) => solarPosition(t, latitude, longitude).elevation - target;
  let sunrise: number | null = null;
  let sunset: number | null = null;
  let prevT = start;
  let prevV = f(start);
  let maxV = prevV;
  for (let t = start + step; t <= end; t += step) {
    const v = f(t);
    maxV = Math.max(maxV, v);
    if (prevV < 0 && v >= 0 && sunrise === null) sunrise = bisect(f, prevT, t);
    if (prevV >= 0 && v < 0) sunset = bisect(f, prevT, t);
    prevT = t;
    prevV = v;
  }
  let polar: 'day' | 'night' | null = null;
  if (sunrise === null && sunset === null) polar = maxV >= 0 ? 'day' : 'night';
  return { sunrise, sunset, polar };
}

function bisect(f: (t: number) => number, a: number, b: number): number {
  let fa = f(a);
  for (let i = 0; i < 30; i++) {
    const mid = (a + b) / 2;
    const fm = f(mid);
    if (Math.sign(fm) === Math.sign(fa)) {
      a = mid;
      fa = fm;
    } else {
      b = mid;
    }
    if (b - a < 1) break;
  }
  return Math.round((a + b) / 2);
}
