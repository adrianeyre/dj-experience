import { expect, test, type Page } from '@playwright/test';
import { browserFixture, CROWDS, loadThroughEngine, send, snapshot, startTheNight, useCrowd, waitForCrowd } from './helpers.ts';

/**
 * The game simulation and the crowd (#27): Crowd Energy rises during a clean
 * Transition, a Trainwreck makes the crowd boo (on screen and out loud), Dead
 * Air turns people away, and the HUD meter follows the game snapshot. The
 * reactions are checked on both crowds: the Mannequin Crowd, and the people
 * drawn from the crowd's assets (#162, ADR-0054).
 */

const game = (page: Page) => page.evaluate(() => window.djGame!.getSnapshot()!);
const crowd = (page: Page) => page.evaluate(() => window.djBooth!.crowd());
/** The share of the people drawn (after the FPS safeguard) doing something. */
const share = (page: Page, what: 'facingAway' | 'booing' | 'smiling' | 'frowning') => crowd(page).then((view) => view[what] / view.people);
const meter = (page: Page) => page.getByRole('meter', { name: 'Crowd Energy' });

/** Loads a fixture onto each Deck and waits for both Beat Grids. */
async function loadDecks(page: Page, left: string, right: string): Promise<void> {
  for (const [deck, name] of [
    ['left', left],
    ['right', right],
  ] as const) {
    const fixture = await browserFixture(name);
    await loadThroughEngine(page, deck, fixture);
  }
  await expect.poll(() => snapshot(page).then((s) => Boolean(s.decks.left.beatGrid && s.decks.right.beatGrid)), { timeout: 20_000 }).toBe(true);
}

/** Starts both Decks from their first downbeat in the same instant, with the crossfader in the centre. */
async function playBoth(page: Page): Promise<void> {
  await page.evaluate(() => {
    const engine = window.djEngine!;
    const { decks } = engine.getSnapshot();
    for (const deck of ['left', 'right'] as const) engine.send({ type: 'deck.seek', deck, seconds: decks[deck].beatGrid!.firstDownbeatSeconds });
    for (const deck of ['left', 'right'] as const) engine.send({ type: 'deck.play', deck });
  });
  await expect.poll(() => snapshot(page).then((s) => s.decks.left.playing && s.decks.right.playing)).toBe(true);
}

/** Listens to the crowd's reactions (boos, cheers, roars), and returns a function giving the loudest sample since the last call. */
async function listenToCrowd(page: Page): Promise<() => Promise<number>> {
  await page.evaluate(() => {
    const crowdAudio = window.djCrowdAudio!;
    const context = crowdAudio.reactions.context as AudioContext;
    const analyser = context.createAnalyser();
    analyser.fftSize = 2048;
    const silent = context.createGain();
    silent.gain.value = 0;
    crowdAudio.reactions.connect(analyser).connect(silent).connect(context.destination);
    const state = { peak: 0 };
    const samples = new Float32Array(analyser.fftSize);
    const read = () => {
      analyser.getFloatTimeDomainData(samples);
      for (const sample of samples) state.peak = Math.max(state.peak, Math.abs(sample));
      setTimeout(read, 20);
    };
    read();
    (window as unknown as { djCrowdListener: typeof state }).djCrowdListener = state;
  });
  return () =>
    page.evaluate(() => {
      const state = (window as unknown as { djCrowdListener: { peak: number } }).djCrowdListener;
      const peak = state.peak;
      state.peak = 0;
      return peak;
    });
}

