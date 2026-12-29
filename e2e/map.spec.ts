import { expect, test, type Page } from '@playwright/test';
import { BRIGHT_DAY, linkTo, useFixtures, useSunnyGrid } from './routes';

/** How yellow the map is at a point, by default right of the centre: 0 for grey, up to 255. */
async function yellow(page: Page, x = 0.7, y = 0.5): Promise<number> {
  const map = page.getByTestId('map').locator('canvas.maplibregl-canvas');
  await map.scrollIntoViewIfNeeded();
  const png = (await map.screenshot()).toString('base64');
  return page.evaluate(async ({ data, x, y }) => {
    const img = new Image();
    img.src = `data:image/png;base64,${data}`;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.width;
    c.height = img.height;
    const ctx = c.getContext('2d')!;
    ctx.drawImage(img, 0, 0);
    const [r, g, b] = ctx.getImageData(img.width * x, img.height * y, 1, 1).data;
    return (r! + g!) / 2 - b!;
  }, { data: png, x, y });
}

/** A plain basemap that takes a moment to load, like the real one. */
async function useBasemap(page: Page): Promise<void> {
  await page.route(/openfreemap\.org\/styles\//, (route) => {
    const color = route.request().url().endsWith('/dark') ? '#0c0c0c' : '#f2f3f0';
    return route.fulfill({
      json: {
        version: 8,
        // Like the real basemap, it is not complete before its data has arrived.
        sources: { openmaptiles: { type: 'geojson', data: 'https://tiles.openfreemap.org/test-data.json' } },
        layers: [
          { id: 'background', type: 'background', paint: { 'background-color': color } },
          { id: 'water', type: 'fill', source: 'openmaptiles', paint: { 'fill-color': color } },
        ],
      },
      headers: { 'access-control-allow-origin': '*' },
    });
  });
  await page.route(/openfreemap\.org\/test-data/, async (route) => {
    await new Promise((done) => setTimeout(done, 300));
    await route.fulfill({ json: { type: 'FeatureCollection', features: [] }, headers: { 'access-control-allow-origin': '*' } });
  });
}

test('the brightness stays on the map when the colour theme changes', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await useFixtures(page);
  await useSunnyGrid(page);
  await useBasemap(page);
  await page.goto(linkTo(`${BRIGHT_DAY}T11:00Z`));
  for (const colorScheme of ['dark', 'light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    await expect(page.locator('html')).toHaveClass(colorScheme === 'dark' ? /dark/ : /^(?!.*dark)/);
    // Let the new basemap arrive first: until then the old one still shows its overlay.
    await page.waitForTimeout(1200);
    await expect.poll(() => yellow(page), { message: `overlay in the ${colorScheme} theme` }).toBeGreaterThan(60);
  }
});

for (const { clouds, from, to } of [
  { clouds: 0, from: 100, to: 255 },
  { clouds: 75, from: 25, to: 80 },
]) {
  test(`the bright map is evenly ${clouds ? 'paler' : 'yellow'} with ${clouds} % clouds, at every zoom level`, async ({ page }) => {
    await useFixtures(page);
    await useSunnyGrid(page, clouds);
    await useBasemap(page);
    await page.goto(linkTo(`${BRIGHT_DAY}T11:00Z`));
    await expect(page.getByTestId('map-legend-brightness')).toContainText('Bright, cloudy');
    // Cloud fields are only requested while the map is in view. They are blocked here, so this is the fallback.
    await page.getByTestId('map').scrollIntoViewIfNeeded();
    await expect(page.getByTestId('map-clouds')).toContainText('cloud and rain fields could not be loaded', { timeout: 15_000 });
    await expect.poll(() => yellow(page)).toBeGreaterThan(from);
    const centre = await yellow(page);
    expect(centre).toBeLessThan(to);
    // No shapes that could be taken for real clouds, and no change when zooming.
    for (const [x, y] of [[0.6, 0.3], [0.8, 0.7], [0.65, 0.8]] as const) expect(Math.abs((await yellow(page, x, y)) - centre)).toBeLessThan(6);
    await page.getByRole('button', { name: 'Zoom in' }).click();
    await page.waitForTimeout(800);
    expect(Math.abs((await yellow(page)) - centre)).toBeLessThan(6);
  });
}

test('the overlay fills the map from edge to edge on tablets and on a phone held sideways', async ({ page }) => {
  await useFixtures(page);
  await useSunnyGrid(page);
  await useBasemap(page);
  for (const [width, height] of [[768, 1024], [852, 393], [1023, 768]] as const) {
    await page.setViewportSize({ width, height });
    await page.goto(linkTo(`${BRIGHT_DAY}T11:00Z`));
    await page.reload();
    for (const x of [0.005, 0.995]) {
      await expect.poll(() => yellow(page, x), { message: `overlay at ${x} of ${width} px`, timeout: 10_000 }).toBeGreaterThan(60);
    }
  }
});

