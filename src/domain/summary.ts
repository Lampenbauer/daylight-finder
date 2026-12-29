/**
 * Deterministic, data-driven forecast summary. Produces message descriptors that the UI renders
 * in the active language – no language model is involved, and every statement is backed by a
 * checkable condition on the forecast data.
 */
import { FAMILIES, type FamilyId } from '../config/models';
import { DEFAULT_SCORING, type ScoringConfig } from '../config/scoring';
import { isPersistentLowCloud, isThinHighCloud, layerMeans, lowCloudClearingTime } from './clouds';
import { finite, mean } from './stats';
import { addDays, localDateKey } from './time';
import type { DaySummary, DaylightWindow, HourSlot } from './types';
import { nextBrightSpell } from './windows';

export type MessageParam =
  | { kind: 'day'; dateKey: string }
  | { kind: 'time'; t: number }
  | { kind: 'num'; v: number }
  | { kind: 'text'; s: string };

export type MessageKey =
  | 'summary.best'
  | 'summary.bestOngoing'
  | 'summary.noWindow'
  | 'summary.thinHigh'
  | 'summary.direct'
  | 'summary.sunAndClouds'
  | 'summary.brightDiffuse'
  | 'summary.lowPersists'
  | 'summary.dim'
  | 'summary.mixed'
  | 'summary.clearing'
  | 'summary.rainRisk'
  | 'summary.agreeHigh'
  | 'summary.agreeModerate'
  | 'summary.agreeLow'
  | 'summary.agreeInsufficient'
  | 'summary.fraction'
  | 'summary.nextBright'
  | 'summary.brightNow'
  | 'summary.brightAllDay'
  | 'summary.noBright'
  | 'summary.bestOverall';

export interface Message {
  key: MessageKey;
  params?: Record<string, MessageParam>;
}

export interface ForecastSummary {
  todayKey: string;
  bestToday: DaylightWindow | null;
  bestTomorrow: DaylightWindow | null;
  brightestDay: DaySummary | null;
  bestUpcoming: DaylightWindow | null;
  /** The whole bright spell, not just a window of the chosen length. */
  nextBright: DaylightWindow | null;
  /** The window the answer line and the sentences describe: the next bright spell, else the best window. */
  focus: DaylightWindow | null;
  sentences: Message[];
  /** "Will it be bright again?" answer line. */
  answer: Message;
}

function windowSlots(slots: HourSlot[], w: DaylightWindow): HourSlot[] {
  return slots.filter((s) => s.start >= w.start && s.end <= w.end);
}

/** Families whose own mean CSI in the window indicates bright conditions (≥ 0.6). */
export function familiesBright(slots: HourSlot[], w: DaylightWindow): { k: number; n: number } {
  const ws = windowSlots(slots, w);
  const families = new Set<FamilyId>();
  for (const s of ws) for (const f of s.consensus.ghi?.families ?? []) families.add(f);
  let k = 0;
  let n = 0;
  for (const f of families) {
    if (!FAMILIES[f].independent) continue;
    const vals = finite(ws.map((s) => s.csiByFamily[f]));
    if (vals.length < ws.length) continue;
    n++;
    if ((mean(vals) ?? 0) >= 0.6) k++;
  }
  return { k, n };
}

