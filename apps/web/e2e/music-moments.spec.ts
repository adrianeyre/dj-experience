import { expect, test, type Page } from '@playwright/test';
import { boothSettled, choose, CROWDS, send, snapshot, startTheNight, useCrowd, waitForCrowd } from './helpers.ts';

// Wide enough that the HUD's buttons stay clear of the Booth's controls.
test.use({ viewport: { width: 1600, height: 1000 } });

/**
 * The crowd reacts to Music Moments (#205, ADR-0060): on a bundled Track it
 * puts its hands up as a Lead In lands, and killing the Lead Deck's bass
 * makes a Breakdown it sways through. It claps through a Build and jumps on
 * the Drop, and bringing the bass back on the Drop marker gives the full
 * Drop. The game's reactions still come first: a boo during a Lead In is a
 * boo. Checked on both crowds.
 */

const crowd = (page: Page) => page.evaluate(() => window.djBooth!.crowd());
const moment = (page: Page) => page.evaluate(() => window.djBooth!.moment().current);
/** The share of the people drawn doing something. */
const share = (page: Page, what: 'handsUp' | 'swaying' | 'booing' | 'reacting' | 'clapping' | 'jumping') => crowd(page).then((view) => view[what] / Math.max(1, view.people));
// Nodding along, not yet jumping with hands up, so the Music Moment is what puts hands up.
const NODDING_ENERGY = 55;

/** Loads a bundled Track onto the left Deck from the Track picker, as a player would. */
async function loadBundled(page: Page, title: string): Promise<void> {
  await expect.poll(() => page.evaluate(() => window.djBooth?.controls().length ?? 0)).toBeGreaterThan(60);
  await boothSettled(page);
  const at = await page.evaluate(() => window.djBooth!.screenPoint('left/load'));
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.mouse.up();
  const picker = page.getByRole('dialog', { name: 'Load a Track onto the Left Deck' });
  await picker.getByRole('button', { name: `Load “${title}” onto the Left Deck` }).click();
  await expect(picker).toBeHidden();
  await expect.poll(() => snapshot(page).then((s) => s.decks.left.track !== null && s.decks.left.beatGrid !== null && s.decks.left.moments.length > 0), { timeout: 60_000 }).toBe(true);
}

/** Plays the left Deck from `beatsBefore` beats ahead of its first moment of a kind, and returns that moment's time. */
async function playBefore(page: Page, kind: string, beatsBefore: number): Promise<number> {
  const deck = (await snapshot(page)).decks.left;
  const target = deck.moments.find((candidate) => candidate.kind === kind)!.seconds;
  await send(page, { type: 'deck.seek', deck: 'left', seconds: target - (beatsBefore * 60) / deck.beatGrid!.bpm });
  await send(page, { type: 'deck.play', deck: 'left' });
  await expect.poll(() => page.evaluate(() => window.djGame!.getSnapshot()?.leadDeck)).toBe('left');
  return target;
}

test("the Deck overview marks a bundled Track's Music Moments by kind (#214)", async ({ page }) => {
  test.slow();
  await startTheNight(page);
  await send(page, { type: 'mixer.setMasterLevel', level: 0.2 });
  await loadBundled(page, 'Last Train Home');
  const { moments } = (await snapshot(page)).decks.left;
  const expected: Record<string, number> = { breakdown: 0, build: 0, 'lead-in': 0, 'bass-back': 0 };
  for (const { kind } of moments) if (kind !== 'drop') expected[kind]! += 1;
  // Last Train Home has a Lead In, a Breakdown and a Build; its Drop is a Drop marker.
  expect(expected['lead-in']).toBeGreaterThan(0);
  expect(expected['breakdown']).toBeGreaterThan(0);
  expect(expected['build']).toBeGreaterThan(0);
  const drawn = () => page.evaluate(() => (window.djBooth!.screen('left') as { drawn: { overview: boolean; moments: Record<string, number> } } | null)?.drawn);
  await expect.poll(() => drawn().then((shown) => shown?.overview)).toBe(true);
  expect((await drawn())!.moments).toEqual(expected);
});

/** The kinds of a timeline's moments that aren't Drops. */
const kinds = (moments: readonly { kind: string }[]) => moments.filter((each) => each.kind !== 'drop').map((each) => each.kind);