test('the scroll hint of the map is readable and leaves the hour bar alone', async ({ page, isMobile }) => {
  test.skip(isMobile, 'mouse wheel only');
  await useFixtures(page);
  await useBasemap(page);
  await page.goto('./');
  const bar = page.getByTestId('time-bar');
  await expect(bar).toBeVisible();
  const map = page.getByTestId('map').locator('.maplibregl-map');
  const hint = map.locator('.maplibregl-desktop-message');
  await expect(hint).toBeAttached();
  await page.waitForLoadState('networkidle');
  const opacity = () => hint.evaluate((el) => Number(getComputedStyle(el.parentElement!).opacity));
  // Not a screenshot of the element, which would scroll the page to where the bar does not stick.
  const barShot = async () => page.screenshot({ clip: (await bar.boundingBox())! });
  // How far the top of the map is from the top of the window: under the bar, and only just in view.
  for (const top of [-250, 700]) {
    // Again and again, because the page is still too short for it while the charts load.
    await expect
      .poll(() =>
        map.evaluate((el, y) => {
          window.scrollBy({ top: el.getBoundingClientRect().top - y, behavior: 'instant' });
          return Math.abs(el.getBoundingClientRect().top - y);
        }, top),
      )
      .toBeLessThan(1);
    await page.mouse.move(900, top < 0 ? 200 : 850);
    const before = await barShot();
    // MapLibre shows the hint for a moment only, which a busy browser can miss.
    await expect(async () => {
      await page.mouse.wheel(0, 10);
      await expect.poll(opacity, { timeout: 500, intervals: [50] }).toBeGreaterThan(0.9);
    }).toPass();
    expect((await barShot()).equals(before), `bar unchanged with the map at ${top} px`).toBe(true);
    const [b, h] = [(await bar.boundingBox())!, (await hint.boundingBox())!];
    expect(h.y).toBeGreaterThan(b.y + b.height);
    expect(h.y + h.height).toBeLessThan(900);
    // Let it fade out.
    await expect.poll(opacity).toBe(0);
  }
});

test('playback waits for the clouds of the visible map, but not forever', async ({ page }) => {
  await useFixtures(page);
  await useSunnyGrid(page);
  await useBasemap(page);
  // The cloud fields never arrive.
  await page.route(/openmeteo\.s3\.amazonaws\.com/, () => undefined);
  await page.goto(linkTo(`${BRIGHT_DAY}T10:00Z`));
  await page.getByTestId('map').scrollIntoViewIfNeeded();
  await expect(page.getByTestId('map-clouds')).toContainText('Loading clouds and rain');
  const bar = page.getByTestId('time-bar');
  const hour = /\d+:00–\d+:00/.exec(await bar.innerText())![0];
  await bar.getByRole('button', { name: 'Play the hours' }).click();
  await page.waitForTimeout(2500);
  await expect(bar).toContainText(hour);
  await expect(bar).not.toContainText(hour, { timeout: 8000 });
});

test('the rain layer shows rough amounts where there are no rain fields', async ({ page }) => {
  await useFixtures(page);
  await useSunnyGrid(page);
  await useBasemap(page);
  await page.goto(linkTo(`${BRIGHT_DAY}T11:00Z`, '&layer=precip'));
  await page.getByTestId('map').scrollIntoViewIfNeeded();
  await expect(page.getByTestId('map-legend-rain')).toContainText('mm per hour');
  await expect(page.getByTestId('map-clouds')).toContainText('rain fields could not be loaded', { timeout: 15_000 });
});

test('the cloud layers use the cloud fields unless another model is chosen', async ({ page }) => {
  await useFixtures(page);
  await useSunnyGrid(page, 75);
  await useBasemap(page);
  const requested: string[] = [];
  page.on('request', (r) => {
    if (new URL(r.url()).hostname === 'openmeteo.s3.amazonaws.com') requested.push(r.url());
  });
  await page.goto(linkTo(`${BRIGHT_DAY}T11:00Z`, '&layer=cloudLow&mapmodel=gfs'));
  const map = page.getByTestId('map');
  await map.scrollIntoViewIfNeeded();
  await map.getByText('Model and opacity').click();
  await expect(map.getByText('Interpolated from')).toContainText('GFS');
  await expect(page.getByTestId('map-clouds')).toHaveCount(0);
  expect(requested).toEqual([]);
  await map.locator('details select').selectOption({ label: 'ICON-D2, otherwise IFS' });
  // Blocked here, so the interpolated clouds stay.
  await expect(page.getByTestId('map-clouds')).toContainText('cloud fields could not be loaded', { timeout: 15_000 });
  expect(requested.length).toBeGreaterThan(0);
});

test('later than 48 hours the fields come from IFS, and the notice says why there are none', async ({ page }) => {
  await useFixtures(page);
  await useSunnyGrid(page);
  await useBasemap(page);
  const latest = (reference_time: string, end: string) => ({
    json: { reference_time, valid_times: [reference_time, end] },
    headers: { 'access-control-allow-origin': '*' },
  });
  const files: string[] = [];
  await page.route(/openmeteo\.s3\.amazonaws\.com/, (route) => {
    const url = route.request().url();
    if (url.endsWith('dwd_icon_d2_native/latest.json')) return route.fulfill(latest('2026-12-29T12:00:00Z', '2026-12-31T12:00Z'));
    if (url.endsWith('ecmwf_ifs/latest.json')) return route.fulfill(latest('2026-12-29T00:00:00Z', '2027-01-01T00:00Z'));
    if (url.endsWith('.om')) files.push(url);
    return route.abort();
  });
  const notice = page.getByTestId('map-clouds');
  await page.goto(linkTo('2026-12-31T13:00Z'));
  await page.getByTestId('map').scrollIntoViewIfNeeded();
  await expect(notice).toContainText('could not be loaded', { timeout: 15_000 });
  expect(files.length).toBeGreaterThan(0);
  for (const f of files) expect(f).toContain('/ecmwf_ifs/2026/12/29/0000Z/');
  // Beyond the end of this forecast.
  await page.goto(linkTo(`${BRIGHT_DAY}T11:00Z`));
  await expect(notice).toContainText('this far ahead');
});