export function buildSummary(
  slots: HourSlot[],
  days: DaySummary[],
  windows: { byDay: Map<string, DaylightWindow>; ranked: DaylightWindow[]; /** Shortest later bright spell worth a headline. */ minHours: number },
  now: number,
  timezone: string,
  cfg: ScoringConfig = DEFAULT_SCORING,
): ForecastSummary {
  const todayKey = localDateKey(now, timezone);
  const tomorrowKey = addDays(todayKey, 1);
  const bestToday = windows.byDay.get(todayKey) ?? null;
  const bestTomorrow = windows.byDay.get(tomorrowKey) ?? null;

  const firstFour = days.slice(0, 4).filter((d) => d.score !== null);
  const brightestDay =
    firstFour.length === 0
      ? null
      : firstFour.reduce((best, d) =>
          d.score! > best.score! || (d.score === best.score && (d.irradiation ?? 0) > (best.irradiation ?? 0)) ? d : best,
        );

  const brightThreshold = cfg.categories[2]; // above "moderate"
  const nextBright = nextBrightSpell(slots, now, brightThreshold, windows.minHours);

  // The best window should be among the shown days. They always include the day of the headline,
  // even if it lies beyond the chosen horizon. The ranking only holds the best few windows, so the
  // best window of every day is added.
  const lastDay = [days.at(-1)?.dateKey, nextBright?.dateKey].filter((k) => k !== undefined).sort().at(-1);
  const future = [...windows.ranked, ...windows.byDay.values()]
    .filter((w) => w.end > now)
    .sort((a, b) => b.utility - a.utility || a.start - b.start);
  const bestUpcoming = future.find((w) => lastDay === undefined || w.dateKey <= lastDay) ?? future[0] ?? null;

  // The sentences describe the window named in the answer line, so that the text never contradicts
  // the headline. If a different window ranks best, one closing sentence names it.
  const focus = nextBright ?? bestUpcoming;
  const focusIsBest = focus !== null && bestUpcoming !== null && focus.start === bestUpcoming.start && focus.end === bestUpcoming.end;
  const windowParams = (w: DaylightWindow) => ({
    day: { kind: 'day' as const, dateKey: w.dateKey },
    start: { kind: 'time' as const, t: w.start },
    end: { kind: 'time' as const, t: w.end },
  });

  const sentences: Message[] = [];
  if (focus) {
    if (focusIsBest) {
      sentences.push({ key: focus.start <= now ? 'summary.bestOngoing' : 'summary.best', params: windowParams(focus) });
    }

    const ws = windowSlots(slots, focus);
    const layers = layerMeans(ws);
    if (isThinHighCloud(layers, focus.meanCsi)) {
      sentences.push({ key: 'summary.thinHigh' });
    } else if (isPersistentLowCloud(layers, focus.meanCsi)) {
      sentences.push({ key: 'summary.lowPersists' });
    } else if (focus.lightType === 'direct') {
      sentences.push({ key: 'summary.direct' });
    } else if (focus.lightType === 'sunAndClouds') {
      sentences.push({ key: 'summary.sunAndClouds' });
    } else if (focus.lightType === 'brightDiffuse') {
      sentences.push({ key: 'summary.brightDiffuse' });
    } else if (focus.meanScore <= cfg.categories[1]) {
      sentences.push({ key: 'summary.dim' });
    } else {
      sentences.push({ key: 'summary.mixed' });
    }

    // Bright hours can still be wet, and the score does not tell.
    const rainRisk = Math.max(0, ...finite(ws.map((s) => s.consensus.precipProb?.value)));
    if (rainRisk >= cfg.rainMentionProb) {
      sentences.push({ key: 'summary.rainRisk', params: { p: { kind: 'num', v: Math.round(rainRisk) } } });
    }

    // Low cloud clearing on the window's day.
    const daySlots = slots.filter((s) => s.dateKey === focus.dateKey && s.isDaylight);
    const clearing = lowCloudClearingTime(daySlots);
    if (clearing !== null && clearing > now) {
      sentences.push({
        key: 'summary.clearing',
        params: { day: { kind: 'day', dateKey: focus.dateKey }, time: { kind: 'time', t: clearing } },
      });
    }

    const { k, n } = familiesBright(slots, focus);
    const agreementKey = {
      high: 'summary.agreeHigh',
      moderate: 'summary.agreeModerate',
      low: 'summary.agreeLow',
      insufficient: 'summary.agreeInsufficient',
    }[focus.confidence] as MessageKey;
    sentences.push({ key: agreementKey, params: { n: { kind: 'num', v: n } } });
    if (n >= 2 && nextBright) {
      sentences.push({ key: 'summary.fraction', params: { k: { kind: 'num', v: k }, n: { kind: 'num', v: n } } });
    }

    // A dull window can still rank first, for example when it is the driest one.
    if (!focusIsBest && bestUpcoming && bestUpcoming.meanScore > brightThreshold) {
      sentences.push({ key: 'summary.bestOverall', params: windowParams(bestUpcoming) });
    }
  } else {
    sentences.push({ key: 'summary.noWindow' });
  }

  const answer: Message = nextBright
    ? {
        key:
          nextBright.start > now
            ? 'summary.nextBright'
            : localDateKey(nextBright.end, timezone) === todayKey
              ? 'summary.brightNow'
              : 'summary.brightAllDay',
        params: {
          day: { kind: 'day', dateKey: nextBright.dateKey },
          start: { kind: 'time', t: nextBright.start },
          end: { kind: 'time', t: nextBright.end },
        },
      }
    : { key: 'summary.noBright', params: { days: { kind: 'num', v: days.length } } };

  return { todayKey, bestToday, bestTomorrow, brightestDay, bestUpcoming, nextBright, focus, sentences, answer };
}
