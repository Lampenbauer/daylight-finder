import { expect, test, type Page } from '@playwright/test';
import { BRIGHT_DAY, collectErrors, linkTo, PLACE, useFixtures } from './routes';

const { lat: LAT, lon: LON } = PLACE;
const NOON = `${BRIGHT_DAY}T11:00Z`;

/** A minimal basemap: one building of 20 × 20 m, 10 m high, at the selected location. */
function basemap() {
  const dLat = 10 / 111_320;
  const dLon = dLat / Math.cos((LAT * Math.PI) / 180);
  const ring = [[-1, -1], [1, -1], [1, 1], [-1, 1], [-1, -1]].map(([x, y]) => [LON + x! * dLon, LAT + y! * dLat]);
  return {
    version: 8,
    sources: {
      openmaptiles: {
        type: 'geojson',
        data: { type: 'Feature', properties: { render_height: 10 }, geometry: { type: 'Polygon', coordinates: [ring] } },
      },
    },
    layers: [
      { id: 'background', type: 'background', paint: { 'background-color': '#ffffff' } },
      { id: 'building', type: 'fill', source: 'openmaptiles', paint: { 'fill-color': '#cccccc' } },
    ],
  };
}

/** Brightness (0–255) of the map 25 m north and south of the building's centre. */
async function brightness(page: Page): Promise<{ north: number; south: number }> {
  const map = page.getByTestId('map').locator('canvas.maplibregl-canvas');
  await map.scrollIntoViewIfNeeded();
  const png = (await map.screenshot()).toString('base64');
  return page.evaluate(async (data) => {
    const img = new Image();
    img.src = `data:image/png;base64,${data}`;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.width;
    c.height = img.height;
    const ctx = c.getContext('2d')!;
    ctx.drawImage(img, 0, 0);
    const cssHeight = document.querySelector('canvas.maplibregl-canvas')!.clientHeight;
    // 0.36 m per CSS pixel at zoom 17 and 52.5° N.
    const offset = (25 / 0.36) * (img.height / cssHeight);
    const at = (dy: number) => ctx.getImageData(img.width / 2, Math.round(img.height / 2 + dy), 1, 1).data[1]!;
    return { north: at(-offset), south: at(offset) };
  }, png);
}

async function open(page: Page, hour: string) {
  await page.route(/openfreemap\.org\/styles\//, (route) =>
    route.fulfill({ json: basemap(), headers: { 'access-control-allow-origin': '*' } }),
  );
  await page.goto(linkTo(hour, `&days=7&layer=none&map=${LAT},${LON},17`));
}

test('buildings cast a shadow to the north when the sun shines at noon', async ({ page }) => {
  const errors = collectErrors(page);
  await useFixtures(page, { directShare: 0.5 });
  await open(page, NOON);
  await expect(page.getByTestId('shadow-status')).toContainText('shadows point N.');
  await expect.poll(async () => {
    const { north, south } = await brightness(page);
    return south - north;
  }).toBeGreaterThan(15);
  expect((await brightness(page)).south).toBeGreaterThan(250);
  expect(errors).toEqual([]);
});

test('there are no shadows under an overcast sky or at night', async ({ page }) => {
  await useFixtures(page, { directShare: 0.01 });
  await open(page, NOON);
  await expect(page.getByTestId('shadow-status')).toContainText('12:30: hardly any shadows');
  await page.waitForTimeout(1000);
  const { north, south } = await brightness(page);
  expect(Math.abs(north - south)).toBeLessThanOrEqual(2);
  await page.getByTestId('timeline-cells').getByRole('option').last().click();
  await expect(page.getByTestId('shadow-status')).toContainText('below the horizon');
});

test('the button zooms to the buildings and back', async ({ page }) => {
  await useFixtures(page, { directShare: 0.5 });
  await open(page, NOON);
  await page.getByTestId('map-buildings').click();
  await expect(page.getByTestId('shadow-status')).toBeHidden();
  await page.getByTestId('map-buildings').click();
  await expect(page.getByTestId('shadow-status')).toContainText('shadows point');
  await expect(page).toHaveURL(/map=52\.52,13\.41,15\.8/);
});
