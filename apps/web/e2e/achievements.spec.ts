import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

/**
 * The Achievements page (`#/achievements`): opened from the app header, it
 * shows every Achievement's 3D medal beside its name and how to earn it.
 * Unlocked medals are in full colour; locked ones are dulled to greyscale. The
 * Set menu no longer lists Achievements.
 */

async function seedAchievements(page: Page, achievements: Record<string, string>): Promise<void> {
  await page.goto('/app/');
  await expect(page.getByRole('region', { name: 'Progress' })).toBeVisible();
  await page.evaluate(
    (value) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('dj-experience');
        open.addEventListener('success', () => {
          const transaction = open.result.transaction('progress', 'readwrite');
          transaction.objectStore('progress').put({ key: 'achievements', schemaVersion: 2, value });
          transaction.addEventListener('complete', () => {
            open.result.close();
            resolve();
          });
          transaction.addEventListener('error', () => reject(transaction.error));
        });
        open.addEventListener('error', () => reject(open.error));
      }),
    achievements,
  );
  await page.reload();
}

test.describe('Achievements page', () => {
  test('opens from the header and shows every medal, in colour once unlocked and greyscale until then', async ({ page }) => {
    await seedAchievements(page, { 'first-transition': '2026-12-18', 'big-night': '2026-12-17' });
    await expect(page.locator('.set-menu')).not.toContainText(/Achievements\s+\d+ of/);

    const link = page.getByRole('navigation', { name: 'App' }).getByRole('link', { name: 'Achievements' });
    await link.click();
    await expect(page).toHaveURL(/#\/achievements$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Achievements' })).toBeVisible();
    await expect(link).toHaveAttribute('aria-current', 'page');
    await expect(page.getByTestId('achievements-count')).toHaveText('2 of 17 unlocked');

    const medals = page.locator('.achievement');
    await expect(medals).toHaveCount(17);

    const unlocked = page.locator('[data-achievement="big-night"]');
    await expect(unlocked).toHaveAttribute('data-unlocked', 'true');
    await expect(unlocked).toContainText('Big night');
    await expect(unlocked).toContainText('Score 10,000 or more in one Set.');
    await expect(unlocked).toContainText('Gold');
    await expect(unlocked).toContainText('Unlocked 17 Dec 2026');
    expect(await unlocked.locator('img').evaluate((img) => getComputedStyle(img).filter)).not.toContain('grayscale');

    const locked = page.locator('[data-achievement="marathon"]');
    await expect(locked).not.toHaveAttribute('data-unlocked');
    await expect(locked).toContainText('Locked');
    expect(await locked.locator('img').evaluate((img) => getComputedStyle(img).filter)).toContain('grayscale(1)');

    // Every medal's art loads.
    for (const image of await medals.locator('img').all()) {
      await image.scrollIntoViewIfNeeded();
      await expect.poll(() => image.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBeGreaterThan(0);
    }

    const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).include('.achievements-page').analyze();
    expect(violations.map((violation) => violation.id)).toEqual([]);

    // Back to the Booth.
    await page.getByRole('link', { name: 'Back to the Booth' }).click();
    await expect(page.getByRole('region', { name: 'Progress' })).toBeVisible();
  });
});
