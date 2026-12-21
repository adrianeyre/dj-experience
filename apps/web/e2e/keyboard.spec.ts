import { expect, test, type Page } from '@playwright/test';
import { choose, snapshot } from './helpers.ts';

/**
 * Keyboard shortcuts (#116, PRD §3.5): a Set played with the keyboard alone.
 * Every step here is a key press: no mouse, and no engine commands from the test.
 */

/** Opens the Booth and starts the night from the keyboard. */
async function startWithKeyboard(page: Page): Promise<void> {
  await page.goto('/app/#/booth');
  await expect.poll(() => page.evaluate(() => window.djBooth?.controls().length ?? 0)).toBeGreaterThan(60);
  await page.getByRole('button', { name: 'Start the night' }).press('Enter');
  await expect.poll(() => snapshot(page).then((s) => s.audio)).toBe('running');
  // The menu has gone, so nothing has focus: shortcuts go to the Booth.
  await expect(page.getByRole('group', { name: 'Deck Focus' })).toBeVisible();
}

/** Loads a bundled Track from the Track picker, which L opens for the Deck with Deck Focus. */
async function loadWithKeyboard(page: Page, deckName: 'Left Deck' | 'Right Deck', title: string): Promise<void> {
  await page.keyboard.press('KeyL');
  const picker = page.getByRole('dialog', { name: `Load a Track onto the ${deckName}` });
  await expect(picker).toBeVisible();
  await picker.getByRole('button', { name: `Load “${title}” onto the ${deckName}` }).press('Enter');
  await expect(picker).toBeHidden();
  const deck = deckName === 'Left Deck' ? 'left' : 'right';
  await expect.poll(() => snapshot(page).then((s) => s.decks[deck].track?.fileName), { timeout: 20_000 }).toBe(`DJ Experience – ${title}`);
}

