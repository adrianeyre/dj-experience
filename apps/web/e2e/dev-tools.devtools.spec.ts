import { expect, test, type Page } from '@playwright/test';
import { drawEveryFrame, loadThroughEngine, openDebugPanel, send, snapshot, startTheNight, toneWav, waitForDevTools } from './helpers.ts';

/** The dev-only tools on a dev build: the Engine Debug Panel (#41) and the FPS overlay (#42). */

test.describe('Engine Debug Panel (#41)', () => {
  test('is an overlay toggled by a key over the 3D Booth', async ({ page }) => {
    await page.goto('/app/');
    // No menu item or badge: the panel is opened with its key.
    await expect(page.getByRole('link', { name: 'Debug' })).toHaveCount(0);
    await waitForDevTools(page);
    await expect(page.getByText('Dev build:')).toHaveCount(0);
    await expect(page.getByRole('dialog', { name: 'Engine Debug Panel' })).toHaveCount(0);
    const panel = await openDebugPanel(page);
    // It has what the old Debug page showed.
    const build = panel.getByRole('region', { name: 'Build and audio' });
    await expect(build.getByText('left, right')).toBeVisible();
    await expect(build.getByTestId('audio-state')).not.toBeEmpty();
    // The 3D Booth stays underneath.
    await expect(page.getByLabel('The Booth in 3D')).toBeVisible();
    await page.locator('body').press('Backquote');
    await expect(panel).toHaveCount(0);
    await openDebugPanel(page);
    await panel.getByRole('button', { name: 'Close' }).click();
    await expect(panel).toHaveCount(0);
  });

  test('shows Beat Grid, Drop markers, Lead Deck and Crowd Energy alongside the Phase 1 controls', async ({ page }) => {
    await startTheNight(page);
    const panel = await openDebugPanel(page);
    await expect(panel.getByRole('region', { name: 'Left Deck' })).toBeVisible();
    await expect(panel.getByRole('region', { name: 'Mixer' })).toBeVisible();
    const analysis = panel.getByRole('region', { name: 'Analysis and game' });
    for (const label of ['Lead Deck', 'Crowd Energy', 'Left Deck Beat Grid', 'Left Deck Drops', 'Right Deck Beat Grid', 'Right Deck Drops']) {
      await expect(analysis.getByText(label, { exact: true })).toBeVisible();
    }

    // Lead Deck follows Audible Gain: level Decks have none, the crossfader picks one.
    await expect(analysis.getByTestId('lead-deck')).toHaveText('None');
    await panel.getByRole('slider', { name: 'Crossfader' }).fill('-0.6');
    await expect(analysis.getByTestId('lead-deck')).toHaveText('Left Deck');
    await send(page, { type: 'mixer.setCrossfader', position: 1 });
    await expect(analysis.getByTestId('lead-deck')).toHaveText('Right Deck');
    await expect(analysis.getByTestId('crowd-energy')).toContainText('0 to 100');

    await loadThroughEngine(page, 'left', toneWav(440, 4));
    expect((await snapshot(page)).decks.left.track).not.toBeNull();
    await expect(analysis.getByTestId('beat-grid-left')).not.toBeEmpty();
    await expect(analysis.getByTestId('drops-left')).not.toBeEmpty();
  });
});

test.describe('FPS overlay (#42)', () => {
  test('shows current, average and 5th-percentile fps, and captures a run', async ({ page }) => {
    await drawEveryFrame(page);
    await page.goto('/app/');
    await waitForDevTools(page);
    await expect(page.getByRole('complementary', { name: 'FPS overlay' })).toHaveCount(0);
    await page.locator('body').press('F8');
    const overlay = page.getByRole('complementary', { name: 'FPS overlay' });
    await expect(overlay).toBeVisible();
    for (const id of ['fps-current', 'fps-average', 'fps-p5']) await expect(overlay.getByTestId(id)).toHaveText(/^\d+\.\d$/);
    await expect(overlay.getByRole('button', { name: 'Capture 60 s' })).toBeEnabled();

    // A short scripted capture: the 60-second button runs the same code.
    const result = await page.evaluate(() => window.djFps!.capture(2));
    expect(result.seconds).toBeGreaterThanOrEqual(2);
    // The tests draw four pictures a second (playwright.config.ts), and the overlay counts pictures.
    expect(result.frames).toBeGreaterThan(3);
    expect(result.averageFps).toBeGreaterThan(0);
    expect(result.p5Fps).toBeGreaterThan(0);
    expect(result.p5Fps).toBeLessThanOrEqual(result.averageFps * 1.5);
    expect(result.targets.reference).toMatchObject({ averageFps: 60, p5Fps: 45 });
    expect(result.targets.standIn).toMatchObject({ averageFps: 120 });
    await expect(overlay.getByRole('status')).toContainText('frames: avg');
    await expect(overlay.getByRole('button', { name: 'Download JSON' })).toBeVisible();

    await page.locator('body').press('F8');
    await expect(overlay).toHaveCount(0);
  });
});

const unlocks = (page: Page) => page.evaluate(() => window.djProgress!.get().unlocks);

test.describe('Unlock everything (~)', () => {
  test('on the home screen, ~ unlocks everything and pressed again locks what was locked before', async ({ page }) => {
    await page.goto('/app/');
    await waitForDevTools(page);
    expect(await unlocks(page)).not.toContain('arena');

    await page.locator('body').press('~');
    await expect(page.getByRole('status', { name: 'Dev tools' })).toHaveText(/Everything unlocked/);
    await expect.poll(() => unlocks(page)).toEqual(expect.arrayContaining(['arena', 'festival', 'flagship-digital', 'battle-mixer']));
    // Nothing is saved: a reload locks it again.
    await page.locator('body').press('~');
    await expect(page.getByRole('status', { name: 'Dev tools' })).toHaveText('Locks restored.');
    await expect.poll(() => unlocks(page)).not.toContain('arena');

    await page.locator('body').press('~');
    await expect.poll(() => unlocks(page)).toContain('arena');
    await page.reload();
    await waitForDevTools(page);
    expect(await unlocks(page)).not.toContain('arena');
  });

  test('does nothing once a Set is playing', async ({ page }) => {
    await startTheNight(page);
    await waitForDevTools(page);
    await page.locator('body').press('~');
    expect(await unlocks(page)).not.toContain('arena');
    await expect(page.getByRole('dialog', { name: 'Engine Debug Panel' })).toHaveCount(0);
  });
});
