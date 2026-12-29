import type { ScoreCategory } from '../../config/scoring';
import { SCORE_CATEGORIES, scoreCategory } from '../../config/scoring';
import type { GridLayer } from '../../domain/gridField';
import type { ChartTokens } from '../charts/theme';

export type RGBA = [number, number, number, number];

function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

function rampColor(stops: readonly string[], t: number): [number, number, number] {
  const x = Math.max(0, Math.min(1, t)) * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(x));
  const f = x - i;
  const a = hexToRgb(stops[i]!);
  const b = hexToRgb(stops[i + 1]!);
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
}

export interface LayerScale {
  kind: 'categories' | 'continuous' | 'brightness' | 'rain';
  min: number;
  max: number;
  unit: string;
  /** CSS gradient for the legend (continuous) or swatches (categories). */
  legend: string[];
  /**
   * Only for the brightness layer: `veil` is the coarse cloudiness (0…1), `cover` the cover by the
   * finer cloud fields (0…1), which replaces the veil where it is known, and `rain` the
   * precipitation (mm per hour) in front of everything.
   */
  color: (v: number, veil?: number, cover?: number | null, rain?: number | null) => RGBA;
  /** CSS gradient from a clear to an overcast sky at full brightness (brightness layer only). */
  cloudLegend?: string[];
  /** The same with the finer cloud fields. */
  fieldLegend?: string[];
  /** Colours at the amounts of `RAIN_STOPS` (brightness and rain layers). */
  rainLegend?: string[];
  digits: number;
}

const AGREEMENT_HUE = { light: '#5b3fb8', dark: '#a996f2' };

/**
 * Brightness layer: shade where it is gloomy, a warm glow where it is bright, and the bare map
 * around the pivot score. Alphas are tuned per basemap (the dark basemap needs a stronger glow).
 * Clouds make the glow paler: just as much light, but less of it straight from the sun. This even
 * veil claims nothing about single clouds. It is used where there are no finer cloud fields.
 */
const BRIGHTNESS = {
  light: { shade: '#2c3a54', glow: '#ffc800', shadeAlpha: 0.72, glowAlpha: 0.78, veil: '#e3e8ed' },
  dark: { shade: '#000000', glow: '#ffd21f', shadeAlpha: 0.6, glowAlpha: 0.85, veil: '#c3ccd6' },
};
const BRIGHTNESS_PIVOT = 45;
/** Share of the veil colour under a closed cloud cover; some yellow remains, because it is still bright. */
const VEIL_MAX = 0.85;

export function brightnessColor(score: number, mode: 'light' | 'dark', clouds = 0): RGBA {
  const b = BRIGHTNESS[mode];
  const v = Math.max(0, Math.min(100, score));
  if (v < BRIGHTNESS_PIVOT) {
    const t = (BRIGHTNESS_PIVOT - v) / BRIGHTNESS_PIVOT;
    return [...hexToRgb(b.shade), Math.round(255 * b.shadeAlpha * t)];
  }
  const t = (v - BRIGHTNESS_PIVOT) / (100 - BRIGHTNESS_PIVOT);
  const [red, green, blue] = rampColor([b.glow, b.veil], clouds * VEIL_MAX).map(Math.round) as [number, number, number];
  return [red, green, blue, Math.round(255 * b.glowAlpha * Math.pow(t, 0.85))];
}

/** Colours of closed cloud fields at scores 0 and 100: as bright as the light below them. */
const CLOUDS = {
  light: ['#7d8b9f', '#f3f5f8'],
  dark: ['#2f3949', '#aab4c0'],
};
/** The basemap stays visible even below closed clouds. */
const CLOUD_ALPHA = 0.94;

/** A colour with the given opacity (0…1) in front of another one. */
function over(front: readonly [number, number, number], opacity: number, back: RGBA): RGBA {
  const below = (back[3] / 255) * (1 - opacity);
  const alpha = opacity + below;
  if (alpha === 0) return back;
  const channel = (i: 0 | 1 | 2) => Math.round((front[i] * opacity + back[i] * below) / alpha);
  return [channel(0), channel(1), channel(2), Math.round(255 * alpha)];
}

/** Brightness with cloud fields (cover 0…1) in front of it. */
export function cloudedColor(score: number, mode: 'light' | 'dark', cover: number): RGBA {
  return over(rampColor(CLOUDS[mode], score / 100), CLOUD_ALPHA * Math.max(0, Math.min(1, cover)), brightnessColor(score, mode));
}

/** Amounts (mm per hour) with a colour of their own; in between, the scale is logarithmic. */
export const RAIN_STOPS = [0.1, 0.5, 1, 2, 5, 10] as const;
/** One blue in even steps of lightness, away from the basemap: darker in the light theme, lighter in the dark one. */
const RAIN = {
  light: ['#7fb2ee', '#5f9ce6', '#3f84da', '#2369c4', '#154f9f', '#0c3777'],
  dark: ['#2f6bb3', '#3b80cc', '#4f98e4', '#6fb0f3', '#97c8fa', '#c3e0ff'],
};
const RAIN_ALPHA = { from: 0.72, to: 0.95 };

