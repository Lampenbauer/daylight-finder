import { useMemo } from 'react';
import { FAMILIES, FAMILY_ORDER, type FamilyId, type VarKey } from '../../config/models';
import type { HourSlot } from '../../domain/types';
import { useI18n, type MessageId } from '../../i18n';
import { useView, type CompareVar } from '../../state/view';
import { ChartCard, LegendItem, LineSwatch } from './ChartCard';
import { baseOption, markers, mid, slotAt, tooltipHeader, tooltipRow, type ChartFrame } from './common';
import { EChart } from './EChart';
import { familyColor } from './theme';

const VARS: Array<{ key: CompareVar; label: MessageId; unit: string; digits: number }> = [
  { key: 'ghi', label: 'var.ghi', unit: 'W/m²', digits: 0 },
  { key: 'score', label: 'var.score', unit: '', digits: 0 },
  { key: 'csi', label: 'var.csi', unit: '', digits: 2 },
  { key: 'cloud', label: 'var.cloud', unit: '%', digits: 0 },
  { key: 'cloudLow', label: 'var.cloudLow', unit: '%', digits: 0 },
  { key: 'sunshine', label: 'var.sunshine', unit: 'min', digits: 0 },
  { key: 'visibility', label: 'var.visibility', unit: 'km', digits: 1 },
  { key: 'precip', label: 'var.precip', unit: 'mm', digits: 1 },
  { key: 'windSpeed', label: 'var.windSpeed', unit: 'km/h', digits: 0 },
  { key: 'windGusts', label: 'var.windGusts', unit: 'km/h', digits: 0 },
];

function familyValue(s: HourSlot, f: FamilyId, v: CompareVar): number | null {
  if (v === 'score') return s.scoreByFamily[f] ?? null;
  if (v === 'csi') return s.csiByFamily[f] ?? null;
  const raw = s.byFamily[f]?.[v as VarKey];
  if (raw === null || raw === undefined) return null;
  if (v === 'sunshine') return raw / 60;
  if (v === 'visibility') return raw / 1000;
  return raw;
}

function consensusValue(s: HourSlot, v: CompareVar): number | null {
  if (v === 'score') return s.score;
  if (v === 'csi') return s.csi;
  const raw = s.consensus[v as VarKey]?.value;
  if (raw === null || raw === undefined) return null;
  if (v === 'sunshine') return raw / 60;
  if (v === 'visibility') return raw / 1000;
  return raw;
}

