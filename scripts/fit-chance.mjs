/**
 * Fits the chance of bright light (`chanceWeights` in src/config/scoring.ts) and checks how reliable it is. Also shows
 * how much the correction with satellite data (`nowcastWeights`) improves the current and the next hour.
 *
 *   node scripts/fit-chance.mjs
 *
 * Archived forecasts (Open-Meteo's previous-runs API) are compared with the radiation that the DWD derived from
 * satellite images afterwards (Open-Meteo's satellite API). WeatherNext has no archive and is left out. Responses are
 * kept in node_modules/.cache/fit-chance; delete that folder to fetch them again (about 60 requests).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { runnerImport } from 'vite';

const root = new URL('..', import.meta.url);
const load = async (path) => (await runnerImport(fileURLToPath(new URL(path, root)))).module;
const { clearSkyInterval } = await load('src/domain/clearSky.ts');
const { clearSkyIndex, hourlyScore } = await load('src/domain/score.ts');
const { DEFAULT_SCORING } = await load('src/config/scoring.ts');
const { chanceFeatures } = await load('src/domain/chance.ts');

const FROM = '2025-12-21';
const TO = '2026-12-27';
const PLACES = [
  ['Hamar', 60.794, 11.068],
  ['Helsinki', 60.17, 24.94],
  ['Edinburgh', 55.95, -3.19],
  ['Rostock', 54.085, 12.132],
  ['Berlin', 52.52, 13.41],
  ['Cologne', 50.94, 6.96],
  ['Vienna', 48.21, 16.37],
  ['Munich', 48.137, 11.575],
  ['Rome', 41.9, 12.5],
  ['Madrid', 40.42, -3.7],
];
/** One forecast per family, as in the app. */
const MODELS = ['icon_seamless', 'ecmwf_ifs', 'ecmwf_aifs025_single', 'ncep_gfs_seamless', 'meteofrance_arpege_europe'];
/** Age of the forecast in days. */
const LEADS = [0, 1, 2, 3, 5, 7];
const BRIGHT = DEFAULT_SCORING.categories[2];
const WINTER = [10, 11, 0, 1];

const cache = new URL('node_modules/.cache/fit-chance/', root);
mkdirSync(cache, { recursive: true });

async function get(name, url) {
  const file = new URL(`${name}.json`, cache);
  if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8'));
  for (let attempt = 0; attempt < 6; attempt++) {
    try {
      const body = await (await fetch(url, { signal: AbortSignal.timeout(60_000) })).json();
      if (body.hourly) {
        writeFileSync(file, JSON.stringify(body));
        return body;
      }
      console.log(name, body.reason);
    } catch (e) {
      console.log(name, String(e));
    }
    // The free API allows a limited number of calls per minute.
    await new Promise((done) => setTimeout(done, 61_000));
  }
  throw new Error(`No data for ${name}`);
}

