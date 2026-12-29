/** Colour tokens for canvas-rendered graphics (ECharts, map overlay); mirrors styles/index.css. */
import { FAMILIES, type FamilyId } from '../../config/models';
import { LIGHT_RAMP } from '../sky/skyColors';

export interface ChartTokens {
  mode: 'light' | 'dark';
  panel: string;
  page: string;
  ink: string;
  ink2: string;
  ink3: string;
  line: string;
  lineStrong: string;
  /** Sunlight as a line: dark enough to be seen on the page. */
  sun: string;
  /** Sunlight as an area. */
  sunFill: string;
  night: string;
  cloud: string;
  rain: string;
  score: readonly [string, string, string, string, string];
  font: string;
}

const FONT = "Geologica, ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif";

export const CHART_TOKENS: Record<'light' | 'dark', ChartTokens> = {
  light: {
    mode: 'light',
    panel: '#ffffff',
    page: '#f4f7fa',
    ink: '#12203a',
    ink2: '#48586f',
    ink3: '#5d6c83',
    line: '#d5dee7',
    lineStrong: '#a3b1c1',
    sun: '#b87a00',
    sunFill: '#ffd21f',
    night: 'rgba(18, 32, 58, 0.09)',
    cloud: '#4a5a70',
    rain: '#2370cd',
    score: LIGHT_RAMP,
    font: FONT,
  },
  dark: {
    mode: 'dark',
    panel: '#14213a',
    page: '#0e182b',
    ink: '#eaf0f8',
    ink2: '#aebdd1',
    ink3: '#8f9fb8',
    line: '#26374f',
    lineStrong: '#4a5f7f',
    sun: '#ffd21f',
    sunFill: '#ffd21f',
    night: 'rgba(0, 0, 0, 0.28)',
    cloud: '#b4c2d4',
    rain: '#4f9df0',
    score: LIGHT_RAMP,
    font: FONT,
  },
};

export function familyColor(f: FamilyId, mode: 'light' | 'dark'): string {
  return FAMILIES[f].color[mode];
}

export function withAlpha(hex: string, alpha: number): string {
  const h = hex.replace('#', '');
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}
