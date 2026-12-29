import clsx from 'clsx';
import { RefreshCw } from 'lucide-react';
import { useEffect, type CSSProperties } from 'react';
import { useApp } from '../../app/context';
import type { MessageKey } from '../../domain/summary';
import type { HourSlot } from '../../domain/types';
import { renderMessage, useI18n } from '../../i18n';
import { useSelection } from '../../state/selection';
import { HORIZONS, useSettings } from '../../state/settings';
import { useSky } from '../../state/sky';
import { ErrorNotice, StatusNotices } from '../forecast/Notices';
import type { DayView } from '../forecast/useDayView';
import { CLOUD_ICON, cloudColor } from './cloudTexture';
import { HorizonPlaceholder, HorizonStrip } from './HorizonStrip';
import { RAIN_ON_SKY } from './rainTexture';
import { skyColors, type SkyColors } from './skyColors';

export function skyStyle(c: SkyColors | null): CSSProperties | undefined {
  return c ? ({ '--sky-top': c.top, '--sky-horizon': c.horizon, '--sky-ink': c.ink } as CSSProperties) : undefined;
}

const AGREEMENT: MessageKey[] = ['summary.agreeHigh', 'summary.agreeModerate', 'summary.agreeLow', 'summary.agreeInsufficient', 'summary.fraction'];

