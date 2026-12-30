import clsx from 'clsx';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useApp } from '../../app/context';
import { fogIndex } from '../../domain/clouds';
import { hourPrecip, RAIN_MIN } from '../../domain/precip';
import type { HourSlot } from '../../domain/types';
import { useI18n, type I18n, type MessageId } from '../../i18n';
import { useSelection } from '../../state/selection';
import { useSettings, type TempUnit } from '../../state/settings';
import { useView } from '../../state/view';
import { DASH, fmtCsi, fmtDayRain, fmtGhi, fmtHours, fmtIrradiation, fmtMinutes, fmtMm, fmtMmRange, fmtPct, fmtTemp, fmtVisibility, fmtWind, fmtWindGusts } from '../ui/format';
import { ConfidenceMeter, LightIcon, ScoreDisc, WindArrow, scoreVar } from '../ui/indicators';
import type { DayView } from './useDayView';

/** Height of the light columns (px). */
const BAR_H = 116;
/** Height of the rain bars (px), and the amount that fills them on all but very wet days (mm). */
const RAIN_H = 24;
const RAIN_FULL = 2;
/** One row per quantity; every hour is a column across all rows. */
const ROWS = `30px ${BAR_H + 10}px 30px 30px repeat(4, 20px) ${RAIN_H + 28}px 30px 30px 30px`;

function rangeText(s: { min: number; max: number; n: number } | undefined, fmt: (v: number) => string) {
  if (!s || s.n < 2) return '';
  return ` (${fmt(s.min)}–${fmt(s.max)})`;
}

/** Tooltip content: the values of one hour. */
function SlotSummary({ slot, i18n, tz, tempUnit }: { slot: HourSlot; i18n: I18n; tz: string; tempUnit: TempUnit }) {
  const c = slot.consensus;
  const rain = hourPrecip(slot);
  const rows: Array<[string, string]> = [
    [i18n.t('var.ghi'), fmtGhi(i18n, c.ghi?.value) + rangeText(c.ghi, (v) => i18n.num(Math.round(v)))],
    [i18n.t('var.clearSky'), fmtGhi(i18n, slot.sun.csGhi)],
    [i18n.t('var.sunshine'), fmtMinutes(i18n, c.sunshine?.value)],
    [i18n.t('var.cloud'), fmtPct(i18n, c.cloud?.value)],
    [i18n.t('var.visibility'), fmtVisibility(i18n, c.visibility?.value)],
    [i18n.t('var.precipProb'), fmtPct(i18n, rain.prob)],
    [i18n.t(rain.snow ? 'wmo.73' : 'var.precip'), fmtMm(i18n, rain.amount) + (rain.range && rain.range.max >= RAIN_MIN ? ` (${fmtMmRange(i18n, rain.range).replace(/ mm$/, '')})` : '')],
    [i18n.t('wind.withGusts'), fmtWindGusts(i18n, c.windDir?.value, c.windSpeed?.value, c.windGusts?.value)],
    [i18n.t('var.temp'), fmtTemp(i18n, c.temp?.value, tempUnit)],
  ];
  return (
    <div className="text-xs">
      <div className="mb-2 flex items-center justify-between gap-3">
        <span className="tnum text-[0.9375rem] font-medium">{i18n.hours(slot.start, slot.end, tz)}</span>
        <ScoreDisc score={slot.score} category={slot.category} size="sm" />
      </div>
      <dl className="grid grid-cols-[auto_auto] gap-x-4 gap-y-0.5">
        {rows.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-ink-2">{k}</dt>
            <dd className="tnum text-right font-medium">{v}</dd>
          </div>
        ))}
      </dl>
      {slot.nowcastShift !== undefined && <p className="mt-1.5 text-ink-2">{i18n.t('time.nowcast')}</p>}
    </div>
  );
}

function CloudCell({ value }: { value: number | null }) {
  return (
    <span
      className={clsx('block h-[18px] w-[calc(100%-2px)] self-center', value === null && 'border border-dashed border-line-strong')}
      style={value === null ? undefined : { background: `color-mix(in srgb, var(--cloud-1) ${Math.round(5 + 0.95 * Math.min(100, value))}%, var(--panel-2))` }}
    />
  );
}

interface TipState {
  slot: HourSlot;
  x: number;
  y: number;
  below: boolean;
}