export function ModelComparisonChart({ frame, onSelect }: { frame: ChartFrame; onSelect: (slotEnd: number) => void }) {
  const i18n = useI18n();
  const { tokens: k, slots } = frame;
  const variable = useView((s) => s.compareVar);
  const hiddenFamilies = useView((s) => s.hiddenFamilies);
  const setView = useView((s) => s.setView);
  const hidden = useMemo(() => new Set(hiddenFamilies), [hiddenFamilies]);
  const def = VARS.find((v) => v.key === variable)!;

  const families = useMemo(
    () =>
      FAMILY_ORDER.filter((f) => slots.some((s) => familyValue(s, f, variable) !== null)),
    [slots, variable],
  );

  const option = useMemo(() => {
    const base = baseOption(frame);
    const fmt = (v: number | null) =>
      v === null ? '–' : `${i18n.num(v, def.digits)}${def.unit ? ` ${def.unit}` : ''}`;
    const series: unknown[] = families
      .filter((f) => !hidden.has(f))
      .map((f) => {
        const color = familyColor(f, k.mode);
        const dash = FAMILIES[f].dash ?? 'solid';
        return {
          name: FAMILIES[f].label,
          type: 'line',
          data: slots.map((s) => [mid(s), familyValue(s, f, variable) ?? '-']),
          showSymbol: false,
          connectNulls: false,
          lineStyle: { color, width: 2, type: dash, cap: 'round' },
          itemStyle: { color },
          emphasis: { focus: 'series', lineStyle: { width: 2.5 } },
          z: 2,
        };
      });
    series.push({
      name: i18n.t('charts.consensus'),
      type: 'line',
      data: slots.map((s) => [mid(s), consensusValue(s, variable) ?? '-']),
      showSymbol: false,
      connectNulls: false,
      lineStyle: { color: k.ink, width: 3.5, cap: 'round' },
      itemStyle: { color: k.ink },
      z: 4,
      ...markers(frame),
    });
    return {
      ...base,
      yAxis: {
        type: 'value',
        min: 0,
        max: variable === 'score' || variable === 'cloud' || variable === 'cloudLow' ? 100 : variable === 'sunshine' ? 60 : undefined,
        name: def.unit,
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
          let html = tooltipHeader(frame, s);
          html += tooltipRow(i18n.t('charts.consensus'), fmt(consensusValue(s, variable)), k.ink);
          const rows = families
            .filter((f) => !hidden.has(f))
            .map((f) => ({ f, v: familyValue(s, f, variable) }))
            .filter((r) => r.v !== null)
            .sort((a, b) => b.v! - a.v!);
          for (const r of rows) html += tooltipRow(FAMILIES[r.f].label, fmt(r.v), familyColor(r.f, k.mode));
          return html;
        },
      },
      series,
    };
  }, [frame, slots, families, hidden, variable, def, i18n, k]);

  const toggle = (f: FamilyId) =>
    setView({ hiddenFamilies: FAMILY_ORDER.filter((x) => (x === f ? !hidden.has(x) : hidden.has(x))) });

  return (
    <ChartCard
      id="chart-models"
      title={i18n.t('charts.models')}
      subtitle={i18n.t('charts.models.sub')}
      controls={
        <select
          className="field !w-auto max-w-full text-[0.8125rem]"
          value={variable}
          onChange={(e) => setView({ compareVar: e.target.value as CompareVar })}
          aria-label={i18n.t('charts.variable')}
        >
          {VARS.map((v) => (
            <option key={v.key} value={v.key}>
              {i18n.t(v.label)}
            </option>
          ))}
        </select>
      }
      legend={
        <div className="flex flex-wrap gap-x-2 gap-y-0.5">
          <LegendItem label={i18n.t('charts.consensus')} swatch={<LineSwatch color={k.ink} width={3.5} />} />
          {families.map((f) => (
            <LegendItem
              key={f}
              label={FAMILIES[f].label + (FAMILIES[f].independent ? '' : ' *')}
              swatch={<LineSwatch color={familyColor(f, k.mode)} dash={FAMILIES[f].dash} />}
              active={!hidden.has(f)}
              onToggle={() => toggle(f)}
            />
          ))}
        </div>
      }
      chart={
        <>
          <EChart
            option={option}
            height={380}
            ariaLabel={`${i18n.t('charts.models')}: ${i18n.t(def.label)}`}
            onSelectX={(x) => {
              const s = slotAt(frame, x);
              if (s) onSelect(s.end);
            }}
          />
          {families.includes('bestmatch') && <p className="mt-1 text-xs text-ink-3">* {i18n.t('note.bestmatch')}</p>}
        </>
      }
      table={() => (
        <table className="data-table">
          <thead>
            <tr>
              <th scope="col">{i18n.t('details.hour')}</th>
              <th scope="col">{i18n.t('charts.consensus')}</th>
              {families.map((f) => (
                <th scope="col" key={f}>
                  {FAMILIES[f].label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {slots.map((s) => (
              <tr key={s.end}>
                <th scope="row" className="!text-left !font-medium">
                  {i18n.clock(s.start, frame.tz)}–{i18n.clock(s.end, frame.tz)}
                </th>
                <td className="font-semibold">
                  {consensusValue(s, variable) === null ? '–' : i18n.num(consensusValue(s, variable)!, def.digits)}
                </td>
                {families.map((f) => {
                  const v = familyValue(s, f, variable);
                  return <td key={f}>{v === null ? '–' : i18n.num(v, def.digits)}</td>;
                })}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    />
  );
}
