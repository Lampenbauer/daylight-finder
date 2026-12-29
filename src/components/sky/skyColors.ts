/**
 * Colours of light. The sky behind the headline and every score mark are derived from the forecast,
 * so "bright" always looks bright: the ramp runs from slate grey to sunlight and gets lighter with
 * every step, in both themes. Yellow is reserved for light; controls never use it.
 */
import type { HourSlot } from '../../domain/types';

/** Score categories from very gloomy to excellent; mirrored as --s1 … --s5 in styles/index.css. */
export const LIGHT_RAMP = ['#8494a8', '#a3b0bd', '#c1c7c2', '#eccf7c', '#ffd21f'] as const;
/** Text on every step of the ramp. */
export const LIGHT_INK = '#12203a';

export interface SkyColors {
  top: string;
  horizon: string;
  /** Text colour with at least 4.5:1 against both ends of the gradient. */
  ink: string;
}

type RGB = [number, number, number];

function rgb(hex: string): RGB {
  const n = parseInt(hex.slice(1), 16);
  return [n >> 16, (n >> 8) & 255, n & 255];
}

const hex = (c: RGB) => `#${c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;

export function mix(a: string, b: string, t: number): string {
  const x = rgb(a);
  const y = rgb(b);
  const f = Math.max(0, Math.min(1, t));
  return hex([x[0] + (y[0] - x[0]) * f, x[1] + (y[1] - x[1]) * f, x[2] + (y[2] - x[2]) * f]);
}

/** Interpolates evenly spaced colour stops; `t` runs from 0 to 1. */
function along(stops: readonly string[], t: number): string {
  const x = Math.max(0, Math.min(1, t)) * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(x));
  return mix(stops[i]!, stops[i + 1]!, x - i);
}

/** Continuous version of the score ramp: the category colours sit at scores 10, 30, 50, 70 and 90. */
export function lightColor(score: number | null): string {
  return score === null ? LIGHT_RAMP[0] : along(LIGHT_RAMP, (score - 10) / 80);
}

const INK = LIGHT_INK;
const WHITE = '#ffffff';

const NIGHT: SkyColors = { top: '#0e1830', horizon: '#1d2d4e', ink: WHITE };
const DUSK: SkyColors = { top: '#1e2f54', horizon: '#5f5f80', ink: WHITE };

/** Sky by score 0, 25, 50, 75, 100. The dark theme shows the same sky dimmed, as through sunglasses. */
const DAY = {
  light: {
    top: ['#8595a7', '#98a6b4', '#b3c1cd', '#a9cfea', '#86c5f2'],
    horizon: ['#a4b0bc', '#b6c1cb', '#d3dde4', '#e1eef5', '#e6f3fa'],
    warm: '#fbe7b2',
    ink: INK,
  },
  dark: {
    top: ['#1c2737', '#233246', '#2a3f58', '#244f7a', '#1f5f97'],
    horizon: ['#2b3849', '#354659', '#3f566e', '#3d6787', '#3a779f'],
    warm: '#6b5c40',
    ink: WHITE,
  },
};

/** Share of the global radiation that arrives directly from the sun (0…1). */
export function directShare(slot: HourSlot): number {
  const direct = slot.consensus.direct?.value ?? 0;
  const total = direct + (slot.consensus.diffuse?.value ?? 0);
  return total > 0 ? Math.max(0, Math.min(1, direct / total)) : 0;
}

/** The sky of one hour. Without an hour (still loading) it is night. */
export function skyColors(slot: HourSlot | null, theme: 'light' | 'dark'): SkyColors {
  if (!slot || slot.sun.maxElevation < -6) return NIGHT;
  if (slot.sun.upFraction === 0 || (slot.score === null && slot.sun.meanElevation < 5)) return DUSK;
  const d = DAY[theme];
  // Daylight without radiation data is drawn as a neutral grey sky.
  const t = (slot.score ?? 40) / 100;
  // A low sun that really shines warms the horizon.
  const low = Math.max(0, 1 - slot.sun.meanElevation / 35);
  const warmth = slot.score === null ? 0 : 0.6 * directShare(slot) * low;
  return { top: along(d.top, t), horizon: mix(along(d.horizon, t), d.warm, warmth), ink: d.ink };
}

/** WCAG contrast ratio of two hex colours. */
export function contrast(a: string, b: string): number {
  const lum = (h: string) => {
    const [r, g, bl] = rgb(h).map((v) => {
      const c = v / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    }) as RGB;
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const x = lum(a);
  const y = lum(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
