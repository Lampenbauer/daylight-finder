import { lazy, Suspense, useCallback, useMemo } from 'react';
import { useApp } from '../../app/context';
import type { HourSlot } from '../../domain/types';
import { useMediaQuery } from '../../hooks/useEnvironment';
import { useI18n } from '../../i18n';
import { useSelection } from '../../state/selection';
import type { ChartFrame } from '../charts/common';
import { ModelComparisonChart } from '../charts/ModelComparisonChart';
import { RainChart } from '../charts/RainChart';
import { RadiationChart } from '../charts/RadiationChart';
import { CHART_TOKENS } from '../charts/theme';
import { SkyStage } from '../sky/SkyStage';
import { DaysTable } from './DaysTable';
import { DetailsPanel } from './DetailsPanel';
import { FreshnessBar } from './FreshnessBar';
import { HourlyTimeline } from './HourlyTimeline';
import { TimeBar, TimeBarPlaceholder } from './TimeBar';
import { useDayView } from './useDayView';
import { useHourStepper } from './useHourStepper';

const MapPanel = lazy(() => import('../map/MapPanel'));

/**
 * The page follows the questions of a visitor: when does it get bright (sky), where is it brighter
 * (map, right below the bar with its hour), how does that day go (timeline), how much light is it
 * (radiation), which other day is good (table), how certain is it (models).
 */
export function ForecastPage() {
  const i18n = useI18n();
  const { forecast, theme } = useApp();
  const setSlot = useSelection((s) => s.setSlot);
  const setPlaying = useSelection((s) => s.setPlaying);
  const view = useDayView(forecast.analysis, forecast.now);
  const desktop = useMediaQuery('(min-width: 1024px)');
  const failed = forecast.forecasts.length === 0 && forecast.sources.every((s) => s.state !== 'loading');
  const stepper = useHourStepper(forecast.analysis, view?.selected?.end ?? null);

  const frame: ChartFrame | null = useMemo(() => {
    if (!forecast.analysis || !view) return null;
    return {
      tokens: CHART_TOKENS[theme],
      i18n,
      tz: forecast.analysis.timezone,
      dateKey: view.dateKey,
      todayKey: view.todayKey,
      rangeStart: view.rangeStart,
      rangeEnd: view.rangeEnd,
      slots: view.visible,
      selectedEnd: view.selected?.end ?? null,
      now: forecast.now,
    };
  }, [forecast.analysis, forecast.now, view, theme, i18n]);

  const onHour = useCallback(
    (slot: Pick<HourSlot, 'end' | 'dateKey'>) => {
      setPlaying(false);
      setSlot(slot.end, slot.dateKey);
    },
    [setPlaying, setSlot],
  );
  const onSelect = (end: number) => view && onHour({ end, dateKey: view.dateKey });

  return (
    <>
      <SkyStage view={view} onHour={onHour} onStep={stepper.step} />
      {view ? <TimeBar view={view} stepper={stepper} /> : !failed && <TimeBarPlaceholder />}
      <Suspense fallback={<div className="skeleton h-[600px] !rounded-none" />}>
        <MapPanel compact={!desktop} slotEnd={view?.selected?.end ?? null} />
      </Suspense>

      <div className="flex flex-col gap-16 pb-16 pt-8 lg:gap-24 lg:pb-24 lg:pt-12">
        {view && (
          <section className="shell grid grid-cols-1 content-start gap-x-12 gap-y-10 lg:grid-cols-[minmax(0,1fr)_340px]" aria-labelledby="timeline-title">
            <HourlyTimeline view={view} />
            <DetailsPanel slot={view.selected} />
          </section>
        )}

        {frame && (
          <div className="shell">
            <RadiationChart frame={frame} onSelect={onSelect} />
          </div>
        )}

        {frame && (
          <div className="shell">
            <RainChart frame={frame} onSelect={onSelect} />
          </div>
        )}

        {view && (
          <div className="shell">
            <DaysTable dateKey={view.dateKey} />
          </div>
        )}

        {frame && (
          <section className="shell" aria-labelledby="agree-title">
            <h2 id="agree-title" className="section-title">
              {i18n.t('agree.title')}
            </h2>
            <p className="mt-1.5 max-w-[70ch] text-ink-2">
              {i18n.t('agree.lead')}{' '}
              <a className="link" href="#/methodology">
                {i18n.t('agree.method')}
              </a>
              ,{' '}
              <a className="link" href="#/models">
                {i18n.t('agree.models')}
              </a>
            </p>
            <div className="mt-7">
              <ModelComparisonChart frame={frame} onSelect={onSelect} />
            </div>
            <FreshnessBar />
          </section>
        )}
      </div>
    </>
  );
}
