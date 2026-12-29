/**
 * Time-zone aware helpers based on Intl. All timestamps are Unix seconds (UTC).
 *
 * Open-Meteo is always queried with `timeformat=unixtime`, because in ISO mode the API applies a
 * single fixed UTC offset to the whole response and ignores daylight-saving transitions.
 */

const partsCache = new Map<string, Intl.DateTimeFormat>();

function partsFormatter(timeZone: string): Intl.DateTimeFormat {
  let f = partsCache.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      weekday: 'short',
    });
    partsCache.set(timeZone, f);
  }
  return f;
}

export interface LocalParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  /** 0 = Sunday … 6 = Saturday */
  weekday: number;
}

const WEEKDAYS: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

export function localParts(unixSeconds: number, timeZone: string): LocalParts {
  const parts = partsFormatter(timeZone).formatToParts(new Date(unixSeconds * 1000));
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? '0';
  return {
    year: Number(get('year')),
    month: Number(get('month')),
    day: Number(get('day')),
    hour: Number(get('hour')) % 24,
    minute: Number(get('minute')),
    second: Number(get('second')),
    weekday: WEEKDAYS[get('weekday')] ?? 0,
  };
}

/** Local calendar date as "YYYY-MM-DD". */
export function localDateKey(unixSeconds: number, timeZone: string): string {
  const p = localParts(unixSeconds, timeZone);
  return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}

/** UTC offset in minutes (local − UTC) at the given instant. */
export function utcOffsetMinutes(unixSeconds: number, timeZone: string): number {
  const p = localParts(unixSeconds, timeZone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) / 1000;
  return Math.round((asUtc - Math.floor(unixSeconds)) / 60);
}

/**
 * Unix time of a local wall-clock time. For non-existent local times (spring-forward gap) the
 * result is shifted forward; for ambiguous times (fall-back) the earlier instant is returned.
 */
export function zonedTimeToUnix(
  dateKey: string,
  hour: number,
  minute: number,
  timeZone: string,
): number {
  const [y, m, d] = dateKey.split('-').map(Number) as [number, number, number];
  const naive = Date.UTC(y, m - 1, d, hour, minute) / 1000;
  const offsetBefore = utcOffsetMinutes(naive - 86400, timeZone);
  const offsetAfter = utcOffsetMinutes(naive + 86400, timeZone);
  const candidates = [...new Set([offsetBefore, offsetAfter, utcOffsetMinutes(naive, timeZone)])]
    .map((o) => naive - o * 60)
    .filter((t) => {
      const p = localParts(t, timeZone);
      return (
        p.hour === hour &&
        p.minute === minute &&
        localDateKey(t, timeZone) === dateKey
      );
    })
    .sort((a, b) => a - b);
  if (candidates.length > 0) return candidates[0]!;
  // Non-existent local time (spring-forward gap): interpret with the offset before the gap.
  return naive - offsetBefore * 60;
}

/** Unix time of local midnight starting the given date. */
export function startOfLocalDay(dateKey: string, timeZone: string): number {
  return zonedTimeToUnix(dateKey, 0, 0, timeZone);
}

/** Next calendar date key. */
export function addDays(dateKey: string, days: number): string {
  const [y, m, d] = dateKey.split('-').map(Number) as [number, number, number];
  const t = new Date(Date.UTC(y, m - 1, d + days));
  return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}-${String(t.getUTCDate()).padStart(2, '0')}`;
}

/** Length of a local calendar day in hours (23, 24 or 25 around DST changes). */
export function localDayLengthHours(dateKey: string, timeZone: string): number {
  return (startOfLocalDay(addDays(dateKey, 1), timeZone) - startOfLocalDay(dateKey, timeZone)) / 3600;
}

/** Whether a time zone name is understood by this runtime. */
export function isValidTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone });
    return true;
  } catch {
    return false;
  }
}

const fmtCache = new Map<string, Intl.DateTimeFormat>();

export function formatInZone(
  unixSeconds: number,
  timeZone: string,
  locale: string,
  options: Intl.DateTimeFormatOptions,
): string {
  const key = `${timeZone}|${locale}|${JSON.stringify(options)}`;
  let f = fmtCache.get(key);
  if (!f) {
    f = new Intl.DateTimeFormat(locale, { timeZone, ...options });
    fmtCache.set(key, f);
  }
  return f.format(new Date(unixSeconds * 1000));
}

/** "HH:mm" in the given zone (24 h for de, locale default otherwise). */
export function formatClock(unixSeconds: number, timeZone: string, locale: string): string {
  return formatInZone(unixSeconds, timeZone, locale, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
}

/** "HH" hour label in the given zone. */
export function formatHour(unixSeconds: number, timeZone: string, locale: string): string {
  return formatInZone(unixSeconds, timeZone, locale, { hour: '2-digit', hourCycle: 'h23' });
}