const variable = (lead) => (lead ? `shortwave_radiation_previous_day${lead}` : 'shortwave_radiation');
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
function median(a) {
  const s = [...a].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** Every hour with a sun high enough for a window: the observed score and the scores of the families. */
async function hoursOf([place, lat, lon]) {
  const at = `latitude=${lat}&longitude=${lon}&start_date=${FROM}&end_date=${TO}&timeformat=unixtime`;
  const seen = await get(
    `${place}-satellite`,
    `https://satellite-api.open-meteo.com/v1/archive?${at}&hourly=shortwave_radiation&models=dwd_sis_europe_africa_v4`,
  );
  const forecasts = [];
  for (const model of MODELS) {
    const url = `https://previous-runs-api.open-meteo.com/v1/forecast?${at}&hourly=${LEADS.map(variable).join(',')}&models=${model}`;
    const { hourly } = await get(`${place}-${model}`, url);
    forecasts.push({ hourly, index: new Map(hourly.time.map((t, i) => [t, i])) });
  }
  return seen.hourly.time.flatMap((end, i) => {
    const ghi = seen.hourly.shortwave_radiation[i];
    const { clearSky, meanElevation } = clearSkyInterval(end, 3600, lat, lon, seen.elevation);
    if (ghi === null || meanElevation < DEFAULT_SCORING.windowMinElevation) return [];
    const score = (v) => hourlyScore({ ghi: v, csi: clearSkyIndex(v, clearSky.ghi, meanElevation) });
    const byLead = new Map(
      LEADS.map((lead) => [
        lead,
        forecasts.map((f) => {
          const v = f.hourly[variable(lead)]?.[f.index.get(end)];
          return v === null || v === undefined ? null : score(v);
        }),
      ]),
    );
    const newest = forecasts.map((f) => f.hourly.shortwave_radiation[f.index.get(end)]).filter((v) => typeof v === 'number');
    return [
      {
        place,
        end,
        elevation: meanElevation,
        winter: WINTER.includes(new Date(end * 1000).getUTCMonth()),
        observed: score(ghi),
        byLead,
        observedCsi: ghi / clearSky.ghi,
        /** Consensus of the newest forecasts. */
        csi: newest.length >= 3 ? median(newest) / clearSky.ghi : null,
        scoreOf: (csi) => score(csi * clearSky.ghi),
      },
    ];
  });
}

/** All windows of `length` hours, one row per lead time. */
function windowsOf(hours, length) {
  const at = new Map(hours.map((h) => [h.end, h]));
  return hours.flatMap((h) => {
    const run = Array.from({ length }, (_, i) => at.get(h.end + 3600 * i));
    if (run.includes(undefined)) return [];
    const date = new Date(h.end * 1000);
    return LEADS.flatMap((lead) => {
      const families = MODELS.map((_, m) => run.map((x) => x.byLead.get(lead)[m])).filter((s) => !s.includes(null));
      if (families.length < 3) return [];
      const input = { score: mean(families.map(mean)), leadDays: lead, elevation: mean(run.map((x) => x.elevation)), threshold: BRIGHT };
      return [
        {
          ...input,
          place: h.place,
          day: Math.floor(h.end / 86_400),
          winter: WINTER.includes(date.getUTCMonth()),
          x: chanceFeatures(input),
          y: mean(run.map((x) => x.observed)) > BRIGHT ? 1 : 0,
        },
      ];
    });
  });
}

function solve(a, b) {
  const n = b.length;
  for (let i = 0; i < n; i++) {
    let p = i;
    for (let j = i + 1; j < n; j++) if (Math.abs(a[j][i]) > Math.abs(a[p][i])) p = j;
    [a[i], a[p]] = [a[p], a[i]];
    [b[i], b[p]] = [b[p], b[i]];
    for (let j = i + 1; j < n; j++) {
      const k = a[j][i] / a[i][i];
      for (let c = i; c < n; c++) a[j][c] -= k * a[i][c];
      b[j] -= k * b[i];
    }
  }
  const x = Array(n).fill(0);
  for (let i = n - 1; i >= 0; i--) x[i] = (b[i] - x.reduce((s, v, c) => (c > i ? s + a[i][c] * v : s), 0)) / a[i][i];
  return x;
}

const predict = (w, x) => 1 / (1 + Math.exp(-w.reduce((s, v, i) => s + v * x[i], 0)));

/** Logistic regression by Newton's method. Winter counts as much as the rest of the year, although it has fewer hours. */
function fit(rows) {
  const k = rows[0].x.length;
  const winter = rows.filter((r) => r.winter).length;
  const weight = (r) => (r.winter ? rows.length / (2 * winter) : rows.length / (2 * (rows.length - winter)));
  let w = Array(k).fill(0);
  for (let step = 0; step < 15; step++) {
    const h = Array.from({ length: k }, (_, i) => Array.from({ length: k }, (_, j) => (i === j ? 1e-3 : 0)));
    const g = Array(k).fill(0);
    for (const r of rows) {
      const p = predict(w, r.x);
      const u = weight(r);
      for (let i = 0; i < k; i++) {
        g[i] += u * (r.y - p) * r.x[i];
        for (let j = 0; j < k; j++) h[i][j] += u * p * (1 - p) * r.x[i] * r.x[j];
      }
    }
    const d = solve(h, g);
    w = w.map((v, i) => v + d[i]);
  }
  return w;
}

/** The best window of every day at every lead time: these are the ones the app talks about. */
function bestPerDay(rows) {
  const best = new Map();
  for (const r of rows) {
    const key = `${r.place} ${r.day} ${r.leadDays}`;
    if (!best.has(key) || r.score > best.get(key).score) best.set(key, r);
  }
  return [...best.values()];
}

/** Forecast chance → observed frequency, in steps of 10 %. */
function reliability(rows) {
  const bins = Map.groupBy(rows, (r) => Math.min(9, Math.floor(r.p * 10)));
  let worst = 0;
  const text = [...bins.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([, list]) => {
      const p = 100 * mean(list.map((r) => r.p));
      const y = 100 * mean(list.map((r) => r.y));
      if (list.length >= 100) worst = Math.max(worst, Math.abs(p - y));
      return `${p.toFixed(0)}→${y.toFixed(0)} (${list.length})`;
    });
  return `${text.join('  ')}   largest error ${worst.toFixed(0)}`;
}

const hours = [];
for (const place of PLACES) {
  const list = await hoursOf(place);
  hours.push(list);
  console.log(place[0], list.length, 'hours');
}

const rows = hours.flatMap((h) => bestPerDay(windowsOf(h, 2)));
// Checked on places and weeks that were not used for the fit.
const week = (r) => Math.floor(r.day / 7) % 2;
for (const [place] of PLACES) {
  for (const half of [0, 1]) {
    const w = fit(rows.filter((r) => r.place !== place && week(r) !== half));
    for (const r of rows) if (r.place === place && week(r) === half) r.p = predict(w, r.x);
  }
}
const brier = (list, p) => mean(list.map((r) => (p(r) - r.y) ** 2)).toFixed(3);
const groups = { 'all year': rows, winter: rows.filter((r) => r.winter) };
for (const [name, list] of Object.entries(groups)) {
  console.log(`\n${name}: best 2-hour window of the day, on data not used for the fit`);
  console.log('  forecast → observed (%):', reliability(list));
  for (const lead of LEADS) {
    const some = list.filter((r) => r.leadDays === lead);
    console.log(`  ${lead} days: Brier ${brier(some, (r) => r.p)}, for a plain yes/no ${brier(some, (r) => (r.score > BRIGHT ? 1 : 0))}, n ${some.length}`);
  }
  console.log('  5 and 7 days (%):', reliability(list.filter((r) => r.leadDays >= 5)));
}

const weights = fit(rows);
console.log('\nweights:', weights.map((v) => Number(v.toFixed(3))));
for (const length of [1, 3]) {
  const other = hours.flatMap((h) => bestPerDay(windowsOf(h, length))).map((r) => ({ ...r, p: predict(weights, r.x) }));
  console.log(`${length} h windows (%):`, reliability(other));
  console.log(`${length} h windows, winter (%):`, reliability(other.filter((r) => r.winter)));
}

console.log('\nMean error of the score when part of the last measured deviation is carried over:');
for (const [name, only] of [['all year', () => true], ['winter', (h) => h.winter]]) {
  for (const age of [1, 2, 3]) {
    const pairs = hours.flatMap((list) => {
      const at = new Map(list.map((h) => [h.end, h]));
      return list.flatMap((h) => {
        const last = at.get(h.end - 3600 * age);
        return only(h) && h.csi !== null && last && last.csi !== null ? [{ h, deviation: last.observedCsi - last.csi }] : [];
      });
    });
    const error = (weight) =>
      mean(
        pairs.map(({ h, deviation }) => {
          const csi = Math.min(Math.max(DEFAULT_SCORING.nowcastMaxCsi, h.csi), Math.max(0, h.csi + weight * deviation));
          return Math.abs(h.scoreOf(csi) - h.observed);
        }),
      );
    const gains = [0.2, 0.3, 0.45, 0.6, 0.7, 0.8].map((w) => `${w}: ${(100 * (error(w) / error(0) - 1)).toFixed(0)} %`);
    console.log(`  ${name}, measured ${age} h before: ${error(0).toFixed(1)} points without,`, gains.join(', '));
  }
}
