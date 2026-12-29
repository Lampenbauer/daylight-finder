/** Small, dependency-free statistics helpers. `null` values are always ignored, never zeroed. */

export function finite(values: Array<number | null | undefined>): number[] {
  return values.filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
}

export function mean(values: number[]): number | null {
  if (values.length === 0) return null;
  return values.reduce((a, b) => a + b, 0) / values.length;
}

export function weightedMean(values: number[], weights: number[]): number | null {
  let sw = 0;
  let s = 0;
  for (let i = 0; i < values.length; i++) {
    const w = weights[i] ?? 1;
    sw += w;
    s += values[i]! * w;
  }
  return sw > 0 ? s / sw : null;
}

/** Signed angular difference a − b in degrees, in [−180, 180). */
export function angleDiff(a: number, b: number): number {
  return ((((a - b + 180) % 360) + 360) % 360) - 180;
}

/**
 * Weighted mean direction in degrees [0, 360), from the sum of unit vectors (350° and 10° give 0°).
 * Null when the directions largely cancel out, because no meaningful mean exists then.
 */
export function circularMean(degrees: number[], weights: number[] = []): number | null {
  let x = 0;
  let y = 0;
  let sw = 0;
  degrees.forEach((d, i) => {
    const w = weights[i] ?? 1;
    const r = (d * Math.PI) / 180;
    x += w * Math.cos(r);
    y += w * Math.sin(r);
    sw += w;
  });
  if (sw <= 0 || Math.hypot(x, y) / sw < 0.2) return null;
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

/** Linear-interpolated quantile (type 7, as in R / NumPy default). */
export function quantile(sorted: number[], q: number): number | null {
  if (sorted.length === 0) return null;
  if (sorted.length === 1) return sorted[0]!;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (pos - lo);
}

export function median(values: number[]): number | null {
  return quantile([...values].sort((a, b) => a - b), 0.5);
}

/** Weighted median: smallest value where the cumulative weight reaches half of the total. */
export function weightedMedian(values: number[], weights: number[]): number | null {
  if (values.length === 0) return null;
  if (weights.every((w) => w === weights[0])) return median(values);
  const pairs = values.map((v, i) => [v, weights[i] ?? 1] as const).sort((a, b) => a[0] - b[0]);
  const total = pairs.reduce((s, p) => s + p[1], 0);
  let acc = 0;
  for (let i = 0; i < pairs.length; i++) {
    acc += pairs[i]![1];
    if (acc > total / 2) return pairs[i]![0];
    if (acc === total / 2) return (pairs[i]![0] + pairs[i + 1]![0]) / 2;
  }
  return pairs[pairs.length - 1]![0];
}

/** Robust dispersion: MAD × 1.4826 for n ≥ 3, half the range for n = 2, null otherwise. */
export function robustSpread(values: number[]): number | null {
  if (values.length < 2) return null;
  if (values.length === 2) return Math.abs(values[0]! - values[1]!) / 2;
  const med = median(values)!;
  const mad = median(values.map((v) => Math.abs(v - med)))!;
  return mad * 1.4826;
}

export function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

/** Most frequent value; ties resolved towards the larger value. */
export function mode(values: number[]): number | null {
  if (values.length === 0) return null;
  const counts = new Map<number, number>();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  let best: number | null = null;
  let bestCount = -1;
  for (const [v, c] of counts) {
    if (c > bestCount || (c === bestCount && best !== null && v > best)) {
      best = v;
      bestCount = c;
    }
  }
  return best;
}
