import { useMemo } from 'react';
import type { Analysis } from '../../domain/analysis';
import { startOfLocalDay } from '../../domain/time';
import type { DaySummary, DaylightWindow, HourSlot } from '../../domain/types';
import { useSelection } from '../../state/selection';

export interface DayView {
  dateKey: string;
  todayKey: string;
  day: DaySummary | null;
  /** All slots of the local day. */
  daySlots: HourSlot[];
  /** Slots shown in timeline and charts: daylight plus one hour on either side. */
  visible: HourSlot[];
  rangeStart: number;
  rangeEnd: number;
  window: DaylightWindow | null;
  selected: HourSlot | null;
  /** Available date keys in display order. */
  dateKeys: string[];
}

const H = 3600;

/** The local day currently selected for the hourly views and its visible time range. */
export function useDayView(analysis: Analysis | null, now: number): DayView | null {
  const { dateKey: selDate, slotEnd } = useSelection();
  return useMemo(() => {
    if (!analysis) return null;
    const { days, slots, timezone, summary } = analysis;
    const todayKey = summary.todayKey;
    const dateKeys = days.map((d) => d.dateKey);
    // Until something is chosen, everything shows the window named in the headline.
    const focus = summary.focus && dateKeys.includes(summary.focus.dateKey) ? summary.focus : null;
    const chosen = selDate !== null && dateKeys.includes(selDate);
    const dateKey = chosen ? selDate : (focus?.dateKey ?? dateKeys[0] ?? todayKey);
    const day = days.find((d) => d.dateKey === dateKey) ?? null;
    const daySlots = slots.filter((s) => s.dateKey === dateKey);
    const dayStart = startOfLocalDay(dateKey, timezone);
    const dayEnd = daySlots.length ? daySlots[daySlots.length - 1]!.end : dayStart + 24 * H;

    let rangeStart = dayStart;
    let rangeEnd = dayEnd;
    if (day?.sunrise && day.sunset) {
      rangeStart = Math.max(dayStart, Math.floor(day.sunrise / H) * H - H);
      rangeEnd = Math.min(dayEnd, Math.ceil(day.sunset / H) * H + H);
    } else if (day?.polar === 'night') {
      const lit = daySlots.filter((s) => s.sun.maxElevation > -6);
      if (lit.length) {
        rangeStart = lit[0]!.start - H;
        rangeEnd = lit[lit.length - 1]!.end + H;
      }
    }
    const visible = daySlots.filter((s) => s.start >= rangeStart && s.end <= rangeEnd);
    const window = analysis.windowsByDay.get(dateKey) ?? null;

    let selected: HourSlot | null = null;
    if (slotEnd !== null) selected = daySlots.find((s) => s.end === slotEnd) ?? null;
    if (!selected) {
      // Default: the current hour in daylight, else the day's best window, else its best-scored hour.
      const current = dateKey === todayKey ? daySlots.find((s) => s.start <= now && s.end > now) : undefined;
      const focusHour = chosen || !focus ? undefined : daySlots.find((s) => s.start === Math.max(focus.start, current?.start ?? 0));
      if (focusHour) selected = focusHour;
      else if (current?.isDaylight) selected = current;
      else if (window) selected = daySlots.find((s) => s.start === window.start) ?? null;
      else {
        const scored = visible.filter((s) => s.score !== null);
        selected = scored.length
          ? scored.reduce((b, s) => (s.score! > b.score! ? s : b))
          : (visible.find((s) => s.isDaylight) ?? visible[Math.floor(visible.length / 2)] ?? null);
      }
    }

    return { dateKey, todayKey, day, daySlots, visible, rangeStart, rangeEnd, window, selected, dateKeys };
  }, [analysis, selDate, slotEnd, now]);
}
