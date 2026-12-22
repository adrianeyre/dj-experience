import { expect, test, type Page } from '@playwright/test';
import { CROWDS, openDebugPanel, startTheNight, useCrowd, waitForCrowd } from './helpers.ts';

/**
 * Each crowd reaction triggered from the Engine Debug Panel (#46). The panel
 * pauses the 3D Booth, so each button closes it to show the reaction. Both
 * crowds react: the Mannequin Crowd and the people drawn from the crowd's
 * assets (#162, ADR-0054).
 */

const crowd = (page: Page) => page.evaluate(() => window.djBooth!.crowd());
/** The share of the people drawn (after the FPS safeguard) doing something. */
const share = (page: Page, what: 'facingAway' | 'booing' | 'handsUp' | 'nodding' | 'jumping') => crowd(page).then((view) => view[what] / view.people);

async function trigger(page: Page, button: string): Promise<void> {
  const panel = await openDebugPanel(page);
  const reactions = panel.getByRole('region', { name: 'Crowd reactions' });
  await reactions.getByRole('button', { name: button }).click();
  await expect(panel).toHaveCount(0);
}

for (const crowdKind of CROWDS) {
  test(`the debug panel shows the game state and triggers every crowd reaction, on the ${crowdKind}`, async ({ page }) => {
    if (crowdKind === 'people') test.setTimeout(180_000);
    await useCrowd(page, crowdKind);
    await startTheNight(page);
    await waitForCrowd(page, crowdKind);
    const panel = await openDebugPanel(page);
    const analysis = panel.getByRole('region', { name: 'Analysis and game' });
    await expect(analysis.getByTestId('crowd-energy')).toContainText('50.0');
    await expect(analysis.getByTestId('game-transition')).toHaveText('No');
    await expect(analysis.getByTestId('game-clash')).toHaveText('None');
    await expect(analysis.getByTestId('game-dead-air')).toHaveText('No');
    await panel.getByRole('button', { name: 'Close' }).click();

    await trigger(page, 'Jumping (85)');
    await expect(page.getByRole('meter', { name: 'Crowd Energy' })).toHaveAttribute('aria-valuenow', '85');
    await expect.poll(() => share(page, 'handsUp')).toBeGreaterThan(0.5);

    await trigger(page, 'Idle (Crowd Energy 15)');
    await expect.poll(() => crowd(page).then((view) => view.handsUp + view.nodding + view.jumping)).toBe(0);

    await trigger(page, 'Nodding (50)');
    if (crowdKind === 'mannequins') await expect.poll(() => share(page, 'nodding')).toBeGreaterThan(0.9);
    else {
      // The people blend between nodding and two-stepping and full dancing, each in their own loop.
      await expect.poll(() => share(page, 'nodding')).toBeGreaterThan(0.3);
      await expect.poll(() => crowd(page).then((view) => (view.nodding + view.swaying) / view.people)).toBeGreaterThan(0.9);
    }
    expect((await crowd(page)).handsUp).toBe(0);

    await trigger(page, 'Boo');
    await expect.poll(() => share(page, 'booing')).toBeGreaterThan(0.5);
    await expect(page.locator('.crowd-meter')).toContainText('Booing');
    await expect.poll(() => page.evaluate(() => window.djCrowdAudio!.boos)).toBe(1);

    // People boo before they turn away, and turn back within seconds, so wait for the boo to finish and look often.
    await expect.poll(() => share(page, 'booing')).toBe(0);
    await trigger(page, 'Turn away');
    await expect.poll(() => share(page, 'facingAway'), { intervals: [100] }).toBeGreaterThan(0.3);

    // Murmurs are a crowd layer that follows the simulation's unease (#64).
    await trigger(page, 'Murmur');
    await expect.poll(() => page.evaluate(() => window.djGame!.getSnapshot()!.crowd.uneasy)).toBe(true);
    await expect.poll(() => page.evaluate(() => window.djCrowdAudio!.layers.murmur)).toBe(1);

    await trigger(page, 'Cheer');
    await expect.poll(() => page.evaluate(() => window.djCrowdAudio!.cheers)).toBe(1);

    await trigger(page, 'Roar');
    await expect.poll(() => page.evaluate(() => window.djCrowdAudio!.roars)).toBe(1);
  });
}
