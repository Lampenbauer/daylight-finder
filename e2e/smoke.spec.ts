import { expect, test, type Page } from '@playwright/test';
import { BRIGHT_DAY, collectErrors, horizontalOverflow, linkTo, useFixtures, useSatellite } from './routes';

/** Waits until the strip of days has stopped scrolling to the selected day. */
async function stripAtRest(page: Page): Promise<number> {
  return page.getByTestId('day-scroller').evaluate(
    (el) =>
      new Promise<number>((resolve) => {
        let last = el.scrollLeft;
        let still = 0;
        const check = () => {
          still = el.scrollLeft === last ? still + 1 : 0;
          last = el.scrollLeft;
          if (still >= 15) resolve(last);
          else requestAnimationFrame(check);
        };
        requestAnimationFrame(check);
      }),
  );
}

test.describe('forecast page', () => {
  test('renders the answer, days, timeline and charts without errors', async ({ page }) => {
    const errors = collectErrors(page);
    await useFixtures(page);
    await page.goto('./');

    await expect(page.getByRole('region', { name: 'When will it be bright outside again?' })).toBeVisible();
    await expect(page.getByTestId('hero-answer')).toHaveText('The best chance of light is on Sunday.');
    await expect(page.getByTestId('hero')).toContainText(/The best time is from 11:00 to 13:00\..*The chance of bright light is \d+ %\./);
    await expect(page.getByTestId('retrieved')).toBeVisible();

    const days = page.getByTestId('day-strip').getByRole('listitem');
    await expect(days).toHaveCount(7);
    await expect(page.getByTestId('timeline-cells')).toBeVisible();
    await expect(page.locator('canvas').first()).toBeVisible();

    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
    expect(errors).toEqual([]);
  });

  test('shows wind per hour, day and model', async ({ page }) => {
    await useFixtures(page);
    await page.goto('./');
    await expect(page.getByTestId('day-facts')).toContainText('SW 23 / 41 km/h');
    await expect(page.getByTestId('days-table').getByRole('row').nth(1)).toContainText('SW 23 / 41 km/h');
    // The long table of values is folded at first.
    await page.getByTestId('details').getByText('All variables').first().click();
    await expect(page.getByTestId('timeline-cells').getByRole('option').first()).toHaveAttribute('aria-label', /Wind 23 km\/h/);
    await expect(page.getByTestId('details').getByRole('row', { name: /^Wind gusts/ })).toContainText('41 km/h');
    await page.getByTestId('chart-models').getByRole('combobox').selectOption('windGusts');
    await expect(page).toHaveURL(/compare=windGusts/);
  });

  test('the model runs popover is fully visible and closes again', async ({ page }) => {
    await useFixtures(page);
    await page.goto('./');
    const runs = page.getByTestId('model-runs');
    await runs.locator('summary').click();
    const items = runs.getByRole('listitem');
    await expect(items.first()).toBeVisible();
    // Playwright treats clipped content as visible, so check what is really on top at each end of the list.
    for (const item of [items.first(), items.last()]) {
      const onTop = await item.evaluate((el) => {
        // Scroll the window only: scrollIntoView would also scroll a clipping container.
        window.scrollBy({ top: el.getBoundingClientRect().top - window.innerHeight / 2, behavior: 'instant' });
        const r = el.getBoundingClientRect();
        return [r.left + 2, r.right - 2].every((x) => el.contains(document.elementFromPoint(x, r.top + r.height / 2)));
      });
      expect(onTop).toBe(true);
    }
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
    await page.keyboard.press('Escape');
    await expect(items.first()).toBeHidden();
  });

  test('everything shows the current hour of today until a day is selected', async ({ page }) => {
    await useFixtures(page);
    await page.goto('./');
    const day = (n: number) => page.getByTestId('day-strip').getByRole('button').nth(n);
    await expect(page.getByTestId('hero-answer')).toContainText('Sunday');
    await expect(day(0)).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('time-bar')).toContainText('Today, 29 Dec, 15:00–16:00');
    await day(5).click();
    await expect(day(5)).toHaveAttribute('aria-pressed', 'true');
    await expect(day(0)).toHaveAttribute('aria-pressed', 'false');
    await expect(page.getByTestId('time-bar')).toContainText('Sunday, 3 Jan');
  });

  test('a different place starts with today', async ({ page }) => {
    await useFixtures(page);
    await page.goto('./');
    const day = (n: number) => page.getByTestId('day-strip').getByRole('button').nth(n);
    await day(3).click();
    await expect(day(3)).toHaveAttribute('aria-pressed', 'true');
    await expect(page).toHaveURL(/day=2027-01-01/);
    await page.getByTestId('location-button').click();
    const search = page.getByRole('dialog', { name: 'Search location' });
    await search.getByText('Coordinates', { exact: true }).click();
    await search.getByLabel('Latitude').fill('54.085');
    await search.getByLabel('Longitude').fill('12.132');
    await search.getByRole('button', { name: 'Use these coordinates' }).click();
    await expect(page).toHaveURL(/loc=54\.085,12\.132/);
    await expect(page).not.toHaveURL(/day=|at=/);
    await expect(day(0)).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('time-bar')).toContainText('Today, 29 Dec, 15:00–16:00');
  });

  test('the map follows directly after the hour bar, before the timeline and the charts', async ({ page }) => {
    await useFixtures(page);
    await page.goto('./');
    await expect(page.getByRole('heading', { name: 'Radiation today' })).toBeVisible();
    const top = async (id: string) => (await page.getByTestId(id).boundingBox())!.y;
    const tops = [
      await top('time-bar'),
      await top('map'),
      await top('timeline'),
      await top('chart-radiation'),
      await top('days-table'),
      await top('chart-models'),
    ];
    expect(tops).toEqual([...tops].sort((a, b) => a - b));
    const bar = (await page.getByTestId('time-bar').boundingBox())!;
    expect(Math.abs(bar.y + bar.height - tops[1]!)).toBeLessThan(1);
  });

  for (const locale of ['de-DE', 'en-GB']) {
    test.describe(`in ${locale}`, () => {
      test.use({ locale });

      test('the map stays in place while the models arrive one after the other', async ({ page }) => {
        await useFixtures(page);
        let n = 0;
        await page.route(/open-meteo\.com\/v1\/(forecast|ensemble)\?/, async (route) => {
          const delay = 200 * ++n;
          await new Promise((done) => setTimeout(done, delay));
          await route.fallback();
        });
        // Everything above the bar and the map, in every frame.
        await page.addInitScript(() => {
          const seen = { bottoms: new Set<number>(), texts: new Set<string>() };
          Object.assign(window, { seen });
          requestAnimationFrame(function look() {
            const hero = document.querySelector('[data-testid="hero"]');
            if (hero) {
              seen.bottoms.add(Math.round(hero.getBoundingClientRect().bottom + window.scrollY));
              seen.texts.add(hero.querySelector('h1')!.parentElement!.textContent);
            }
            requestAnimationFrame(look);
          });
        });
        await page.goto('./');
        // This sentence is only shown once all models have answered.
        await expect(page.getByTestId('hero')).toContainText(/Chance auf helles Licht|chance of bright light/, { timeout: 15_000 });
        const seen = await page.evaluate(() => {
          const { bottoms, texts } = (window as unknown as { seen: { bottoms: Set<number>; texts: Set<string> } }).seen;
          return { bottoms: [...bottoms], texts: texts.size };
        });
        expect(seen.texts).toBeGreaterThan(3);
        expect(seen.bottoms).toHaveLength(1);
      });
    });
  }

  test('only the chosen days are shown and named in the headline', async ({ page }) => {
    await useFixtures(page);
    await page.goto('./');
    const days = page.getByTestId('day-strip').getByRole('listitem');
    const answer = page.getByTestId('hero-answer');
    const choose = (n: RegExp) => page.getByRole('group', { name: 'Days', exact: true }).getByRole('button', { name: n }).click();
    await expect(answer).toContainText('Sunday');
    await choose(/^4/);
    await expect(days).toHaveCount(4);
    await expect(answer).toHaveText('It will probably not get properly bright in the next 4 days.');
    await expect(page.getByTestId('hero')).toContainText('The brightest spell is');
    await expect(page.getByTestId('hero')).not.toContainText('Sunday');
    await choose(/^7/);
    await expect(days).toHaveCount(7);
    await expect(answer).toContainText('Sunday');
  });

  test('the sun can be moved with the pointer and the keyboard, and the sky follows', async ({ page }) => {
    const errors = collectErrors(page);
    await useFixtures(page);
    await page.goto(linkTo(`${BRIGHT_DAY}T12:00Z`));
    const sun = page.getByRole('slider', { name: 'Choose an hour' });
    const sky = () => page.getByTestId('hero').evaluate((el) => (el as HTMLElement).style.getPropertyValue('--sky-top'));
    await expect(sun).toHaveAttribute('aria-valuetext', /^Sunday, 13:00–14:00: Daylight Score 66/);
    const bright = await sky();

    await sun.press('ArrowRight');
    await expect(sun).toHaveAttribute('aria-valuetext', /^Sunday, 14:00–15:00/);
    await sun.press('Home');
    await expect(sun).toHaveAttribute('aria-valuetext', /^Sunday, 08:00–09:00/);

    // Drag to the middle of the fourth day, which is gloomy.
    await stripAtRest(page);
    // On a phone, bring both the sun and the fourth day onto the screen.
    await page.getByTestId('day-scroller').evaluate((el) => el.scrollTo({ left: 510, behavior: 'instant' }));
    const box = (await page.getByTestId('arches').boundingBox())!;
    const from = (await sun.boundingBox())!;
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + (box.width * 3.5) / 7, box.y + box.height / 2, { steps: 5 });
    await page.mouse.up();
    await expect(sun).toHaveAttribute('aria-valuetext', /^Friday, 1[12]:00.*very gloomy/i);
    expect(await sky()).not.toBe(bright);
    await expect(page.getByTestId('timeline').getByRole('heading')).toHaveText('Friday, hour by hour');
    expect(errors).toEqual([]);
  });

  test('on a phone a swipe scrolls the days, a tap picks an hour and the sun can be dragged', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'touch only');
    await useFixtures(page);
    await page.goto(linkTo(`${BRIGHT_DAY}T12:00Z`));
    const sun = page.getByTestId('sun');
    await expect(sun).toHaveAttribute('aria-valuetext', /^Sunday, 13:00/);
    const start = await stripAtRest(page);
    expect(start).toBeGreaterThan(0);

    const cdp = await page.context().newCDPSession(page);
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x = 0, y = 0) =>
      cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
    const move = async (x0: number, x1: number, y: number) => {
      await touch('touchStart', x0, y);
      for (let i = 1; i <= 10; i++) await touch('touchMove', x0 + ((x1 - x0) * i) / 10, y);
    };

    // Swipe near the ground, away from the sun.
    const box = (await page.getByTestId('arches').boundingBox())!;
    await move(60, 240, box.y + box.height - 8);
    await touch('touchEnd');
    expect(await stripAtRest(page)).toBeLessThan(start - 50);
    await expect(sun).toHaveAttribute('aria-valuetext', /^Sunday, 13:00/);

    const scroller = page.getByTestId('day-scroller');
    await scroller.evaluate((el) => el.scrollTo({ left: 0, behavior: 'instant' }));
    const left = (await page.getByTestId('arches').boundingBox())!;
    await page.touchscreen.tap(left.x + (left.width * 1.5) / 7, left.y + left.height - 8);
    await expect(sun).toHaveAttribute('aria-valuetext', /^Tomorrow, 1[12]:00/);

    // Held at the edge, the sun moves on to the days that were outside the screen.
    await stripAtRest(page);
    const from = (await sun.boundingBox())!;
    await move(from.x + from.width / 2, page.viewportSize()!.width - 8, from.y + from.height / 2);
    await expect(sun).toHaveAttribute('aria-valuetext', /^Thursday/);
    await touch('touchEnd');
    expect(await stripAtRest(page)).toBeGreaterThan(100);
    await expect(sun).toHaveAttribute('aria-valuetext', /^Thursday/);
  });

  test('the selected day shows sunrise and sunset at its arch', async ({ page }) => {
    await useFixtures(page);
    await page.goto('./');
    const days = page.getByTestId('day-strip').getByRole('listitem');
    const times = page.getByTestId('sun-times');
    for (const n of [0, 2, 6]) {
      await days.nth(n).getByRole('button').click();
      await expect(times).toHaveCount(1);
      await expect(days.nth(n).getByTestId('sun-times')).toHaveText(/^Sunrise 08:\d\d\s*Sunset 1[56]:\d\d$/);
    }
    // The same times as in the key figures of the day.
    const [rise, set] = (await times.innerText()).match(/\d\d:\d\d/g)!;
    await expect(page.getByTestId('day-facts')).toContainText(rise!);
    await expect(page.getByTestId('day-facts')).toContainText(set!);
  });

  test('the hours can be played back and stop on a manual step', async ({ page }) => {
    await useFixtures(page);
    await page.goto('./');
    const bar = page.getByTestId('time-bar');
    await expect(bar).toContainText('15:00–16:00');
    await bar.getByRole('button', { name: 'Play the hours' }).click();
    await expect(bar).toContainText('Tomorrow', { timeout: 10_000 });
    await bar.getByRole('button', { name: 'Previous hour' }).click();
    await expect(bar.getByRole('button', { name: 'Play the hours' })).toBeVisible();
  });

  test('satellite data correct the current and the next hour', async ({ page }) => {
    const score = async () => Number(await page.getByTestId('time-bar').getByText(/^\d+$/).first().textContent());
    await useFixtures(page);
    await page.clock.setFixedTime(new Date('2026-12-29T11:20:00Z'));
    await page.goto('./');
    await expect(page.getByTestId('time-bar')).toContainText('12:00–13:00');
    await expect(page.getByTestId('details')).toBeVisible();
    await expect(page.getByTestId('nowcast')).toHaveCount(0);
    const forecast = await score();

    // The last hour was almost cloudless, unlike the forecast.
    await useSatellite(page, '2026-12-29T11:00:00Z', [40, 110, 165]);
    await page.reload();
    await expect(page.getByTestId('nowcast')).toBeVisible();
    await expect(page.getByTestId('details')).toContainText('Adjusted with satellite data');
    expect(await score()).toBeGreaterThan(forecast + 20);
    await page.getByRole('button', { name: 'Next hour' }).click();
    await expect(page.getByTestId('nowcast')).toBeVisible();
    await page.getByRole('button', { name: 'Next hour' }).click();
    await expect(page.getByTestId('time-bar')).toContainText('14:00–15:00');
    await expect(page.getByTestId('nowcast')).toHaveCount(0);
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  });

  test('without satellite data the forecast is shown as it is', async ({ page }) => {
    const errors = collectErrors(page);
    await useFixtures(page);
    await useSatellite(page, '', 'fails');
    await page.clock.setFixedTime(new Date('2026-12-29T11:20:00Z'));
    const asked = page.waitForResponse(/satellite-api/);
    await page.goto('./');
    await asked;
    await expect(page.getByTestId('hero')).toContainText(/chance of bright light/);
    await expect(page.getByTestId('time-bar')).toContainText('12:00–13:00');
    await expect(page.getByTestId('nowcast')).toHaveCount(0);
    await expect(page.getByRole('alert')).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('the day table sorts by column and selects a day', async ({ page }) => {
    await useFixtures(page);
    await page.goto('./');
    const table = page.getByTestId('days-table');
    await expect(table.getByRole('row').nth(1)).toContainText('Today');
    await table.getByRole('button', { name: 'Score, whole day' }).click();
    await expect(table.getByRole('row').nth(1)).toContainText('Sunday');
    await expect(page).toHaveURL(/sort=score/);
    await table.getByRole('row').nth(2).click();
    await expect(page.getByTestId('time-bar')).toContainText('Monday');
  });
});

