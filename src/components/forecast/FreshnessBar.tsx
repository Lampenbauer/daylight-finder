import clsx from 'clsx';
import { useEffect, useRef } from 'react';
import { ChevronDown, RefreshCw } from 'lucide-react';
import { useApp } from '../../app/context';
import { useModelRuns } from '../../hooks/useForecast';
import { useI18n } from '../../i18n';

/**
 * Three distinct timestamps: when data was retrieved, when each model run was initialised, and the
 * validity period of the forecast.
 */
export function FreshnessBar() {
  const i18n = useI18n();
  const { forecast } = useApp();
  const runs = useModelRuns(forecast.requested);
  const a = forecast.analysis;

  // Close the popover with Escape or a click elsewhere, as it covers the content below.
  const runsRef = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const close = (e: Event) => {
      const el = runsRef.current;
      if (!el?.open) return;
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !el.contains(e.target as Node)) el.open = false;
    };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', close);
    };
  }, []);
  const tz = a?.timezone ?? 'UTC';
  const now = forecast.now;

  const ok = forecast.sources.filter((s) => s.state === 'ok').length;
  const total = forecast.requested.length;
  const lastValid = Math.max(0, ...forecast.forecasts.map((f) => f.lastValidTime ?? 0));
  const firstSlot = a?.slots[0]?.start ?? null;

  return (
    <div className="mt-10 border-t border-line pt-3 text-[0.8125rem] text-ink-2">
      <div className="relative flex flex-wrap items-center gap-x-6 gap-y-1">
        <span className="tnum" data-testid="retrieved">
          {forecast.newestRetrievedAt
            ? i18n.t('fresh.retrieved', { time: i18n.stamp(forecast.newestRetrievedAt, tz, now) })
            : '–'}
        </span>
        <span className="tnum">{i18n.t('fresh.models', { ok, total })}</span>
        {firstSlot !== null && lastValid > 0 && (
          <span className="tnum hidden sm:inline">
            {i18n.t('fresh.validity', {
              from: i18n.dateLabel(a!.days[0]?.dateKey ?? a!.summary.todayKey, tz),
              to: i18n.stamp(lastValid, tz, now),
            })}
          </span>
        )}
        {/* On narrow screens the popover is aligned with the row, so that it never leaves the viewport. */}
        <details ref={runsRef} className="group lg:relative" data-testid="model-runs">
          <summary className="flex min-h-10 cursor-pointer list-none items-center gap-1 hover:text-ink [&::-webkit-details-marker]:hidden">
            {i18n.t('fresh.runs')}
            <ChevronDown size={16} className="transition-transform group-open:rotate-180" aria-hidden="true" />
          </summary>
          <div className="popover absolute bottom-full left-0 z-20 mb-1.5 w-[min(340px,100%)] p-4 lg:w-[340px]">
            <ul className="space-y-1">
              {forecast.requested.map((s) => {
                const r = runs.get(s.id);
                const st = forecast.sources.find((x) => x.source.id === s.id);
                return (
                  <li key={s.id} className="flex items-center justify-between gap-3">
                    <span className="truncate text-ink">{s.label}</span>
                    <span className="tnum shrink-0 text-ink-2">
                      {r?.initTime ? i18n.t('fresh.init', { time: i18n.stamp(r.initTime, tz, now) }) : '–'}
                      {st?.state === 'error' && <span className="ml-2 text-warn">{i18n.t('models.status.error')}</span>}
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>
        </details>
        <button
          type="button"
          className="btn btn-ghost -mr-3 ml-auto"
          onClick={forecast.refetch}
          disabled={forecast.isFetching || forecast.blockedUntil !== null}
        >
          <RefreshCw size={15} aria-hidden="true" className={clsx(forecast.isFetching && 'animate-spin')} />
          {i18n.t('fresh.refresh')}
        </button>
      </div>
    </div>
  );
}
