import { expect, test, type Page } from '@playwright/test';
import { collectErrors, useFixtures } from './routes';

const stored = (page: Page, key: string) =>
  page.evaluate((k) => (JSON.parse(localStorage.getItem(k) ?? '{}') as { state?: Record<string, unknown> }).state, key);

test('another person sees the shared view and keeps their own settings', async ({ page, browser }) => {
  await useFixtures(page);
  await page.goto('./');
  await page.getByRole('group', { name: 'Days', exact: true }).getByRole('button', { name: /^10/ }).click();
  await page.getByTestId('day-strip').getByRole('button').nth(2).click();
  await page.getByTestId('timeline-cells').getByRole('option').nth(3).click();
  await page.getByTestId('map-layer').selectOption('cloud');
  await page.getByTestId('chart-models').getByRole('combobox').selectOption('csi');
  await expect(page).toHaveURL(/at=.*days=10.*compare=csi.*layer=cloud/);
  const url = page.url();
  // Language and theme are up to each person.
  expect(url).not.toMatch(/lang=|theme=/);

  // A German visitor with a dark system theme and own settings.
  const other = await browser.newContext({ locale: 'de-DE', colorScheme: 'dark', serviceWorkers: 'block' });
  await other.addInitScript(() => {
    if (!localStorage.getItem('daylight-finder.settings'))
      localStorage.setItem('daylight-finder.settings', JSON.stringify({ state: { horizonDays: 4, tempUnit: 'f' }, version: 1 }));
  });
  const p2 = await other.newPage();
  const errors = collectErrors(p2);
  await useFixtures(p2);
  await p2.goto(url);
  const check = async () => {
    await expect(p2.getByTestId('day-strip').getByRole('listitem')).toHaveCount(7); // The fixtures end after 7 days.
    await expect(p2.getByTestId('day-strip').getByRole('button').nth(2)).toHaveAttribute('aria-pressed', 'true');
    await expect(p2.getByTestId('timeline-cells').getByRole('option').nth(3)).toHaveAttribute('aria-selected', 'true');
    await expect(p2.getByTestId('map-layer')).toHaveValue('cloud');
    await expect(p2.getByTestId('chart-models').getByRole('combobox')).toHaveValue('csi');
    await expect(p2.locator('html')).toHaveClass(/dark/);
    await expect(p2.locator('html')).toHaveAttribute('lang', 'de');
    await expect(p2.getByTestId('shared-notice')).toBeVisible();
  };
  await check();
  await p2.reload();
  await check();
  expect(await stored(p2, 'daylight-finder.settings')).toMatchObject({ horizonDays: 4, tempUnit: 'f', theme: 'system', language: 'auto' });

  // Back to their own settings; the shared place, day and hour stay.
  await p2.getByTestId('shared-notice').getByRole('button').click();
  // Four days, and on to the one named in the headline.
  await expect(p2.getByTestId('day-strip').getByRole('listitem')).toHaveCount(6);
  await expect(p2.locator('html')).toHaveClass(/dark/);
  await expect(p2.getByTestId('shared-notice')).toBeHidden();
  expect(errors).toEqual([]);
  await other.close();
});

test('state survives page changes and going back', async ({ page }) => {
  await useFixtures(page);
  await page.goto('./');
  await page.getByRole('link', { name: 'Models' }).filter({ visible: true }).first().click();
  await expect(page).toHaveURL(/#\/models\?loc=52\.52,13\.41/);
  await page.getByTestId('open-settings').click();
  await page.getByRole('group', { name: 'Language' }).getByRole('button', { name: 'Deutsch' }).click();
  await page.keyboard.press('Escape');
  await page.goBack();
  await expect(page.getByRole('region', { name: 'Wann wird es draußen wieder hell?' })).toBeVisible();
  await expect(page).toHaveURL(/#\/\?loc=/);
});

test('a link pasted into an open tab changes the place', async ({ page }) => {
  await useFixtures(page);
  await page.goto('./');
  await expect(page.getByTestId('location-button')).toContainText('Berlin');
  await page.goto('./#/?loc=48.137,11.575&place=M%C3%BCnchen&map=48.5,11,7.5');
  await expect(page.getByTestId('location-button')).toContainText('München');
  await expect(page).toHaveURL(/map=48\.5,11,7\.5/);
  expect(((await stored(page, 'daylight-finder.location'))?.current as { name: string } | undefined)?.name ?? 'Berlin').toBe('Berlin');
});

test('at most 10 days can be chosen', async ({ page }) => {
  await useFixtures(page);
  await page.goto('./');
  const choice = page.getByTestId('hero').getByRole('group', { name: 'Days' }).getByRole('button');
  await expect(choice).toHaveText([/^4/, /^7/, /^10/]);
  await choice.last().click();
  await expect(choice.last()).toHaveAttribute('aria-pressed', 'true');
});
