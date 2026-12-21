import { expect, test, type Page } from '@playwright/test';
import { GEAR_ASSETS_SWITCH } from '../src/app/assets/load.ts';
import { browserFixture, drawLightly, loadThroughEngine, send, snapshot } from './helpers.ts';

// The crowd from its assets dances in time to the Lead Deck (#160,
// ADR-0054): its loops follow the Track's Beat Grid, switch to half-time for
// a very fast Track, keep a 120 BPM pulse with nothing playing, and blend up
// through the Energy Groups as Crowd Energy rises. Like the crowd's other
// tests, these turn the crowd's assets on and keep the gear drawn from
// primitives.

test.use({ storageState: { cookies: [], origins: [] } });
test.beforeEach(async ({ page }) => {
  await drawLightly(page);
  await page.addInitScript((key) => localStorage.setItem(key, 'off'), GEAR_ASSETS_SWITCH);
});
// Rigged people are slow to draw in software-rendered test browsers.
test.describe.configure({ timeout: 180_000 });

const crowd = (page: Page) => page.evaluate(() => window.djBooth!.crowd());
const setEnergy = (page: Page, value: number) => page.evaluate((energy) => window.djGame!.send({ type: 'game.setCrowdEnergy', value: energy }), value);
/** The share of the people drawn doing something. */
const share = (page: Page, what: 'nodding' | 'jumping' | 'swaying' | 'handsUp' | 'halfTime' | 'doubleTime') => crowd(page).then((view) => view[what] / Math.max(1, view.people));
/** How far the crowd's beat is from the Lead Deck's, in beats, whatever the bar: 0 is on the beat. */
const offBeat = (page: Page) =>
  crowd(page).then((view) => {
    if (!view.beat || view.beat.lead === null) return null;
    const apart = view.beat.crowd - view.beat.lead;
    return Math.abs(apart - Math.round(apart));
  });

/** Starts the night in the Club and waits for the crowd from the assets. */
async function startWithPeople(page: Page): Promise<void> {
  await page.goto('/app/');
  await page.getByRole('button', { name: 'Start the night' }).click();
  await expect.poll(() => snapshot(page).then((s) => s.audio)).toBe('running');
  await expect.poll(() => page.evaluate(() => window.djBooth?.crowd().crowd), { timeout: 90_000 }).toBe('people');
}

/** Loads a fixture on to the left Deck and plays it from its first downbeat. */
async function playOnLeft(page: Page, name: string): Promise<void> {
  if ((await snapshot(page)).decks.left.playing) await send(page, { type: 'deck.pause', deck: 'left' });
  await expect.poll(() => snapshot(page).then((s) => s.decks.left.playing)).toBe(false);
  await loadThroughEngine(page, 'left', await browserFixture(name));
  await expect.poll(() => snapshot(page).then((s) => s.decks.left.track?.fileName === `${name}.wav` && Boolean(s.decks.left.beatGrid)), { timeout: 20_000 }).toBe(true);
  const downbeat = (await snapshot(page)).decks.left.beatGrid!.firstDownbeatSeconds;
  await send(page, { type: 'deck.seek', deck: 'left', seconds: downbeat });
  await send(page, { type: 'deck.play', deck: 'left' });
  await expect.poll(() => page.evaluate(() => window.djGame!.getSnapshot()?.leadDeck)).toBe('left');
}

test.describe('the crowd dances in time to the Lead Deck', () => {
  test('Crowd Energy blends people up from swaying to nodding to jumping with hands up', async ({ page }) => {
    await startWithPeople(page);
    await setEnergy(page, 5);
    await expect.poll(() => share(page, 'swaying'), { timeout: 20_000 }).toBeGreaterThan(0.9);
    expect(await share(page, 'jumping')).toBe(0);
    expect(await share(page, 'nodding')).toBe(0);

    await setEnergy(page, 40);
    await expect.poll(() => share(page, 'nodding'), { timeout: 20_000 }).toBeGreaterThan(0.5);
    expect(await share(page, 'jumping')).toBe(0);

    await setEnergy(page, 95);
    await expect.poll(() => share(page, 'jumping'), { timeout: 20_000 }).toBeGreaterThan(0.5);
    expect(await share(page, 'nodding')).toBe(0);
    await expect.poll(() => share(page, 'handsUp')).toBeGreaterThan(0.1);
    // Hands up are some of the jumpers.
    const view = await crowd(page);
    expect(view.handsUp).toBeLessThanOrEqual(view.jumping);
  });

  test('with nothing on the Lead Deck the crowd keeps a 120 BPM pulse; with a Track it locks on to its beat, half-time for a very fast one', async ({ page }) => {
    await startWithPeople(page);
    await setEnergy(page, 95);
    const pulse = await crowd(page);
    expect(pulse.beat).toMatchObject({ lead: null, bpm: 120 });
    // The pulse moves on at two beats a second, once the people's first pictures, which hold everything up, are drawn.
    await expect(async () => {
      const [before, at] = await page.evaluate(() => [window.djBooth!.crowd().beat!.crowd, performance.now()] as const);
      await page.waitForTimeout(2_000);
      const [after, then] = await page.evaluate(() => [window.djBooth!.crowd().beat!.crowd, performance.now()] as const);
      expect((after - before) / ((then - at) / 1000)).toBeGreaterThan(1.5);
      expect((after - before) / ((then - at) / 1000)).toBeLessThan(2.5);
    }).toPass({ timeout: 30_000 });

    await playOnLeft(page, 'constant-128');
    await expect.poll(() => crowd(page).then((view) => view.beat?.bpm)).toBeCloseTo(128, 0);
    // The jumps land on the beat: the crowd's beat, which every loop plays from a whole beat of its own, is the Track's.
    await expect.poll(() => offBeat(page), { timeout: 10_000 }).toBeLessThan(0.05);
    for (let sample = 0; sample < 5; sample += 1) {
      // Polled, because a slow frame leaves the crowd to catch up.
      await expect.poll(() => offBeat(page)).toBeLessThan(0.05);
      await page.waitForTimeout(300);
    }
    await setEnergy(page, 95);
    await expect.poll(() => share(page, 'jumping')).toBeGreaterThan(0.5);
    expect((await crowd(page)).halfTime).toBe(0);

    // A drum and bass Track: everyone dances the half-time loops.
    await playOnLeft(page, 'constant-174');
    await expect.poll(() => crowd(page).then((view) => view.beat?.bpm)).toBeCloseTo(174, 0);
    await expect.poll(() => share(page, 'halfTime'), { timeout: 20_000 }).toBeGreaterThan(0.5);
    await expect.poll(() => offBeat(page), { timeout: 10_000 }).toBeLessThan(0.05);
    await setEnergy(page, 95);
    expect(await share(page, 'jumping')).toBeGreaterThan(0.5);
    expect((await crowd(page)).doubleTime).toBe(0);
  });
});
