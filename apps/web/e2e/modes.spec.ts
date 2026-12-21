import { expect, test, type Page } from '@playwright/test';
import { browserFixture, choose, loadThroughEngine, send, snapshot } from './helpers.ts';

/**
 * Modes (#79) and set challenges (#80): the player picks a Mode before a Set.
 * Career shows the Venue ladder, Free Play has no Score or XP but the crowd
 * still reacts, and Challenge Mode shows progress towards its goal.
 */

const game = (page: Page) => page.evaluate(() => window.djGame!.getSnapshot()!);
const setState = (page: Page) => page.evaluate(() => window.djGame!.getSet());

/** Opens the menu with the Tutorial offer already seen, so it's the menu a returning player sees. */
async function openMenu(page: Page): Promise<void> {
  await page.goto('/app/');
  await expect(page.getByRole('button', { name: 'Start the night' })).toBeVisible();
  const offer = page.getByRole('region', { name: 'New to DJing?' });
  if (await offer.isVisible()) await offer.getByRole('button', { name: 'Not now' }).click();
}

async function start(page: Page, button = 'Start the night'): Promise<void> {
  await page.getByRole('button', { name: button, exact: true }).click();
  await expect.poll(() => snapshot(page).then((s) => s.audio)).toBe('running');
  await expect.poll(() => setState(page).then((s) => s.phase)).toBe('playing');
  await send(page, { type: 'mixer.setMasterLevel', level: 0.2 });
}

/** Loads the same fixture onto both Decks and starts them on the same downbeat: a Transition with no Clash. */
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

/** Ends the Transition cleanly, once it's long enough to count. */
async function finishBlend(page: Page): Promise<void> {
  await expect.poll(() => game(page).then((s) => s.transition.seconds), { timeout: 10_000 }).toBeGreaterThan(4.5);
  await send(page, { type: 'mixer.setCrossfader', position: -1 });
  await expect.poll(() => game(page).then((s) => s.counts.cleanTransitions), { timeout: 5_000 }).toBe(1);
}

