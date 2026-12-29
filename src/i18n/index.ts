/**
 * Minimal typed i18n: dictionaries are plain objects, `{name}` placeholders are filled from params.
 * Dates and times are always formatted with Intl in the forecast location's time zone.
 */
import { createContext, useContext } from 'react';
import type { MessageParam } from '../domain/summary';
import { addDays, formatClock, formatInZone, startOfLocalDay } from '../domain/time';
import { de } from './de';
import { en, type Dictionary, type MessageId } from './en';

export type Lang = 'en' | 'de';
export type { MessageId };

const DICTS: Record<Lang, Dictionary> = { en, de };

export function detectLanguage(): Lang {
  if (typeof navigator === 'undefined') return 'en';
  const langs = navigator.languages?.length ? navigator.languages : [navigator.language];
  for (const l of langs) {
    if (l?.toLowerCase().startsWith('de')) return 'de';
    if (l?.toLowerCase().startsWith('en')) return 'en';
  }
  return 'en';
}

export function interpolate(template: string, params?: Record<string, string | number>): string {
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (m, k: string) => (k in params ? String(params[k]) : m));
}

export interface I18n {
  lang: Lang;
  /** BCP-47 locale used for Intl. */
  locale: string;
  t: (id: MessageId, params?: Record<string, string | number>) => string;
  /** Formats a summary message parameter for the given time zone and today's date key. */
  param: (p: MessageParam, timezone: string, todayKey: string) => string;
  num: (v: number, digits?: number) => string;
  /** "Today" / "Tomorrow" / weekday name. */
  dayLabel: (dateKey: string, timezone: string, todayKey: string, style?: 'long' | 'short') => string;
  /** e.g. "Fri 4 Dec". */
  dateLabel: (dateKey: string, timezone: string, style?: 'long' | 'short') => string;
  /** Day and month without the weekday: "4 Dec", or "4/12" where space is tight. */
  dayMonth: (dateKey: string, timezone: string, style?: 'short' | 'numeric') => string;
  clock: (t: number, timezone: string) => string;
  /** Hour range: "13:00–15:00" in English, full hours with a unit in German; `bare` leaves out the unit. */
  hours: (start: number, end: number, timezone: string, bare?: boolean) => string;
  /** Relative-or-absolute timestamp, e.g. "14:23" today or "3 Dec, 14:23". */
  stamp: (t: number, timezone: string, now: number) => string;
}

const numFmtCache = new Map<string, Intl.NumberFormat>();
function numberFormat(locale: string, digits: number): Intl.NumberFormat {
  const key = `${locale}|${digits}`;
  let f = numFmtCache.get(key);
  if (!f) {
    f = new Intl.NumberFormat(locale, { maximumFractionDigits: digits, minimumFractionDigits: digits });
    numFmtCache.set(key, f);
  }
  return f;
}

/** Noon of a local date – a safe instant for weekday/date formatting. */
function noonOf(dateKey: string, timezone: string): number {
  return startOfLocalDay(dateKey, timezone) + 12 * 3600;
}

export function createI18n(lang: Lang): I18n {
  const dict = DICTS[lang];
  const locale = lang === 'de' ? 'de-DE' : 'en-GB';
  const t = (id: MessageId, params?: Record<string, string | number>) => interpolate(dict[id] ?? en[id] ?? id, params);
  const num = (v: number, digits = 0) => numberFormat(locale, digits).format(v);
  const clock = (ts: number, tz: string) => formatClock(ts, tz, locale);

  // German drops the ":00" of full hours; zones with a half-hour offset keep their minutes.
  const spoken = (ts: number, tz: string) => (lang === 'de' ? clock(ts, tz).replace(/^0?(\d+):00$/, '$1') : clock(ts, tz));
  const hours = (start: number, end: number, tz: string, bare = false) => {
    const range = `${spoken(start, tz)}–${spoken(end, tz)}`;
    return bare ? range : t('time.hours', { range });
  };

  const dayLabel = (dateKey: string, tz: string, todayKey: string, style: 'long' | 'short' = 'long') => {
    if (dateKey === todayKey) return t('day.today');
    if (dateKey === addDays(todayKey, 1)) return t('day.tomorrow');
    return formatInZone(noonOf(dateKey, tz), tz, locale, { weekday: style });
  };

  const dateLabel = (dateKey: string, tz: string, style: 'long' | 'short' = 'short') =>
    formatInZone(noonOf(dateKey, tz), tz, locale, {
      weekday: style === 'long' ? 'long' : 'short',
      day: 'numeric',
      month: style === 'long' ? 'long' : 'short',
    });

  const dayMonth = (dateKey: string, tz: string, style: 'short' | 'numeric' = 'short') =>
    formatInZone(noonOf(dateKey, tz), tz, locale, { day: 'numeric', month: style });

  const param = (p: MessageParam, tz: string, todayKey: string): string => {
    switch (p.kind) {
      case 'day': {
        // Phrases such as "today" or "on Tuesday"; renderMessage capitalises the start of a sentence.
        if (p.dateKey === todayKey) return t('day.in.today');
        if (p.dateKey === addDays(todayKey, 1)) return t('day.in.tomorrow');
        // From a week ahead on, the weekday alone would be ambiguous.
        const far = p.dateKey >= addDays(todayKey, 7);
        return t('day.in.weekday', { day: far ? dateLabel(p.dateKey, tz, 'long') : dayLabel(p.dateKey, tz, todayKey) });
      }
      case 'time':
        return spoken(p.t, tz);
      case 'num':
        return num(p.v);
      case 'text':
        return p.s;
    }
  };

  const stamp = (ts: number, tz: string, now: number) => {
    const sameDay = formatInZone(ts, tz, locale, { dateStyle: 'short' }) === formatInZone(now, tz, locale, { dateStyle: 'short' });
    return sameDay
      ? clock(ts, tz)
      : formatInZone(ts, tz, locale, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  };

  return { lang, locale, t, param, num, dayLabel, dateLabel, dayMonth, clock, hours, stamp };
}

/** Renders a summary message in the active language. */
export function renderMessage(
  i18n: I18n,
  msg: { key: string; params?: Record<string, MessageParam> },
  timezone: string,
  todayKey: string,
): string {
  const params: Record<string, string> = {};
  for (const [k, p] of Object.entries(msg.params ?? {})) params[k] = i18n.param(p, timezone, todayKey);
  const text = i18n.t(msg.key as MessageId, params);
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export const I18nContext = createContext<I18n>(createI18n('en'));

export function useI18n(): I18n {
  return useContext(I18nContext);
}
