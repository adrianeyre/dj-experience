import { expect, test, type Page } from '@playwright/test';
import { browserFixture, choose, loadThroughEngine, send, snapshot, startTheNight } from './helpers.ts';

/**
 * The lighting system (#50): the Club's Light Show follows the playing Deck's
 * Beat Grid (#55), peaks on a Drop with strobes and blinders (#60), and stays
 * within the reduced-flash limits through the Flash Limiter (#56). Lasers are
 * drawn per Graphics Preset (#59).
 */

const lighting = (page: Page) => page.evaluate(() => window.djLighting!.view());

/** Loads the Drop fixture, starts it two seconds before its Drop with the crowd up for it, and waits for the Drop. */
async function playIntoTheDrop(page: Page): Promise<void> {
  const fixture = await browserFixture('drop-128');
  await loadThroughEngine(page, 'left', fixture);
  await expect.poll(() => snapshot(page).then((s) => Boolean(s.decks.left.beatGrid) && s.decks.left.drops.length > 0), { timeout: 20_000 }).toBe(true);
  const drop = await snapshot(page).then((s) => s.decks.left.drops[0]!);
  await page.evaluate(() => window.djGame!.send({ type: 'game.setCrowdEnergy', value: 90 }));
  await send(page, { type: 'deck.seek', deck: 'left', seconds: drop - 2 });
  await send(page, { type: 'deck.play', deck: 'left' });
  // With the crossfader in the middle there's no Lead Deck, but the lights follow the one playing.
  await expect.poll(() => lighting(page).then((view) => view.following)).toBe('left');
  await expect.poll(() => lighting(page).then((view) => view.recentCues.some((cue) => cue.type === 'beat'))).toBe(true);
  await expect.poll(() => lighting(page).then((view) => view.recentCues.some((cue) => cue.type === 'drop')), { timeout: 10_000 }).toBe(true);
  // Let the burst play.
  await page.waitForTimeout(1500);
}

test('the Club light show follows the beat and peaks on the Drop, within the reduced-flash limits', async ({ page }) => {
  await startTheNight(page);
  await playIntoTheDrop(page);
  const view = await lighting(page);
  expect(view.reducedFlash).toBe(true);
  // Strobes, blinders and lasers fire on the Drop…
  expect(view.peaks.strobe).toBeGreaterThan(0.3);
  expect(view.peaks.blinder).toBeGreaterThan(0.3);
  expect(view.peaks.laser).toBeGreaterThan(0.3);
  // …as a slower, softer pulse, never more than 3 flashes a second.
  expect(view.peaks.strobe).toBeLessThan(0.75);
  expect(view.maxFlashesPerSecond).toBeLessThanOrEqual(3);
});

test('with reduced flash off, the same Drop fires full strobes', async ({ page }) => {
  await page.goto('/app/#/settings');
  await page.getByRole('region', { name: 'Photosensitivity warning', exact: true }).getByRole('button', { name: 'Turn reduced flash off' }).click();
  await page.getByRole('link', { name: 'Back to the Booth' }).click();
  await page.getByRole('button', { name: 'Start the night' }).click();
  await expect.poll(() => snapshot(page).then((s) => s.audio)).toBe('running');
  await playIntoTheDrop(page);
  const view = await lighting(page);
  expect(view.reducedFlash).toBe(false);
  expect(view.peaks.strobe).toBeGreaterThan(0.95);
});

test('each Graphics Preset draws its share of the lasers', async ({ page }) => {
  await startTheNight(page);
  await expect.poll(() => page.evaluate(() => window.djBooth?.graphics())).toMatchObject({ preset: 'medium', lasers: 4 });
  await page.getByRole('button', { name: 'Settings' }).click();
  const graphics = page.getByRole('group', { name: 'Settings' }).getByLabel('Graphics');
  await choose(graphics, 'high');
  await expect.poll(() => page.evaluate(() => window.djBooth!.graphics())).toMatchObject({ preset: 'high', lasers: 6 });
  await choose(graphics, 'low');
  await expect.poll(() => page.evaluate(() => window.djBooth!.graphics())).toMatchObject({ preset: 'low', lasers: 2 });
});

test('the Laser Show takes the room dark and fires every laser at its own angle, then brings the lights back', async ({ page }) => {
  await startTheNight(page);
  const button = page.getByRole('button', { name: 'Laser Show' });
  await expect(button).toHaveAttribute('aria-pressed', 'false');
  await button.click();
  await expect(button).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => lighting(page).then((view) => view.laserShow)).toBe(1);
  const view = await lighting(page);
  expect(view.room).toBeLessThan(0.2);
  expect(view.peaks.laser).toBeGreaterThan(0.5);
  const angles = new Set(view.laserAngles.map((angle) => `${angle.yaw.toFixed(2)},${angle.pitch.toFixed(2)}`));
  expect(angles.size).toBe(view.laserAngles.length);
  // Shift+L turns it off again, and the room's lights fade back.
  await page.locator('body').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('Shift+L');
  await expect(button).toHaveAttribute('aria-pressed', 'false');
  await expect.poll(() => lighting(page).then((after) => after.room)).toBe(1);
});