test.describe('rain', () => {
  test('is shown in the arches, the timeline and a chart of its own', async ({ page }) => {
    const errors = collectErrors(page);
    await useFixtures(page, { rain: 0.6 });
    await page.goto('./#/?day=2026-12-30');
    await expect(page.getByTestId('arch-rain').first()).toBeVisible();
    await expect(page.getByTestId('hero-answer').locator('..')).toContainText('chance of rain then is up to 70 %');
    expect(await page.getByTestId('rain-bar').count()).toBeGreaterThan(6);
    await expect(page.getByTestId('day-facts')).toContainText('/ 70 %');
    const chart = page.getByTestId('chart-rain');
    await expect(chart).not.toContainText('expect no rain');
    await chart.getByRole('button', { name: 'Show as table' }).click();
    await expect(chart.getByRole('row').nth(3)).toContainText('0.6 mm');
    await expect(page).toHaveURL(/table=chart-rain/);
    expect(errors).toEqual([]);
  });

  test('is absent on dry days', async ({ page }) => {
    await useFixtures(page, { rain: 0 });
    await page.goto('./#/?day=2026-12-30');
    await expect(page.getByTestId('chart-rain')).toContainText('expect no rain');
    await expect(page.getByTestId('arch-rain')).toHaveCount(0);
    await expect(page.getByTestId('rain-bar')).toHaveCount(0);
    await expect(page.getByTestId('hero')).not.toContainText('chance of rain');
  });
});

