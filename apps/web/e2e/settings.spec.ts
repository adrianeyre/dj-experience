import { expect, test, type Page } from '@playwright/test';
import { choose, startTheNight, waitForSavedSetting } from './helpers.ts';

async function openSettings(page: Page) {
  await page.getByRole('button', { name: 'Settings' }).click();
  const panel = page.getByRole('group', { name: 'Settings' });
  await expect(panel).toBeVisible();
  return panel;
}

const outputVolume = (page: Page) => page.evaluate(() => window.djBackend!.outputVolume());

test('every setting applies at once and survives a reload', async ({ page }) => {
  await startTheNight(page);
  let panel = await openSettings(page);

  await panel.getByLabel('Master volume').fill('0.4');
  await expect.poll(() => outputVolume(page)).toBe(0.4);
  await panel.getByLabel('Crowd volume').fill('0.25');
  await panel.getByLabel('Camera sensitivity').fill('2.5');
  await choose(panel.getByLabel('Graphics'), 'low');
  await expect.poll(() => page.evaluate(() => window.djBooth?.graphics().preset)).toBe('low');
  await panel.getByLabel('Strobes').uncheck();

  await waitForSavedSetting(page, 'strobes', false);
  await page.reload();
  await expect.poll(() => page.evaluate(() => window.djBooth?.graphics().preset)).toBe('low');
  expect(await outputVolume(page)).toBe(0.4);
  await page.getByRole('button', { name: 'Start the night' }).click();
  panel = await openSettings(page);
  await expect(panel.getByLabel('Master volume')).toHaveValue('0.4');
  await expect(panel.getByLabel('Crowd volume')).toHaveValue('0.25');
  await expect(panel.getByLabel('Camera sensitivity')).toHaveValue('2.5');
  await expect(panel.getByLabel('Graphics')).toHaveAttribute('data-value', 'low');
  await expect(panel.getByLabel('Strobes')).not.toBeChecked();
});

test('the photosensitivity warning is on the Settings page, not the "Start the night" screen, until acknowledged', async ({ page }) => {
  await page.goto('/app/');
  await expect(page.getByRole('button', { name: 'Start the night' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Photosensitivity warning', exact: true })).toHaveCount(0);

  // Reduced-flash mode is on, and can't be turned off, until the warning is acknowledged.
  await page.getByRole('button', { name: 'Start the night' }).click();
  let panel = await openSettings(page);
  await expect(panel.getByLabel('Reduced-flash mode')).toBeChecked();
  await expect(panel.getByLabel('Reduced-flash mode')).toBeDisabled();

  await page.goto('/app/#/settings');
  const warning = page.getByRole('region', { name: 'Photosensitivity warning', exact: true });
  await expect(warning).toBeVisible();
  await expect(warning).toContainText('Reduced-flash mode is on');
  await warning.getByRole('button', { name: 'Turn reduced flash off' }).click();
  await expect(warning).toHaveCount(0);

  await waitForSavedSetting(page, 'photosensitivityAcknowledged', true);
  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Photosensitivity warning', exact: true })).toHaveCount(0);

  // The player can turn reduced-flash mode on again at any time, and it stays on.
  await page.goto('/app/#/');
  await page.getByRole('button', { name: 'Start the night' }).click();
  panel = await openSettings(page);
  const reducedFlash = panel.getByLabel('Reduced-flash mode');
  await expect(reducedFlash).toBeEnabled();
  await expect(reducedFlash).not.toBeChecked();
  await reducedFlash.check();
  await waitForSavedSetting(page, 'reducedFlash', true);
  await page.reload();
  await page.getByRole('button', { name: 'Start the night' }).click();
  panel = await openSettings(page);
  await expect(panel.getByLabel('Reduced-flash mode')).toBeChecked();
});

test('keeping reduced flash on acknowledges the warning too', async ({ page }) => {
  await page.goto('/app/#/settings');
  await page.getByRole('button', { name: 'Keep reduced flash on' }).click();
  await waitForSavedSetting(page, 'photosensitivityAcknowledged', true);
  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Photosensitivity warning', exact: true })).toHaveCount(0);
  await page.goto('/app/#/');
  await page.getByRole('button', { name: 'Start the night' }).click();
  const panel = await openSettings(page);
  await expect(panel.getByLabel('Reduced-flash mode')).toBeChecked();
  await expect(panel.getByLabel('Reduced-flash mode')).toBeEnabled();
});

test('with storage blocked, settings still work in memory and the app says they will not be saved', async ({ page }) => {
  await page.addInitScript(() => {
    IDBFactory.prototype.open = () => {
      throw new DOMException('The operation is insecure.', 'SecurityError');
    };
  });
  await page.goto('/app/');
  await expect(page.getByRole('status').filter({ hasText: "isn't letting DJ Experience save anything" })).toBeVisible();
  await page.goto('/app/#/settings');
  await expect(page.getByRole('region', { name: 'Photosensitivity warning', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Turn reduced flash off' }).click();
  await page.getByRole('link', { name: 'Back to the Booth' }).click();
  await page.getByRole('button', { name: 'Start the night' }).click();
  const panel = await openSettings(page);
  await panel.getByLabel('Master volume').fill('0.5');
  await expect.poll(() => outputVolume(page)).toBe(0.5);
});
