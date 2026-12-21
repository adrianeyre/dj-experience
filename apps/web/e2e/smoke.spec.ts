import { expect, test } from '@playwright/test';

test.describe('site entry points', () => {
  test('the info page loads and links to the app', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));

    await page.goto('/');
    await expect(page).toHaveTitle(/^DJ Experience/);
    await expect(page.getByRole('heading', { level: 1, name: 'DJ Experience' })).toBeVisible();

    await page.getByRole('link', { name: 'Launch the app' }).click();
    await expect(page).toHaveURL(/\/app\/$/);
    await expect(page.getByRole('heading', { level: 1, name: 'The Booth' })).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('the info page loads no app code', async ({ page }) => {
    const scripts: string[] = [];
    page.on('request', (request) => {
      if (request.resourceType() === 'script') scripts.push(new URL(request.url()).pathname);
    });

    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    expect(scripts.some((path) => path.includes('/app'))).toBe(false);
  });

  test('a deep link to a hash route resolves on a fresh page load', async ({ page }) => {
    await page.goto('/app/#/booth');
    await expect(page.getByRole('heading', { level: 1, name: 'The Booth' })).toBeVisible();
  });

  test('hash navigation inside the app works', async ({ page }) => {
    await page.goto('/app/#/missing');
    await expect(page.getByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible();
    await page.getByRole('link', { name: 'DJ Experience' }).click();
    await expect(page).toHaveURL(/\/app\/#\/$/);
    await expect(page.getByRole('heading', { level: 1, name: 'The Booth' })).toBeVisible();
    // The header is the brand, the Achievements page and the Settings page: no Booth, Debug or About items.
    await expect(page.getByRole('banner').getByRole('link')).toHaveText(['DJ Experience', 'Achievements', 'Settings']);

    await page.goto('/app/#/debug');

    await page.goto('/app/#/missing');
    await expect(page.getByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible();
  });
});
