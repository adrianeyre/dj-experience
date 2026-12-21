import { AxeBuilder } from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import manifest from '../src/app/tracks/bundled-tracks.json' with { type: 'json' };

// The info page at `/` (issue #92, ADR-0006, PRD §2, §5).
test.describe('info page', () => {
  test('explains the game and how to start', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 2, name: 'The game' })).toBeVisible();
    await expect(page.getByRole('heading', { level: 2, name: 'How to start' })).toBeVisible();
    // Touch and VR (#122, #123): what works on which device.
    await expect(page.getByRole('heading', { level: 2, name: 'Computers, tablets, phones and headsets' })).toBeVisible();
    const start = page.getByRole('region', { name: 'How to start' });
    await expect(start.getByText('Launch the app')).toBeVisible();
    await expect(start.getByText('Start the night')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Launch the app' })).toHaveAttribute('href', '/app/');
  });

  test('says streaming services cannot be used and audio files never leave the device', async ({ page }) => {
    await page.goto('/');
    const music = page.getByRole('region', { name: 'Your music' });
    await expect(music).toContainText("Streaming services such as Spotify, Apple Music, YouTube Music and Tidal can't be used.");
    await expect(music).toContainText('DRM');
    await expect(music).toContainText('Your audio files never leave your device.');
  });

  test('shows the photosensitivity warning', async ({ page }) => {
    await page.goto('/');
    const warning = page.getByRole('region', { name: 'Photosensitivity warning' });
    await expect(warning).toBeVisible();
    await expect(warning).toContainText('flashing lights and strobes, which can trigger seizures');
    await expect(warning).toContainText('3 flashes per second');
  });

  test('credits every Bundled Track', async ({ page }) => {
    await page.goto('/');
    const credits = page.getByRole('region', { name: 'Bundled Tracks' });
    await credits.getByText('Credits for each Track').click();
    const items = credits.getByRole('listitem');
    await expect(items).toHaveCount(manifest.tracks.length);
    for (const track of manifest.tracks) {
      await expect(credits).toContainText(track.attribution);
    }
    const licence = await page.request.get(`/${manifest.tracks[0]!.licence.path}`);
    expect(licence.ok()).toBe(true);
    expect(await licence.text()).toContain('MIT License');
  });

  test('loads no 3D, audio or app code', async ({ page }) => {
    await page.addInitScript(() => {
      const used: string[] = [];
      (window as unknown as { used: string[] }).used = used;
      const Audio = window.AudioContext;
      window.AudioContext = class extends Audio {
        constructor(options?: AudioContextOptions) {
          super(options);
          used.push('AudioContext');
        }
      };
      const getContext = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
        used.push(type);
        return (getContext as (...args: unknown[]) => unknown).call(this, type, ...rest);
      } as typeof getContext;
    });
    const requests: string[] = [];
    page.on('request', (request) => requests.push(new URL(request.url()).pathname));

    await page.goto('/');
    await page.waitForLoadState('networkidle');

    expect(await page.evaluate(() => (window as unknown as { used: string[] }).used)).toEqual([]);
    expect(requests.filter((path) => /\.(?:opus|m4a|glb|wasm)$/.test(path) || path.startsWith('/app/'))).toEqual([]);
    // What the scripts it does load contain is checked by the build's info page bundle assertion.
  });

  // The Stageshow demos (ADR-0059): illustrations that load after the page.
  test.describe('demos', () => {
    test('load after the page, as illustrations no one can tab into', async ({ page }) => {
      await page.goto('/');
      const hero = page.locator('[data-demo="hero"]');
      await expect(hero.locator('.ss-stage')).toBeVisible();
      for (const name of ['hero', 'library', 'keys', 'record']) {
        const slot = page.locator(`[data-demo="${name}"]`);
        await slot.scrollIntoViewIfNeeded();
        await expect(slot.locator('.ss-stage')).toBeVisible();
        await expect(slot).toHaveAttribute('inert', '');
        await expect(slot).toHaveAttribute('aria-hidden', 'true');
      }
      // What each shows is said in the page's own words beside it.
      await expect(page.locator('.hero-demo figcaption')).toContainText('Crowd Energy climbs');
      const results = await new AxeBuilder({ page }).analyze();
      expect(results.violations).toEqual([]);
    });

    test('show their finished picture under reduced motion, with nothing to replay', async ({ page }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.goto('/');
      const hero = page.locator('[data-demo="hero"]');
      await expect(hero.locator('.hm-crowd')).toContainText('Jumping, hands up');
      await expect(page.getByRole('button', { name: 'Replay' })).toBeHidden();
    });

    test('the hero plays once, and Replay plays it again', async ({ page }) => {
      await page.goto('/');
      const crowd = page.locator('[data-demo="hero"] .hm-crowd');
      await expect(crowd).toContainText('Nodding along');
      await expect(crowd).toContainText('Jumping, hands up', { timeout: 15_000 });
      await page.getByRole('button', { name: 'Replay' }).click();
      await expect(crowd).toContainText('Nodding along');
    });
  });
});
