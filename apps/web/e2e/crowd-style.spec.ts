import { expect, test, type Page } from '@playwright/test';
import { GEAR_ASSETS_SWITCH } from '../src/app/assets/load.ts';
import { browserFixture, choose, drawLightly, loadThroughEngine, send, snapshot } from './helpers.ts';

// Genre-specific Dance Styles (#164, ADR-0054): the Lead Deck's Genre picks
// the crowd's style, and people move into that style's loops over a few
// beats; a Track with no Genre keeps the general club style. Like the
// crowd's other tests, these turn the crowd's assets on and keep the gear
// drawn from primitives.

test.use({ storageState: { cookies: [], origins: [] } });
test.beforeEach(async ({ page }) => {
  await drawLightly(page);
  await page.addInitScript((key) => localStorage.setItem(key, 'off'), GEAR_ASSETS_SWITCH);
});
// Rigged people are slow to draw in software-rendered test browsers.
test.describe.configure({ timeout: 180_000 });

const crowd = (page: Page) => page.evaluate(() => window.djBooth!.crowd());
/** The share of the people drawn dancing a Dance Style's loops. */
const styleShare = (page: Page, style: 'club' | 'skank' | 'footwork' | 'stomp' | 'conga') => crowd(page).then((view) => view.styles[style] / Math.max(1, view.people));
/** The Dance Styles of the loops the crowd is dancing, from their clip names. */
const clipStyles = (page: Page) => crowd(page).then((view) => [...new Set(view.clips.map((id) => /^(skank|footwork|stomp|conga)-/.exec(id)?.[1] ?? 'club'))].toSorted());
const trackRow = (page: Page, fileName: string) => page.locator(`li.set-track[data-track="${fileName}"]`);

async function setGenre(page: Page, fileName: string, genre: string): Promise<void> {
  const panel = page.locator('details.set-tracks');
  if (!(await panel.evaluate((element) => (element as HTMLDetailsElement).open))) await panel.locator('summary').click();
  await choose(trackRow(page, fileName).getByLabel('Genre'), genre);
  await expect.poll(() => page.evaluate(() => window.djGame!.getSnapshot()?.genreFit.leadGenre ?? null)).toBe(genre === '' ? null : genre);
}

test('the Lead Deck’s Genre changes the crowd’s Dance Style and the loops it dances', async ({ page }) => {
  await page.goto('/app/');
  await page.getByRole('button', { name: 'Start the night' }).click();
  await expect.poll(() => snapshot(page).then((s) => s.audio)).toBe('running');
  await expect.poll(() => page.evaluate(() => window.djBooth?.crowd().crowd), { timeout: 90_000 }).toBe('people');
  await page.evaluate(() => window.djGame!.send({ type: 'game.setCrowdEnergy', value: 95 }));

  // An untagged Track has no Genre: the general club style.
  const track = await browserFixture('constant-128');
  await loadThroughEngine(page, 'left', track);
  await expect.poll(() => snapshot(page).then((s) => Boolean(s.decks.left.beatGrid)), { timeout: 20_000 }).toBe(true);
  await send(page, { type: 'deck.play', deck: 'left' });
  // The fixture is short: a beat loop keeps it on the Lead Deck for the whole test.
  await send(page, { type: 'deck.beatLoop', deck: 'left', beats: 16 });
  await expect.poll(() => snapshot(page).then((s) => s.decks.left.loop?.active)).toBe(true);
  await expect.poll(() => page.evaluate(() => window.djGame!.getSnapshot()?.leadDeck)).toBe('left');
  await expect.poll(() => crowd(page).then((view) => view.danceStyle)).toBe('club');
  await expect.poll(() => styleShare(page, 'club'), { timeout: 20_000 }).toBe(1);
  expect(await clipStyles(page)).toEqual(['club']);
  const clubClips = (await crowd(page)).clips;

  // Drum and bass: the crowd moves into the skank over a few beats.
  await setGenre(page, track.fileName, 'Drum & Bass');
  await expect.poll(() => crowd(page).then((view) => view.danceStyle)).toBe('skank');
  await expect.poll(() => styleShare(page, 'skank'), { timeout: 20_000 }).toBeGreaterThan(0.6);
  const skankClips = (await crowd(page)).clips;
  expect(skankClips.some((id) => id.startsWith('skank-'))).toBe(true);
  expect(skankClips).not.toEqual(clubClips);
  // Still on the beat, and still jumping at this Crowd Energy, some with their hands up.
  const dancing = await crowd(page);
  expect(dancing.jumping / dancing.people).toBeGreaterThan(0.5);
  expect(dancing.handsUp).toBeGreaterThan(0);

  // House: footwork in place of the skank.
  await setGenre(page, track.fileName, 'House');
  await expect.poll(() => crowd(page).then((view) => view.danceStyle)).toBe('footwork');
  await expect.poll(() => styleShare(page, 'footwork'), { timeout: 20_000 }).toBeGreaterThan(0.6);
  await expect.poll(() => styleShare(page, 'skank'), { timeout: 20_000 }).toBe(0);
  expect(await clipStyles(page)).not.toContain('skank');

  // No Genre again: back to the general club loops.
  await setGenre(page, track.fileName, '');
  await expect.poll(() => crowd(page).then((view) => view.danceStyle)).toBe('club');
  await expect.poll(() => clipStyles(page), { timeout: 20_000 }).toEqual(['club']);
});
