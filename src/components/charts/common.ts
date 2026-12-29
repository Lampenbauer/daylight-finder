import type { HourSlot } from '../../domain/types';
import type { I18n } from '../../i18n';
import type { ChartTokens } from './theme';

export const ms = (t: number) => t * 1000;
/** Radiation values are means over (start, end]; they are drawn at the slot midpoint. */
export const mid = (s: HourSlot) => ms(s.start + 1800);

export interface ChartFrame {
  tokens: ChartTokens;
  i18n: I18n;
  tz: string;
  dateKey: string;
  todayKey: string;
  rangeStart: number;
  rangeEnd: number;
  slots: HourSlot[];
  selectedEnd: number | null;
  now: number;
}

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

export function baseOption(f: ChartFrame, opts: { top?: number; bottom?: number; left?: number } = {}) {
  const { tokens: k } = f;
  return {
    animation: false,
    textStyle: { fontFamily: k.font, color: k.ink2 },
    grid: { left: opts.left ?? 44, right: 14, top: opts.top ?? 40, bottom: opts.bottom ?? 26, containLabel: false },
    xAxis: {
      type: 'time' as const,
      min: ms(f.rangeStart),
      max: ms(f.rangeEnd),
      minInterval: 3600 * 1000,
      splitNumber: 6,
      axisLine: { lineStyle: { color: k.lineStrong } },
      axisTick: { show: false },
      splitLine: { show: false },
      axisLabel: {
        color: k.ink3,
        fontSize: 11,
        hideOverlap: true,
        formatter: (v: number) => f.i18n.clock(v / 1000, f.tz),
      },
      axisPointer: {
        show: true,
        lineStyle: { color: k.ink3, width: 1, type: 'solid' as const },
        label: { show: false },
      },
    },
    tooltip: {
      trigger: 'axis' as const,
      triggerOn: 'mousemove|click' as const,
      confine: true,
      backgroundColor: k.panel,
      borderColor: k.line,
      borderWidth: 1,
      padding: [8, 10],
      textStyle: { color: k.ink, fontSize: 12, fontFamily: k.font },
      extraCssText: 'border-radius:12px;box-shadow:0 12px 32px rgba(18,32,58,.18);',
      axisPointer: { type: 'line' as const, lineStyle: { color: k.ink3 } },
    },
  };
}

/** Night shading (sun below the horizon for the whole slot) as mark areas. */
export function nightAreas(f: ChartFrame): Array<[{ xAxis: number }, { xAxis: number }]> {
  const out: Array<[{ xAxis: number }, { xAxis: number }]> = [];
  let start: number | null = null;
  for (const s of f.slots) {
    const night = s.sun.upFraction === 0;
    if (night && start === null) start = s.start;
    if (!night && start !== null) {
      out.push([{ xAxis: ms(start) }, { xAxis: ms(s.start) }]);
      start = null;
    }
  }
  if (start !== null && f.slots.length) out.push([{ xAxis: ms(start) }, { xAxis: ms(f.slots[f.slots.length - 1]!.end) }]);
  return out;
}

/** Mark lines for the selected hour (solid) and "now" (dashed), attached to one series. */
export function markers(f: ChartFrame) {
  const data: Array<Record<string, unknown>> = [];
  const sel = f.selectedEnd !== null ? f.slots.find((s) => s.end === f.selectedEnd) : undefined;
  if (sel) {
    data.push({
      xAxis: mid(sel),
      lineStyle: { color: f.tokens.ink, width: 1.5, type: 'solid' },
      label: { show: false },
    });
  }
  if (f.now >= f.rangeStart && f.now <= f.rangeEnd) {
    data.push({
      xAxis: ms(f.now),
      lineStyle: { color: f.tokens.ink3, width: 1, type: [3, 3] },
      label: { show: false },
    });
  }
  return {
    markLine: { symbol: ['none', 'none'], silent: true, animation: false, data },
    markArea: {
      silent: true,
      itemStyle: { color: f.tokens.night },
      data: nightAreas(f),
    },
  };
}

export function slotAt(f: ChartFrame, xMs: number): HourSlot | undefined {
  const t = xMs / 1000;
  return f.slots.find((s) => t > s.start && t <= s.end) ?? f.slots.find((s) => t >= s.start && t < s.end);
}

export function tooltipHeader(f: ChartFrame, s: HourSlot): string {
  return `<div style="font-weight:500;font-size:14px;margin-bottom:4px">${escapeHtml(f.i18n.hours(s.start, s.end, f.tz))}</div>`;
}

export function tooltipRow(label: string, value: string, swatch?: string): string {
  const sw = swatch
    ? `<span style="display:inline-block;width:10px;height:2px;margin-right:6px;vertical-align:middle;background:${swatch}"></span>`
    : '';
  return `<div style="display:flex;justify-content:space-between;gap:16px;line-height:1.55"><span>${sw}${escapeHtml(
    label,
  )}</span><span style="font-variant-numeric:tabular-nums;font-weight:500">${escapeHtml(value)}</span></div>`;
}
