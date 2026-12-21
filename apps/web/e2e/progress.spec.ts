import { expect, test, type Page } from '@playwright/test';
import { browserFixture, loadThroughEngine, send, snapshot } from './helpers.ts';

/**
 * Progression (#68): XP, unlocks and progress persistence (#75), Reputation
 * per Venue (#76) and Achievements (#77). Finish a Set, reload, and the
 * progress is still there.
 */

const game = (page: Page) => page.evaluate(() => window.djGame!.getSnapshot()!);
const progress = (page: Page) => page.evaluate(() => window.djProgress!.get());
const progressPanel = (page: Page) => page.getByRole('region', { name: 'Progress' });
const summary = (page: Page) => page.getByRole('dialog', { name: 'Set Summary' });
const format = (value: number) => new Intl.NumberFormat('en-GB').format(value);

/** A progress record as saved in IndexedDB, so a test can wait for the background write before reloading. */
const savedProgress = (page: Page, key: string) =>
  page.evaluate(
    (progressKey) =>
      new Promise<unknown>((resolve) => {
        const open = indexedDB.open('dj-experience');
        open.addEventListener('success', () => {
          const get = open.result.transaction('progress', 'readonly').objectStore('progress').get(progressKey);
          get.addEventListener('success', () => {
            resolve(get.result as unknown);
            open.result.close();
          });
        });
      }),
    key,
  );

/** Saves a progress record straight into IndexedDB, as an earlier visit would have. */
const seedProgress = (page: Page, key: string, value: unknown) =>
  page.evaluate(
    (record) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('dj-experience');
        open.addEventListener('success', () => {
          const transaction = open.result.transaction('progress', 'readwrite');
          transaction.objectStore('progress').put({ key: record.key, schemaVersion: 1, value: record.value });
          transaction.addEventListener('complete', () => {
            open.result.close();
            resolve();
          });
          transaction.addEventListener('error', () => reject(transaction.error));
        });
      }),
    { key, value },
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

test.describe('Progression', () => {
  test('a new player sees their progress: no XP yet, the Club, locked Venues and the browser-data warning, with Achievements on their own page', async ({ page }) => {
    await page.goto('/app/');
    const panel = progressPanel(page);
    await expect(panel).toBeVisible();
    await expect(page.getByTestId('career-xp')).toHaveText('0');
    await expect(panel).toContainText('Next: Neon Booth trim (Cosmetic) at 250 XP');

    // Choosing a Venue on the Career's ladder shows the player's Reputation there; locked Venues say how to unlock them.
    const venues = page.getByRole('group', { name: 'Career: the Venue ladder' });
    await expect(venues.getByRole('radio', { name: /The Club/ })).toBeChecked();
    await expect(venues.locator('[data-venue="club"]')).toContainText('Reputation 0/100');
    await expect(venues.locator('[data-venue="house-party"]')).toContainText('Reputation 0/100');
    await expect(venues.locator('[data-venue="warehouse"]')).toContainText('Reach 4,000 XP to unlock');
    await expect(venues.getByRole('radio', { name: /Underground warehouse/ })).toBeDisabled();
    await expect(venues).toContainText('The crowd at the Club cares most about a lively crowd and landed Drops.');

    // Achievements are on their own page now, not in the Set menu.
    await expect(panel).not.toContainText('Achievements');
    await expect(page.locator('.set-menu')).not.toContainText(/Achievements\s+\d+ of/);
  });

  test('finishing a Set earns XP, unlocks, Reputation and an Achievement, and all of it survives a reload', async ({ page }) => {
    // An earlier visit left the player 1 XP short of their first unlock.
    await page.goto('/app/');
    await expect(progressPanel(page)).toBeVisible();
    await seedProgress(page, 'xp', 249);
    await page.reload();
    await expect(page.getByTestId('career-xp')).toHaveText('249');

    await page.getByRole('button', { name: 'Start the night' }).click();
    await expect.poll(() => snapshot(page).then((s) => s.audio)).toBe('running');
    await blend(page);

    // A clean Transition unlocks "Into the mix", with a notification.
    await expect.poll(() => game(page).then((s) => s.transition.seconds), { timeout: 10_000 }).toBeGreaterThan(4.5);
    await send(page, { type: 'mixer.setCrossfader', position: -1 });
    const toast = page.getByRole('status').filter({ hasText: 'Achievement unlocked' });
    await expect(toast).toContainText('Into the mix');
    await expect.poll(() => savedProgress(page, 'achievements')).toMatchObject({ value: { 'first-transition': expect.any(String) } });
    await expect.poll(() => game(page).then((s) => s.score.points), { timeout: 10_000 }).toBeGreaterThan(20);

    await page.getByRole('button', { name: 'End the Set' }).click();
    const dialog = summary(page);
    await expect(dialog).toBeVisible();
    const ended = (await page.evaluate(() => window.djGame!.getSet())).summary!;
    expect(ended.xpEarned).toBe(Math.floor(ended.score / 10));
    expect(ended.xpEarned).toBeGreaterThan(0);
    const xp = 249 + ended.xpEarned;

    // XP reached the first threshold: the Set Summary shows the unlock, the Club's Reputation and the Achievement.
    await expect(dialog).toContainText(`XP earned+${format(ended.xpEarned)}`);
    await expect(dialog.getByRole('region', { name: 'Unlocks' })).toContainText('Neon Booth trim · Cosmetic');
    const reputation = dialog.getByRole('region', { name: 'Reputation' });
    await expect(reputation).toContainText('Reputation at the Club');
    expect(ended.reputation).toMatchObject({ venue: 'club', before: 0 });
    await expect(reputation).toContainText(`${ended.reputation!.after}/100`);
    await expect(dialog.getByRole('region', { name: 'Achievements' })).toContainText('Into the mix');

    // Saved through the repository with its schemaVersion, before the reload.
    await expect.poll(() => savedProgress(page, 'xp')).toEqual({ key: 'xp', schemaVersion: 3, value: xp });
    await expect.poll(() => savedProgress(page, 'reputation')).toEqual({ key: 'reputation', schemaVersion: 3, value: { club: ended.reputation!.after } });
    await expect.poll(() => savedProgress(page, 'setsPlayed')).toMatchObject({ value: 1 });

    await page.reload();
    await expect(page.getByTestId('career-xp')).toHaveText(format(xp));
    const saved = await progress(page);
    expect(saved).toMatchObject({ xp, setsPlayed: 1, reputation: { club: ended.reputation!.after } });
    expect(saved.unlocks).toContain('neon-booth-trim');
    expect(Object.keys(saved.achievements)).toEqual(['first-transition']);
    await expect(progressPanel(page)).toContainText('Next: Kova DD-12 Direct Drive (Deck Model) at 1,000 XP');
    await expect(page.locator('.venue-ladder [data-venue="club"]')).toContainText(`Reputation ${ended.reputation!.after}/100`);
    await page.getByRole('navigation', { name: 'App' }).getByRole('link', { name: 'Achievements' }).click();
    await expect(page.getByTestId('achievements-count')).toHaveText('1 of 17 unlocked');
    await expect(page.locator('[data-achievement="first-transition"]')).toHaveAttribute('data-unlocked', 'true');
  });
});
