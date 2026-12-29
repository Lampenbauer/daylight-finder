import clsx from 'clsx';
import { Fragment } from 'react';
import { useApp } from '../../app/context';
import { FAMILIES, FAMILY_ORDER, SOURCES, type SourceDef, type VarKey } from '../../config/models';
import { useModelRuns, type SourceState } from '../../hooks/useForecast';
import { useI18n, type I18n, type MessageId } from '../../i18n';
import { useSettings } from '../../state/settings';
import { familyColor } from '../charts/theme';

function variableSummary(i18n: I18n, vars: VarKey[]): string {
  const has = (k: VarKey) => vars.includes(k);
  const parts: string[] = [];
  if (has('ghi')) parts.push('GHI');
  if (has('direct') && has('diffuse')) parts.push(`${i18n.t('var.direct')}, ${i18n.t('var.diffuse')}`);
  if (has('dni')) parts.push('DNI');
  if (has('sunshine')) parts.push(i18n.t('days.sunshine'));
  const layers = (['cloudLow', 'cloudMid', 'cloudHigh'] as VarKey[]).filter(has).length;
  if (layers === 3) parts.push(`${i18n.t('timeline.clouds')} (${(['low', 'mid', 'high'] as const).map((l) => i18n.t(`charts.row.${l}`).toLowerCase()).join(', ')})`);
  else if (has('cloud')) parts.push(i18n.t('timeline.clouds'));
  if (has('visibility')) parts.push(i18n.t('var.visibility'));
  if (has('windSpeed')) parts.push(i18n.t(has('windGusts') ? 'days.wind' : 'wind.title'));
  if (has('ghiSpread')) parts.push('σ');
  if (has('ghiP10')) parts.push('P10–P90');
  return parts.join(', ') || '–';
}

function statusLabel(i18n: I18n, st: SourceState | undefined): { text: string; tone: 'ok' | 'warn' | 'muted' } {
  if (!st) return { text: '–', tone: 'muted' };
  switch (st.state) {
    case 'ok':
      return { text: i18n.t('models.status.ok'), tone: 'ok' };
    case 'loading':
      return { text: i18n.t('models.status.loading'), tone: 'muted' };
    case 'error':
      return { text: `${i18n.t('models.status.error')} (${st.error.kind})`, tone: 'warn' };
    case 'skipped':
      return {
        text: st.reason === 'disabled' ? i18n.t('models.status.disabled') : i18n.t('models.status.skipped'),
        tone: 'muted',
      };
  }
}

export function ModelsPage() {
  const i18n = useI18n();
  const { forecast, theme } = useApp();
  const settings = useSettings();
  const runs = useModelRuns(SOURCES);
  const tz = forecast.analysis?.timezone ?? 'UTC';
  const byId = new Map(forecast.sources.map((s) => [s.source.id, s]));

  const row = (src: SourceDef) => {
    const st = byId.get(src.id);
    const status = statusLabel(i18n, st);
    const run = runs.get(src.id);
    const available = st?.state === 'ok' ? st.data.available : null;
    const end = st?.state === 'ok' ? st.data.lastValidTime : null;
    return (
      <tr key={src.id}>
        <th scope="row" className="min-w-[170px] !whitespace-normal !font-medium">
          <span className="block text-ink">{src.label}</span>
          <code className="block break-all text-[11px] font-normal text-ink-3">{src.apiModel}</code>
        </th>
        <td className="!text-left">
          {i18n.t(`models.type.${src.kind}` as MessageId)}
          {src.role === 'ensemble-mean' && src.members ? (
            <span className="block text-[11px] text-ink-3">{i18n.t('models.ensemble', { m: src.members })}</span>
          ) : null}
        </td>
        <td className="!text-left">{src.resolution}</td>
        <td className="!text-left">{src.temporal}</td>
        <td className="!text-left">
          {i18n.t('models.horizon.days', { d: i18n.num(src.horizonDays, src.horizonDays % 1 ? 1 : 0) })}
          {end && <span className="block text-[11px] text-ink-3">{i18n.t('models.horizonReached', { time: i18n.stamp(end, tz, forecast.now) })}</span>}
        </td>
        <td className="min-w-[260px] !whitespace-normal !text-left">
          {available ? variableSummary(i18n, available) : <span className="text-ink-3">{variableSummary(i18n, src.vars)}</span>}
        </td>
        <td className="!text-left">
          <span className={clsx(status.tone === 'ok' && 'text-ink', status.tone === 'warn' && 'text-warn', status.tone === 'muted' && 'text-ink-3')}>
            {status.text}
          </span>
        </td>
        <td>{run?.initTime ? i18n.stamp(run.initTime, tz, forecast.now) : '–'}</td>
      </tr>
    );
  };

  return (
    <div className="shell pb-20 pt-8 lg:pt-14">
      <h1 className="headline">{i18n.t('models.title')}</h1>
      <p className="mt-4 max-w-[68ch] text-base text-ink-2">{i18n.t('models.intro')}</p>

      <div className="mt-10">
        <div className="scroll-x">
          <table className="data-table min-w-[960px]" data-testid="models-table">
            <thead>
              <tr>
                <th scope="col">{i18n.t('models.col.model')}</th>
                <th scope="col" className="!text-left">
                  {i18n.t('models.col.type')}
                </th>
                <th scope="col" className="!text-left">
                  {i18n.t('models.col.resolution')}
                </th>
                <th scope="col" className="!text-left">
                  {i18n.t('models.col.temporal')}
                </th>
                <th scope="col" className="!text-left">
                  {i18n.t('models.col.horizon')}
                </th>
                <th scope="col" className="!text-left">
                  {i18n.t('models.col.variables')}
                </th>
                <th scope="col" className="!text-left">
                  {i18n.t('models.col.status')}
                </th>
                <th scope="col">{i18n.t('models.col.init')}</th>
              </tr>
            </thead>
            <tbody>
              {FAMILY_ORDER.map((f) => {
                const fam = FAMILIES[f];
                const enabled = settings.enabledFamilies.includes(f);
                return (
                  <Fragment key={f}>
                    <tr>
                      <td colSpan={8} className="!whitespace-normal !border-line-strong !pt-9 !text-left">
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 py-0.5">
                          <span className="h-3 w-3 rounded-full" style={{ background: familyColor(f, theme) }} aria-hidden="true" />
                          <span className="sub-title">{fam.label}</span>
                          <span className="text-ink-2">{fam.provider}</span>
                          <label className="ml-auto flex items-center gap-2 text-xs text-ink-2">
                            <input
                              type="checkbox"
                              checked={enabled}
                              onChange={() => settings.toggleFamily(f)}
                              className="h-4 w-4 accent-[var(--accent)]"
                            />
                            {i18n.t('models.familyEnabled')}
                          </label>
                          {fam.noteKey && <span className="basis-full text-xs text-ink-3">{i18n.t(fam.noteKey as MessageId)}</span>}
                        </div>
                      </td>
                    </tr>
                    {SOURCES.filter((s) => s.family === f).map(row)}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