test.describe('crowd and Crowd Energy', () => {
  test('the HUD meter appears with the Set and shows Crowd Energy with a number and the mood in words', async ({ page }) => {
    await page.goto('/app/');
    await expect(meter(page)).toHaveCount(0);
    await startTheNight(page);
    await expect(meter(page)).toHaveAttribute('aria-valuenow', '50');
    await expect(meter(page)).toHaveAttribute('aria-valuemin', '0');
    await expect(meter(page)).toHaveAttribute('aria-valuemax', '100');
    const hud = page.locator('.crowd-meter');
    await expect(hud).toContainText('50');
    // Not colour alone: the mood is written out and drawn as a shape.
    await expect(hud).toContainText('Nodding along');
    await expect(hud.locator('.crowd-meter-mood-icon')).toBeVisible();
  });

  test('a clean Transition raises Crowd Energy, and the meter follows the game snapshot', async ({ page }) => {
    await startTheNight(page);
    await loadDecks(page, 'constant-128', 'constant-128');
    await playBoth(page);

    await expect.poll(() => game(page).then((s) => s.transition.active)).toBe(true);
    await expect.poll(() => game(page).then((s) => s.crowdEnergy), { timeout: 10_000 }).toBeGreaterThan(53);
    const state = await game(page);
    expect(state.counts.clashes).toBe(0);
    expect(state.transition.clean).toBe(true);

    // The meter shows the snapshot's value, as a number and on its bar.
    await expect
      .poll(async () => {
        const [value, shown] = await Promise.all([game(page).then((s) => Math.round(s.crowdEnergy)), meter(page).getAttribute('aria-valuenow')]);
        return Math.abs(value - Number(shown));
      })
      .toBeLessThanOrEqual(1);
    await expect(page.locator('.crowd-meter')).toHaveAttribute('data-trend', 'rising');
  });
});

for (const crowdKind of CROWDS) {
  test.describe(`the crowd's reactions, on the ${crowdKind}`, () => {
    // Rigged people are slow to draw in software-rendered test browsers.
    if (crowdKind === 'people') test.describe.configure({ timeout: 180_000 });

    test('a Trainwreck makes the crowd boo, on screen and out loud, and Crowd Energy falls', async ({ page }) => {
      await useCrowd(page, crowdKind);
      await startTheNight(page);
      await waitForCrowd(page, crowdKind);
      // Glad to be there: everyone smiles before anything goes wrong.
      await expect.poll(() => share(page, 'smiling')).toBe(1);
      await loadDecks(page, 'constant-124', 'constant-128');
      const loudest = await listenToCrowd(page);
      expect(await loudest()).toBe(0);
      await playBoth(page);

      // 124 against 128 BPM drifts apart: a Clash, then a Trainwreck after the grace period.
      await expect.poll(() => game(page).then((s) => s.counts.clashes), { timeout: 10_000 }).toBeGreaterThan(0);
      // A Clash brings the crowd's murmur in (#64).
      await expect.poll(() => page.evaluate(() => window.djCrowdAudio!.layers.murmur)).toBe(1);
      await expect.poll(() => game(page).then((s) => s.trainwreck.active), { timeout: 10_000 }).toBe(true);
      await expect.poll(() => game(page).then((s) => s.crowd.booing)).toBe(true);
      expect((await game(page)).crowdEnergy).toBeLessThan(40);

      // Visibly: people stop dancing and boo, and the HUD says so.
      await expect.poll(() => share(page, 'booing'), { timeout: 5_000 }).toBeGreaterThan(0.5);
      // Booing, they look unhappy.
      await expect.poll(() => share(page, 'frowning'), { timeout: 5_000 }).toBeGreaterThan(0.5);
      await expect(page.locator('.crowd-meter')).toContainText('Booing');
      // Audibly: the boo comes out of the crowd's voice.
      await expect.poll(() => page.evaluate(() => window.djCrowdAudio!.boos)).toBeGreaterThan(0);
      await expect.poll(loudest, { timeout: 3_000 }).toBeGreaterThan(0.01);
    });

    test('Dead Air turns some of the crowd away', async ({ page }) => {
      await useCrowd(page, crowdKind);
      await startTheNight(page);
      await waitForCrowd(page, crowdKind);
      await loadDecks(page, 'constant-128', 'constant-128');
      await send(page, { type: 'deck.play', deck: 'left' });
      await expect.poll(() => game(page).then((s) => s.musicStarted)).toBe(true);
      expect((await crowd(page)).facingAway).toBe(0);
      await send(page, { type: 'deck.pause', deck: 'left' });

      await expect.poll(() => game(page).then((s) => s.deadAir.active), { timeout: 5_000 }).toBe(true);
      await expect(page.locator('.crowd-meter')).toContainText('Dead Air');
      // Some of the crowd, not all of it.
      await expect.poll(() => share(page, 'facingAway'), { timeout: 5_000 }).toBeGreaterThan(0.05);
      expect(await share(page, 'facingAway')).toBeLessThan(1);
      await expect(page.locator('.crowd-meter')).toHaveAttribute('data-trend', 'falling');
    });
  });
}
