import { expect, test, type Page } from '@playwright/test';
import { browserFixture, loadThroughEngine, send, snapshot, startTheNight, useCrowd, waitForCrowd } from './helpers.ts';

// The crowd drawn from its assets moves like people on a dance floor (#161,
// #162, ADR-0054): friends turn to face each other at middling Crowd Energy
// and everyone turns back to the Booth when a Drop lands, and a Clash turns
// heads aside. Like the crowd's other tests, these turn the crowd's assets on
// and keep the gear drawn from primitives.

// Rigged people are slow to draw in software-rendered test browsers.
test.describe.configure({ timeout: 180_000 });

const crowd = (page: Page) => page.evaluate(() => window.djBooth!.crowd());
const setEnergy = (page: Page, value: number) => page.evaluate((energy) => window.djGame!.send({ type: 'game.setCrowdEnergy', value: energy }), value);
/** The share of the people drawn doing something. */
const share = (page: Page, what: 'pairedUp' | 'facingAway' | 'lookingAside' | 'murmuring') => crowd(page).then((view) => view[what] / Math.max(1, view.people));

test.beforeEach(async ({ page }) => {
  await useCrowd(page, 'people');
  await startTheNight(page);
  await waitForCrowd(page, 'people');
});

test('friends turn to face each other at middling Crowd Energy, and everyone turns back to the Booth when a Drop lands', async ({ page }) => {
  await setEnergy(page, 50);
  // About a fifth of the crowd, in pairs or threes; none of them counts as turned away.
  await expect.poll(() => share(page, 'pairedUp'), { timeout: 20_000 }).toBeGreaterThan(0.08);
  expect(await share(page, 'pairedUp')).toBeLessThan(0.35);
  expect((await crowd(page)).facingAway).toBe(0);

  // A Drop lands: everyone faces the Booth.
  const fixture = await browserFixture('drop-128');
  await loadThroughEngine(page, 'left', fixture);
  await expect.poll(() => snapshot(page).then((s) => Boolean(s.decks.left.beatGrid) && s.decks.left.drops.length > 0), { timeout: 20_000 }).toBe(true);
  const drop = await snapshot(page).then((s) => s.decks.left.drops[0]!);
  await send(page, { type: 'deck.seek', deck: 'left', seconds: drop - 2 });
  await send(page, { type: 'deck.play', deck: 'left' });
  await expect.poll(() => page.evaluate(() => window.djGame!.getSnapshot()!.counts.dropsLanded), { timeout: 15_000 }).toBeGreaterThan(0);
  await setEnergy(page, 50);
  await expect.poll(() => crowd(page).then((view) => view.pairedUp), { timeout: 5_000 }).toBe(0);
  expect((await crowd(page)).facingAway).toBe(0);
});

test('high Crowd Energy turns everyone to the Booth, hands up', async ({ page }) => {
  await setEnergy(page, 50);
  await expect.poll(() => share(page, 'pairedUp'), { timeout: 20_000 }).toBeGreaterThan(0.08);
  await setEnergy(page, 95);
  await expect.poll(() => crowd(page).then((view) => view.pairedUp), { timeout: 20_000 }).toBe(0);
  await expect.poll(() => crowd(page).then((view) => view.handsUp / Math.max(1, view.people)), { timeout: 20_000 }).toBeGreaterThan(0.5);
});

test('an uneasy crowd turns its heads aside and murmurs', async ({ page }) => {
  await setEnergy(page, 50);
  // The murmur a Clash brings, kept up: each one makes the crowd uneasy for a few seconds.
  await page.evaluate(() => {
    window.djGame!.send({ type: 'game.triggerReaction', reaction: 'murmur' });
    setInterval(() => window.djGame!.send({ type: 'game.triggerReaction', reaction: 'murmur' }), 1_000);
  });
  await expect.poll(() => page.evaluate(() => window.djGame!.getSnapshot()!.crowd.uneasy)).toBe(true);
  await expect.poll(() => share(page, 'lookingAside'), { timeout: 20_000 }).toBeGreaterThan(0.2);
  await expect.poll(() => share(page, 'murmuring')).toBeGreaterThan(0.05);
  // The keenest keep dancing.
  const view = await crowd(page);
  expect(view.lookingAside + view.murmuring).toBeLessThan(view.people);
});
