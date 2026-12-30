import { ChevronLeft, ChevronRight, Pause, Play, Satellite } from 'lucide-react';
import { useApp } from '../../app/context';
import { useI18n, type MessageId } from '../../i18n';
import { useMediaQuery } from '../../hooks/useEnvironment';
import { useSelection } from '../../state/selection';
import { ConfidenceMeter, LightIcon, ScoreDisc } from '../ui/indicators';
import type { useHourStepper } from './useHourStepper';
import type { DayView } from './useDayView';

/** Keeps the place of the bar while the forecast loads, so that the map below does not jump. */
export function TimeBarPlaceholder() {
  return (
    <div className="border-b border-line bg-page pt-[var(--safe-top)]" aria-hidden="true">
      <div className="min-h-14 lg:min-h-16" />
    </div>
  );
}

/**
 * The selected hour. The bar rests on the horizon and then stays at the top of the window, because
 * the timeline, map and charts below all show this hour.
 */
export function TimeBar({ view, stepper }: { view: DayView; stepper: ReturnType<typeof useHourStepper> }) {
  const i18n = useI18n();
  const { forecast } = useApp();
  const setSlot = useSelection((s) => s.setSlot);
  const setPlaying = useSelection((s) => s.setPlaying);
  // The smallest phones have no room for a long weekday name and the date.
  const narrow = useMediaQuery('(max-width: 374px)');
  const a = forecast.analysis!;
  const s = view.selected;
  if (!s) return null;
  const current = a.slots.find((x) => x.start <= forecast.now && x.end > forecast.now);
  const day = i18n.dayLabel(s.dateKey, a.timezone, a.summary.todayKey, narrow ? 'short' : 'long');
  return (
    <div
      className="sticky top-0 z-30 border-b border-line bg-page pt-[var(--safe-top)]"
      role="group"
      aria-label={i18n.t('time.bar')}
      data-testid="time-bar"
    >
      <div className="shell flex min-h-14 items-center gap-x-4 lg:min-h-16 lg:gap-x-6">
        <div className="-ml-2 flex shrink-0 items-center">
          <button type="button" className="btn btn-ghost btn-icon" onClick={() => stepper.step(-1)} aria-label={i18n.t('time.prev')} title={i18n.t('time.prev')}>
            <ChevronLeft size={20} />
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-icon"
            onClick={stepper.toggle}
            aria-pressed={stepper.playing}
            aria-label={i18n.t(stepper.playing ? 'time.pause' : 'time.play')}
            title={i18n.t(stepper.playing ? 'time.pause' : 'time.play')}
          >
            {stepper.playing ? <Pause size={18} /> : <Play size={18} />}
          </button>
          <button type="button" className="btn btn-ghost btn-icon" onClick={() => stepper.step(1)} aria-label={i18n.t('time.next')} title={i18n.t('time.next')}>
            <ChevronRight size={20} />
          </button>
        </div>
        <p className="tnum min-w-0 flex-1 text-[0.9375rem] font-medium leading-tight sm:flex-none lg:min-w-[17rem] lg:text-[1.0625rem]" aria-live={stepper.playing ? 'off' : 'polite'}>
          <span className="block whitespace-nowrap sm:inline">
            {day}, {i18n.dayMonth(s.dateKey, a.timezone)}
            {/* On phones the time has a line of its own. */}
            <span className="max-sm:sr-only">, </span>
          </span>
          <span className="inline-block whitespace-nowrap">{i18n.hours(s.start, s.end, a.timezone)}</span>
        </p>
        <ScoreDisc score={s.score} category={s.category} className="shrink-0" />
        {s.nowcastShift !== undefined && (
          <span className="shrink-0 text-ink-2" role="img" aria-label={i18n.t('time.nowcast')} title={i18n.t('time.nowcast')} data-testid="nowcast">
            <Satellite size={17} aria-hidden="true" />
          </span>
        )}
        <span className="hidden min-w-0 truncate font-medium md:inline">{s.category && i18n.t(`cat.${s.category}` as MessageId)}</span>
        <span className="hidden shrink-0 items-center gap-2 text-ink-2 lg:inline-flex">
          <LightIcon type={s.lightType} size={17} />
          {i18n.t(`light.${s.lightType}` as MessageId)}
        </span>
        {s.isDaylight && (
          <span className="hidden shrink-0 text-ink-2 xl:inline">
            <ConfidenceMeter level={s.confidence} />
          </span>
        )}
        {current && current.end !== s.end && (
          <button
            type="button"
            className="btn ml-auto hidden shrink-0 sm:inline-flex"
            onClick={() => {
              setPlaying(false);
              setSlot(current.end, current.dateKey);
            }}
          >
            {i18n.t('time.now')}
          </button>
        )}
      </div>
    </div>
  );
}
