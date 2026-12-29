import type { CustomSeriesRenderItemAPI, CustomSeriesRenderItemParams } from 'echarts';
import { useMemo } from 'react';
import { hourPrecip, RAIN_MIN } from '../../domain/precip';
import { fmtMm, fmtMmRange, fmtPct } from '../ui/format';
import { wmoLabel } from '../ui/indicators';
import { AreaSwatch, ChartCard, LegendItem, LineSwatch } from './ChartCard';
import { baseOption, markers, mid, slotAt, tooltipHeader, tooltipRow, type ChartFrame } from './common';
import { EChart } from './EChart';

/** Smallest range of the amount axis (mm), so that drizzle does not look like a downpour. */
const MIN_AXIS = 2;
const HOUR_MS = 3600 * 1000;

/** Chance of rain above, amount below: two panels on one time axis, because they have different units. */
export function RainChart({ frame, onSelect }: { frame: ChartFrame; onSelect: (slotEnd: number) => void }) {
  const { i18n, tokens: k, slots } = frame;
  const rain = useMemo(() => slots.map(hourPrecip), [slots]);
  const dry = rain.some((r) => r.amount !== null) && rain.every((r) => (r.amount ?? 0) < RAIN_MIN);
  const hasRange = rain.some((r) => r.range !== null && r.range.max >= RAIN_MIN);

  const option = useMemo(() => {
    const base = baseOption(frame);
    const top = Math.max(MIN_AXIS, ...rain.map((r) => Math.max(r.amount ?? 0, r.range?.max ?? 0)));
    const { markArea, markLine } = markers(frame);
    const yAxis = (gridIndex: number, name: string) => ({
      type: 'value',
      gridIndex,
      min: 0,
      name,
      nameGap: 12,
      nameTextStyle: { color: k.ink3, fontSize: 11, align: 'left', padding: [0, 0, 0, -30] },
      axisLabel: { color: k.ink3, fontSize: 11, formatter: (v: number) => i18n.num(v, v % 1 ? 1 : 0) },
      splitLine: { lineStyle: { color: k.line } },
    });
    return {
      ...base,
      grid: [
        { left: 44, right: 18, top: 30, height: 84, outerBoundsMode: 'none' },
        { left: 44, right: 18, top: 154, bottom: 26, outerBoundsMode: 'none' },
      ],
      axisPointer: { link: [{ xAxisIndex: 'all' }] },
      xAxis: [
        { ...base.xAxis, gridIndex: 0, axisLabel: { show: false } },
        { ...base.xAxis, gridIndex: 1 },
      ],
      yAxis: [
        { ...yAxis(0, `${i18n.t('var.precipProb')}, %`), max: 100, interval: 50 },
        { ...yAxis(1, `${i18n.t('rain.amount')}, mm`), max: Math.ceil(top), splitNumber: 3 },
      ],
      tooltip: {
        ...base.tooltip,
        formatter: (params: Array<{ axisValue: number }>) => {
          const s = slotAt(frame, params[0]?.axisValue ?? 0);
          if (!s) return '';
          const r = hourPrecip(s);
          return (
            tooltipHeader(frame, s) +
            tooltipRow(i18n.t('var.precipProb'), fmtPct(i18n, r.prob), k.rain) +
            tooltipRow(i18n.t(r.snow ? 'wmo.73' : 'var.precip'), fmtMm(i18n, r.amount), k.rain) +
            (r.range ? tooltipRow(i18n.t('charts.rain.range'), fmtMmRange(i18n, r.range)) : '') +
            tooltipRow(i18n.t('details.n'), String(s.consensus.precip?.n ?? 0))
          );
        },
      },
      series: [
        {
          name: i18n.t('var.precipProb'),
          type: 'line',
          data: slots.map((s, i) => [mid(s), rain[i]!.prob ?? '-']),
          showSymbol: false,
          symbolSize: 6,
          connectNulls: false,
          lineStyle: { color: k.rain, width: 2, cap: 'round' },
          itemStyle: { color: k.rain },
          emphasis: { disabled: true },
          z: 3,
          markArea,
          markLine,
        },
        // An invisible line carries the night shading and markers of the lower panel, and its tooltip.
        {
          type: 'line',
          xAxisIndex: 1,
          yAxisIndex: 1,
          data: slots.map((s, i) => [mid(s), rain[i]!.amount ?? '-']),
          showSymbol: false,
          silent: true,
          lineStyle: { width: 0, opacity: 0 },
          itemStyle: { opacity: 0 },
          emphasis: { disabled: true },
          z: 1,
          markArea,
          markLine,
        },
        {
          name: i18n.t('var.precip'),
          type: 'custom',
          xAxisIndex: 1,
          yAxisIndex: 1,
          silent: true,
          // Above the line of the selected hour, which would hide the range.
          z: 6,
          data: slots.map((s, i) => {
            const r = rain[i]!;
            return [mid(s), r.amount ?? 0, r.range?.min ?? 0, r.range?.max ?? 0];
          }),
          renderItem: (_: CustomSeriesRenderItemParams, api: CustomSeriesRenderItemAPI) => {
            const [amount, low, high] = [1, 2, 3].map((d) => api.value(d) as number) as [number, number, number];
            const [x, y] = api.coord([api.value(0), amount]) as [number, number];
            const y0 = api.coord([api.value(0), 0])[1]!;
            const width = Math.min(26, (api.size!([HOUR_MS, 0]) as number[])[0]! * 0.6);
            const lineY = [low, high].map((v) => api.coord([api.value(0), v])[1]!) as [number, number];
            return {
              type: 'group',
              children: [
                ...(amount >= RAIN_MIN
                  ? [
                      {
                        type: 'rect' as const,
                        shape: { x: x - width / 2, y, width, height: y0 - y, r: [Math.min(4, y0 - y), Math.min(4, y0 - y), 0, 0] },
                        style: { fill: k.rain },
                      },
                    ]
                  : []),
                ...(high >= RAIN_MIN
                  ? [{ type: 'line' as const, shape: { x1: x, x2: x, y1: lineY[0], y2: lineY[1] }, style: { stroke: k.ink2, lineWidth: 1.5, lineCap: 'round' as const } }]
                  : []),
              ],
            };
          },
        },
      ],
    };
  }, [frame, slots, rain, i18n, k]);

  return (
    <ChartCard
      id="chart-rain"
      standalone
      title={i18n.t('charts.rain', { day: i18n.param({ kind: 'day', dateKey: frame.dateKey }, frame.tz, frame.todayKey) })}
      subtitle={i18n.t('charts.rain.sub')}
      legend={
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          <LegendItem label={i18n.t('var.precipProb')} swatch={<LineSwatch color={k.rain} />} />
          <LegendItem label={i18n.t('var.precip')} swatch={<AreaSwatch color={k.rain} />} />
          {hasRange && (
            <LegendItem label={i18n.t('charts.rain.range')} swatch={<span className="h-3 w-[1.5px] rounded-full" style={{ background: k.ink2 }} />} />
          )}
          {dry && <span className="basis-full text-[0.8125rem]">{i18n.t('charts.rain.none')}</span>}
        </div>
      }
      chart={
        <EChart
          option={option}
          height={300}
          ariaLabel={i18n.t('charts.rain.sub')}
          onSelectX={(x) => {
            const s = slotAt(frame, x);
            if (s) onSelect(s.end);
          }}
        />
      }
      table={() => (
        <table className="data-table">
          <thead>
            <tr>
              <th scope="col">{i18n.t('details.hour')}</th>
              <th scope="col">{i18n.t('var.precipProb')}</th>
              <th scope="col">{i18n.t('var.precip')}</th>
              <th scope="col">{i18n.t('charts.rain.range')}</th>
              <th scope="col">{i18n.t('var.weatherCode')}</th>
              <th scope="col">{i18n.t('details.n')}</th>
            </tr>
          </thead>
          <tbody>
            {slots.map((s, i) => {
              const r = rain[i]!;
              return (
                <tr key={s.end}>
                  <th scope="row" className="!text-left !font-medium">
                    {i18n.clock(s.start, frame.tz)}–{i18n.clock(s.end, frame.tz)}
                  </th>
                  <td>{fmtPct(i18n, r.prob)}</td>
                  <td>{fmtMm(i18n, r.amount)}</td>
                  <td>{r.range ? fmtMmRange(i18n, r.range) : '–'}</td>
                  <td>{wmoLabel(i18n, s.consensus.weatherCode?.value ?? null)}</td>
                  <td>{s.consensus.precip?.n ?? 0}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    />
  );
}
