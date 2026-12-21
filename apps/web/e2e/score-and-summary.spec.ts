import { expect, test, type Page } from '@playwright/test';
import { browserFixture, choose, loadThroughEngine, send, snapshot, startTheNight } from './helpers.ts';

/**
 * Score and difficulty (#66): the Score in the HUD (#70), the Difficulty
 * setting (#71) and the Set Summary when a Set ends (#78).
 */

const game = (page: Page) => page.evaluate(() => window.djGame!.getSnapshot()!);
const setState = (page: Page) => page.evaluate(() => window.djGame!.getSet());
const scoreHud = (page: Page) => page.getByRole('region', { name: 'Score' });
const summary = (page: Page) => page.getByRole('dialog', { name: 'Set Summary' });

/** A setting as saved in IndexedDB, so a test can wait for the background write before reloading. */
const savedSetting = (page: Page, key: string) =>
  page.evaluate(
    (settingKey) =>
      new Promise<unknown>((resolve) => {
        const open = indexedDB.open('dj-experience');
        open.addEventListener('success', () => {
          const get = open.result.transaction('settings', 'readonly').objectStore('settings').get(settingKey);
          get.addEventListener('success', () => {
            resolve((get.result as { value?: unknown } | undefined)?.value);
            open.result.close();
          });
        });
      }),
    key,
  );

/** Loads the same fixture onto both Decks and starts them on the same downbeat: a clean Transition. */
async function blend(page: Page): Promise<void> {
  const fixture = await browserFixture('constant-128');
  for (const deck of ['left', 'right'] as const) await loadThroughEngine(page, deck, { ...fixture, fileName: `${deck}-${fixture.fileName}` });
  await expect.poll(() => snapshot(page).then((s) => Boolean(s.decks.left.beatGrid && s.decks.right.beatGrid)), { timeout: 20_000 }).toBe(true);
  await page.evaluate(() => {
    const engine = window.djEngine!;
    const { decks } = engine.getSnapshot();
    for (const deck of ['left', 'right'] as const) engine.send({ type: 'deck.seek', deck, seconds: decks[deck].beatGrid!.firstDownbeatSeconds });
    for (const deck of ['left', 'right'] as const) engine.send({ type: 'deck.play', deck });
  });
  await expect.poll(() => game(page).then((s) => s.transition.active)).toBe(true);
}

