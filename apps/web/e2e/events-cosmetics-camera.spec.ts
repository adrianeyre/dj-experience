import { expect, test, type Page } from '@playwright/test';
import { browserFixture, loadThroughEngine, send, snapshot, startTheNight, waitForSavedSetting } from './helpers.ts';

/**
 * Phase 7 (#110): Random Events and recovering from them (#118), Cosmetics
 * on the menu and in the Booth (#120), and the Drop camera, which the
 * settings can turn off (#121). Seasonal Venues' date gating (#119) is
 * covered by Vitest; here the menu shows the New Year's Eve Venue.
 */

const booth = (page: Page) => page.evaluate(() => window.djBooth!.randomEvents());
const gameState = (page: Page) => page.evaluate(() => window.djGame!.getSnapshot());

/** Seeds saved progress in IndexedDB, then reloads so the app reads it. */
async function seedProgress(page: Page, values: Record<string, unknown>): Promise<void> {
  await page.goto('/app/');
  await expect(page.getByRole('button', { name: 'Start the night' })).toBeVisible();
  await page.evaluate(
    (entries) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('dj-experience');
        open.addEventListener('success', () => {
          const transaction = open.result.transaction('progress', 'readwrite');
          for (const [key, value] of entries) transaction.objectStore('progress').put({ key, schemaVersion: 2, value });
          transaction.addEventListener('complete', () => {
            open.result.close();
            resolve();
          });
          transaction.addEventListener('error', () => reject(transaction.error));
        });
      }),
    Object.entries(values),
  );
  await page.reload();
}

