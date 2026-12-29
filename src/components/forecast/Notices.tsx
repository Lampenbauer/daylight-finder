import { Clock, TriangleExclamationPoint, WifiOff, type LucideIcon } from 'lucide-react';
import { useApp } from '../../app/context';
import { useOnline } from '../../hooks/useEnvironment';
import { STALE_AFTER_S } from '../../hooks/useForecast';
import { useI18n } from '../../i18n';

/** Problems that limit the forecast on screen: offline, old data, request limits, failed sources. */
export function StatusNotices() {
  const i18n = useI18n();
  const { forecast } = useApp();
  const online = useOnline();
  if (forecast.forecasts.length === 0) return null;
  const tz = forecast.analysis?.timezone ?? 'UTC';
  const failed = forecast.sources.filter((s) => s.state === 'error').length;
  const stale = forecast.retrievedAt !== null && forecast.now - forecast.retrievedAt > STALE_AFTER_S;
  const dailyLimit = forecast.errors.some((e) => e.kind === 'daily-limit') || forecast.blockedUntil !== null;
  const rateLimit = forecast.errors.some((e) => e.kind === 'rate-limit');

  const notices: Array<[LucideIcon, string]> = [];
  if (!online) {
    const time = forecast.newestRetrievedAt ? i18n.stamp(forecast.newestRetrievedAt, tz, forecast.now) : '–';
    notices.push([WifiOff, i18n.t('fresh.offline', { time })]);
  }
  if (dailyLimit) notices.push([TriangleExclamationPoint, i18n.t('err.dailyLimit')]);
  else {
    if (rateLimit) notices.push([TriangleExclamationPoint, i18n.t('err.rateLimit')]);
    if (online && stale) notices.push([Clock, i18n.t('fresh.stale')]);
    if (failed > 0) notices.push([TriangleExclamationPoint, i18n.t('err.someFailed', { n: failed })]);
  }
  if (!notices.length) return null;
  return (
    <ul className="mb-5 flex flex-col gap-1.5" role="status">
      {notices.map(([Icon, text]) => (
        <li key={text} className="flex w-fit items-start gap-2 rounded-lg bg-warn-soft px-3 py-2 text-[0.8125rem] text-warn">
          <Icon size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
          {text}
        </li>
      ))}
    </ul>
  );
}

/** Shown when no forecast at all could be loaded (all sources failed). */
export function ErrorNotice() {
  const i18n = useI18n();
  const { forecast } = useApp();
  const anyOk = forecast.forecasts.length > 0;
  const allSettled = forecast.sources.every((s) => s.state !== 'loading');
  if (anyOk || !allSettled || forecast.requested.length === 0) return null;
  const kinds = new Set(forecast.errors.map((e) => e.kind));
  const message = kinds.has('daily-limit')
    ? i18n.t('err.dailyLimit')
    : kinds.has('rate-limit')
      ? i18n.t('err.rateLimit')
      : kinds.has('network')
        ? i18n.t('err.network')
        : null;
  return (
    <div role="alert" className="flex max-w-[640px] flex-wrap items-center gap-x-6 gap-y-3 rounded-lg bg-warn-soft p-5 text-warn">
      <div className="min-w-0 flex-1 basis-64">
        <p className="font-semibold">{i18n.t('err.allFailed')}</p>
        {message && <p className="mt-0.5">{message}</p>}
      </div>
      {!kinds.has('daily-limit') && (
        <button type="button" className="btn !border-current" onClick={forecast.refetch}>
          {i18n.t('err.retry')}
        </button>
      )}
    </div>
  );
}
