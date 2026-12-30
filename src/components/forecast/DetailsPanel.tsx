import { ChevronDown, Satellite } from 'lucide-react';
import { useId } from 'react';
import { useApp } from '../../app/context';
import { FAMILIES, FAMILY_ORDER, type FamilyId, type VarKey } from '../../config/models';
import type { HourSlot, Stat } from '../../domain/types';
import { useI18n, type I18n, type MessageId } from '../../i18n';
import { useSettings, type TempUnit } from '../../state/settings';
import { familyColor } from '../charts/theme';
import { DASH, fmtCsi, fmtGhi, fmtMinutes, fmtCompass, fmtNum, fmtPct, fmtTempUnit, fmtVisibility, fmtWind } from '../ui/format';
import { LightIcon, wmoLabel } from '../ui/indicators';
import { directShare } from '../sky/skyColors';

type Fmt = (v: number | null | undefined) => string;

function formatter(i18n: I18n, key: VarKey, unit: TempUnit): Fmt {
  switch (key) {
    case 'ghi':
    case 'direct':
    case 'diffuse':
    case 'dni':
      return (v) => fmtGhi(i18n, v);
    case 'sunshine':
      return (v) => fmtMinutes(i18n, v);
    case 'cloud':
    case 'cloudLow':
    case 'cloudMid':
    case 'cloudHigh':
    case 'rh':
    case 'precipProb':
      return (v) => fmtPct(i18n, v);
    case 'visibility':
      return (v) => fmtVisibility(i18n, v);
    case 'temp':
    case 'dewpoint':
      return (v) => fmtTempUnit(i18n, v, unit);
    case 'precip':
      return (v) => fmtNum(i18n, v, 1, 'mm');
    case 'windSpeed':
    case 'windGusts':
      return (v) => fmtWind(i18n, v);
    case 'windDir':
      return (v) => fmtCompass(i18n, v);
    default:
      return (v) => fmtNum(i18n, v);
  }
}

const ROWS: VarKey[] = [
  'ghi',
  'direct',
  'diffuse',
  'dni',
  'sunshine',
  'cloud',
  'cloudLow',
  'cloudMid',
  'cloudHigh',
  'visibility',
  'precipProb',
  'precip',
  'windSpeed',
  'windGusts',
  'windDir',
  'temp',
  'dewpoint',
  'rh',
];

/** "3–7" when both ends share the unit, which the consensus value already shows, otherwise "800 m – 2 km". */
function rangeLabel(a: string, b: string): string {
  if (a === b) return a;
  const unit = (x: string) => x.replace(/^[^\s]*\s?/, '');
  // Spaces keep the dash apart from the minus sign of a negative end.
  if (unit(a) === unit(b)) return `${a.replace(/\s.*$/, '')}${b.startsWith('-') ? ' – ' : '–'}${b.replace(/\s.*$/, '')}`;
  return `${a} – ${b}`;
}

function StatRow({ label, stat, fmt }: { label: string; stat: Stat | undefined; fmt: Fmt }) {
  return (
    <tr className="border-b border-line last:border-0">
      <th scope="row" className="py-1 pr-2 text-left font-normal text-ink-2">
        {label}
      </th>
      <td className="whitespace-nowrap py-1 text-right font-medium">{fmt(stat?.value)}</td>
      <td className="whitespace-nowrap py-1 pl-2 text-right text-ink-3">
        {stat && stat.n >= 2 ? rangeLabel(fmt(stat.min), fmt(stat.max)) : DASH}
      </td>
      <td className="py-1 pl-2 text-right text-ink-3">{stat?.n ?? 0}</td>
    </tr>
  );
}

/**
 * What happens to the possible light of this hour: direct sun, diffuse light and the part lost to
 * clouds. Shown as shares: the consensus takes the median of every variable on its own, so direct
 * and diffuse radiation in the table do not add up exactly to the global radiation.
 */