/** Opens the left Deck's Track picker and the editor for a Track in it. */
async function editTrack(page: Page, title: string) {
  await boothSettled(page);
  const at = await page.evaluate(() => window.djBooth!.screenPoint('left/load'));
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.mouse.up();
  const picker = page.getByRole('dialog', { name: 'Load a Track onto the Left Deck' });
  await picker.getByRole('button', { name: `Edit “${title}”` }).first().click();
  const editor = picker.getByRole('region', { name: `Edit “${title}”` });
  await expect(editor.getByText("Reading the Track's analysis…")).toBeHidden();
  return { picker, editor };
}

test('the player edits a Track’s Music Moments on a Deck, and the Library keeps them (#221)', async ({ page }) => {
  test.slow();
  await startTheNight(page);
  await send(page, { type: 'mixer.setMasterLevel', level: 0.2 });
  await loadBundled(page, 'Last Train Home');
  const before = (await snapshot(page)).decks.left;
  const grid = before.beatGrid!;
  const bar = (n: number) => grid.firstDownbeatSeconds + (n * 4 * 60) / grid.bpm;

  const { editor } = await editTrack(page, 'Last Train Home');
  // Change the first moment's kind, add a Bass Back off the bar line, and remove the second moment.
  await choose(editor.getByLabel('Music Moment 1, kind'), 'bass-back');
  await editor.getByRole('button', { name: 'Remove Music Moment 2' }).click();
  await editor.getByRole('button', { name: 'Add a Music Moment' }).click();
  const added = editor.getByLabel(/Music Moment \d+, in seconds/).last();
  await added.fill(String(Math.round((bar(3) + 0.3) * 100) / 100));
  await choose(editor.getByLabel(/Music Moment \d+, kind/).last(), 'lead-in');
  await editor.getByRole('button', { name: 'Save' }).click();
  await expect(editor).toBeHidden();

  const others = before.moments.filter((each) => each.kind !== 'drop');
  const expected = [{ kind: 'bass-back', seconds: others[0]!.seconds }, ...others.slice(2), { kind: 'lead-in', seconds: bar(3) }]
    .toSorted((a, b) => a.seconds - b.seconds)
    .map((each) => each.kind);
  await expect.poll(() => snapshot(page).then((s) => kinds(s.decks.left.moments))).toEqual(expected);
  const after = (await snapshot(page)).decks.left;
  expect(after.momentsEdited).toBe(true);
  // The added moment snapped to its bar line; the Drop markers didn't move.
  expect(after.moments.some((each) => each.kind === 'lead-in' && Math.abs(each.seconds - bar(3)) < 1e-6)).toBe(true);
  expect(after.drops).toEqual(before.drops);
  const trackId = after.track!.trackId!;
  await expect.poll(() => page.evaluate((id) => window.djLibrary!.analysis(id).then((analysis) => analysis?.editedMoments?.length ?? null), trackId)).toBe(expected.length);

  // Loaded again after a reload, the player's moments are used in place of the authored ones.
  await page.reload();
  await startTheNight(page);
  await send(page, { type: 'mixer.setMasterLevel', level: 0.2 });
  await loadBundled(page, 'Last Train Home');
  await expect.poll(() => snapshot(page).then((s) => kinds(s.decks.left.moments))).toEqual(expected);

  // Going back to the Track's own moments.
  const reopened = await editTrack(page, 'Last Train Home');
  await reopened.editor.getByRole('button', { name: "Use the Track's own Music Moments" }).click();
  await expect.poll(() => snapshot(page).then((s) => kinds(s.decks.left.moments))).toEqual(kinds(before.moments));
});