test('models page lists the model families', async ({ page }) => {
  await useFixtures(page);
  await page.goto('./#/models');
  await expect(page.getByRole('heading', { name: 'Weather models' })).toBeVisible();
  const table = page.getByTestId('models-table');
  await expect(table).toContainText('ICON-D2');
  await expect(table).toContainText('WeatherNext 3');
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
});

test('methodology page explains the clear-sky index', async ({ page }) => {
  await useFixtures(page);
  await page.goto('./#/methodology');
  await expect(page.getByRole('heading', { name: 'Clear-sky model and clear-sky index' })).toBeVisible();
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
});

test('language setting switches to German and persists', async ({ page }) => {
  await useFixtures(page);
  await page.goto('./');
  await page.getByTestId('open-settings').click();
  await page.getByRole('group', { name: 'Language' }).getByRole('button', { name: 'Deutsch' }).click();
  await expect(page.getByRole('heading', { name: 'Einstellungen' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('region', { name: 'Wann wird es draußen wieder hell?' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('region', { name: 'Wann wird es draußen wieder hell?' })).toBeVisible();
});

test('the colour theme is changed in the settings', async ({ page }) => {
  await useFixtures(page);
  await page.goto('./');
  await expect(page.locator('html')).not.toHaveClass(/dark/);
  await page.getByTestId('open-settings').click();
  await page.getByRole('group', { name: 'Appearance' }).getByRole('button', { name: 'Dark' }).click();
  await expect(page.locator('html')).toHaveClass(/dark/);
});

test('a chosen colour theme is there on reload before the app has started', async ({ page }) => {
  await useFixtures(page);
  await page.goto('./');
  await page.getByTestId('open-settings').click();
  await page.getByRole('group', { name: 'Appearance' }).getByRole('button', { name: 'Dark' }).click();
  await expect(page.locator('html')).toHaveClass(/dark/);
  // Only the inline script of the page may run now.
  await page.route(/\/assets\/.*\.js/, (route) => route.abort());
  await page.reload();
  await expect(page.locator('html')).toHaveClass(/dark/);
});

test('the header fits narrow screens, also after the link was copied', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  // Copy the link instead of opening the share sheet of a touch device.
  await page.addInitScript(() => Object.defineProperty(navigator, 'share', { value: undefined }));
  await useFixtures(page);
  await page.goto('./');
  const share = page.getByTestId('share').filter({ visible: true });
  for (const width of [320, 360, 375, 393, 420]) {
    await page.setViewportSize({ width, height: 640 });
    await expect(share).toHaveText('Share');
    expect(await horizontalOverflow(page), `overflow at ${width} px`).toBeLessThanOrEqual(0);
    await share.click();
    await expect(share).toHaveText('Link copied');
    expect(await horizontalOverflow(page), `overflow at ${width} px after copying`).toBeLessThanOrEqual(0);
  }
});

test.describe('in German', () => {
  test.use({ locale: 'de-DE' });

  test('all pages fit the viewport', async ({ page }) => {
    await useFixtures(page);
    for (const hash of ['', '#/models', '#/methodology']) {
      await page.goto(`./${hash}`);
      await expect(page.locator('main')).toBeVisible();
      await page.waitForLoadState('networkidle');
      expect(await horizontalOverflow(page), `overflow on ${hash || 'forecast'}`).toBeLessThanOrEqual(0);
    }
    await expect(page.getByRole('link', { name: 'Methodik' }).first()).toBeVisible();
  });

  test('every day and the selected hour carry their date', async ({ page }) => {
    await useFixtures(page);
    await page.goto('./');
    const dates = page.getByTestId('day-strip').getByTestId('day-date');
    const expected = ['29. Dez.', '30. Dez.', '31. Dez.', '1. Jan.', '2. Jan.', '3. Jan.', '4. Jan.'];
    await expect(dates).toHaveText(expected, { useInnerText: true });
    await expect(page.getByTestId('time-bar')).toContainText('Heute, 29. Dez., 15–16 Uhr');
  });

  test('all pages fit narrow screens', async ({ page }) => {
    await useFixtures(page);
    for (const width of [320, 360, 375, 390]) {
      await page.setViewportSize({ width, height: 640 });
      for (const hash of ['', '#/models', '#/methodology']) {
        await page.goto(`./${hash}`);
        await expect(page.locator('main')).toBeVisible();
        await page.waitForLoadState('networkidle');
        expect(await horizontalOverflow(page), `overflow on ${hash || 'forecast'} at ${width} px`).toBeLessThanOrEqual(0);
      }
    }
  });

  test('the days are scrolled sideways on a narrow screen', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await useFixtures(page);
    await page.goto('./');
    const labels = page.getByTestId('day-strip').getByRole('button');
    await expect(labels).toHaveCount(7);
    // The name of the selected day is bolder and so wider.
    await labels.first().click();
    await expect(labels.first()).toHaveAttribute('aria-pressed', 'true');
    // Neither a day name nor a score may be cut off.
    // Names need 2 px to spare, because text is a little wider on some systems.
    const outside = await labels.evaluateAll((els) =>
      els
        .filter((el) => {
          const name = el.querySelector('.truncate')!;
          const text = document.createRange();
          text.selectNodeContents(name);
          return text.getBoundingClientRect().width + 2 > el.clientWidth || name.scrollWidth > name.clientWidth || el.scrollWidth > el.clientWidth;
        })
        .map((el) => el.textContent),
    );
    expect(outside).toEqual([]);

    await stripAtRest(page);
    const scroller = page.getByTestId('day-scroller');
    expect(await scroller.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeGreaterThan(200);
    await scroller.evaluate((el) => el.scrollTo({ left: el.scrollWidth, behavior: 'instant' }));
    const last = (await labels.last().boundingBox())!;
    // The page margin is kept after the last day.
    expect(Math.round(last.x + last.width)).toBe(320 - 16);
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  });
});

for (const { held, width, height } of [
  { held: 'upright', width: 768, height: 1024 },
  { held: 'sideways', width: 1180, height: 820 },
]) {
  test.describe(`on a tablet held ${held}`, () => {
    test.use({ viewport: { width, height }, isMobile: true, hasTouch: true });

    test('the days keep their width, and the last one is cut off to show that there are more', async ({ page }) => {
      await useFixtures(page);
      await page.goto('./');
      const days = page.getByTestId('day-strip').getByRole('listitem');
      await expect(days).toHaveCount(7);
      await days.first().getByRole('button').click();
      await stripAtRest(page);
      const boxes = await days.evaluateAll((els) => els.map((el) => el.getBoundingClientRect()).map((r) => ({ left: r.left, right: r.right, width: r.width })));
      for (const b of boxes) expect(Math.round(b.width)).toBe(170);
      const cut = boxes.find((b) => b.right > width)!;
      const shown = (width - cut.left) / cut.width;
      expect(shown).toBeGreaterThan(0.15);
      expect(shown).toBeLessThan(0.85);
      // The strip reaches the edge of the screen, but the page itself does not scroll sideways.
      const strip = (await page.getByTestId('day-scroller').boundingBox())!;
      expect(Math.round(strip.x + strip.width)).toBe(width);
      expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
    });
  });
}
