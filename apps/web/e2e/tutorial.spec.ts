import { expect, test, type Page } from '@playwright/test';
import type { EngineCommand } from '@dj-experience/audio-engine';
import { snapshot } from './helpers.ts';

/**
 * The Tutorial (#82, PRD §8.5): offered on first launch and from the menu,
 * scripted through the command API, with each step checking the engine and
 * the game before moving on. Driven here to completion with commands, then
 * straight into a Career Set (#69).
 */

const panel = (page: Page) => page.locator('.tutorial-panel');
const step = (page: Page) => panel(page).getAttribute('data-step');
type Command = Exclude<EngineCommand, { type: 'deck.load' }>;
const commands = (page: Page, list: Command[]) => page.evaluate((sent) => sent.forEach((command) => window.djEngine!.send(command as EngineCommand)), list);

/** Loads one of the bundled Tracks through the command API, as the Track picker does, under its name on a Deck. */
async function loadBundled(page: Page, deck: 'left' | 'right', id: string, name: string): Promise<void> {
  await page.evaluate(
    async ({ target, trackId, fileName }) => {
      const audio = document.createElement('audio');
      const opus = audio.canPlayType('audio/ogg; codecs=opus') === 'probably';
      const response = await fetch(`/tracks/${trackId}.${opus ? 'opus' : 'm4a'}`);
      const file = new Blob([await response.blob()], { type: opus ? 'audio/ogg; codecs=opus' : 'audio/mp4' });
      window.djEngine!.send({ type: 'deck.load', deck: target, file, fileName });
    },
    { target: deck, trackId: id, fileName: name },
  );
}

