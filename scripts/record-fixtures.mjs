// Records real Open-Meteo responses for the test suite: one request per source, built by the app's
// own code, for the default location.
//
//     node scripts/record-fixtures.mjs [outDir]
//
// The tests expect the weather of the recording. After a new one, update FIXTURE_NOW in
// tests/fixtures.ts, the constants in e2e/routes.ts and the expected values.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createServer } from 'vite';

const [outDir = 'tests/fixtures/berlin'] = process.argv.slice(2);
const days = 7;

// Vite resolves the TypeScript modules of the app.
const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' });
const { buildSourceUrl } = await vite.ssrLoadModule('/src/api/openMeteo.ts');
const { defaultEnabledFamilies, sourcesForLocation } = await vite.ssrLoadModule('/src/config/models.ts');
const { DEFAULT_LOCATION } = await vite.ssrLoadModule('/src/state/location.ts');
await vite.close();

const { lat, lon } = DEFAULT_LOCATION;
mkdirSync(outDir, { recursive: true });
let failed = 0;
for (const source of sourcesForLocation(lat, lon, defaultEnabledFamilies())) {
  const res = await fetch(buildSourceUrl(source, { latitude: lat, longitude: lon, days }));
  const body = await res.json();
  if (!res.ok) {
    console.error(source.id, res.status, body);
    failed++;
    continue;
  }
  writeFileSync(join(outDir, `${source.id}.json`), JSON.stringify(body));
  console.log(source.id.padEnd(12), res.status);
}
writeFileSync(join(outDir, '_meta.json'), `${JSON.stringify({ recordedAt: new Date().toISOString(), lat, lon, days }, null, 1)}\n`);
process.exit(failed ? 1 : 0);
