import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SOURCE_BY_ID } from '../src/config/models';
import { normaliseResponse } from '../src/api/openMeteo';
import type { SourceForecast } from '../src/domain/types';
import { brightOnSunday, type Hourly } from './scenario';

const DIR = join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'berlin');

/** Real Open-Meteo responses for Berlin, recorded on 2026-12-29 (see tests/fixtures/berlin/_meta.json). `lateBright` applies `brightOnSunday`. */
export function loadFixtures(lateBright = false): SourceForecast[] {
  const meta = JSON.parse(readFileSync(join(DIR, '_meta.json'), 'utf8')) as { recordedAt: string };
  const fetchedAt = Math.floor(Date.parse(meta.recordedAt) / 1000);
  return readdirSync(DIR)
    .filter((f) => f.endsWith('.json') && !f.startsWith('_'))
    .map((f) => {
      const id = f.replace(/\.json$/, '');
      const source = SOURCE_BY_ID[id];
      if (!source) throw new Error(`Unknown fixture source ${id}`);
      const body = JSON.parse(readFileSync(join(DIR, f), 'utf8')) as { hourly: Hourly };
      return normaliseResponse(source, lateBright ? { ...body, hourly: brightOnSunday(body.hourly) } : body, fetchedAt);
    });
}

export const FIXTURE_PLACE = { lat: 52.52, lon: 13.41 };
/** 2026-12-29 15:23 CET, in the afternoon after the recording. */
export const FIXTURE_NOW = Date.parse('2026-12-29T14:23:00Z') / 1000;
