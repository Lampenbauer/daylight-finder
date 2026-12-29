/**
 * In the recorded weather it gets bright after two days. Some tests need a longer wait, so this
 * dims those two bright days (31 December and 1 January). The next bright spell is then on Sunday,
 * 3 January, beyond a horizon of four days.
 */
const FROM = Date.parse('2026-12-30T23:00:00Z') / 1000;
const TO = Date.parse('2027-01-01T23:00:00Z') / 1000;
const LIGHT = /^(shortwave|direct|diffuse)_radiation|^direct_normal_irradiance$|^sunshine_duration$/;

export type Hourly = Record<string, Array<number | null>>;

export function dimBrightDays(hourly: Hourly): Hourly {
  const time = hourly.time!;
  const dim = (values: Array<number | null>) =>
    values.map((v, i) => (v !== null && time[i]! > FROM && time[i]! <= TO ? v * 0.3 : v));
  return Object.fromEntries(Object.entries(hourly).map(([key, values]) => [key, LIGHT.test(key) ? dim(values) : values]));
}
