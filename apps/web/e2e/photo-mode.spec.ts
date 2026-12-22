import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { startTheNight } from './helpers.ts';

/** Photo Mode (#113): freeze the moment, frame a shot, hide the HUD and save a picture. */

const toolbar = (page: Page) => page.getByRole('region', { name: 'Photo Mode' });
const look = (page: Page) => page.evaluate(() => window.djBooth!.look());
const photo = (page: Page) => page.locator('.booth3d').getAttribute('data-photo');

test.describe('Photo Mode', () => {
  test('freezes the moment, frames the shot, hides the HUD and saves a PNG', async ({ page }) => {
    await startTheNight(page);
    await page.getByRole('button', { name: 'Photo Mode' }).click();
    await expect(toolbar(page)).toBeVisible();
    expect(await photo(page)).toBe('on');

    const freeze = toolbar(page).getByRole('button', { name: 'Freeze' });
    await freeze.click();
    await expect(toolbar(page).getByRole('button', { name: 'Frozen' })).toHaveAttribute('aria-pressed', 'true');

    // Dragging anywhere frames the shot; the player's own look doesn't move.
    const before = await look(page);
    const viewfinder = page.getByTestId('photo-viewfinder');
    const box = (await viewfinder.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 120, box.y + box.height / 2 - 40, { steps: 5 });
    await page.mouse.up();
    expect(await look(page)).toEqual(before);
    await toolbar(page).getByRole('slider', { name: 'Zoom' }).fill('60');

    // Hiding the HUD clears everything but the shot, with a way back.
    await toolbar(page).getByRole('button', { name: 'Hide the HUD' }).click();
    expect(await photo(page)).toBe('hud-hidden');
    await expect(page.getByRole('region', { name: 'Score' })).toBeHidden();
    await expect(toolbar(page)).toBeHidden();
    await page.getByRole('button', { name: 'Show the HUD' }).click();
    await expect(page.getByRole('region', { name: 'Score' })).toBeVisible();

    const [download] = await Promise.all([page.waitForEvent('download'), toolbar(page).getByRole('button', { name: 'Save photo' }).click()]);
    expect(download.suggestedFilename()).toMatch(/^dj-experience-photo-.+\.png$/);
    const png = await readFile(await download.path());
    expect(png.subarray(1, 4).toString('ascii')).toBe('PNG');
    expect(png.length).toBeGreaterThan(2000);
    await expect(toolbar(page).getByRole('status')).toContainText('Saved dj-experience-photo-');

    await page.keyboard.press('Escape');
    await expect(toolbar(page)).toBeHidden();
    expect(await photo(page)).toBeNull();
  });
});
