import clsx from 'clsx';
import { useEffect, useEffectEvent, useId, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react';
import { sunShare } from '../../domain/clouds';
import type { Analysis } from '../../domain/analysis';
import type { DaySummary, HourSlot } from '../../domain/types';
import { useI18n, type MessageId } from '../../i18n';
import { fmtHours, fmtPct, fmtRain } from '../ui/format';
import { ScoreDisc, scoreText } from '../ui/indicators';
import { ArchClouds } from './ArchClouds';
import { ArchRain } from './ArchRain';
import { archScale, buildArch, hourAt, sunPoint, xOf, type Arch, type ArchScale } from './arch';
import { directShare, lightColor } from './skyColors';

/**
 * Days have a minimum width on phones and tablets, so that the arches are not squeezed; more days than fit are
 * scrolled sideways. 170 px leaves the last day clearly cut off on common tablets, which shows that there is more.
 * Large tablets held sideways are as wide as a small desktop window, hence the check for touch.
 */
const DAYS_WIDTH = 'min-w-[calc(var(--days)*160px)] sm:min-w-[calc(var(--days)*170px)] lg:min-w-[calc(var(--days)*40px)] lg:pointer-coarse:min-w-[calc(var(--days)*170px)]';
/** Name, date and all key figures of a day; the same while they load, so that nothing below moves. */
const LABEL_HEIGHT = 'min-h-[99px] @[118px]:min-h-[144px] @[176px]:min-h-[127px]';
/** The strip reaches to the edges of the screen, so that days are not cut off at the page margin. */
const BLEED = '-mx-4 px-4 pb-1 sm:-mx-6 sm:px-6 lg:mx-0 lg:px-0 lg:pointer-coarse:-mx-10 lg:pointer-coarse:px-10';
/** A touch has to move this far before it counts as dragging the sun, or no longer as a tap (px). */
const DRAG_START = 6;
/** Dragging the sun this close to the edge (px) scrolls the strip, at this speed (px/s). */
const EDGE = 24;
const EDGE_SPEED = 300;

const daysStyle = (days: number) => ({ '--days': days }) as CSSProperties;

function ArchDrawing({ day, arch, scale, now }: { day: DaySummary; arch: Arch; scale: ArchScale; now: number }) {
  const id = useId();
  const i18n = useI18n();
  const w = day.bestWindow;
  const seed = (Math.round(day.start / 86400) * 61) % 256;
  const nowX = now >= day.start && now < day.start + 86400 ? xOf(scale, day.start, now) : null;
  return (
    <>
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible" aria-hidden="true">
        {arch.stops.length > 0 && (
          <linearGradient id={id} x1="0" x2="1" y1="0" y2="0">
            {arch.stops.map((s, i) => (
              <stop key={i} offset={s.at} stopColor={lightColor(s.score)} />
            ))}
          </linearGradient>
        )}
        {arch.potential && <path d={`${arch.potential}Z`} fill="currentColor" fillOpacity="0.09" />}
        {arch.light && <path d={arch.light} fill={`url(#${id})`} />}
      </svg>
      {arch.light && arch.clouds.length > 0 && (
        <ArchClouds light={arch.light} clouds={arch.clouds} seed={seed} />
      )}
      {arch.rain.length > 0 && <ArchRain area={arch.potential} spans={arch.rain} seed={seed} />}
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible" aria-hidden="true">
        {arch.potential && (
          <path
            d={arch.potential}
            fill="none"
            stroke="currentColor"
            strokeOpacity="0.55"
            strokeWidth="1.5"
            strokeDasharray="1 5"
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
          />
        )}
        {arch.lightLine && (
          <path d={arch.lightLine} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
        )}
      </svg>
      {w && (
        <span
          className="absolute -bottom-[7px] h-[5px] rounded-full bg-current"
          style={{ left: `${xOf(scale, day.start, w.start)}%`, width: `${xOf(scale, day.start, w.end) - xOf(scale, day.start, w.start)}%` }}
          aria-hidden="true"
        />
      )}
      {nowX !== null && nowX >= 0 && nowX <= 100 && (
        <span className="absolute bottom-0 top-4 w-px bg-current" style={{ left: `${nowX}%` }}>
          <span className="absolute bottom-full left-1/2 -translate-x-1/2 pb-0.5 text-[0.6875rem] leading-none">{i18n.t('sky.now')}</span>
        </span>
      )}
    </>
  );
}

/**
 * Sunrise and sunset below the ends of the arch. In narrow columns the row is wider than its day and
 * reaches into the neighbours, but never past the ends of the strip.
 */
function SunTimes({ day, tz, first, last }: { day: DaySummary; tz: string; first: boolean; last: boolean }) {
  const i18n = useI18n();
  const { sunrise, sunset } = day;
  if (sunrise === null && sunset === null) return null;
  return (
    <div
      className={clsx(
        'tnum pointer-events-none absolute top-full z-[1] mt-2.5 flex w-full min-w-max gap-1.5 px-1 text-[0.6875rem] leading-none',
        first ? 'left-0' : last ? 'right-0' : 'left-1/2 -translate-x-1/2',
      )}
      data-testid="sun-times"
    >
      {sunrise !== null && (
        <span>
          <span className="sr-only">{i18n.t('days.sunrise')} </span>
          {i18n.clock(sunrise, tz)}
        </span>
      )}
      {sunset !== null && (
        <span className="ml-auto">
          <span className="sr-only">{i18n.t('days.sunset')} </span>
          {i18n.clock(sunset, tz)}
        </span>
      )}
    </div>
  );
}

/**
 * All days side by side on one horizon: the dotted arch is the light a clear sky would give, the
 * filled part is the light that gets through, with the clouds in front of it and rain or snow below
 * them. The sun can be dragged along the arches or moved with the arrow keys; it carries the score
 * of the hour. A finger drags only the sun itself: anywhere else it scrolls the days.
 */
export function HorizonStrip({
  analysis: a,
  selected,
  dateKey,
  now,
  onHour,
  onDay,
  onStep,
}: {
  analysis: Analysis;
  selected: HourSlot | null;
  dateKey: string;
  now: number;
  onHour: (slot: HourSlot) => void;
  onDay: (dateKey: string) => void;
  onStep: (dir: 1 | -1) => void;
}) {
  const i18n = useI18n();
  const scroller = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const touch = useRef<{ x: number; y: number; id: number; onSun: boolean } | null>(null);
  /** Where the sun is being dragged to; null until the pointer has moved. */
  const dragX = useRef<number | null>(null);
  const [dragging, setDragging] = useState(false);
  const { days, slots, timezone: tz, summary } = a;

  const { scale, arches } = useMemo(() => {
    const sc = archScale(days, slots);
    return { scale: sc, arches: days.map((d) => buildArch(d, slots.filter((s) => s.dateKey === d.dateKey), sc)) };
  }, [days, slots]);

  const index = days.findIndex((d) => d.dateKey === dateKey);
  // During the polar night there is no arch and no sun to drag.
  const sun = selected && index >= 0 && arches[index]!.hours.length > 0 ? sunPoint(selected, days[index]!, scale) : null;
  const sunUp = selected !== null && selected.sun.upFraction > 0;
  const share = selected && sunUp ? directShare(selected) * (sunShare(selected) ?? 1) * Math.min(1, (selected.score ?? 0) / 70) : 0;

  // When the days are scrolled, keep the selected one in view.
  useEffect(() => {
    const sc = scroller.current;
    if (!sc || index < 0 || dragging || sc.scrollWidth <= sc.clientWidth) return;
    const el = inner.current;
    if (!el) return;
    const w = el.offsetWidth / days.length;
    sc.scrollTo({ left: Math.max(0, el.offsetLeft + (index + 0.5) * w - sc.clientWidth / 2), behavior: 'smooth' });
  }, [index, days.length, dragging]);

  const pickAt = (clientX: number) => {
    const el = inner.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const pos = Math.max(0, Math.min(days.length - 1e-6, ((clientX - r.left) / r.width) * days.length));
    const i = Math.floor(pos);
    const slot = hourAt(arches[i]!, days[i]!, scale, (pos - i) * 100);
    if (slot && slot.end !== selected?.end) onHour(slot);
  };

  // Days outside the screen are reached by holding the sun at the edge.
  const scrollAtEdge = useEffectEvent((seconds: number) => {
    const sc = scroller.current;
    const x = dragX.current;
    if (!sc || x === null) return;
    const r = sc.getBoundingClientRect();
    const dir = x < r.left + EDGE ? -1 : x > r.right - EDGE ? 1 : 0;
    if (dir === 0) return;
    const before = sc.scrollLeft;
    sc.scrollLeft = before + dir * EDGE_SPEED * seconds;
    if (sc.scrollLeft !== before) pickAt(x);
  });
  useEffect(() => {
    if (!dragging) return;
    let last = performance.now();
    let frame = requestAnimationFrame(function tick(t) {
      scrollAtEdge(Math.max(0, Math.min(0.05, (t - last) / 1000)));
      last = t;
      frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [dragging]);

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    dragX.current = null;
    // A finger may also be starting to scroll the days or the page: wait for a move or the release.
    if (e.pointerType === 'touch') {
      const onSun = (e.target as Element).closest('[role="slider"]') !== null;
      touch.current = { x: e.clientX, y: e.clientY, id: e.pointerId, onSun };
      return;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
    pickAt(e.clientX);
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const t = touch.current;
    if (!dragging) {
      if (!t?.onSun || t.id !== e.pointerId || Math.abs(e.clientX - t.x) <= DRAG_START) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      setDragging(true);
    }
    dragX.current = e.clientX;
    pickAt(e.clientX);
  };
  const onPointerEnd = (e: PointerEvent<HTMLDivElement>) => {
    const t = touch.current;
    const tapped = t?.id === e.pointerId && Math.hypot(e.clientX - t.x, e.clientY - t.y) <= DRAG_START;
    if (e.type === 'pointerup' && !dragging && tapped) pickAt(e.clientX);
    touch.current = null;
    setDragging(false);
  };

  const onKeyDown = (e: KeyboardEvent) => {
    const hours = arches[index]?.hours ?? [];
    const day = (i: number) => days[i] && onDay(days[i].dateKey);
    const act: Record<string, () => void> = {
      ArrowRight: () => onStep(1),
      ArrowUp: () => onStep(1),
      ArrowLeft: () => onStep(-1),
      ArrowDown: () => onStep(-1),
      Home: () => hours[0] && onHour(hours[0]),
      End: () => hours.length && onHour(hours[hours.length - 1]!),
      PageUp: () => day(index + 1),
      PageDown: () => day(index - 1),
    };
    if (!act[e.key]) return;
    e.preventDefault();
    act[e.key]!();
  };

  const hourIndex = selected ? (arches[index]?.hours.findIndex((s) => s.end === selected.end) ?? -1) : -1;

  return (
    <div ref={scroller} className={clsx('scroll-x', BLEED)} data-testid="day-scroller">
      <div ref={inner} className={clsx('relative', DAYS_WIDTH)} style={daysStyle(days.length)}>
        <ul
          className="grid"
          style={{ gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))` }}
          data-testid="day-strip"
          aria-label={i18n.t('days.horizon')}
        >
          {days.map((d, i) => {
            const active = i === index;
            const long = i18n.dayLabel(d.dateKey, tz, summary.todayKey);
            // Narrow columns: "Today", then "Sat", "Sun", …
            const short = d.dateKey === summary.todayKey ? long : i18n.dateLabel(d.dateKey, tz).split(/[\s,]/)[0]!;
            return (
              <li key={d.dateKey} className={clsx('@container relative min-w-0 transition-colors', active && 'bg-current/6')}>
                <div className="relative h-32 border-b-[1.5px] border-current sm:h-44 lg:h-52">
                  <ArchDrawing day={d} arch={arches[i]!} scale={scale} now={now} />
                  {active && <SunTimes day={d} tz={tz} first={i === 0} last={i === days.length - 1} />}
                </div>
                <button
                  type="button"
                  aria-pressed={active}
                  onClick={() => onDay(d.dateKey)}
                  className={clsx(
                    'relative flex w-full flex-col items-center gap-1 pb-2 pt-6 text-center hover:bg-current/6 @[118px]:items-start @[118px]:px-2 @[118px]:text-left @[176px]:px-3',
                    LABEL_HEIGHT,
                  )}
                >
                  <span className="flex max-w-full flex-col items-center @[118px]:items-start @[176px]:flex-row @[176px]:items-baseline @[176px]:gap-2">
                    <span className={clsx('max-w-full truncate text-[0.75rem] @[44px]:text-[0.8125rem] @[118px]:text-[1.0625rem]', active ? 'font-semibold' : 'font-medium')}>
                      <span className="@[118px]:hidden">{short.replace(/\.$/, '')}</span>
                      <span className="hidden @[118px]:inline">{long}</span>
                    </span>
                    <span className="tnum whitespace-nowrap text-[0.6875rem] leading-tight @[118px]:text-[0.8125rem]" data-testid="day-date">
                      <span className="@[118px]:hidden">{i18n.dayMonth(d.dateKey, tz, 'numeric')}</span>
                      <span className="hidden @[118px]:inline">{i18n.dayMonth(d.dateKey, tz)}</span>
                    </span>
                  </span>
                  <span className="flex items-center gap-2">
                    <ScoreDisc score={d.bestScore} category={d.bestCategory} size="sm" />
                    <span className="hidden text-[0.8125rem] leading-tight @[118px]:block">
                      {d.bestWindow && <span className="tnum block whitespace-nowrap">{i18n.hours(d.bestWindow.start, d.bestWindow.end, tz)}</span>}
                      {d.sunshineHours !== null && (
                        <span className="tnum block whitespace-nowrap">
                          {fmtHours(i18n, d.sunshineHours)} <span className="@[176px]:hidden">{i18n.t('days.sunshineShort')}</span>
                          <span className="hidden @[176px]:inline">{i18n.t('days.sunshine')}</span>
                        </span>
                      )}
                      {d.cloudCover !== null && (
                        <span className="tnum block whitespace-nowrap" data-testid="day-clouds">
                          {fmtPct(i18n, d.cloudCover)} {i18n.t('days.clouds')}
                        </span>
                      )}
                      {d.precip && (
                        <span className="tnum block whitespace-nowrap" data-testid="day-rain">
                          {fmtRain(i18n, d.precip)}
                        </span>
                      )}
                    </span>
                  </span>
                  <span className="sr-only">{d.bestCategory ? i18n.t(`cat.${d.bestCategory}` as MessageId) : i18n.t('days.noData')}</span>
                </button>
              </li>
            );
          })}
        </ul>
        <div
          className={clsx('absolute inset-x-0 top-0 h-32 touch-manipulation sm:h-44 lg:h-52', dragging ? 'cursor-grabbing' : 'cursor-pointer')}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerEnd}
          onPointerCancel={onPointerEnd}
          data-testid="arches"
        >
          {selected && sun && (
            <div
              role="slider"
              tabIndex={0}
              aria-label={i18n.t('sky.slider')}
              aria-valuemin={0}
              aria-valuemax={Math.max(0, (arches[index]?.hours.length ?? 1) - 1)}
              aria-valuenow={Math.max(0, hourIndex)}
              aria-valuetext={i18n.t('sky.selected', {
                day: i18n.dayLabel(selected.dateKey, tz, summary.todayKey),
                time: i18n.hours(selected.start, selected.end, tz),
                light: scoreText(i18n, selected),
              })}
              onKeyDown={onKeyDown}
              data-testid="sun"
              className={clsx(
                'absolute z-10 flex h-9 w-9 touch-pan-y before:absolute before:-inset-1.5 before:rounded-full -translate-x-1/2 -translate-y-1/2 items-center justify-center !rounded-full text-[0.875rem] font-semibold lg:h-12 lg:w-12 lg:text-lg',
                dragging ? 'cursor-grabbing' : 'cursor-grab transition-[left,top,box-shadow,background-color] duration-500 ease-out',
              )}
              style={{
                left: `${((index + sun[0] / 100) / days.length) * 100}%`,
                top: `${sun[1]}%`,
                background: sunUp ? lightColor(selected.score) : 'var(--sky-top)',
                color: sunUp ? 'var(--light-ink)' : 'inherit',
                boxShadow: `0 0 0 1.5px ${sunUp ? 'var(--light-ink)' : 'currentColor'}, 0 0 0 ${1.5 + share * 9}px rgb(255 210 31 / 0.55), 0 0 ${share * 56}px ${share * 20}px rgb(255 210 31 / 0.6)`,
              }}
            >
              {sunUp ? (selected.score ?? '–') : ''}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/** Placeholder with the same height while the forecasts are loading. */
export function HorizonPlaceholder({ days }: { days: number }) {
  return (
    <div className={clsx('overflow-hidden', BLEED)} aria-hidden="true">
      <div className={clsx('grid animate-pulse', DAYS_WIDTH)} style={{ ...daysStyle(days), gridTemplateColumns: `repeat(${days}, minmax(0, 1fr))` }}>
        {Array.from({ length: days }, (_, i) => (
          <div key={i} className="@container min-w-0">
            <div className="h-32 border-b-[1.5px] border-current sm:h-44 lg:h-52">
              <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="h-full w-full">
                <path d="M7,100C30,100 34,22 50,22C66,22 70,100 93,100Z" fill="currentColor" fillOpacity="0.1" />
              </svg>
            </div>
            <div className={LABEL_HEIGHT} />
          </div>
        ))}
      </div>
    </div>
  );
}