/** The answer, under the sky of the selected hour, with all days on one horizon. */
export function SkyStage({
  view,
  onHour,
  onStep,
}: {
  view: DayView | null;
  onHour: (slot: HourSlot) => void;
  onStep: (dir: 1 | -1) => void;
}) {
  const i18n = useI18n();
  const { forecast, theme } = useApp();
  const setDate = useSelection((s) => s.setDate);
  const horizon = useSettings((s) => s.horizonDays);
  const setSetting = useSettings((s) => s.set);
  const a = forecast.analysis;
  const colors = skyColors(view?.selected ?? null, theme);
  const { top, horizon: low, ink } = colors;

  useEffect(() => {
    useSky.setState({ colors: { top, horizon: low, ink } });
  }, [top, low, ink]);
  useEffect(() => () => useSky.setState({ colors: null }), []);

  const failed = forecast.forecasts.length === 0 && forecast.sources.every((s) => s.state !== 'loading');

  // The headline already names the window, so the matching sentence is left out. How far the models agree
  // cannot be said before all of them have answered.
  const loading = forecast.sources.some((s) => s.state === 'loading');
  const omitted = new Set<MessageKey>([
    ...(a?.summary.nextBright ? (['summary.best', 'summary.bestOngoing'] as const) : []),
    ...(loading ? AGREEMENT : []),
  ]);
  const sentences = a ? a.summary.sentences.filter((m) => !omitted.has(m.key)) : [];

  return (
    <section className="sky sky-gradient" style={skyStyle(colors)} aria-labelledby="hero-q" aria-busy={!a && !failed} data-testid="hero">
      <div className="shell pb-3 pt-4 lg:pt-8">
        <StatusNotices />
        <p id="hero-q" className="sr-only">
          {i18n.t('hero.question')}
        </p>
        <div className="hero-text grid items-end gap-x-12 gap-y-4 lg:grid-cols-[minmax(0,1.75fr)_minmax(0,1fr)]">
          <h1 className="headline" data-testid="hero-answer">
            {a ? renderMessage(i18n, a.summary.answer, a.timezone, a.summary.todayKey) : i18n.t('hero.question')}
          </h1>
          <p className="max-w-[60ch] text-[0.9375rem] leading-relaxed lg:pb-2 lg:text-base">
            {a
              ? sentences.map((m) => renderMessage(i18n, m, a.timezone, a.summary.todayKey)).join(' ')
              : !failed && i18n.t('hero.loading', { n: forecast.requested.length })}
          </p>
        </div>

        {failed ? (
          <div className="py-10">
            <ErrorNotice />
          </div>
        ) : (
          <>
            <div className="mt-4 flex flex-wrap items-center justify-between gap-x-6 gap-y-3 text-[0.8125rem] lg:mt-8">
              <div className="order-3 flex flex-wrap items-center gap-x-5 gap-y-1 pb-1 sm:order-1 sm:pb-0">
                <span className="inline-flex items-center gap-2">
                  <svg width="22" height="10" aria-hidden="true">
                    <path d="M1,9C6,9 7,2 11,2S16,9 21,9" fill="none" stroke="currentColor" strokeWidth="1.5" strokeDasharray="1 4" strokeLinecap="round" />
                  </svg>
                  {i18n.t('sky.potential')}
                </span>
                <span className="inline-flex items-center gap-2">
                  <svg width="22" height="10" aria-hidden="true">
                    <path d="M1,9C6,9 7,2 11,2S16,9 21,9Z" fill="var(--s5)" stroke="currentColor" strokeWidth="1.5" />
                  </svg>
                  {i18n.t('sky.light')}
                </span>
                <span className="inline-flex items-center gap-2">
                  <svg width="22" height="12" aria-hidden="true">
                    <path d={CLOUD_ICON} fill={cloudColor(100, 'lit')} stroke="currentColor" strokeWidth="1" />
                  </svg>
                  {i18n.t('timeline.clouds')}
                </span>
                <span className="inline-flex items-center gap-2">
                  <svg width="16" height="12" aria-hidden="true">
                    <path d="M4,1l-2,8M9,3l-2,8M14,1l-2,8" fill="none" stroke={RAIN_ON_SKY[theme]} strokeWidth="1.5" strokeLinecap="round" />
                  </svg>
                  {i18n.t('timeline.rain')}
                </span>
                <span className="inline-flex items-center gap-2">
                  <span className="h-[5px] w-5 rounded-full bg-current" aria-hidden="true" />
                  {i18n.t('sky.window')}
                </span>
              </div>
              <div className="order-1 -mx-2 flex items-center gap-1 sm:order-2">
                <button
                  type="button"
                  className="btn gap-1.5 whitespace-nowrap !px-2 !text-[0.8125rem]"
                  onClick={forecast.refetch}
                  disabled={forecast.isFetching || forecast.blockedUntil !== null}
                  title={i18n.t('fresh.refresh')}
                >
                  <RefreshCw size={14} className={clsx(forecast.isFetching && 'animate-spin')} aria-hidden="true" />
                  {/* As wide as with a time, so that the legend beside it does not wrap once the time is there. */}
                  <span className="tnum min-w-[5.25rem] text-left">
                    {forecast.newestRetrievedAt ? i18n.t('sky.asOf', { time: i18n.stamp(forecast.newestRetrievedAt, a?.timezone ?? 'UTC', forecast.now) }) : '–'}
                  </span>
                  <span className="sr-only">{i18n.t('fresh.refresh')}</span>
                </button>
                <div className="seg items-center" role="group" aria-label={i18n.t('days.horizon')}>
                  {HORIZONS.map((h) => (
                    <button key={h} type="button" aria-pressed={horizon === h} onClick={() => setSetting('horizonDays', h)}>
                      {h}
                      <span className="sr-only"> {i18n.t('days.horizon')}</span>
                    </button>
                  ))}
                  <span className="pr-1.5 max-[359px]:hidden" aria-hidden="true">
                    {i18n.t('days.horizon')}
                  </span>
                </div>
              </div>
              <div className="order-2 w-full min-w-0 sm:order-3">
                {a && view ? (
                  <HorizonStrip
                    analysis={a}
                    selected={view.selected}
                    dateKey={view.dateKey}
                    now={forecast.now}
                    onHour={onHour}
                    onDay={setDate}
                    onStep={onStep}
                  />
                ) : (
                  <HorizonPlaceholder days={horizon} />
                )}
              </div>
            </div>
          </>
        )}
      </div>
    </section>
  );
}