function LightBalance({ slot }: { slot: HourSlot }) {
  const i18n = useI18n();
  const ghi = slot.consensus.ghi?.value;
  const max = slot.sun.csGhi;
  if (slot.sun.upFraction === 0) return <p className="mt-3 text-ink-2">{i18n.t('details.sunDown')}</p>;
  if (ghi === undefined || max <= 0) return null;
  const direct = ghi * directShare(slot);
  const parts = [
    { key: 'direct', label: i18n.t('var.direct'), value: direct, color: 'var(--s5)' },
    { key: 'diffuse', label: i18n.t('var.diffuse'), value: ghi - direct, color: 'var(--s2)' },
    { key: 'blocked', label: i18n.t('details.blocked'), value: Math.max(0, max - ghi), color: 'var(--panel-3)' },
  ];
  const total = parts.reduce((t, x) => t + x.value, 0) || 1;
  return (
    <div className="mt-3" data-testid="light-balance">
      <p className="flex flex-wrap items-baseline justify-between gap-x-3">
        <span className="text-ink-2">{i18n.t('details.balance')}</span>
        <span className="tnum font-medium">
          {ghi <= max
            ? i18n.t('details.received', { ghi: i18n.num(Math.round(ghi)), max: fmtGhi(i18n, max) })
            : i18n.t('details.above', { ghi: fmtGhi(i18n, ghi), max: i18n.num(Math.round(max)) })}
        </span>
      </p>
      <div className="mt-2 flex h-7 gap-[2px]" aria-hidden="true">
        {parts.map((x) => x.value / total > 0.005 && <span key={x.key} className="rounded" style={{ flexGrow: x.value, background: x.color }} />)}
      </div>
      <dl className="mt-2.5 grid gap-y-1 text-[0.8125rem]">
        {parts.map((x) => (
          <div key={x.key} className="flex items-center gap-2">
            <span className="h-3 w-3 shrink-0 rounded-[3px]" style={{ background: x.color }} aria-hidden="true" />
            <dt className="text-ink-2">{x.label}</dt>
            <dd className="tnum ml-auto">{fmtPct(i18n, (100 * x.value) / total)}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

export function DetailsPanel({ slot }: { slot: HourSlot | null }) {
  const i18n = useI18n();
  const { forecast, theme } = useApp();
  const unit = useSettings((s) => s.tempUnit);
  const titleId = useId();
  const a = forecast.analysis;
  if (!a || !slot) return null;

  const families = FAMILY_ORDER.filter((f) => slot.byFamily[f] !== undefined);
  const familyRow = (f: FamilyId) => {
    const v = slot.byFamily[f] ?? {};
    return (
      <tr key={f} className="border-b border-line last:border-0">
        <th scope="row" className="py-1.5 pr-2 text-left font-normal">
          <span className="inline-flex items-center gap-2">
            <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: familyColor(f, theme) }} aria-hidden="true" />
            <span>
              {FAMILIES[f].label}
              {!FAMILIES[f].independent && <span className="text-ink-3"> *</span>}
            </span>
          </span>
        </th>
        <td className="py-1.5 text-right">{v.ghi === undefined || v.ghi === null ? DASH : i18n.num(Math.round(v.ghi))}</td>
        <td className="py-1.5 pl-2 text-right">{fmtCsi(i18n, slot.csiByFamily[f])}</td>
        <td className="py-1.5 pl-2 text-right">{slot.scoreByFamily[f] ?? DASH}</td>
        <td className="py-1.5 pl-2 text-right">
          {v.cloudLow === undefined || v.cloudLow === null ? DASH : i18n.num(Math.round(v.cloudLow))}
        </td>
      </tr>
    );
  };
  const summary = 'flex min-h-11 cursor-pointer list-none items-center justify-between border-t border-line-strong font-medium [&::-webkit-details-marker]:hidden';

  return (
    <aside aria-labelledby={titleId} data-testid="details" className="min-w-0">
      <h3 id={titleId} className="sub-title">
        {i18n.t('details.title', { range: i18n.hours(slot.start, slot.end, a.timezone) })}
      </h3>
      <p className="mt-1 flex flex-wrap items-center gap-x-2 text-ink-2">
        <LightIcon type={slot.lightType} size={17} />
        {i18n.t(`light.${slot.lightType}` as MessageId)}
      </p>
      <LightBalance slot={slot} />
      {slot.nowcastShift !== undefined && (
        <p className="mt-2.5 flex items-center gap-2 text-[0.8125rem] text-ink-2">
          <Satellite size={15} className="shrink-0" aria-hidden="true" />
          {i18n.t('time.nowcast')}
        </p>
      )}

      <div className="mt-5 text-[0.8125rem]">
        {/* Long tables start folded, so that they do not push the charts down. */}
        <details className="group">
          <summary className={summary}>
            {i18n.t('details.all')}
            <ChevronDown size={17} className="text-ink-2 transition-transform group-open:rotate-180" aria-hidden="true" />
          </summary>
          <table className="tnum mb-3 w-full">
            <caption className="sr-only">{i18n.t('details.all')}</caption>
            <thead>
              <tr className="text-xs text-ink-2">
                <td />
                <th scope="col" className="pb-1 text-right font-normal">
                  {i18n.t('details.consensus')}
                </th>
                <th scope="col" className="pb-1 pl-2 text-right font-normal">
                  {i18n.t('details.range')}
                </th>
                <th scope="col" className="pb-1 pl-2 text-right font-normal" title={i18n.t('details.n')}>
                  n
                </th>
              </tr>
            </thead>
            <tbody>
              {slot.consensus.weatherCode && (
                <tr className="border-b border-line">
                  <th scope="row" className="py-1 pr-2 text-left font-normal text-ink-2">
                    {i18n.t('var.weatherCode')}
                  </th>
                  <td colSpan={3} className="py-1 text-right font-medium">
                    {wmoLabel(i18n, slot.consensus.weatherCode.value)}
                  </td>
                </tr>
              )}
              {ROWS.filter((k) => slot.consensus[k]).map((k) => (
                <StatRow key={k} label={i18n.t(`var.${k}` as MessageId)} stat={slot.consensus[k]} fmt={formatter(i18n, k, unit)} />
              ))}
              <tr className="border-t border-line">
                <th scope="row" className="py-1 pr-2 text-left font-normal text-ink-2">
                  {i18n.t('var.csi')}
                </th>
                <td className="py-1 text-right font-medium">{fmtCsi(i18n, slot.csi)}</td>
                <td />
                <td />
              </tr>
              <tr className="border-t border-line">
                <th scope="row" className="py-1 pr-2 text-left font-normal text-ink-2">
                  {i18n.t('var.elevation')}
                </th>
                <td className="py-1 text-right font-medium">{i18n.num(slot.sun.meanElevation, 1)}°</td>
                <td />
                <td />
              </tr>
            </tbody>
          </table>
        </details>

        <details className="group border-b border-line-strong">
          <summary className={summary}>
            {i18n.t('details.perModel')}
            <ChevronDown size={17} className="text-ink-2 transition-transform group-open:rotate-180" aria-hidden="true" />
          </summary>
          <table className="tnum mb-3 w-full">
            <thead>
              <tr className="text-xs text-ink-2">
                <td />
                {['GHI', 'CSI', 'Score', `${i18n.t('charts.row.low')} %`].map((h) => (
                  <th key={h} scope="col" className="pb-1 pl-2 text-right font-normal">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>{families.map(familyRow)}</tbody>
          </table>
          {families.includes('bestmatch') && <p className="mb-3 text-xs text-ink-3">* {i18n.t('note.bestmatch')}</p>}
        </details>
      </div>
    </aside>
  );
}
