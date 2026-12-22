import { expect, test } from '@playwright/test';
import { startTheNight } from './helpers.ts';

/**
 * The site footer (shared by the info page and the app) and the info page's
 * search and share metadata.
 */
const DOCUMENTS = [
  { testId: 'footer-changelog', title: 'Changelog', text: 'The first public version' },
  { testId: 'footer-privacy', title: 'Privacy Policy', text: 'There are no accounts, no analytics, no tracking' },
  { testId: 'footer-terms', title: 'Terms and Conditions', text: 'Play only audio files you own' },
  { testId: 'footer-cookies', title: 'Cookie Policy', text: 'sets no cookies at all' },
  { testId: 'footer-accessibility', title: 'Accessibility Statement', text: 'WCAG) 2.2 at Level AA' },
];

test.describe('site footer', () => {
  test('has the website design link and the version', async ({ page }) => {
    await page.goto('/');
    const footer = page.getByRole('contentinfo');
    await expect(footer.getByRole('list', { name: 'About DJ Experience' })).toBeVisible();
    await expect(footer.getByTestId('footer-design')).toHaveAttribute('target', '_blank');
    await expect(footer.getByRole('button', { name: /^Version \d+\.\d+\.\d+, changelog$/ })).toBeVisible();
  });

  test('each item opens its document in a dialog, which closes back to the item', async ({ page }) => {
    await page.goto('/');
    for (const { testId, title, text } of DOCUMENTS) {
      const button = page.getByTestId(testId);
      await button.click();
      const dialog = page.getByRole('dialog', { name: title });
      await expect(dialog).toBeVisible();
      await expect(dialog).toContainText(text);
      await dialog.getByRole('button', { name: 'Close', exact: true }).click();
      await expect(dialog).toBeHidden();
      await expect(button).toBeFocused();
    }
  });

  test('works from the keyboard: Enter opens, Escape closes, focus returns', async ({ page }) => {
    await page.goto('/');
    const button = page.getByTestId('footer-privacy');
    await button.focus();
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Privacy Policy' });
    await expect(dialog).toBeVisible();
    // Focus starts inside the dialog.
    await expect(dialog.getByRole('button', { name: 'Close Privacy Policy' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(button).toBeFocused();
  });

  test('a link to #privacy opens the Privacy Policy', async ({ page }) => {
    await page.goto('/#privacy');
    await expect(page.getByRole('dialog', { name: 'Privacy Policy' })).toBeVisible();
  });

  test('sticks to the bottom of the window, without hiding a focused link behind it', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/');
    const footer = page.getByTestId('site-footer');
    const box = (await footer.boundingBox())!;
    expect(Math.round(box.y + box.height)).toBe(800);
    // Tab to the Bundled Tracks licence link, far down the page: it must end up above the footer.
    const licence = page.getByRole('link', { name: 'MIT Licence' });
    for (let tab = 0; tab < 40 && !(await licence.evaluate((element) => element === document.activeElement)); tab += 1) {
      await page.keyboard.press('Tab');
    }
    await expect(licence).toBeFocused();
    // The page scrolls smoothly, so wait for it to settle with the link in view.
    await expect.poll(async () => { const link = (await licence.boundingBox())!; return link.y >= 0 && link.y + link.height <= box.y; }).toBe(true);
  });

  test('shows on the app’s menu and hides while a Set is playing, as does the app header', async ({ page }) => {
    await page.goto('/app/#/booth');
    await expect(page.getByTestId('site-footer')).toBeVisible();
    await expect(page.getByRole('banner')).toBeVisible();
    await startTheNight(page);
    await expect(page.locator('html')).toHaveAttribute('data-mode', 'game');
    await expect(page.getByTestId('site-footer')).toBeHidden();
    await expect(page.locator('.app-header')).toBeHidden();
  });
});

test.describe('search and share metadata', () => {
  test('the info page has a title, description, canonical URL and share card', async ({ page }) => {
    await page.goto('/');
    await expect(page).toHaveTitle('DJ Experience: Free 3D DJ Game in Your Browser');
    const meta = (selector: string) => page.locator(selector).getAttribute('content');
    expect(await meta('meta[name="description"]')).toMatch(/^Mix your own music/);
    expect(await page.locator('link[rel="canonical"]').getAttribute('href')).toBe('https://dj-experience.adrianeyre.co.uk/');
    expect(await meta('meta[property="og:image"]')).toBe('https://dj-experience.adrianeyre.co.uk/og-image.jpg');
    expect(await meta('meta[name="twitter:card"]')).toBe('summary_large_image');
    const data = JSON.parse((await page.locator('script[type="application/ld+json"]').textContent())!) as { '@graph': unknown[] };
    expect(data['@graph'].length).toBeGreaterThan(0);
  });

  test('every icon, the manifest, the share image, robots.txt and the sitemap are served', async ({ page, request }) => {
    await page.goto('/');
    const hrefs = await page.locator('link[rel~="icon"], link[rel="apple-touch-icon"], link[rel="mask-icon"], link[rel="manifest"]').evaluateAll((links) => links.map((link) => link.getAttribute('href')!));
    const manifest = (await (await request.get('/site.webmanifest')).json()) as { icons: { src: string; purpose: string }[] };
    expect(manifest.icons.some((icon) => icon.purpose === 'maskable')).toBe(true);
    for (const path of [...hrefs, ...manifest.icons.map((icon) => icon.src), '/og-image.jpg', '/browserconfig.xml', '/icons/mstile-150x150.png']) {
      const response = await request.get(path);
      expect(response.ok(), path).toBe(true);
    }
    expect(await (await request.get('/robots.txt')).text()).toContain('Sitemap: https://dj-experience.adrianeyre.co.uk/sitemap.xml');
    expect(await (await request.get('/sitemap.xml')).text()).toContain('<loc>https://dj-experience.adrianeyre.co.uk/app/</loc>');
  });
});