test.describe('the Tutorial (#82)', () => {
  test('is offered on first launch, until the player starts it or says not now', async ({ page }) => {
    await page.goto('/app/');
    const offer = page.getByRole('region', { name: 'New to DJing?' });
    await expect(offer).toBeVisible();
    await expect(offer.getByRole('button', { name: 'Start the Tutorial' })).toBeVisible();
    await offer.getByRole('button', { name: 'Not now' }).click();
    await expect(offer).toHaveCount(0);
    // Saved with the settings, so it isn't offered again after a reload.
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            new Promise<unknown>((resolve) => {
              const open = indexedDB.open('dj-experience');
              open.addEventListener('success', () => {
                const get = open.result.transaction('settings', 'readonly').objectStore('settings').get('tutorialOffered');
                get.addEventListener('success', () => {
                  resolve((get.result as { value?: unknown } | undefined)?.value);
                  open.result.close();
                });
              });
            }),
        ),
      )
      .toBe(true);
    await page.reload();
    await expect(page.getByRole('button', { name: 'Start the night' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'New to DJing?' })).toHaveCount(0);

    // It's still there in the menu, as a Mode.
    await page.getByRole('group', { name: 'Mode' }).getByRole('radio', { name: 'Tutorial' }).check();
    await expect(page.getByRole('region', { name: 'About the Tutorial' })).toContainText('Last Train Home');
    await page.getByRole('button', { name: 'Start the Tutorial', exact: true }).click();
    await expect(panel(page)).toBeVisible();
    expect(await page.evaluate(() => window.djGame!.getSet().mode)).toBe('tutorial');
  });

  test('a new player completes the Tutorial, driven by commands, and starts a Career Set', async ({ page }) => {
    test.setTimeout(120_000);
    await page.goto('/app/');
    await page.getByRole('region', { name: 'New to DJing?' }).getByRole('button', { name: 'Start the Tutorial' }).click();
    await expect.poll(() => snapshot(page).then((s) => s.audio)).toBe('running');
    await commands(page, [{ type: 'mixer.setMasterLevel', level: 0.2 }]);

    // The Tutorial set the Booth up through the command API.
    await expect(panel(page)).toContainText('Step 1 of 7');
    await expect.poll(() => snapshot(page).then((s) => [s.mixer.channels.left.fader, s.mixer.channels.right.fader, s.mixer.crossfader.position])).toEqual([1, 0, 0]);

    // 1. Load a Track: "Load it for me" loads the first bundled Track onto the Left Deck. The step waits for its analysis.
    await expect(panel(page)).toContainText('Last Train Home');
    await panel(page).getByRole('button', { name: 'Load it for me' }).click();
    await expect.poll(() => step(page), { timeout: 30_000 }).toBe('play-first');
    const left = (await snapshot(page)).decks.left;
    expect(left.track?.fileName).toBe('DJ Experience – Last Train Home');
    expect(left.beatGrid).not.toBeNull();

    // 2. Play it to the crowd.
    await commands(page, [{ type: 'deck.play', deck: 'left' }]);
    await expect.poll(() => step(page), { timeout: 10_000 }).toBe('load-second');
    expect((await page.evaluate(() => window.djGame!.getSnapshot()!)).musicStarted).toBe(true);

    // 3. Load the next Track onto the Right Deck.
    await loadBundled(page, 'right', 'sunday-organ', 'DJ Experience – Sunday Organ');
    await expect.poll(() => step(page), { timeout: 30_000 }).toBe('cue-second');

    // 4. Cue it in the headphones. With the Right Channel fader up the crowd would hear it, so it doesn't count yet.
    await commands(page, [
      { type: 'mixer.setFader', deck: 'right', position: 0.8 },
      { type: 'mixer.setCue', deck: 'right', enabled: true },
      { type: 'deck.play', deck: 'right' },
    ]);
    await page.waitForTimeout(1_000);
    expect(await step(page)).toBe('cue-second');
    await commands(page, [{ type: 'mixer.setFader', deck: 'right', position: 0 }]);
    await expect.poll(() => step(page), { timeout: 10_000 }).toBe('match-tempo');

    // 5. Match the tempo with the Right Deck's tempo fader.
    await page.evaluate(() => {
      const engine = window.djEngine!;
      const { left: l, right: r } = engine.getSnapshot().decks;
      const fraction = r.tempo.range === 'wide' ? 1 : r.tempo.range / 100;
      engine.send({ type: 'deck.setTempo', deck: 'right', fader: (l.bpm! / r.beatGrid!.bpm - 1) / fraction });
    });
    await expect.poll(() => step(page), { timeout: 10_000 }).toBe('nudge-phase');
    const decks = (await snapshot(page)).decks;
    expect(Math.abs(decks.left.bpm! - decks.right.bpm!)).toBeLessThanOrEqual(0.15);

    // 6. Into phase: sync lines the beats up (the player nudges the jog instead).
    await commands(page, [{ type: 'deck.sync', deck: 'right' }]);
    await expect.poll(() => step(page), { timeout: 10_000 }).toBe('blend');

    // 7. Blend it in: the Right's bass cut and its fader up, then across with the crossfader, swapping the bass.
    await commands(page, [
      { type: 'mixer.setEq', deck: 'right', band: 'low', value: -1 },
      { type: 'mixer.setFader', deck: 'right', position: 1 },
    ]);
    await expect(panel(page)).toContainText('EQ used in the blend');
    await expect.poll(() => page.evaluate(() => window.djGame!.getSnapshot()!.transition.seconds), { timeout: 10_000 }).toBeGreaterThan(4.5);
    expect((await page.evaluate(() => window.djGame!.getSnapshot()!)).clash.active).toBe(false);
    await commands(page, [
      { type: 'mixer.setEq', deck: 'right', band: 'low', value: 0 },
      { type: 'mixer.setEq', deck: 'left', band: 'low', value: -1 },
      { type: 'mixer.setCrossfader', position: 1 },
    ]);
    await expect.poll(() => step(page), { timeout: 10_000 }).toBe('done');
    await expect(page.getByRole('heading', { name: 'Tutorial complete' })).toBeVisible();
    expect(await page.evaluate(() => window.djTutorial!.get()?.finished)).toBe(true);

    // Straight into a Career Set, with the music still playing.
    await panel(page).getByRole('button', { name: 'Start a Career Set' }).click();
    await expect.poll(() => page.evaluate(() => window.djGame!.getSet())).toMatchObject({ phase: 'playing', mode: 'career' });
    expect((await page.evaluate(() => window.djGame!.getSnapshot()!)).mode).toBe('career');
    await expect(panel(page)).toHaveCount(0);
    await expect(page.getByRole('region', { name: 'Score' })).toBeVisible();
    expect((await snapshot(page)).decks.right.playing).toBe(true);
  });
});
