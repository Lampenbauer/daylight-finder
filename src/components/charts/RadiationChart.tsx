import { useMemo } from 'react';
import { fmtCsi, fmtGhi } from '../ui/format';
import { AreaSwatch, ChartCard, LegendItem, LineSwatch } from './ChartCard';
import { baseOption, markers, mid, slotAt, tooltipHeader, tooltipRow, type ChartFrame } from './common';
import { EChart } from './EChart';
import { withAlpha } from './theme';

const NONE = '-';

/**
 * Consensus GHI against the clear-sky potential. The area between them is the light removed by
 * clouds; the band is the model range (IQR / min–max) or the ensemble P10–P90.
 */
export function RadiationChart({ frame, onSelect }: { frame: ChartFrame; onSelect: (slotEnd: number) => void }) {
  const { i18n, tokens: k, slots } = frame;

  const hasBand = slots.some((s) => s.ghiBand !== null);
  const bandSource = slots.find((s) => s.ghiBand)?.ghiBand?.source;

  const option = useMemo(() => {
    const base = baseOption(frame);
    const ghi = slots.map((s) => s.consensus.ghi?.value ?? null);
    const cs = slots.map((s) => s.sun.csGhi);
    const gapBase = slots.map((s, i) => [mid(s), ghi[i] === null ? NONE : Math.min(ghi[i]!, cs[i]!)]);
    const gap = slots.map((s, i) => [mid(s), ghi[i] === null ? NONE : Math.max(0, cs[i]! - ghi[i]!)]);
    const bandLow = slots.map((s) => [mid(s), s.ghiBand ? s.ghiBand.low : NONE]);
    const bandDelta = slots.map((s) => [mid(s), s.ghiBand ? Math.max(0, s.ghiBand.high - s.ghiBand.low) : NONE]);
    const line = (name: string, data: unknown[], color: string, width: number, type: 'solid' | 'dashed' | 'dotted', z = 3) => ({
      name,
      type: 'line',
      data,
      showSymbol: false,
      symbolSize: 6,
      connectNulls: false,
      z,
      lineStyle: { color, width, type, cap: 'round' },
      itemStyle: { color },
      emphasis: { disabled: true },
    });
    const helper = (stack: string, data: unknown[], area?: string) => ({
      type: 'line',
      stack,
      data,
      showSymbol: false,
      silent: true,
      connectNulls: false,
      lineStyle: { width: 0, opacity: 0 },
      areaStyle: area ? { color: area, opacity: 1 } : { opacity: 0 },
      tooltip: { show: false },
      emphasis: { disabled: true },
      z: 1,
    });

    return {
      ...base,
      yAxis: {
        type: 'value',
        min: 0,
        name: 'W/m²',
        nameTextStyle: { color: k.ink3, fontSize: 11, align: 'left', padding: [0, 0, 0, -30] },
        axisLabel: { color: k.ink3, fontSize: 11 },
        splitLine: { lineStyle: { color: k.line } },
        splitNumber: 4,
      },
      tooltip: {
        ...base.tooltip,
        formatter: (params: Array<{ axisValue: number }>) => {
          const s = slotAt(frame, params[0]?.axisValue ?? 0);
          if (!s) return '';
          const c = s.consensus.ghi;
          let html = tooltipHeader(frame, s);
          html += tooltipRow(i18n.t('charts.consensus') + ' GHI', fmtGhi(i18n, c?.value), k.sun);
          if (s.ghiBand)
            html += tooltipRow(
              i18n.t(s.ghiBand.source === 'ensemble' ? 'charts.band.ensemble' : 'charts.band.models'),
              `${i18n.num(Math.round(s.ghiBand.low))}–${fmtGhi(i18n, s.ghiBand.high)}`,
            );
          html += tooltipRow(i18n.t('var.clearSky'), fmtGhi(i18n, s.sun.csGhi), k.ink3);
          html += tooltipRow(i18n.t('var.csi'), fmtCsi(i18n, s.csi));
          html += tooltipRow(i18n.t('var.direct'), fmtGhi(i18n, s.consensus.direct?.value), k.ink2);
          html += tooltipRow(i18n.t('var.diffuse'), fmtGhi(i18n, s.consensus.diffuse?.value), k.ink2);
          html += tooltipRow(i18n.t('details.n'), String(c?.n ?? 0));
          return html;
        },
      },
      series: [
        helper('gap', gapBase),
        { ...helper('gap', gap, withAlpha(k.ink3, k.mode === 'dark' ? 0.18 : 0.13)), ...markers(frame) },
        helper('band', bandLow),
        helper('band', bandDelta, withAlpha(k.sunFill, k.mode === 'dark' ? 0.26 : 0.42)),
        line(i18n.t('var.clearSky'), slots.map((s) => [mid(s), s.sun.csGhi]), k.ink3, 1.5, 'dashed', 2),
        line(i18n.t('var.diffuse'), slots.map((s) => [mid(s), s.consensus.diffuse?.value ?? NONE]), k.ink2, 1.5, 'dotted'),
        line(i18n.t('var.direct'), slots.map((s) => [mid(s), s.consensus.direct?.value ?? NONE]), k.ink2, 1.5, 'solid'),
        line('GHI', slots.map((s, i) => [mid(s), ghi[i] ?? NONE]), k.sun, 2.5, 'solid', 4),
      ],
    };
  }, [frame, slots, i18n, k]);

  return (
    <ChartCard
      id="chart-radiation"
      standalone
      title={i18n.t('charts.radiation', { day: i18n.param({ kind: 'day', dateKey: frame.dateKey }, frame.tz, frame.todayKey) })}
      subtitle={i18n.t('charts.radiation.sub')}
      legend={
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          <LegendItem label={`GHI (${i18n.t('charts.consensus')})`} swatch={<LineSwatch color={k.sun} width={2.5} />} />
          {hasBand && (
            <LegendItem
              label={i18n.t(bandSource === 'ensemble' ? 'charts.band.ensemble' : 'charts.band.models')}
              swatch={<AreaSwatch color={withAlpha(k.sunFill, 0.5)} />}
            />
          )}
          <LegendItem label={i18n.t('var.clearSky')} swatch={<LineSwatch color={k.ink3} dash="dashed" />} />
          <LegendItem label={i18n.t('charts.blocked')} swatch={<AreaSwatch color={withAlpha(k.ink3, 0.3)} />} />
          <LegendItem label={i18n.t('var.direct')} swatch={<LineSwatch color={k.ink2} width={1.5} />} />
          <LegendItem label={i18n.t('var.diffuse')} swatch={<LineSwatch color={k.ink2} dash="dotted" width={1.5} />} />
        </div>
      }
      chart={
        <EChart
          option={option}
          height={340}
          ariaLabel={i18n.t('charts.radiation.sub')}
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
              <th scope="col">GHI</th>
              <th scope="col">{i18n.t('charts.band.models')}</th>
              <th scope="col">{i18n.t('var.clearSky')}</th>
              <th scope="col">CSI</th>
              <th scope="col">{i18n.t('var.direct')}</th>
              <th scope="col">{i18n.t('var.diffuse')}</th>
              <th scope="col">DNI</th>
              <th scope="col">{i18n.t('details.n')}</th>
            </tr>
          </thead>
          <tbody>
            {slots.map((s) => (
              <tr key={s.end}>
                <th scope="row" className="!text-left !font-medium">
                  {i18n.clock(s.start, frame.tz)}–{i18n.clock(s.end, frame.tz)}
                </th>
                <td>{fmtGhi(i18n, s.consensus.ghi?.value)}</td>
                <td>{s.ghiBand ? `${Math.round(s.ghiBand.low)}–${Math.round(s.ghiBand.high)}` : '–'}</td>
                <td>{fmtGhi(i18n, s.sun.csGhi)}</td>
                <td>{fmtCsi(i18n, s.csi)}</td>
                <td>{fmtGhi(i18n, s.consensus.direct?.value)}</td>
                <td>{fmtGhi(i18n, s.consensus.diffuse?.value)}</td>
                <td>{fmtGhi(i18n, s.consensus.dni?.value)}</td>
                <td>{s.consensus.ghi?.n ?? 0}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    />
  );
}
