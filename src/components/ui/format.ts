import type { I18n } from '../../i18n';
import { RAIN_MIN } from '../../domain/precip';
import type { DayPrecip, DaySummary } from '../../domain/types';
import type { TempUnit } from '../../state/settings';

export const DASH = '–';

export function fmtGhi(i: I18n, v: number | null | undefined): string {
  return v === null || v === undefined || !Number.isFinite(v) ? DASH : `${i.num(Math.round(v))} W/m²`;
}

/** Daily irradiation in kWh/m² from Wh/m². */
export function fmtIrradiation(i: I18n, wh: number | null | undefined): string {
  if (wh === null || wh === undefined) return DASH;
  const kwh = wh / 1000;
  return `${i.num(kwh, kwh < 10 ? 2 : 1)} kWh/m²`;
}

export function fmtHours(i: I18n, h: number | null | undefined, digits = 1): string {
  if (h === null || h === undefined) return DASH;
  return `${i.num(h, digits)} h`;
}

export function fmtPct(i: I18n, v: number | null | undefined): string {
  return v === null || v === undefined ? DASH : `${i.num(Math.round(v))} %`;
}

export function fmtMm(i: I18n, mm: number | null | undefined): string {
  return mm === null || mm === undefined ? DASH : `${i.num(mm, 1)} mm`;
}

/** Range of the models: "0.3–6.0 mm". */
export function fmtMmRange(i: I18n, r: { min: number; max: number }): string {
  return `${i.num(r.min, 1)}–${fmtMm(i, r.max)}`;
}

/** Precipitation of a day in words: "2.4 mm rain" or "dry". */
export function fmtRain(i: I18n, p: DayPrecip): string {
  if (p.value < RAIN_MIN) return i.t('rain.dry');
  return `${fmtMm(i, p.value)} ${i.t(p.snow ? 'rain.snow' : 'rain.rain')}`;
}

/** Amount and highest chance of a day: "2.4 mm / 60 %". */
export function fmtDayRain(i: I18n, d: DaySummary): string {
  if (!d.precip && d.precipProbMax === null) return DASH;
  return `${fmtMm(i, d.precip?.value)} / ${fmtPct(i, d.precipProbMax)}`;
}

export function toUnit(c: number, unit: TempUnit): number {
  return unit === 'f' ? c * 1.8 + 32 : c;
}

export function fmtTemp(i: I18n, c: number | null | undefined, unit: TempUnit): string {
  if (c === null || c === undefined) return DASH;
  return `${i.num(Math.round(toUnit(c, unit)))}°`;
}

export function fmtTempUnit(i: I18n, c: number | null | undefined, unit: TempUnit): string {
  if (c === null || c === undefined) return DASH;
  return `${i.num(toUnit(c, unit), 1)} °${unit === 'f' ? 'F' : 'C'}`;
}

export function fmtVisibility(i: I18n, m: number | null | undefined): string {
  if (m === null || m === undefined) return DASH;
  if (m < 1000) return `${i.num(Math.round(m / 10) * 10)} m`;
  const km = m / 1000;
  return `${i.num(km, km < 10 ? 1 : 0)} km`;
}

export function fmtCsi(i: I18n, v: number | null | undefined): string {
  return v === null || v === undefined ? DASH : i.num(v, 2);
}

export function fmtMinutes(i: I18n, seconds: number | null | undefined): string {
  return seconds === null || seconds === undefined ? DASH : `${i.num(Math.round(seconds / 60))} min`;
}

export function fmtWind(i: I18n, kmh: number | null | undefined): string {
  return kmh === null || kmh === undefined ? DASH : `${i.num(Math.round(kmh))} km/h`;
}

/** Eight-point compass label for the direction the wind comes from. */
export function fmtCompass(i: I18n, deg: number | null | undefined): string {
  if (deg === null || deg === undefined) return DASH;
  return i.t('wind.compass').split(' ')[Math.round(deg / 45) % 8]!;
}

/** "SW 23 / 41 km/h": direction, speed and gusts, leaving out what is missing. */
export function fmtWindGusts(
  i: I18n,
  deg: number | null | undefined,
  kmh: number | null | undefined,
  gusts: number | null | undefined,
): string {
  if (kmh === null || kmh === undefined) return DASH;
  const dir = deg === null || deg === undefined ? '' : `${fmtCompass(i, deg)} `;
  const gust = gusts === null || gusts === undefined ? '' : ` / ${i.num(Math.round(gusts))}`;
  return `${dir}${i.num(Math.round(kmh))}${gust} km/h`;
}

export function fmtNum(i: I18n, v: number | null | undefined, digits = 0, unit = ''): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return DASH;
  return `${i.num(v, digits)}${unit ? ` ${unit}` : ''}`;
}