test.describe('Random Events (#118)', () => {
  test('a power cut darkens the room and silences it until the player resets the breaker', async ({ page }) => {
    await startTheNight(page);
    await page.evaluate(() => window.djGame!.send({ type: 'game.triggerRandomEvent', id: 'powerCut' }));
    const event = page.getByRole('region', { name: 'Power cut' });
    await expect(event).toBeVisible();
    await expect(page.locator('.power-cut-dark')).toHaveAttribute('data-on', 'true');
    await expect.poll(() => gameState(page).then((state) => state?.randomEvent?.id)).toBe('powerCut');

    await event.getByRole('button', { name: 'Reset the breaker' }).click();
    await expect(event).toBeHidden();
    await expect(page.getByText('Power back on.')).toBeVisible();
    await expect(page.locator('.power-cut-dark')).toHaveAttribute('data-on', 'false');
    await expect.poll(() => gameState(page).then((state) => state?.randomEvent)).toBeNull();
  });

  test('a spilled drink shows on the Mixer and a stage invader dances beside the Booth, each until the player deals with it', async ({ page }) => {
    await startTheNight(page);
    await page.evaluate(() => window.djGame!.send({ type: 'game.triggerRandomEvent', id: 'drinkSpill' }));
    const spill = page.getByRole('region', { name: 'Drink spilled on the Mixer' });
    await expect(spill).toContainText(/It's the (left|right) Channel\./);
    await expect.poll(() => booth(page).then((view) => view.spill)).not.toBeNull();
    await spill.getByRole('button', { name: 'Wipe the Mixer' }).click();
    await expect.poll(() => booth(page).then((view) => view.spill)).toBeNull();

    await page.evaluate(() => window.djGame!.send({ type: 'game.triggerRandomEvent', id: 'stageInvader' }));
    const invader = page.getByRole('region', { name: 'Stage invader' });
    await expect.poll(() => booth(page).then((view) => view.invader)).toBe(true);
    await invader.getByRole('button', { name: 'Call security' }).click();
    await expect.poll(() => booth(page).then((view) => view.invader)).toBe(false);
  });

  test('never happen in the Tutorial', async ({ page }) => {
    await page.goto('/app/');
    await page.getByRole('region', { name: 'New to DJing?' }).getByRole('button', { name: 'Start the Tutorial' }).click();
    await expect.poll(() => page.evaluate(() => window.djGame!.getSet().mode)).toBe('tutorial');
    await page.evaluate(() => window.djGame!.send({ type: 'game.triggerRandomEvent', id: 'powerCut' }));
    await page.waitForTimeout(300);
    expect(await gameState(page).then((state) => state?.randomEvent)).toBeNull();
    await expect(page.getByRole('region', { name: 'Power cut' })).toHaveCount(0);
  });
});

test.describe('Cosmetics (#120)', () => {
  test('locked ones say how to unlock them; unlocked ones are worn on the Booth, one per slot, and saved', async ({ page }) => {
    await seedProgress(page, { xp: 300, achievements: { 'keep-calm': '2026-12-18' } });
    const picker = page.getByRole('group', { name: 'Cosmetics' });
    await expect(picker.locator('[data-cosmetic="gold-headphones"]')).toContainText('Reach 1,500 XP to unlock');
    await expect(picker.locator('[data-cosmetic="confetti-cannons"]')).toContainText('Earn the “Hands in the air” Achievement to unlock');
    await expect(picker.getByRole('checkbox', { name: /Gold headphones/ })).toBeDisabled();
    // Each one shows as a 3D preview of what it is.
    await expect(picker.locator('img[data-cosmetic-preview]')).toHaveCount(30);
    expect(await picker.locator('img[data-cosmetic-preview="gold-mirror-ball"]').evaluate((image: HTMLImageElement) => image.src.startsWith('data:image/png'))).toBe(true);

    const trim = picker.getByRole('checkbox', { name: /Neon Booth trim/ });
    const tape = picker.getByRole('checkbox', { name: /Hazard tape/ });
    await trim.check();
    await expect.poll(() => page.evaluate(() => window.djBooth?.cosmetics().worn)).toEqual(['neon-booth-trim']);
    // Both go on the front of the Booth, so wearing the tape takes off the trim.
    await tape.check();
    await expect(trim).not.toBeChecked();
    await expect.poll(() => page.evaluate(() => window.djBooth?.cosmetics().worn)).toEqual(['hazard-tape']);
    await waitForSavedSetting(page, 'cosmetics', ['hazard-tape']);

    await page.reload();
    await expect(page.getByRole('group', { name: 'Cosmetics' }).getByRole('checkbox', { name: /Hazard tape/ })).toBeChecked();
    await expect.poll(() => page.evaluate(() => window.djBooth?.cosmetics().worn)).toEqual(['hazard-tape']);
  });
});

test.describe("Seasonal Venues (#119)", () => {
  test("lists the New Year's Eve Venue as seasonal, open only in its season", async ({ page }) => {
    await page.goto('/app/');
    const nye = page.locator('[data-venue="new-years-eve"]');
    await expect(nye).toContainText('Seasonal');
    const today = await page.evaluate(() => {
      const now = new Date();
      return `${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    });
    const inSeason = today >= '12-27' || today <= '01-01';
    if (inSeason) await expect(nye.getByRole('radio')).toBeEnabled();
    else {
      await expect(nye).toHaveAttribute('data-status', 'out-of-season');
      await expect(nye).toContainText('Open from 27 December to 1 January');
      await expect(nye.getByRole('radio')).toBeDisabled();
    }
  });
});

/** Plays the drop fixture through its Drop on the left Deck, as the Lead Deck. */
async function landADrop(page: Page) {
  await send(page, { type: 'mixer.setMasterLevel', level: 0 });
  await send(page, { type: 'mixer.setCrossfader', position: -1 });
  const fixture = await browserFixture('drop-128');
  await loadThroughEngine(page, 'left', fixture);
  await expect.poll(() => snapshot(page).then((s) => Boolean(s.decks.left.beatGrid) && s.decks.left.drops.length > 0), { timeout: 20_000 }).toBe(true);
  const drop = await snapshot(page).then((s) => s.decks.left.drops[0]!);
  await page.evaluate(() => {
    (window as unknown as { djDrops: number }).djDrops = 0;
    window.djGame!.onEvent((event) => {
      if (event.type === 'DropLanded') (window as unknown as { djDrops: number }).djDrops += 1;
    });
  });
  await send(page, { type: 'deck.seek', deck: 'left', seconds: drop - 1 });
  await send(page, { type: 'deck.play', deck: 'left' });
  await expect.poll(() => page.evaluate(() => (window as unknown as { djDrops: number }).djDrops), { timeout: 10_000 }).toBe(1);
}

test.describe('the Drop camera (#121)', () => {
  test('cuts to the crowd when a Drop lands, then comes back to the Booth', async ({ page }) => {
    await startTheNight(page);
    await landADrop(page);
    await expect.poll(() => page.evaluate(() => window.djBooth!.camera().shot)).toBe('crowd');
    await expect.poll(() => page.evaluate(() => window.djBooth!.camera().position[1])).toBeGreaterThan(2);
    // About four and a half seconds later, it's back where the player was.
    await expect.poll(() => page.evaluate(() => window.djBooth!.camera()), { timeout: 10_000 }).toMatchObject({ shot: null, cuts: 1, position: [0, 1.4, 0.48] });
  });

  test('stays in the Booth when it is turned off in the settings', async ({ page }) => {
    await startTheNight(page);
    await page.getByRole('button', { name: 'Settings' }).click();
    const toggle = page.getByRole('group', { name: 'Settings' }).getByRole('checkbox', { name: 'Drop camera' });
    await expect(toggle).toBeChecked();
    await toggle.uncheck();
    await waitForSavedSetting(page, 'dropCamera', false);
    await landADrop(page);
    await page.waitForTimeout(500);
    expect(await page.evaluate(() => window.djBooth!.camera())).toMatchObject({ shot: null, cuts: 0 });
  });
});