for (const crowdKind of CROWDS) {
  test.describe(`Music Moments, on the ${crowdKind}`, () => {
    // A bundled Track takes a while to load, and rigged people to draw, in software-rendered test browsers.
    test.describe.configure({ timeout: crowdKind === 'people' ? 180_000 : 90_000 });

    test.beforeEach(async ({ page }) => {
      await useCrowd(page, crowdKind);
      await startTheNight(page);
      await waitForCrowd(page, crowdKind);
      await send(page, { type: 'mixer.setMasterLevel', level: 0.2 });
      await page.evaluate((value) => window.djGame!.send({ type: 'game.setCrowdEnergy', value }), NODDING_ENERGY);
    });

    test("hands go up as a bundled Track's Lead In lands, and a boo still comes first", async ({ page }) => {
      await loadBundled(page, 'Last Train Home');
      await playBefore(page, 'lead-in', 8);
      // The groove before it: nodding, hands down.
      await expect.poll(() => moment(page)).toBeNull();
      expect(await share(page, 'handsUp')).toBeLessThan(0.15);

      await expect.poll(() => moment(page).then((current) => current?.kind), { timeout: 15_000 }).toBe('lead-in');
      expect((await moment(page))!.source).toBe('track');
      await expect.poll(() => share(page, 'handsUp'), { timeout: 5000 }).toBeGreaterThan(0.4);

      // A Trainwreck's boo during the Lead In wins: arms out, not up.
      await page.evaluate(() => window.djGame!.send({ type: 'game.triggerReaction', reaction: 'boo' }));
      await expect.poll(() => share(page, 'booing'), { timeout: 10_000 }).toBeGreaterThan(0.5);
      expect(await share(page, 'handsUp')).toBeLessThan(0.15);
    });

    test("killing the Lead Deck's low EQ makes a Breakdown the crowd sways through", async ({ page }) => {
      await loadBundled(page, 'Last Train Home');
      // In the groove, a few bars after the Lead In, well before the Track's own Breakdown.
      await playBefore(page, 'breakdown', 32);
      await expect.poll(() => moment(page).then((current) => current?.kind), { timeout: 15_000 }).toBe('lead-in');

      await send(page, { type: 'mixer.setEq', deck: 'left', band: 'low', value: -1 });
      await expect.poll(() => moment(page), { timeout: 10_000 }).toMatchObject({ kind: 'breakdown', source: 'mixer' });
      // Most of the room sways through it, hands down.
      await expect.poll(() => share(page, 'swaying'), { timeout: 5000 }).toBeGreaterThan(0.4);
      await expect.poll(() => share(page, 'handsUp'), { timeout: 5000 }).toBeLessThan(0.15);
      await expect.poll(() => share(page, 'reacting'), { timeout: 5000 }).toBeGreaterThan(0.4);
      expect(await page.evaluate(() => window.djBooth!.moment().bassCut)).toBe(true);
    });

    test('the crowd claps through a Build and jumps on the Drop', async ({ page }) => {
      await loadBundled(page, 'Last Train Home');
      await playBefore(page, 'build', 4);
      await expect.poll(() => moment(page).then((current) => current?.kind), { timeout: 15_000 }).toBe('build');
      await expect.poll(() => share(page, 'clapping'), { timeout: 5000 }).toBeGreaterThan(0.4);
      await expect.poll(() => moment(page).then((current) => current?.kind), { timeout: 20_000 }).toBe('drop');
      await expect.poll(() => share(page, 'jumping'), { timeout: 5000 }).toBeGreaterThan(0.4);
    });

    test('killing the bass through the Build and bringing it back on the Drop marker gives the full Drop', async ({ page }) => {
      await loadBundled(page, 'Last Train Home');
      await playBefore(page, 'build', 4);
      await expect.poll(() => moment(page).then((current) => current?.kind), { timeout: 15_000 }).toBe('build');
      await send(page, { type: 'mixer.setEq', deck: 'left', band: 'low', value: -1 });
      await expect.poll(() => moment(page), { timeout: 10_000 }).toMatchObject({ kind: 'breakdown', source: 'mixer' });
      // The bass back as the Drop marker passes, timed in the page to the frame.
      const dropSeconds = (await snapshot(page)).decks.left.moments.find((candidate) => candidate.kind === 'drop')!.seconds;
      await page.evaluate(
        (at) =>
          new Promise<void>((resolve) => {
            const wait = () => {
              if (window.djEngine!.getSnapshot().decks.left.positionSeconds >= at) {
                window.djEngine!.send({ type: 'mixer.setEq', deck: 'left', band: 'low', value: 0 });
                resolve();
              } else requestAnimationFrame(wait);
            };
            wait();
          }),
        dropSeconds,
      );
      await expect.poll(() => moment(page), { timeout: 5000 }).toMatchObject({ kind: 'drop', source: 'mixer' });
      await expect.poll(() => share(page, 'jumping'), { timeout: 5000 }).toBeGreaterThan(0.4);
    });
  });
}
