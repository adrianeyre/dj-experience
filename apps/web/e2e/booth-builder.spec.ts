import { expect, test, type Page } from '@playwright/test';
import { boothSettled, choose, send, snapshot } from './helpers.ts';

// Wide enough that the HUD's buttons stay clear of the Booth's controls.
test.use({ viewport: { width: 1600, height: 1000 } });

/**
 * The Booth builder and Venue selection (#81): the player picks a Deck Model
 * for each Deck, a Mixer Model and a Venue. Locked gear and Venues say how to
 * unlock them, everything built is unlocked in Free Play, and the chosen
 * Booth is built from its manifests.
 */

async function openMenu(page: Page): Promise<void> {
  await page.goto('/app/');
  await expect(page.getByRole('button', { name: 'Start the night' })).toBeVisible();
  const offer = page.getByRole('region', { name: 'New to DJing?' });
  if (await offer.isVisible()) await offer.getByRole('button', { name: 'Not now' }).click();
  await expect.poll(() => page.evaluate(() => window.djBooth?.controls().length ?? 0)).toBeGreaterThan(60);
}

const gear = (page: Page) => page.evaluate(() => window.djBooth!.gear());

test.describe('the Booth builder (#81)', () => {
  test('shows locked gear and Venues with how to unlock them', async ({ page }) => {
    await openMenu(page);
    const booth = page.getByRole('group', { name: 'Booth' });
    await expect(booth.getByLabel('Left Deck Model')).toHaveAttribute('data-value', 'compact-digital');
    await expect(booth.getByLabel('Mixer Model')).toHaveAttribute('data-value', 'club-mixer');

    // In a Career, the turntables, the battle Mixer and the flagship need XP: each dropdown lists them greyed out, with how to unlock them.
    await expect(booth).toContainText('5 more pieces of gear to unlock');
    await booth.getByLabel('Left Deck Model').click();
    const decks = page.getByRole('listbox', { name: 'Left Deck Model' });
    await expect(decks.getByRole('option', { name: 'Kova DD-12 Direct Drive' })).toHaveAttribute('aria-disabled', 'true');
    await expect(decks.locator('[data-value="vinyl-turntable"]')).toContainText('Reach 1,000 XP to unlock');
    await expect(decks.locator('[data-value="flagship-digital"]')).toContainText('Reach 6,000 XP to unlock');
    // A locked option can't be picked.
    await decks.getByRole('option', { name: 'Kova DD-12 Direct Drive' }).click({ force: true });
    await expect(decks).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(decks).toHaveCount(0);
    await expect(booth.getByLabel('Left Deck Model')).toHaveAttribute('data-value', 'compact-digital');
    await booth.getByLabel('Mixer Model').click();
    const mixers = page.getByRole('listbox', { name: 'Mixer Model' });
    await expect(mixers.locator('[data-value="battle-mixer"]')).toContainText('Reach 2,500 XP to unlock');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('group', { name: 'Career: the Venue ladder' })).toContainText('Underground warehouse');
    await expect(page.locator('[data-venue="warehouse"]')).toContainText('Reach 4,000 XP to unlock');

    // In Free Play, all of it is unlocked.
    await page.getByRole('radio', { name: 'Free Play' }).check();
    await expect(booth).toContainText('Free Play: all gear and Venues unlocked');
    await booth.getByLabel('Left Deck Model').click();
    await expect(page.getByRole('listbox', { name: 'Left Deck Model' }).getByRole('option', { name: 'Kova DD-12 Direct Drive' })).not.toHaveAttribute('aria-disabled');
    await page.keyboard.press('Escape');
  });

  test('builds a Booth from the manifests and starts a Set with it', async ({ page }) => {
    await openMenu(page);
    expect(await gear(page)).toEqual({ decks: { left: 'compact-digital', right: 'compact-digital' }, mixer: 'club-mixer' });

    await page.getByRole('radio', { name: 'Free Play' }).check();
    const booth = page.getByRole('group', { name: 'Booth' });
    // Any Deck Model on either Deck: a turntable on the left, the starting one on the right.
    await choose(booth.getByLabel('Left Deck Model'), 'vinyl-turntable');
    await choose(booth.getByLabel('Mixer Model'), 'battle-mixer');
    await page.getByRole('group', { name: 'Venue' }).getByRole('radio', { name: /The Club/ }).check();

    // The 3D Booth behind the menu is rebuilt from the chosen manifests.
    await expect.poll(() => gear(page)).toEqual({ decks: { left: 'vinyl-turntable', right: 'compact-digital' }, mixer: 'battle-mixer' });
    await expect.poll(() => page.evaluate(() => window.djBooth!.controls().filter((key) => key.startsWith('left/')).length)).toBe(8);
    await expect(page.locator('section.booth3d')).toHaveAttribute('data-venue', 'club');

    await page.getByRole('button', { name: 'Start the night' }).click();
    await expect.poll(() => snapshot(page).then((s) => s.audio)).toBe('running');
    await send(page, { type: 'mixer.setMasterLevel', level: 0.2 });
    expect(await page.evaluate(() => window.djGame!.getSet())).toMatchObject({ phase: 'playing', mode: 'freePlay' });
    expect(await gear(page)).toEqual({ decks: { left: 'vinyl-turntable', right: 'compact-digital' }, mixer: 'battle-mixer' });

    // The battle Mixer's controls drive the engine: its crossfader, from the 3D Booth.
    const before = (await snapshot(page)).mixer.crossfader.position;
    await boothSettled(page);
    const from = await page.evaluate(() => window.djBooth!.screenPoint('mixer/crossfader'));
    const to = await page.evaluate(() => window.djBooth!.panelPoint('mixer', 0.03, 0.17));
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    for (let step = 1; step <= 8; step += 1) await page.mouse.move(from.x + ((to.x - from.x) * step) / 8, from.y + ((to.y - from.y) * step) / 8);
    await page.mouse.up();
    await expect.poll(() => snapshot(page).then((s) => s.mixer.crossfader.position)).toBeGreaterThan(before);
  });

  test('puts locked gear back when leaving Free Play', async ({ page }) => {
    await openMenu(page);
    await page.getByRole('radio', { name: 'Free Play' }).check();
    await choose(page.getByLabel('Right Deck Model'), 'vinyl-turntable');
    await expect.poll(() => gear(page).then((g) => g.decks.right)).toBe('vinyl-turntable');
    await page.getByRole('radio', { name: 'Career' }).check();
    await expect(page.getByLabel('Right Deck Model')).toHaveAttribute('data-value', 'compact-digital');
    await expect.poll(() => gear(page).then((g) => g.decks.right)).toBe('compact-digital');
  });
});