test.describe('Modes (#79)', () => {
  test('the player picks each Mode before a Set', async ({ page }) => {
    // Five Sets in one test.
    test.setTimeout(120_000);
    await openMenu(page);
    const modes = page.getByRole('group', { name: 'Mode' });
    // A radio's name starts with the Mode's name and goes on with its description.
    const radio = (name: string) => modes.getByRole('radio', { name: new RegExp(`^${name}`) });
    for (const name of ['Career', 'Challenge', 'Daily Challenge', 'Free Play', 'Tutorial']) await expect(radio(name)).toBeVisible();
    // Career is the default.
    await expect(radio('Career')).toBeChecked();

    const cases = [
      { name: 'Career', mode: 'career', button: 'Start the night', hud: 'Score' },
      { name: 'Challenge', mode: 'challenge', button: 'Start the night', hud: 'Challenge' },
      { name: 'Daily Challenge', mode: 'dailyChallenge', button: 'Start the night', hud: 'Daily Challenge' },
      { name: 'Free Play', mode: 'freePlay', button: 'Start the night', hud: 'Free Play' },
      { name: 'Tutorial', mode: 'tutorial', button: 'Start the Tutorial', hud: 'Load a Track' },
    ] as const;
    for (const { name, mode, button, hud } of cases) {
      await radio(name).check();
      await start(page, button);
      expect((await setState(page)).mode).toBe(mode);
      expect((await game(page)).mode).toBe(mode);
      await expect(page.getByRole('region', { name: hud, exact: true })).toBeVisible();
      // End the Set and go back to the menu for the next Mode.
      await page.evaluate(() => window.djGame!.endSet());
      await page.getByRole('dialog', { name: 'Set Summary' }).getByRole('button', { name: 'Back to the menu' }).click();
      await expect(page.getByRole('group', { name: 'Mode' })).toBeVisible();
    }
  });

  test('Career shows the Venue ladder from a house party to the festival headline, then the Venues off it, locked until their XP', async ({ page }) => {
    await openMenu(page);
    const ladder = page.getByRole('group', { name: 'Career: the Venue ladder' });
    await expect(ladder).toBeVisible();
    const rungs = ladder.locator('ol.venue-ladder > li');
    await expect(rungs).toHaveCount(4);
    await expect(rungs.first()).toContainText('House party');
    await expect(rungs.last()).toContainText('Festival headline');
    // The house party, where the Career starts, and the Club are open; the festival needs XP.
    await expect(ladder.getByRole('radio', { name: /The Club/ })).toBeChecked();
    await expect(ladder.getByRole('radio', { name: /House party/ })).toBeEnabled();
    await expect(ladder.getByRole('radio', { name: /Festival headline/ })).toBeDisabled();
    await expect(rungs.last()).toContainText('Reach 12,000 XP to unlock');
    // The Venues off the ladder follow, without rung numbers, with the Seasonal New Year's Eve Venue last (#119).
    await expect(ladder.getByRole('heading', { name: 'Off the ladder' })).toBeVisible();
    const others = ladder.locator('ul.venue-more > li');
    await expect(others).toHaveCount(17);
    await expect(others.first()).toContainText('The Pirate Radio stream');
    await expect(others.last()).toContainText('Seasonal');
    await expect(ladder.locator('[data-venue="arena"]')).toContainText('Reach 20,000 XP to unlock');
  });

  test('Free Play has no Score or XP, but Crowd Energy still runs and the crowd reacts', async ({ page }) => {
    await openMenu(page);
    await page.getByRole('radio', { name: 'Free Play' }).check();
    await start(page);
    await expect(page.getByRole('region', { name: 'Score' })).toHaveCount(0);
    await expect(page.getByRole('region', { name: 'Free Play' })).toContainText('No Score, XP or Reputation');

    await blend(page);
    // Crowd Energy rises during a clean Transition, as in any Mode, while the Score stays at nothing.
    await expect.poll(() => game(page).then((s) => s.crowdEnergy), { timeout: 10_000 }).toBeGreaterThan(51);
    await finishBlend(page);
    expect((await game(page)).score.points).toBe(0);

    await page.getByRole('region', { name: 'Free Play' }).getByRole('button', { name: 'End the Set' }).click();
    const summary = page.getByRole('dialog', { name: 'Set Summary' });
    await expect(summary).toContainText('Free Play: no Score, XP or Reputation.');
    await expect(summary.getByText('XP earned')).toHaveCount(0);
    const ended = (await setState(page)).summary!;
    expect(ended).toMatchObject({ mode: 'freePlay', score: 0, xpEarned: 0, unlocks: [], cleanTransitions: 1 });
  });
});

test.describe('Set challenges (#80)', () => {
  test('Challenge Mode runs the picked challenge and shows progress towards its goal during the Set', async ({ page }) => {
    await openMenu(page);
    await page.getByRole('radio', { name: /^Challenge/ }).check();
    const challenge = page.getByRole('combobox', { name: 'Challenge' });
    await challenge.click();
    await expect(page.getByRole('listbox', { name: 'Challenge' }).getByRole('option')).toHaveCount(7);
    await page.keyboard.press('Escape');
    await choose(challenge, { label: 'Three-track blend' });
    await expect(page.locator('.challenge-picker')).toContainText('Fails on: any trainwreck');
    await start(page);

    const hud = page.getByRole('region', { name: 'Challenge' });
    await expect(hud).toContainText('Three-track blend');
    await expect(hud.getByTestId('challenge-progress')).toHaveText('0 of 2 clean Transitions');
    await expect(hud).toContainText('Fails on: any trainwreck');

    await blend(page);
    await finishBlend(page);
    await expect(hud.getByTestId('challenge-progress')).toHaveText('1 of 2 clean Transitions');
    await expect(hud.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '50');
    expect((await game(page)).challenge).toMatchObject({ id: 'three-track-blend', status: 'running', current: 1 });

    await hud.page().getByRole('region', { name: 'Score' }).getByRole('button', { name: 'End the Set' }).click();
    await expect(page.getByRole('dialog', { name: 'Set Summary' })).toContainText('Three-track blend: Not finished');
  });
});
