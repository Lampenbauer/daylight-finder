/**
 * Deterministic, data-driven forecast summary. Produces message descriptors that the UI renders
 * in the active language – no language model is involved, and every statement is backed by a
 * checkable condition on the forecast data.
 */
import { DEFAULT_SCORING, type ScoringConfig } from '../config/scoring';
import { brightChance } from './chance';
import { isPersistentLowCloud, isThinHighCloud, layerMeans, lowCloudClearingTime } from './clouds';
import { finite } from './stats';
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
  | 'summary.bestHours'
  | 'summary.bestOngoing'
  | 'summary.noWindow'
  | 'summary.thinHigh'
  | 'summary.direct'
  | 'summary.sunAndClouds'
  | 'summary.brightDiffuse'
  | 'summary.someDiffuse'
  | 'summary.lowPersists'
  | 'summary.dim'
  | 'summary.mixed'
  | 'summary.clearing'
  | 'summary.rainRisk'
  | 'summary.chance'
  | 'summary.nextBright'
  | 'summary.likelyBright'
  | 'summary.bestChance'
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
  /** The window named in the answer line: a whole bright spell, or a window of the chosen length. */
  nextBright: DaylightWindow | null;
  /** The window the sentences describe: the one in the answer line, else the best window. */
  focus: DaylightWindow | null;
  /** Chance of bright light in the best window of the day of `focus` (%). */
  chance: number | null;
  sentences: Message[];
  /** "Will it be bright again?" answer line. */
  answer: Message;
}

function windowSlots(slots: HourSlot[], w: DaylightWindow): HourSlot[] {
  return slots.filter((s) => s.start >= w.start && s.end <= w.end);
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
  // The ranking only holds the best few windows, so the best window of every day is added.
  const upcoming = [...windows.ranked, ...windows.byDay.values()]
    .filter((w) => w.end > now)
    .sort((a, b) => b.utility - a.utility || a.start - b.start);
  const bestUpcoming = upcoming[0] ?? null;

  // Every day stands for its best window, whose hours and score are also shown below its arch. The headline names the
  // first day on which it is more likely to be bright than not, else the day with the best chance.
  const chanceOf = (w: DaylightWindow) => brightChance(windowSlots(slots, w), now, cfg);
  const candidates = days.flatMap(({ dateKey }) => {
    const spell = nextBrightSpell(slots.filter((s) => s.dateKey === dateKey), now, brightThreshold, windows.minHours);
    if (spell && spell.start <= now) return [{ window: spell, chance: chanceOf(spell), brightNow: true }];
    const window = windows.byDay.get(dateKey) ?? spell;
    if (!window) return [];
    const chance = chanceOf(window);
    // Once it is as good as certain, the whole bright spell around that window is named.
    const whole = chance >= cfg.chanceBright && spell && spell.start <= window.start && spell.end >= window.end;
    return [{ window: whole ? spell : window, chance, brightNow: false }];
  });
  const top = candidates.reduce<(typeof candidates)[number] | null>((best, c) => (best && best.chance >= c.chance ? best : c), null);
  const named =
    candidates.find((c) => c.brightNow || c.chance >= cfg.chanceLikely) ?? (top && top.chance >= cfg.chancePossible ? top : null);
  const nextBright = named?.window ?? null;

  // The sentences describe the window named in the answer line, so that the text never contradicts
  // the headline. If a different window ranks best, one closing sentence names it.
  const focus = nextBright ?? bestUpcoming;
  const focusIsBest = focus !== null && bestUpcoming !== null && focus.start === bestUpcoming.start && focus.end === bestUpcoming.end;
  const chance = named?.chance ?? (focus && chanceOf(focus));
  const isLikely = named !== null && (named.brightNow || named.chance >= cfg.chanceLikely);
  const windowParams = (w: DaylightWindow) => ({
    day: { kind: 'day' as const, dateKey: w.dateKey },
    start: { kind: 'time' as const, t: w.start },
    end: { kind: 'time' as const, t: w.end },
  });

  const answerKey = (): MessageKey => {
    if (!named) return 'summary.noBright';
    if (named.brightNow) return localDateKey(named.window.end, timezone) === todayKey ? 'summary.brightNow' : 'summary.brightAllDay';
    if (named.chance >= cfg.chanceBright) return 'summary.nextBright';
    return isLikely ? 'summary.likelyBright' : 'summary.bestChance';
  };
  const answer: Message = {
    key: answerKey(),
    params: named ? windowParams(named.window) : { days: { kind: 'num', v: days.length } },
  };

  const sentences: Message[] = [];
  if (focus) {
    // While it is not certain that it gets bright, the headline only names the day.
    if (answer.key === 'summary.likelyBright' || answer.key === 'summary.bestChance') {
      sentences.push({ key: 'summary.bestHours', params: windowParams(focus) });
    }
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
      // Must not call the light bright when the headline does not.
      sentences.push({ key: isLikely ? 'summary.brightDiffuse' : 'summary.someDiffuse' });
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

    // What is bright right now needs no chance.
    if (chance !== null && !named?.brightNow) {
      sentences.push({ key: 'summary.chance', params: { p: { kind: 'num', v: chance } } });
    }

    // A dull window can still rank first, for example when it is the driest one.
    if (!focusIsBest && bestUpcoming && bestUpcoming.meanScore > brightThreshold) {
      sentences.push({ key: 'summary.bestOverall', params: windowParams(bestUpcoming) });
    }
  } else {
    sentences.push({ key: 'summary.noWindow' });
  }

  return { todayKey, bestToday, bestTomorrow, brightestDay, bestUpcoming, nextBright, focus, chance, sentences, answer };
}