test.describe('Score, Difficulty and the Set Summary', () => {
  test('the HUD shows the Score, which grows with a clean Transition and builds a combo', async ({ page }) => {
    await startTheNight(page);
    await expect(scoreHud(page)).toBeVisible();
    await expect(scoreHud(page)).toContainText('Score');
    await expect(page.getByTestId('score-value')).toHaveText('0');
    await expect(scoreHud(page)).toContainText('No combo');

    await blend(page);
    // Beat matching scores while both Decks are on the master.
    await expect.poll(() => game(page).then((s) => s.score.points), { timeout: 10_000 }).toBeGreaterThan(20);
    await expect(page.getByTestId('score-value')).not.toHaveText('0');

    // After the minimum Transition length, the crossfader to one side ends it cleanly: a combo of one.
    await expect.poll(() => game(page).then((s) => s.transition.seconds), { timeout: 10_000 }).toBeGreaterThan(4.5);
    await send(page, { type: 'mixer.setCrossfader', position: -1 });
    await expect.poll(() => game(page).then((s) => s.score.combo), { timeout: 5_000 }).toBe(1);
    await expect(scoreHud(page)).toContainText('Combo 1');
  });

  test('ending a Set shows the Set Summary; the player can play again or go back to the menu', async ({ page }) => {
    await startTheNight(page);
    await blend(page);
    await expect.poll(() => game(page).then((s) => s.score.points), { timeout: 10_000 }).toBeGreaterThan(20);

    await scoreHud(page).getByRole('button', { name: 'End the Set' }).click();
    const dialog = summary(page);
    await expect(dialog).toBeVisible();
    const ended = await setState(page);
    expect(ended.phase).toBe('ended');
    const result = ended.summary!;
    expect(result.score).toBeGreaterThan(20);

    // Score, best combo, Trainwrecks, the Crowd Energy graph, XP earned and unlocks.
    await expect(dialog.getByRole('definition').first()).toHaveText(new Intl.NumberFormat('en-GB').format(result.score));
    await expect(dialog).toContainText('Best combo');
    await expect(dialog).toContainText('Trainwrecks');
    await expect(dialog).toContainText(`XP earned+${new Intl.NumberFormat('en-GB').format(result.xpEarned)}`);
    expect(result.xpEarned).toBe(Math.floor(result.score / 10));
    await expect(dialog.getByRole('img', { name: /^Crowd Energy started at 50/ })).toBeVisible();
    expect(result.energy.length).toBeGreaterThan(1);
    await expect(dialog.getByRole('region', { name: 'Unlocks' })).toContainText('Nothing new unlocked this time.');
    await expect(dialog).toContainText('Forgiving');
    // The music stops with the Set, and the Score stops counting.
    await expect.poll(() => snapshot(page).then((s) => s.decks.left.playing || s.decks.right.playing)).toBe(false);
    await expect(scoreHud(page)).toHaveCount(0);

    // Play again: a new Set from nothing.
    await expect(dialog.getByRole('button', { name: 'Play again' })).toBeFocused();
    await dialog.getByRole('button', { name: 'Play again' }).click();
    await expect(dialog).toHaveCount(0);
    expect((await setState(page)).phase).toBe('playing');
    await expect(page.getByTestId('score-value')).toHaveText('0');
    expect((await game(page)).score.points).toBe(0);

    // End it again, and go back to the menu: the "Start the night" screen.
    await page.getByRole('button', { name: 'End the Set' }).click();
    await summary(page).getByRole('button', { name: 'Back to the menu' }).click();
    await expect(summary(page)).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Start the night' })).toBeVisible();
    expect((await setState(page)).phase).toBe('menu');
    await page.getByRole('button', { name: 'Start the night' }).click();
    await expect.poll(() => setState(page).then((s) => s.phase)).toBe('playing');
    await expect(scoreHud(page)).toBeVisible();
  });

  test('the Difficulty is chosen on the Settings page, locked during a Set, and saved in settings', async ({ page }) => {
    await page.goto('/app/');
    // The menu shows it, and links to Settings to change it.
    const menu = page.locator('.set-menu');
    await expect(menu.getByRole('combobox', { name: 'Difficulty' })).toHaveCount(0);
    await expect(menu.getByRole('definition').filter({ hasText: 'Forgiving' })).toBeVisible();
    await menu.getByRole('link', { name: 'Change the Difficulty in Settings' }).click();
    await expect(page).toHaveURL(/#\/settings$/);

    const picker = page.getByLabel('Difficulty');
    await expect(picker).toHaveAttribute('data-value', 'forgiving');
    await picker.click();
    await expect(page.getByRole('listbox', { name: 'Difficulty' }).getByRole('option')).toHaveText([/^Forgiving/, /^Normal/, /^Tough crowd/]);
    await page.keyboard.press('Escape');
    await choose(picker, 'tough');
    await expect.poll(() => savedSetting(page, 'difficulty')).toBe('tough');

    await page.reload();
    await expect(page.getByLabel('Difficulty')).toHaveAttribute('data-value', 'tough');
    await page.getByRole('link', { name: 'Back to the Booth' }).click();
    await expect(page.locator('.set-menu').getByRole('definition').filter({ hasText: 'Tough crowd' })).toBeVisible();
    await page.getByRole('button', { name: 'Start the night' }).click();
    await expect.poll(() => setState(page).then((s) => s.phase)).toBe('playing');
    expect((await setState(page)).difficulty).toBe('tough');

    // In Settings, it shows but can't change until the Set is over.
    await page.getByRole('button', { name: 'Settings' }).click();
    const settings = page.getByRole('group', { name: 'Settings' });
    await expect(settings.getByLabel('Difficulty')).toHaveAttribute('data-value', 'tough');
    await expect(settings.getByLabel('Difficulty')).toBeDisabled();
    await page.getByRole('button', { name: 'Settings' }).click();

    await page.getByRole('button', { name: 'End the Set' }).click();
    await expect(summary(page)).toContainText('Tough crowd');
    await summary(page).getByRole('button', { name: 'Back to the menu' }).click();
    await page.goto('/app/#/settings');
    await choose(page.getByLabel('Difficulty'), 'normal');
    await page.getByRole('link', { name: 'Back to the Booth' }).click();
    await page.getByRole('button', { name: 'Start the night' }).click();
    await expect.poll(() => setState(page).then((s) => s.difficulty)).toBe('normal');
  });
});
