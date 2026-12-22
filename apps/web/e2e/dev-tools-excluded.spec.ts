import { expect, test } from '@playwright/test';

/** Production builds have no dev tools (#41, #42); the build's bundle check proves the code is absent too. */
test('the Engine Debug Panel and FPS overlay are not in production', async ({ page }) => {
  await page.goto('/app/');
  await expect(page.getByLabel('The Booth in 3D')).toBeVisible();
  await page.locator('body').press('Backquote');
  await page.locator('body').press('F8');
  await expect(page.getByRole('dialog', { name: 'Engine Debug Panel' })).toHaveCount(0);
  await expect(page.getByRole('complementary', { name: 'FPS overlay' })).toHaveCount(0);
  await expect(page.getByText('Dev build:')).toHaveCount(0);
  expect(await page.evaluate(() => 'djFps' in window)).toBe(false);
});