/** Rain and snow by amount: transparent when dry, with a soft edge just below 0.1 mm per hour. */
export function rainColor(mm: number, mode: 'light' | 'dark'): RGBA {
  const last = RAIN_STOPS.length - 1;
  let at = mm >= RAIN_STOPS[last]! ? last : 0;
  for (let i = 0; i < last; i++) {
    const [a, b] = [RAIN_STOPS[i]!, RAIN_STOPS[i + 1]!];
    if (mm >= a && mm < b) at = i + Math.log(mm / a) / Math.log(b / a);
  }
  const edge = Math.max(0, Math.min(1, (mm - 0.04) / (RAIN_STOPS[0] - 0.04)));
  const [r, g, b] = rampColor(RAIN[mode], at / last).map(Math.round) as [number, number, number];
  return [r, g, b, Math.round(255 * edge * (RAIN_ALPHA.from + ((RAIN_ALPHA.to - RAIN_ALPHA.from) * at) / last))];
}

const css = ([r, g, b, a]: RGBA) => `rgba(${r},${g},${b},${(a / 255).toFixed(2)})`;

/** Colour scale per layer. Sequential layers use one hue; the score uses its ordinal ramp. */
export function layerScale(
  layer: GridLayer,
  tokens: ChartTokens,
  categories: [number, number, number, number],
  ghiMax: number,
): LayerScale {
  const amber = tokens.score;
  switch (layer) {
    case 'brightness':
      return {
        kind: 'brightness',
        min: 0,
        max: 100,
        unit: '',
        legend: [0, 20, BRIGHTNESS_PIVOT, 70, 100].map((v) => css(brightnessColor(v, tokens.mode))),
        digits: 0,
        color: (v, veil, cover, rain) => {
          const sky = cover == null ? brightnessColor(v, tokens.mode, veil) : cloudedColor(v, tokens.mode, cover);
          if (!rain) return sky;
          const [r, g, b, a] = rainColor(rain, tokens.mode);
          return over([r, g, b], a / 255, sky);
        },
        rainLegend: RAIN_STOPS.map((mm) => css(rainColor(mm, tokens.mode))),
        cloudLegend: [0, 0.5, 1].map((c) => css(brightnessColor(100, tokens.mode, c))),
        fieldLegend: [0, 0.5, 1].map((c) => css(cloudedColor(100, tokens.mode, c))),
      };
    case 'score':
      return {
        kind: 'categories',
        min: 0,
        max: 100,
        unit: '',
        legend: [...amber],
        digits: 0,
        color: (v) => {
          const c = scoreCategory(Math.round(v), categories) as ScoreCategory;
          const [r, g, b] = hexToRgb(amber[SCORE_CATEGORIES.indexOf(c)]!);
          return [r, g, b, 235];
        },
      };
    case 'ghi':
    case 'csi':
    case 'sunshine': {
      const max = layer === 'ghi' ? ghiMax : layer === 'csi' ? 1 : 60;
      return {
        kind: 'continuous',
        min: 0,
        max,
        unit: layer === 'ghi' ? 'W/m²' : layer === 'sunshine' ? 'min' : '',
        legend: [...amber],
        digits: layer === 'csi' ? 1 : 0,
        color: (v) => {
          const [r, g, b] = rampColor(amber, v / max);
          return [r, g, b, 235];
        },
      };
    }
    case 'cloud':
    case 'cloudLow':
    case 'cloudMid':
    case 'cloudHigh':
    case 'fog': {
      const [r, g, b] = hexToRgb(tokens.cloud);
      return {
        kind: 'continuous',
        min: 0,
        max: 100,
        unit: '%',
        legend: [`rgba(${r},${g},${b},0.04)`, `rgba(${r},${g},${b},0.92)`],
        digits: 0,
        color: (v) => [r, g, b, Math.round(255 * (0.04 + 0.88 * Math.max(0, Math.min(1, v / 100))))],
      };
    }
    case 'precip':
      return {
        kind: 'rain',
        min: RAIN_STOPS[0],
        max: RAIN_STOPS.at(-1)!,
        unit: 'mm',
        legend: RAIN_STOPS.map((mm) => css(rainColor(mm, tokens.mode))),
        digits: 1,
        color: (v) => rainColor(v, tokens.mode),
      };
    case 'agreement': {
      const [r, g, b] = hexToRgb(AGREEMENT_HUE[tokens.mode]);
      return {
        kind: 'continuous',
        min: 0,
        max: 0.5,
        unit: 'ΔCSI',
        legend: [`rgba(${r},${g},${b},0.05)`, `rgba(${r},${g},${b},0.9)`],
        digits: 1,
        color: (v) => [r, g, b, Math.round(255 * (0.05 + 0.85 * Math.max(0, Math.min(1, v / 0.5))))],
      };
    }
  }
}

/** Draws an interpolated field into a canvas and returns it as a data URL. */
export function paintField(
  canvas: HTMLCanvasElement,
  field: (number | null)[],
  width: number,
  height: number,
  scale: LayerScale,
  veil?: (number | null)[] | null,
  cover?: (number | null)[] | null,
  rain?: (number | null)[] | null,
): string {
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(width, height);
  for (let p = 0; p < field.length; p++) {
    const v = field[p];
    const o = p * 4;
    if (v === null || v === undefined) {
      img.data[o + 3] = 0;
      continue;
    }
    const [r, g, b, a] = scale.color(v, veil?.[p] ?? 0, cover?.[p], rain?.[p]);
    img.data[o] = r;
    img.data[o + 1] = g;
    img.data[o + 2] = b;
    img.data[o + 3] = a;
  }
  ctx.putImageData(img, 0, 0);
  return canvas.toDataURL('image/png');
}