export function HourlyTimeline({ view }: { view: DayView }) {
  const i18n = useI18n();
  const { forecast } = useApp();
  const tempUnit = useSettings((s) => s.tempUnit);
  const setDate = useSelection((s) => s.setDate);
  const setSlot = useSelection((s) => s.setSlot);
  const setPlaying = useSelection((s) => s.setPlaying);
  const mode = useView((s) => (s.tables.includes('timeline') ? 'table' : 'visual'));
  const setTable = useView((s) => s.setTable);
  const [tip, setTip] = useState<TipState | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const a = forecast.analysis!;
  const now = forecast.now;

  useEffect(() => {
    if (!tip) return;
    const hide = () => setTip(null);
    window.addEventListener('scroll', hide, { passive: true, capture: true });
    return () => window.removeEventListener('scroll', hide, { capture: true });
  }, [tip]);

  // Keep the selected hour in view when the day or selection changes.
  // Horizontal only: scrollIntoView would also scroll the page vertically.
  useEffect(() => {
    const sc = scroller.current;
    const el = sc?.querySelector<HTMLElement>('[data-selected="true"]');
    if (!sc || !el || sc.scrollWidth <= sc.clientWidth) return;
    const r = el.getBoundingClientRect();
    const sr = sc.getBoundingClientRect();
    const left = sc.scrollLeft + (r.left - sr.left) - sc.clientWidth / 2 + r.width / 2;
    sc.scrollTo({ left: Math.max(0, left), behavior: 'smooth' });
  }, [view.dateKey, view.selected?.end]);

  const tz = a.timezone;
  const idx = view.dateKeys.indexOf(view.dateKey);
  const prevKey = idx > 0 ? view.dateKeys[idx - 1] : undefined;
  const nextKey = idx >= 0 && idx < view.dateKeys.length - 1 ? view.dateKeys[idx + 1] : undefined;
  const maxCs = Math.max(1, ...view.visible.map((s) => s.sun.csGhi), ...view.visible.map((s) => s.consensus.ghi?.value ?? 0));
  const maxRain = Math.max(RAIN_FULL, ...view.visible.map((s) => s.consensus.precip?.value ?? 0));
  const w = view.window;

  const showTip = (slot: HourSlot, el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    const below = r.top < 300;
    setTip({ slot, x: r.left + r.width / 2, y: below ? r.bottom + 8 : r.top - 8, below });
  };

  const labels: ReactNode[] = [
    '',
    i18n.t('timeline.light'),
    'Score',
    i18n.t('timeline.type'),
    `${i18n.t('timeline.clouds')} ${i18n.t('charts.row.high').toLowerCase()}`,
    `${i18n.t('timeline.clouds')} ${i18n.t('charts.row.mid').toLowerCase()}`,
    `${i18n.t('timeline.clouds')} ${i18n.t('charts.row.low').toLowerCase()}`,
    i18n.t('charts.row.fog'),
    i18n.t('timeline.rain'),
    `${i18n.t('wind.title')}, km/h`,
    i18n.t('days.temp'),
    i18n.t('timeline.agreement'),
  ];

  return (
    <div className="min-w-0" data-testid="timeline">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
        <h2 id="timeline-title" className="section-title">
          {i18n.t('timeline.title', { day: i18n.dayLabel(view.dateKey, tz, view.todayKey) })}
        </h2>
        <div className="flex items-center gap-2">
          <div className="flex">
            <button
              type="button"
              className="btn btn-ghost btn-icon"
              disabled={!prevKey}
              onClick={() => prevKey && setDate(prevKey)}
              aria-label={i18n.t('timeline.prevDay')}
              title={i18n.t('timeline.prevDay')}
            >
              <ChevronLeft size={20} />
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-icon"
              disabled={!nextKey}
              onClick={() => nextKey && setDate(nextKey)}
              aria-label={i18n.t('timeline.nextDay')}
              title={i18n.t('timeline.nextDay')}
            >
              <ChevronRight size={20} />
            </button>
          </div>
          <div className="seg" role="group" aria-label={i18n.t('timeline.visual')}>
            <button type="button" aria-pressed={mode === 'visual'} onClick={() => setTable('timeline', false)}>
              {i18n.t('timeline.visual')}
            </button>
            <button type="button" aria-pressed={mode === 'table'} onClick={() => setTable('timeline', true)}>
              {i18n.t('timeline.table')}
            </button>
          </div>
        </div>
      </div>

      <DayFacts view={view} />

      {mode === 'visual' ? (
        <>
          <div
            ref={scroller}
            className="scroll-x -mx-4 mt-6 px-4 pb-2 sm:-mx-6 sm:px-6 lg:mx-0 lg:px-0"
            onPointerLeave={() => setTip(null)}
            data-testid="timeline-cells"
          >
            <div
              className="grid min-w-full"
              style={{ gridTemplateColumns: `max-content repeat(${view.visible.length}, minmax(46px, 1fr))`, gridTemplateRows: ROWS }}
              role="listbox"
              aria-label={i18n.t('sky.slider')}
              aria-orientation="horizontal"
            >
              <div
                className="sticky -left-4 z-10 row-span-full grid grid-rows-subgrid items-center bg-page pl-4 pr-3 -ml-4 text-xs text-ink-2 sm:-left-6 sm:-ml-6 sm:pl-6 lg:left-0 lg:ml-0 lg:pl-0 lg:pr-5 lg:text-[0.8125rem]"
                aria-hidden="true"
              >
                {labels.map((l, i) => (
                  <span key={i} className="whitespace-nowrap">
                    {l}
                  </span>
                ))}
              </div>
              {view.visible.map((s) => {
                const c = s.consensus;
                const ghi = c.ghi?.value ?? null;
                const wind = c.windSpeed?.value ?? null;
                const rain = hourPrecip(s);
                const wet = rain.amount !== null && rain.amount >= RAIN_MIN;
                const inWindow = w !== null && s.start >= w.start && s.end <= w.end;
                const isNow = s.start <= now && s.end > now;
                const selected = view.selected?.end === s.end;
                const height = (v: number) => Math.round((v / maxCs) * BAR_H);
                return (
                  <button
                    key={s.end}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    data-selected={selected}
                    onClick={() => {
                      setPlaying(false);
                      setSlot(s.end, s.dateKey);
                    }}
                    onPointerEnter={(e) => e.pointerType === 'mouse' && showTip(s, e.currentTarget)}
                    onFocus={(e) => e.currentTarget.matches(':focus-visible') && showTip(s, e.currentTarget)}
                    onBlur={() => setTip(null)}
                    aria-label={`${i18n.clock(s.start, tz)}–${i18n.clock(s.end, tz)}: ${
                      s.score === null ? i18n.t(`light.${s.lightType}` as MessageId) : `${i18n.t('var.score')} ${s.score}`
                    }, ${fmtGhi(i18n, ghi)}${rain.prob === null ? '' : `, ${i18n.t('var.precipProb')} ${fmtPct(i18n, rain.prob)}`}${wet ? `, ${fmtMm(i18n, rain.amount)}` : ''}${wind === null ? '' : `, ${i18n.t('wind.title')} ${fmtWind(i18n, wind)}`}`}
                    className={clsx(
                      'relative row-span-full grid grid-rows-subgrid items-center justify-items-center rounded-lg text-[0.8125rem]',
                      s.sun.upFraction === 0 && 'night-shade',
                      selected
                        ? 'bg-panel after:pointer-events-none after:absolute after:inset-0 after:rounded-lg after:border-2 after:border-ink'
                        : 'hover:bg-panel-2',
                    )}
                  >
                    <span
                      className={clsx(
                        'tnum flex h-[22px] w-full items-center justify-center font-medium',
                        inWindow ? 'bg-[var(--s5)] text-[var(--light-ink)]' : 'text-ink-2',
                        inWindow && s.start === w.start && 'rounded-l-full',
                        inWindow && s.end === w.end && 'rounded-r-full',
                      )}
                    >
                      {isNow ? i18n.t('sky.now') : i18n.clock(s.start, tz).replace(/:00$/, '')}
                    </span>
                    <span className="relative flex w-6 items-end self-end" style={{ height: BAR_H }}>
                      <span className="absolute bottom-0 w-full rounded-t bg-panel-3" style={{ height: height(s.sun.csGhi) }} />
                      <span
                        className="relative w-full rounded-t"
                        style={{
                          height: ghi === null ? 0 : Math.max(ghi > 0 ? 2 : 0, height(ghi)),
                          background: s.category ? scoreVar(s.category) : 'var(--s1)',
                        }}
                      />
                    </span>
                    <span className="text-[0.9375rem] font-semibold">{s.score ?? ''}</span>
                    <span className="text-ink-2">
                      <LightIcon type={s.lightType} size={17} />
                    </span>
                    <CloudCell value={c.cloudHigh?.value ?? null} />
                    <CloudCell value={c.cloudMid?.value ?? null} />
                    <CloudCell value={c.cloudLow?.value ?? null} />
                    <CloudCell value={fogIndex(s)} />
                    <span className="flex h-full w-full flex-col items-center justify-end pb-1">
                      {wet && (
                        <span
                          className="w-6 rounded-t bg-[var(--rain)]"
                          style={{ height: Math.max(3, Math.round((rain.amount! / maxRain) * RAIN_H)) }}
                          data-testid="rain-bar"
                        />
                      )}
                      <span className={clsx('tnum leading-5', rain.prob === null || rain.prob < 10 ? 'text-ink-3' : 'font-medium')}>
                        {fmtPct(i18n, rain.prob)}
                      </span>
                    </span>
                    <span className="tnum inline-flex items-center gap-0.5">
                      {wind === null ? (
                        DASH
                      ) : (
                        <>
                          <WindArrow deg={c.windDir?.value} />
                          {i18n.num(Math.round(wind))}
                        </>
                      )}
                    </span>
                    <span className="tnum">{fmtTemp(i18n, c.temp?.value, tempUnit)}</span>
                    {s.isDaylight ? <ConfidenceMeter level={s.confidence} showLabel={false} className="text-ink-2" /> : <span />}
                  </button>
                );
              })}
            </div>
          </div>
          <Legend
            hasWindow={w !== null}
            hasRain={view.visible.some((s) => (s.consensus.precip?.value ?? 0) >= RAIN_MIN)}
            hasGaps={view.visible.some((s) => [s.consensus.cloudHigh, s.consensus.cloudMid, s.consensus.cloudLow].includes(undefined) || fogIndex(s) === null)}
          />
        </>
      ) : (
        <div className="scroll-x mt-6 max-h-[460px] overflow-y-auto" tabIndex={0} role="region" aria-label={i18n.t('timeline.table')}>
          <table className="data-table">
            <caption className="sr-only">{i18n.t('timeline.table')}</caption>
            <thead>
              <tr>
                <th scope="col">{i18n.t('details.hour')}</th>
                <th scope="col">{i18n.t('var.score')}</th>
                <th scope="col">GHI</th>
                <th scope="col">{i18n.t('var.clearSky')}</th>
                <th scope="col">CSI</th>
                <th scope="col">{i18n.t('var.direct')}</th>
                <th scope="col">{i18n.t('var.diffuse')}</th>
                <th scope="col">{i18n.t('var.sunshine')}</th>
                <th scope="col">{i18n.t('layer.low')}</th>
                <th scope="col">{i18n.t('layer.mid')}</th>
                <th scope="col">{i18n.t('layer.high')}</th>
                <th scope="col">{i18n.t('var.visibility')}</th>
                <th scope="col">{i18n.t('var.precipProb')}</th>
                <th scope="col">{i18n.t('var.precip')}</th>
                <th scope="col">{i18n.t('var.windSpeed')}</th>
                <th scope="col">{i18n.t('var.windGusts')}</th>
                <th scope="col">{i18n.t('var.temp')}</th>
                <th scope="col">{i18n.t('details.n')}</th>
                <th scope="col">{i18n.t('var.confidence')}</th>
              </tr>
            </thead>
            <tbody>
              {view.daySlots.map((s) => {
                const c = s.consensus;
                return (
                  <tr key={s.end} className={clsx(!s.isDaylight && 'text-ink-3')}>
                    <th scope="row" className="!text-left !font-medium">
                      {i18n.clock(s.start, tz)}–{i18n.clock(s.end, tz)}
                    </th>
                    <td>{s.score ?? DASH}</td>
                    <td>{fmtGhi(i18n, c.ghi?.value)}</td>
                    <td>{fmtGhi(i18n, s.sun.csGhi)}</td>
                    <td>{fmtCsi(i18n, s.csi)}</td>
                    <td>{fmtGhi(i18n, c.direct?.value)}</td>
                    <td>{fmtGhi(i18n, c.diffuse?.value)}</td>
                    <td>{fmtMinutes(i18n, c.sunshine?.value)}</td>
                    <td>{fmtPct(i18n, c.cloudLow?.value)}</td>
                    <td>{fmtPct(i18n, c.cloudMid?.value)}</td>
                    <td>{fmtPct(i18n, c.cloudHigh?.value)}</td>
                    <td>{fmtVisibility(i18n, c.visibility?.value)}</td>
                    <td>{fmtPct(i18n, c.precipProb?.value)}</td>
                    <td>{fmtMm(i18n, c.precip?.value)}</td>
                    <td>{fmtWindGusts(i18n, c.windDir?.value, c.windSpeed?.value, null)}</td>
                    <td>{fmtWind(i18n, c.windGusts?.value)}</td>
                    <td>{fmtTemp(i18n, c.temp?.value, tempUnit)}</td>
                    <td>{c.ghi?.n ?? 0}</td>
                    <td>{s.isDaylight ? i18n.t(`conf.${s.confidence}` as MessageId) : DASH}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {tip &&
        createPortal(
          <div
            role="tooltip"
            className="popover pointer-events-none fixed z-50 w-[272px] p-3.5"
            style={{
              left: Math.min(Math.max(8, tip.x - 136), window.innerWidth - 280),
              top: tip.y,
              transform: tip.below ? undefined : 'translateY(-100%)',
            }}
          >
            <SlotSummary slot={tip.slot} i18n={i18n} tz={tz} tempUnit={tempUnit} />
          </div>,
          document.body,
        )}
    </div>
  );
}

function Legend({ hasWindow, hasRain, hasGaps }: { hasWindow: boolean; hasRain: boolean; hasGaps: boolean }) {
  const i18n = useI18n();
  return (
    <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs text-ink-2">
      <span className="inline-flex items-center gap-2">
        <span className="h-3.5 w-3 rounded-t-[3px] bg-panel-3" aria-hidden="true" />
        {i18n.t('sky.potential')}
      </span>
      <span className="inline-flex items-center gap-2">
        <span className="h-3.5 w-3 rounded-t-[3px]" style={{ background: 'linear-gradient(90deg, var(--s2) 50%, var(--s5) 50%)' }} aria-hidden="true" />
        {i18n.t('sky.light')}
      </span>
      {hasWindow && (
        <span className="inline-flex items-center gap-2">
          <span className="h-3 w-6 rounded-full bg-[var(--s5)]" aria-hidden="true" />
          {i18n.t('timeline.window')}
        </span>
      )}
      <span className="inline-flex items-center gap-2">
        {i18n.t('charts.cover')} 0
        <span className="h-3 w-16" style={{ background: 'linear-gradient(90deg, var(--panel-2), var(--cloud-1))' }} aria-hidden="true" />
        100 %
      </span>
      {hasGaps && (
        <span className="inline-flex items-center gap-2">
          <span className="h-3 w-5 border border-dashed border-line-strong" aria-hidden="true" />
          {i18n.t('charts.noLayer')}
        </span>
      )}
      {hasRain && (
        <span className="inline-flex items-center gap-2">
          <span className="h-3 w-3 rounded-t-[3px] bg-[var(--rain)]" aria-hidden="true" />
          {i18n.t('rain.legend')}
        </span>
      )}
      <span className="inline-flex items-center gap-1.5">
        <WindArrow deg={225} />
        {i18n.t('timeline.wind')}
      </span>
    </div>
  );
}

/** Key figures of the selected day. */
function DayFacts({ view }: { view: DayView }) {
  const i18n = useI18n();
  const { forecast } = useApp();
  const unit = useSettings((s) => s.tempUnit);
  const d = view.day;
  if (!d) return null;
  const tz = forecast.analysis!.timezone;
  const clock = (t: number | null) => (t === null ? DASH : i18n.clock(t, tz));
  const facts: Array<[label: string, value: string, note?: string]> = [
    [i18n.t('days.sunrise'), clock(d.sunrise)],
    [i18n.t('days.sunset'), clock(d.sunset)],
    [i18n.t('days.sunshine'), fmtHours(i18n, d.sunshineHours)],
    [i18n.t('charts.cover'), fmtPct(i18n, d.cloudCover)],
    [i18n.t(d.precip?.snow ? 'snow.daytime' : 'rain.daytime'), fmtDayRain(i18n, d), i18n.t('rain.note')],
    [i18n.t('days.peak'), fmtGhi(i18n, d.peakGhi)],
    [i18n.t('days.irradiation'), fmtIrradiation(i18n, d.irradiation)],
    [i18n.t('days.temp'), d.tempMin === null ? DASH : i18n.t('days.tempRange', { min: fmtTemp(i18n, d.tempMin, unit), max: fmtTemp(i18n, d.tempMax, unit) })],
    [i18n.t('days.wind'), fmtWindGusts(i18n, d.windDir, d.windMax, d.gustMax)],
  ];
  return (
    <dl className="mt-4 grid grid-cols-[repeat(auto-fill,minmax(6.25rem,1fr))] gap-x-4 gap-y-3 lg:grid-cols-[repeat(5,auto)] xl:grid-cols-[repeat(9,auto)] lg:gap-x-6" data-testid="day-facts">
      {facts.map(([k, v, note]) => (
        <div key={k} title={note}>
          <dt className="text-xs text-ink-2">{k}</dt>
          <dd className="whitespace-nowrap font-medium">{v}</dd>
        </div>
      ))}
    </dl>
  );
}
