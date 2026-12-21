import { AxeBuilder } from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { startTheNight, waitForSavedSetting } from './helpers.ts';

/**
 * The Settings page (`#/settings`), opened from the app header: the
 * photosensitivity warning options and Progress export and import. And the
 * Home link in the HUD, the way back to the home screen from game mode, where
 * the header is hidden.
 */

test.describe('Settings page', () => {
  test('opens from the header with the photosensitivity options and Progress export and import', async ({ page }) => {
    await page.goto('/app/');
    const link = page.getByRole('navigation', { name: 'App' }).getByRole('link', { name: 'Settings' });
    await link.click();
    await expect(page).toHaveURL(/#\/settings$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
    await expect(link).toHaveAttribute('aria-current', 'page');

    const photosensitivity = page.getByRole('region', { name: 'Photosensitivity warning options' });
    const reducedFlash = photosensitivity.getByRole('checkbox', { name: 'Reduced-flash mode' });
    // Until the warning is acknowledged, reduced-flash mode is on and can't be turned off.
    await expect(photosensitivity.getByRole('region', { name: 'Photosensitivity warning' })).toBeVisible();
    await expect(reducedFlash).toBeChecked();
    await expect(reducedFlash).toBeDisabled();

    await photosensitivity.getByRole('button', { name: 'Turn reduced flash off' }).click();
    await expect(photosensitivity.getByRole('region', { name: 'Photosensitivity warning' })).toBeHidden();
    await expect(reducedFlash).toBeEnabled();
    await expect(reducedFlash).not.toBeChecked();
    await waitForSavedSetting(page, 'photosensitivityAcknowledged', true);

    const strobes = photosensitivity.getByRole('checkbox', { name: 'Strobes' });
    await expect(strobes).toBeChecked();
    await strobes.uncheck();
    await waitForSavedSetting(page, 'strobes', false);

    // Showing the warning again turns reduced-flash mode back on.
    await photosensitivity.getByRole('button', { name: 'Show the warning again' }).click();
    await expect(photosensitivity.getByRole('region', { name: 'Photosensitivity warning' })).toBeVisible();
    await expect(reducedFlash).toBeChecked();
    await expect(reducedFlash).toBeDisabled();
    await waitForSavedSetting(page, 'photosensitivityAcknowledged', false);
    // Saved: still the same after a reload.
    await page.reload();
    await expect(strobes).not.toBeChecked();
    await expect(reducedFlash).toBeDisabled();

    const progress = page.getByRole('region', { name: 'Progress' });
    await expect(progress.getByRole('button', { name: 'Export progress' })).toBeVisible();
    await expect(progress.getByRole('button', { name: 'Import progress' })).toBeVisible();
    const download = page.waitForEvent('download');
    await progress.getByRole('button', { name: 'Export progress' }).click();
    expect((await download).suggestedFilename()).toMatch(/^dj-experience-progress-.*\.json$/);

    const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).include('.settings-page').analyze();
    expect(violations.map((violation) => violation.id)).toEqual([]);

    // The "Start the night" screen has neither the warning nor Progress export and import: they're only here.
    await page.getByRole('link', { name: 'Back to the Booth' }).click();
    const menu = page.locator('.set-menu');
    await expect(menu.getByRole('button', { name: 'Start the night' })).toBeVisible();
    await expect(menu.getByRole('region', { name: 'Photosensitivity warning' })).toHaveCount(0);
    await expect(menu.getByRole('button', { name: 'Export progress' })).toHaveCount(0);
    await expect(menu.getByRole('button', { name: 'Import progress' })).toHaveCount(0);
  });
});

test.describe('Home link in game mode', () => {
  test('leaves the Set for the home screen, where the header is back', async ({ page }) => {
    await startTheNight(page);
    await expect.poll(() => page.evaluate(() => window.djGame!.getSet().phase)).toBe('playing');
    const header = page.locator('.app-header');
    await expect(header).toBeHidden();

    const home = page.getByRole('navigation', { name: 'Leave the Set' }).getByRole('link', { name: 'Home' });
    await expect(home).toBeVisible();
    await home.click();

    await expect.poll(() => page.evaluate(() => window.djGame!.getSet().phase)).toBe('menu');
    await expect(page).toHaveURL(/#\/$/);
    await expect(header).toBeVisible();
    await expect(page.getByRole('button', { name: 'Start the night' })).toBeVisible();
    await expect(page.getByRole('dialog', { name: 'Set Summary' })).toBeHidden();
    await expect(home).toBeHidden();
    // The Set still counts.
    await expect.poll(() => page.evaluate(() => window.djProgress!.get().setsPlayed)).toBe(1);
  });
});
