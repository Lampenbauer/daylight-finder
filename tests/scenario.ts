/**
 * In the recorded weather it gets bright after two days. Some tests need a longer wait, so this
 * dims those two bright days (31 December and 1 January) and makes Sunday, 3 January, a little
 * brighter. The next bright spell is then on that Sunday, beyond a horizon of four days.
 */
const at = (iso: string) => Date.parse(iso) / 1000;
const CHANGES = [
  { from: at('2026-12-30T23:00:00Z'), to: at('2027-01-01T23:00:00Z'), factor: 0.3 },
  { from: at('2027-01-02T23:00:00Z'), to: at('2027-01-03T23:00:00Z'), factor: 1.18 },
];
const LIGHT = /^(shortwave|direct|diffuse)_radiation|^direct_normal_irradiance$|^sunshine_duration$/;

export type Hourly = Record<string, Array<number | null>>;

export function brightOnSunday(hourly: Hourly): Hourly {
  const factors = hourly.time!.map((t) => CHANGES.find((c) => t! > c.from && t! <= c.to)?.factor ?? 1);
  return Object.fromEntries(
    Object.entries(hourly).map(([key, values]) => {
      if (!LIGHT.test(key)) return [key, values];
      // No hour has more than 3600 s of sunshine.
      const max = key === 'sunshine_duration' ? 3600 : Infinity;
      return [key, values.map((v, i) => (v === null ? null : Math.min(max, v * factors[i]!)))];
    }),
  );
}