test.describe('keyboard shortcuts (#116)', () => {
  test('plays and cues a Deck using only the keyboard', async ({ page }) => {
    await startWithKeyboard(page);
    await loadWithKeyboard(page, 'Left Deck', 'Last Train Home');

    // Space plays the Deck with Deck Focus: the Left Deck to start with.
    await page.keyboard.press('Space');
    await expect.poll(() => snapshot(page).then((s) => s.decks.left.playing)).toBe(true);
    await expect.poll(() => snapshot(page).then((s) => s.decks.left.positionSeconds)).toBeGreaterThan(0.5);

    // Cue while playing goes back to the Cue Point and stops (CDJ-style).
    await page.keyboard.press('KeyC');
    await expect.poll(() => snapshot(page).then((s) => s.decks.left.playing)).toBe(false);
    const { cueSeconds, positionSeconds } = (await snapshot(page)).decks.left;
    expect(Math.abs(positionSeconds - cueSeconds)).toBeLessThan(0.05);

    // Holding Cue at the Cue Point previews from it, and letting go goes back.
    await page.keyboard.down('KeyC');
    await expect.poll(() => snapshot(page).then((s) => s.decks.left.playing)).toBe(true);
    await page.keyboard.up('KeyC');
    await expect.poll(() => snapshot(page).then((s) => s.decks.left.playing)).toBe(false);

    // Space again plays, and once more pauses.
    await page.keyboard.press('Space');
    await expect.poll(() => snapshot(page).then((s) => s.decks.left.playing)).toBe(true);
    await page.keyboard.press('Space');
    await expect.poll(() => snapshot(page).then((s) => s.decks.left.playing)).toBe(false);
  });

  test('moves Deck Focus with 1 and 2, nudges the crossfader and moves the Channel fader', async ({ page }) => {
    await startWithKeyboard(page);
    const focus = page.getByRole('group', { name: 'Deck Focus' });
    await expect(focus.getByRole('button', { name: /Left Deck/ })).toHaveAttribute('aria-pressed', 'true');

    await page.keyboard.press('Digit2');
    await expect(focus.getByRole('button', { name: /Right Deck/ })).toHaveAttribute('aria-pressed', 'true');
    await expect(focus.getByRole('button', { name: /Left Deck/ })).toHaveAttribute('aria-pressed', 'false');

    // Each nudge is 5% of the crossfader's travel from -1 to 1; with Shift, 25%.
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await expect.poll(() => snapshot(page).then((s) => s.mixer.crossfader.position)).toBeCloseTo(0.2, 5);
    await page.keyboard.press('Shift+ArrowLeft');
    await expect.poll(() => snapshot(page).then((s) => s.mixer.crossfader.position)).toBeCloseTo(-0.3, 5);
    await page.keyboard.press('KeyX');
    await expect.poll(() => snapshot(page).then((s) => s.mixer.crossfader.position)).toBe(0);

    // The Right Channel's fader, as the Right Deck has Deck Focus.
    const before = (await snapshot(page)).mixer.channels.right.fader;
    await page.keyboard.press('ArrowDown');
    await expect.poll(() => snapshot(page).then((s) => s.mixer.channels.right.fader)).toBeCloseTo(before - 0.1, 5);
    expect((await snapshot(page)).mixer.channels.left.fader).toBe(before);
  });

  test('lists every shortcut in an overlay opened with ?', async ({ page }) => {
    await startWithKeyboard(page);
    await page.keyboard.press('Shift+Slash');
    const overlay = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
    await expect(overlay).toBeVisible();
    for (const action of ['Play/pause', 'Cue (hold to preview from the Cue Point)', 'Sync to the other Deck', 'Loop in', 'Loop out', 'Crossfader nudge left', 'Deck Focus on the Right Deck']) {
      await expect(overlay.getByRole('cell', { name: action, exact: true })).toBeVisible();
    }
    // Shortcuts don't fire behind the overlay.
    await page.keyboard.press('ArrowRight');
    expect((await snapshot(page)).mixer.crossfader.position).toBe(0);
    await page.keyboard.press('Escape');
    await expect(overlay).toBeHidden();

    // It opens from the HUD's button too.
    await page.getByRole('button', { name: 'Keyboard shortcuts' }).press('Enter');
    await expect(overlay).toBeVisible();
    await overlay.getByRole('button', { name: 'Close' }).press('Enter');
    await expect(overlay).toBeHidden();
  });

  test('says when the gear has no control for a shortcut', async ({ page }) => {
    await page.goto('/app/#/booth');
    // A turntable on the Left Deck: it has no Sync. Free Play unlocks every Deck Model.
    await page.getByRole('radio', { name: /Free Play/ }).check();
    await choose(page.getByLabel('Left Deck Model'), { label: 'Kova DD-12 Direct Drive' });
    await page.getByRole('button', { name: 'Start the night' }).press('Enter');
    await expect.poll(() => snapshot(page).then((s) => s.audio)).toBe('running');
    await page.keyboard.press('KeyY');
    await expect(page.getByRole('group', { name: 'Deck Focus' }).getByRole('status')).toHaveText('Sync to the other Deck: your gear has no control for that.');
  });

  test('a whole Set, from the menu to the Set Summary, with only the keyboard (#109)', async ({ page }) => {
    test.slow();
    await startWithKeyboard(page);
    // The first Track plays to the crowd on the Left Deck.
    await loadWithKeyboard(page, 'Left Deck', 'Last Train Home');
    await page.keyboard.press('Space');
    await expect.poll(() => snapshot(page).then((s) => s.decks.left.playing)).toBe(true);

    // The second is cued in the headphones on the Right Deck, its Channel fader down.
    await page.keyboard.press('Digit2');
    await loadWithKeyboard(page, 'Right Deck', 'Slow Tide');
    await page.keyboard.press('KeyH');
    for (let step = 0; step < 10; step += 1) await page.keyboard.press('ArrowDown');
    await expect.poll(() => snapshot(page).then((s) => [s.mixer.channels.right.cue, s.mixer.channels.right.fader])).toEqual([true, 0]);
    // Its low EQ cut for the blend.
    for (let step = 0; step < 10; step += 1) await page.keyboard.press('KeyD');
    await expect.poll(() => snapshot(page).then((s) => s.mixer.channels.right.eq[0])).toBe(-1);
    await page.keyboard.press('Space');
    // Sync needs both Beat Grids.
    await expect.poll(() => snapshot(page).then((s) => [s.decks.left.analysis, s.decks.right.analysis]), { timeout: 20_000 }).toEqual(['ready', 'ready']);
    await page.keyboard.press('KeyY');
    await expect.poll(() => snapshot(page).then((s) => s.decks.right.playing)).toBe(true);
    await expect.poll(() => snapshot(page).then((s) => Math.abs((s.decks.right.bpm ?? 0) - (s.decks.left.bpm ?? 1)))).toBeLessThan(0.1);

    // Blend it in: the fader and its low back up, the crossfader across to the right.
    for (let step = 0; step < 10; step += 1) await page.keyboard.press('ArrowUp');
    // Each EQ step is a tenth of the knob's travel from -1 to 1: five take it from the kill back to flat.
    for (let step = 0; step < 5; step += 1) await page.keyboard.press('KeyE');
    for (let step = 0; step < 4; step += 1) await page.keyboard.press('Shift+ArrowRight');
    await expect.poll(() => snapshot(page).then((s) => [s.mixer.channels.right.fader, s.mixer.crossfader.position])).toEqual([1, 1]);
    expect((await snapshot(page)).mixer.channels.right.eq[0]).toBeCloseTo(0, 9);

    // End the Set from the HUD's button, reached with Tab, and play again from the Set Summary.
    const end = page.getByRole('button', { name: 'End the Set' });
    for (let tabs = 0; tabs < 60 && !(await end.evaluate((button) => button === document.activeElement)); tabs += 1) await page.keyboard.press('Tab');
    await expect(end).toBeFocused();
    await page.keyboard.press('Enter');
    const summary = page.getByRole('dialog', { name: 'Set Summary' });
    await expect(summary).toBeVisible();
    // The Set Summary puts focus on its first button.
    await expect(summary.getByRole('button').first()).toBeFocused();
  });
});
