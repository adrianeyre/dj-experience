import { expect, test, type Page } from '@playwright/test';
import { browserFixture, choose, CROWDS, loadThroughEngine, send, snapshot, useCrowd, waitForCrowd, type CrowdKind } from './helpers.ts';

/**
 * Phase 6's Venues (#95): the festival, warehouse and house party (#106) and
 * the rest of the PRD's Venues (#107). Each is lazy-loaded with its own
 * environment, crowd behaviour, light show, room audio and favoured Genres.
 * Each Venue's Crowd Behaviour is checked on both crowds: the Mannequin
 * Crowd, and the people drawn from the crowd's assets (#163, ADR-0054).
 */

const ALL_VENUES = [
  ['house-party', 'the House Party'],
  ['warehouse', 'the Warehouse'],
  ['festival', 'the Festival main stage'],
  ['beach-bar', 'the Beach Bar'],
  ['rooftop', 'the Rooftop'],
  ['arena', 'the Arena'],
  ['wedding', 'the Wedding'],
  ['pirate-radio', 'the Pirate Radio stream'],
  ['silent-disco', 'the Silent Disco'],
  ['space-station', 'the Space Station'],
  ['jazz-cellar', 'the Jazz Cellar'],
  ['roller-disco', 'the Roller Disco'],
  ['river-boat', 'the River Boat'],
  ['casino-lounge', 'the Casino Lounge'],
  ['car-park', 'the Multi-Storey Car Park'],
  ['forest-rave', 'the Forest Rave'],
  ['aquarium', 'the Aquarium'],
  ['ski-lodge', 'the Ski Lodge'],
  ['desert-rave', 'the Desert Rave'],
] as const;

// Big crowds in software WebGL are slow to start; these tests enter several Venues each.
test.describe.configure({ timeout: 120_000 });

const crowd = (page: Page) => page.evaluate(() => window.djBooth!.crowd());
const graphics = (page: Page) => page.evaluate(() => window.djBooth!.graphics());
const game = (page: Page) => page.evaluate(() => window.djGame!.getSnapshot()!);

/** Opens the menu in Free Play, where every Venue is unlocked, and picks a Venue from it. */
async function pickVenue(page: Page, id: string): Promise<void> {
  if (!page.url().includes('/app/')) await page.goto('/app/');
  await page.getByRole('radio', { name: 'Free Play' }).check();
  await page.getByRole('group', { name: 'Venue' }).locator(`[data-venue="${id}"]`).getByRole('radio').check();
  await expect(page.getByRole('region', { name: 'Booth' })).toHaveAttribute('data-venue', id, { timeout: 20_000 });
  await expect.poll(() => page.evaluate(() => Boolean(window.djBooth))).toBe(true);
}

/** Picks a Venue in Free Play, starts the night there, and waits for the Set, and for the crowd when asked. */
async function playAt(page: Page, id: string, kind?: CrowdKind): Promise<void> {
  await pickVenue(page, id);
  await expect(page.getByRole('region', { name: 'Booth' })).toHaveAttribute('data-venue', id, { timeout: 20_000 });
  await page.getByRole('button', { name: 'Start the night' }).click();
  await expect.poll(() => snapshot(page).then((s) => s.audio)).toBe('running');
  await expect.poll(() => page.evaluate(() => window.djVenueAudio?.state().venue)).toBe(id);
  if (kind) await waitForCrowd(page, kind);
}

const setEnergy = (page: Page, value: number) => page.evaluate((energy) => window.djGame!.send({ type: 'game.setCrowdEnergy', value: energy }), value);

