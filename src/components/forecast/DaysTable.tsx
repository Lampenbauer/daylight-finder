import clsx from 'clsx';
import { ArrowDown } from 'lucide-react';
import { useMemo, type ReactNode } from 'react';
import { useApp } from '../../app/context';
import { confidenceRank } from '../../domain/confidence';
import type { DaySummary } from '../../domain/types';
import { useI18n, type MessageId } from '../../i18n';
import { useSelection } from '../../state/selection';
import { useSettings } from '../../state/settings';
import { useView, type DaySort } from '../../state/view';
import { DASH, fmtDayRain, fmtGhi, fmtHours, fmtIrradiation, fmtTemp, fmtWindGusts } from '../ui/format';
import { ConfidenceMeter, ScoreDisc, layerLabelKey, wmoIcon, wmoLabel } from '../ui/indicators';

function sortValue(d: DaySummary, k: DaySort): number {
  switch (k) {
    case 'date':
      return -d.start;
    case 'score':
      return d.score ?? -1;
    case 'irradiation':
      return d.irradiation ?? -1;
    case 'sunshine':
      return d.sunshineHours ?? -1;
    case 'confidence':
      return confidenceRank(d.confidence) * 1000 + (d.score ?? 0);
  }
}

/** All days in one table, best first by any of the sortable columns. */
export function DaysTable({ dateKey }: { dateKey: string }) {
  const i18n = useI18n();
  const { forecast } = useApp();
  const unit = useSettings((s) => s.tempUnit);
  const setDate = useSelection((s) => s.setDate);
  const sort = useView((s) => s.daySort);
  const setView = useView((s) => s.setView);
  const a = forecast.analysis!;
  const tz = a.timezone;
  const days = useMemo(() => [...a.days].sort((x, y) => sortValue(y, sort) - sortValue(x, sort)), [a.days, sort]);

  const cols: Array<{ label: string; sort?: DaySort; left?: boolean; cell: (d: DaySummary) => ReactNode }> = [
    {
      label: i18n.t('days.score'),
      sort: 'score',
      left: true,
      cell: (d) => (
        <span className="inline-flex items-center gap-2.5">
          <ScoreDisc score={d.score} category={d.category} size="sm" />
          {d.category ? i18n.t(`cat.${d.category}` as MessageId) : i18n.t('days.noData')}
        </span>
      ),
    },
    { label: i18n.t('sky.window'), cell: (d) => (d.bestWindow ? i18n.hours(d.bestWindow.start, d.bestWindow.end, tz) : DASH) },
    { label: i18n.t('days.sunshine'), sort: 'sunshine', cell: (d) => fmtHours(i18n, d.sunshineHours) },
    { label: i18n.t('days.irradiation'), sort: 'irradiation', cell: (d) => fmtIrradiation(i18n, d.irradiation) },
    { label: i18n.t('days.peak'), cell: (d) => fmtGhi(i18n, d.peakGhi) },
    {
      label: i18n.t('var.weatherCode'),
      left: true,
      cell: (d) => {
        const Icon = wmoIcon(d.weatherCode);
        return (
          <span className="inline-flex items-center gap-2" title={d.predominantLayer ? `${i18n.t('days.layer')}: ${i18n.t(layerLabelKey(d.predominantLayer))}` : undefined}>
            <Icon size={17} className="shrink-0 text-ink-2" aria-hidden="true" />
            {wmoLabel(i18n, d.weatherCode)}
          </span>
        );
      },
    },
    {
      label: i18n.t('days.temp'),
      cell: (d) => (d.tempMin === null ? DASH : i18n.t('days.tempRange', { min: fmtTemp(i18n, d.tempMin, unit), max: fmtTemp(i18n, d.tempMax, unit) })),
    },
    { label: i18n.t('rain.daytime'), cell: (d) => <span title={i18n.t('rain.note')}>{fmtDayRain(i18n, d)}</span> },
    { label: i18n.t('days.wind'), cell: (d) => fmtWindGusts(i18n, d.windDir, d.windMax, d.gustMax) },
    {
      label: i18n.t('timeline.agreement'),
      sort: 'confidence',
      left: true,
      cell: (d) => (
        <span className="inline-flex items-center gap-2">
          <ConfidenceMeter level={d.confidence} showLabel={false} className="text-ink-2" />
          {d.score !== null && (d.familiesWithRadiation <= 1 || d.coverage < 0.75) && <span className="text-ink-2">{i18n.t('timeline.fewModels')}</span>}
        </span>
      ),
    },
  ];

  const header = (label: string, key: DaySort | undefined, left: boolean) => (
    <th
      key={label}
      scope="col"
      className={clsx(left && '!text-left', key === 'date' && 'left-0 !z-[2] !pl-3')}
      aria-sort={key && sort === key ? (key === 'date' ? 'ascending' : 'descending') : undefined}
    >
      {key ? (
        <button
          type="button"
          className={clsx('inline-flex min-h-8 items-center gap-1 underline-offset-4 hover:underline', sort === key && 'font-medium text-ink')}
          onClick={() => setView({ daySort: key })}
          title={i18n.t('days.sortBy', { column: label })}
        >
          {label}
          <ArrowDown size={14} className={clsx(sort !== key && 'opacity-0')} aria-hidden="true" />
        </button>
      ) : (
        label
      )}
    </th>
  );

  return (
    <section aria-labelledby="days-title">
      <h2 id="days-title" className="section-title">
        {i18n.t('days.title')}
      </h2>
      <p className="mt-1.5 max-w-[65ch] text-ink-2">{i18n.t('days.lead')}</p>
      <div className="scroll-x mt-4">
        <table className="data-table [&_:is(td,th):not(:first-child)]:!px-2" data-testid="days-table">
          <thead>
            <tr>
              {header(i18n.t('days.day'), 'date', true)}
              {cols.map((c) => header(c.label, c.sort, Boolean(c.left)))}
            </tr>
          </thead>
          <tbody>
            {days.map((d) => {
              const active = d.dateKey === dateKey;
              return (
                <tr key={d.dateKey} className={clsx('cursor-pointer', active ? 'bg-accent-soft' : 'bg-page hover:bg-panel-2')} onClick={() => setDate(d.dateKey)}>
                  <th scope="row" className="sticky left-0 z-[1] bg-inherit !pl-3 !text-ink">
                    <button type="button" aria-pressed={active} className="text-left">
                      <span className={clsx('block text-[0.9375rem]', active ? 'font-semibold' : 'font-medium')}>
                        {i18n.dayLabel(d.dateKey, tz, a.summary.todayKey)}
                      </span>
                      <span className="block text-xs text-ink-2">{i18n.dateLabel(d.dateKey, tz)}</span>
                    </button>
                  </th>
                  {cols.map((c) => (
                    <td key={c.label} className={clsx(c.left && '!text-left')}>
                      {c.cell(d)}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