test('every Venue is listed in the menu, and each loads only when it’s entered, with its own sky, room and Genres', async ({ page }) => {
  test.setTimeout(420_000);
  const fetched: string[] = [];
  page.on('request', (request) => {
    const match = /\/assets\/([a-z-]+)-[\w-]+\.js$/.exec(request.url());
    if (match && ALL_VENUES.some(([id]) => id === match[1])) fetched.push(match[1]!);
  });
  await page.goto('/app/');
  await expect(page.getByRole('region', { name: 'Booth' })).toHaveAttribute('data-venue', 'club');
  await page.getByRole('radio', { name: 'Free Play' }).check();
  const venues = page.getByRole('group', { name: 'Venue' });
  for (const [id] of ALL_VENUES) await expect(venues.locator(`[data-venue="${id}"]`)).toHaveAttribute('data-status', 'unlocked');
  // Nothing but the Club has been fetched yet.
  expect(fetched).toEqual([]);

  const seen = new Map<string, string>();
  for (const [id, name] of ALL_VENUES) {
    await pickVenue(page, id);
    await expect(page.getByRole('region', { name: 'Booth' })).toHaveAttribute('data-venue', id, { timeout: 20_000 });
    await expect.poll(() => page.evaluate(() => window.djVenue)).toEqual({ id, status: 'ready', name });
    expect(fetched).toContain(id);
    const view = await graphics(page);
    expect(view.background, id).toMatch(/^#[0-9a-f]{6}$/);
    expect(view.fog, id).toMatch(/^#[0-9a-f]{6}$/);
    seen.set(id, `${view.background} ${view.fog}`);
    // The Venue's own sound and Genres follow it.
    await expect.poll(() => page.evaluate(() => window.djVenueAudio!.state().venue)).toBe(id);
    await expect.poll(() => page.evaluate(() => window.djGame!.getSet().venue?.id)).toBe(id);
  }
  expect(new Set(seen.values()).size).toBe(ALL_VENUES.length);
  // Each was fetched once, only when entered.
  expect(fetched.toSorted()).toEqual(ALL_VENUES.map(([id]) => id).toSorted());

  // Going back to a Venue loaded before brings back its sound and its crowd's priorities, at once.
  await pickVenue(page, 'warehouse');
  await expect.poll(() => page.evaluate(() => window.djVenueAudio!.state().venue)).toBe('warehouse');
  await expect.poll(() => page.evaluate(() => window.djGame!.getSet().venue?.id)).toBe('warehouse');
  expect(fetched.filter((id) => id === 'warehouse')).toHaveLength(1);
});

test('the festival fires pyro when a Drop lands with the crowd up for it', async ({ page }) => {
  await playAt(page, 'festival');
  const fixture = await browserFixture('drop-128');
  await loadThroughEngine(page, 'left', fixture);
  await expect.poll(() => snapshot(page).then((s) => Boolean(s.decks.left.beatGrid) && s.decks.left.drops.length > 0), { timeout: 20_000 }).toBe(true);
  const drop = await snapshot(page).then((s) => s.decks.left.drops[0]!);
  await setEnergy(page, 90);
  await send(page, { type: 'deck.seek', deck: 'left', seconds: drop - 2 });
  await send(page, { type: 'deck.play', deck: 'left' });
  await expect.poll(() => page.evaluate(() => window.djLighting!.view().recentCues.some((cue) => cue.type === 'drop')), { timeout: 10_000 }).toBe(true);
  await page.waitForTimeout(800);
  const view = await page.evaluate(() => window.djLighting!.view());
  expect(view.peaks.pyro).toBeGreaterThan(0.3);
  // Reduced-flash is on until the warning is acknowledged, and pyro stays within it.
  expect(view.reducedFlash).toBe(true);
  expect(view.maxFlashesPerSecond).toBeLessThanOrEqual(3);
});

for (const crowdKind of CROWDS) {
  test.describe(`each Venue's Crowd Behaviour, on the ${crowdKind}`, () => {
    // Rigged people are slow to draw in software-rendered test browsers.
    if (crowdKind === 'people') test.describe.configure({ timeout: 240_000 });

    test('the warehouse sways, locked into the groove; the festival jumps with phones up and surfs the crowd', async ({ page }) => {
      await useCrowd(page, crowdKind);
      await playAt(page, 'warehouse', crowdKind);
      await setEnergy(page, 70);
      await expect.poll(() => crowd(page).then((view) => view.swaying / Math.max(1, view.people)), { timeout: 20_000 }).toBeGreaterThan(0.8);
      expect((await crowd(page)).phones).toBe(0);

      await page.getByRole('region', { name: 'Free Play' }).getByRole('button', { name: 'End the Set' }).click();
      await page.getByRole('dialog', { name: 'Set Summary' }).getByRole('button', { name: 'Back to the menu' }).click();
      await playAt(page, 'festival', crowdKind);
      await setEnergy(page, 95);
      await expect.poll(() => crowd(page).then((view) => view.jumping / Math.max(1, view.people)), { timeout: 20_000 }).toBeGreaterThan(0.6);
      await expect.poll(() => crowd(page).then((view) => view.phones), { timeout: 20_000 }).toBeGreaterThan(20);
      await expect.poll(() => crowd(page).then((view) => view.surfing), { timeout: 20_000 }).toBeGreaterThan(0);
      expect((await graphics(page)).pyro).toBeGreaterThan(0);
      // The crowd sings along once it's going.
      await expect.poll(() => page.evaluate(() => window.djCrowdAudio!.layers.sing)).toBeGreaterThan(0.5);
    });

    test('the wedding’s floor fills with the right tune, it has mixed ages, and its Requests are shouted by a guest', async ({ page }) => {
      await useCrowd(page, crowdKind);
      await playAt(page, 'wedding', crowdKind);
      await setEnergy(page, 80);
      // The FPS safeguard may thin the crowd on a slow test machine, so these are shares of whoever is drawn.
      const onFloorShare = () => crowd(page).then((view) => view.onFloor / Math.max(1, view.people));
      await expect.poll(() => crowd(page).then((view) => view.children > 0 && view.older > 0)).toBe(true);
      await expect.poll(onFloorShare).toBeLessThan(0.6);

      // A Disco Track on the Lead Deck: one of the wedding's Favoured Genres.
      const plain = await browserFixture('constant-128');
      await loadThroughEngine(page, 'left', plain);
      const panel = page.locator('details.set-tracks');
      await panel.locator('summary').click();
      await choose(page.locator(`li.set-track[data-track="${plain.fileName}"]`).getByLabel('Genre'), 'Disco');
      await send(page, { type: 'mixer.setCrossfader', position: -1 });
      await send(page, { type: 'deck.play', deck: 'left' });
      await expect.poll(() => game(page).then((s) => s.genreFit.favoured), { timeout: 10_000 }).toBe(true);
      // The people walk on to the floor from the side.
      if (crowdKind === 'people') await expect.poll(() => crowd(page).then((view) => view.walking), { timeout: 10_000 }).toBeGreaterThan(0);
      await expect.poll(onFloorShare, { timeout: 10_000 }).toBeGreaterThan(0.85);

      // A shouted Request: a named guest, in the wedding's own words, walking up to the Booth.
      const requestsBefore = await page.evaluate(() => window.djCrowdAudio?.requests ?? 0);
      await page.evaluate(() => window.djGame!.send({ type: 'game.makeRequest' }));
      const shout = page.getByTestId('request-shout');
      await expect(shout).toHaveAttribute('data-shouted', 'true');
      await expect(shout).toContainText(/shouts: “.*Disco/);
      await expect.poll(() => page.evaluate(() => window.djCrowdAudio?.requests ?? 0)).toBe(requestsBefore + 1);
      // The guest walks up to the Booth first, which takes a while in a software-rendered browser.
      await expect.poll(() => crowd(page).then((view) => view.shouting), { timeout: 20_000 }).toBe(true);
    });

    test('the silent disco wears glowing headphones; the pirate radio is a Stream with a chat and no crowd', async ({ page }) => {
      await useCrowd(page, crowdKind);
      await playAt(page, 'silent-disco', crowdKind);
      await expect.poll(() => crowd(page).then((view) => view.headphones > 0 && view.headphones === view.people)).toBe(true);

      await page.getByRole('region', { name: 'Free Play' }).getByRole('button', { name: 'End the Set' }).click();
      await page.getByRole('dialog', { name: 'Set Summary' }).getByRole('button', { name: 'Back to the menu' }).click();
      await playAt(page, 'pirate-radio');
      await expect.poll(() => crowd(page).then((view) => view.people)).toBe(0);
      const chat = page.getByRole('region', { name: 'Stream chat' });
      await expect(chat).toBeVisible();
      await setEnergy(page, 10);
      const quiet = Number((await chat.getByTestId('stream-viewers').textContent())!.split(' ')[0]);
      await setEnergy(page, 90);
      await expect.poll(async () => Number((await chat.getByTestId('stream-viewers').textContent())!.split(' ')[0])).toBeGreaterThan(quiet);
      await page.evaluate(() => window.djGame!.send({ type: 'game.triggerReaction', reaction: 'cheer' }));
      await expect(chat.locator('li[data-kind="cheer"]')).toHaveCount(1);
      // A practice room: no Favoured Genres.
      await expect(page.getByTestId('genre-fit')).toHaveCount(0);
      expect((await page.evaluate(() => window.djVenueAudio!.state())).crowdLevel).toBe(0);
    });

    test('the house party’s neighbour bangs on the wall, and the beach bar has the sea', async ({ page }) => {
      await useCrowd(page, crowdKind);
      await playAt(page, 'house-party', crowdKind);
      const knocks = await page.evaluate(() => window.djAmbience!.knocks);
      await page.evaluate(() => window.djAmbience!.knock());
      await expect.poll(() => page.evaluate(() => window.djAmbience!.knocks)).toBe(knocks + 1);
      await expect.poll(() => crowd(page).then((view) => view.total)).toBeLessThan(120);

      await page.getByRole('region', { name: 'Free Play' }).getByRole('button', { name: 'End the Set' }).click();
      await page.getByRole('dialog', { name: 'Set Summary' }).getByRole('button', { name: 'Back to the menu' }).click();
      await playAt(page, 'beach-bar', crowdKind);
      await setEnergy(page, 70);
      await expect.poll(() => crowd(page).then((view) => view.swaying / Math.max(1, view.people))).toBeGreaterThan(0.8);
      expect((await graphics(page)).lasers).toBe(0);
    });
  });
}
