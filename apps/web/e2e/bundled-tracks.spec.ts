import { expect, test, type Page } from '@playwright/test';
import type { DeckId } from '@dj-experience/audio-engine';
import { boothSettled, snapshot } from './helpers.ts';

// Wide enough that the HUD's buttons stay clear of the Booth's controls.
test.use({ viewport: { width: 1600, height: 1000 } });

/**
 * Bundled Tracks (#49): a player with no files of their own loads a bundled
 * Track onto each Deck from the Track picker that the Deck Model's LOAD button
 * opens. The audio downloads only when a Track is chosen.
 */

const DECK_NAMES: Record<DeckId, string> = { left: 'Left Deck', right: 'Right Deck' };

async function openBooth(page: Page): Promise<void> {
  await page.goto('/app/#/booth');
  await expect.poll(() => page.evaluate(() => window.djBooth?.controls().length ?? 0)).toBeGreaterThan(60);
  await page.getByRole('button', { name: 'Start the night' }).click();
  await expect.poll(() => snapshot(page).then((s) => s.audio)).toBe('running');
  await boothSettled(page);
  // Muted browsers still render audio; keep the master low anyway.
  await page.evaluate(() => window.djEngine!.send({ type: 'mixer.setMasterLevel', level: 0.2 }));
}

/** Presses a Deck Model's LOAD button in the 3D Booth, as a player would. */
async function pressLoad(page: Page, deck: DeckId): Promise<void> {
  const at = await page.evaluate((key) => window.djBooth!.screenPoint(key), `${deck}/load`);
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.mouse.up();
}

/** Every bundled Track audio file the page has requested. */
function watchTrackDownloads(page: Page): string[] {
  const downloads: string[] = [];
  page.on('request', (request) => {
    const { pathname } = new URL(request.url());
    if (/^\/tracks\/.+\.(?:opus|m4a)$/.test(pathname)) downloads.push(pathname);
  });
  return downloads;
}

async function loadBundled(page: Page, deck: DeckId, title: string, artist = 'DJ Experience'): Promise<void> {
  await pressLoad(page, deck);
  const picker = page.getByRole('dialog', { name: `Load a Track onto the ${DECK_NAMES[deck]}` });
  await expect(picker).toBeVisible();
  await picker.getByRole('button', { name: `Load “${title}” onto the ${DECK_NAMES[deck]}` }).click();
  await expect(picker).toBeHidden();
  await expect.poll(() => snapshot(page).then((s) => s.decks[deck].track?.fileName), { timeout: 20_000 }).toBe(`${artist} – ${title}`);
}

test.describe('bundled Tracks (#49)', () => {
  test('the Track picker lists the bundled Tracks with title, artist, BPM and Genre, and credits them', async ({ page }) => {
    await openBooth(page);
    const downloads = watchTrackDownloads(page);
    await pressLoad(page, 'left');
    const picker = page.getByRole('dialog', { name: 'Load a Track onto the Left Deck' });
    await expect(picker).toBeVisible();

    const table = picker.getByRole('table', { name: 'Bundled Tracks' });
    for (const column of ['Track', 'Genre', 'BPM', 'Key', 'Length']) await expect(table.getByRole('columnheader', { name: column })).toBeVisible();
    await expect(table.getByRole('row')).toHaveCount(13);
    const row = table.getByRole('row', { name: /Last Train Home/ });
    await expect(row.getByRole('rowheader')).toContainText('Last Train Home');
    await expect(row.getByRole('rowheader')).toContainText('DJ Experience');
    await expect(row.getByRole('cell', { name: 'House', exact: true })).toBeVisible();
    await expect(row.getByRole('cell', { name: '124', exact: true })).toBeVisible();
    await expect(row.getByRole('cell', { name: 'A minor', exact: true })).toBeVisible();

    // Attribution: the licence is linked and shipped with the Tracks, and each Track is credited.
    const licence = picker.getByRole('link', { name: 'MIT Licence' });
    await expect(licence).toBeVisible();
    const href = await licence.getAttribute('href');
    expect(href).toBe('/tracks/LICENSE.txt');
    const response = await page.request.get(href!);
    expect(response.ok()).toBe(true);
    expect(await response.text()).toContain('MIT License');
    await picker.getByText('Credits for each Track').click();
    await expect(picker.getByText('“Last Train Home” by DJ Experience: an original composition made for DJ Experience')).toBeVisible();

    // Nothing has downloaded yet: the audio is fetched only when a Track is chosen.
    expect(downloads).toEqual([]);
    await page.keyboard.press('Escape');
    await expect(picker).toBeHidden();
    expect(downloads).toEqual([]);
  });

  test('loads a bundled Track onto each Deck, downloading only the chosen ones, and analyses them', async ({ page }) => {
    await openBooth(page);
    const downloads = watchTrackDownloads(page);

    await loadBundled(page, 'left', 'Last Train Home');
    await loadBundled(page, 'right', 'Tunnel Vision');
    expect(downloads).toHaveLength(2);
    expect(downloads[0]).toMatch(/^\/tracks\/last-train-home\.(opus|m4a)$/);
    expect(downloads[1]).toMatch(/^\/tracks\/tunnel-vision\.(opus|m4a)$/);

    // The Beat Grid detector reads each one confidently (ADR-0034).
    for (const [deck, bpm] of [
      ['left', 124],
      ['right', 174],
    ] as const) {
      await expect.poll(() => snapshot(page).then((s) => s.decks[deck].analysis), { timeout: 20_000 }).toBe('ready');
      const grid = (await snapshot(page)).decks[deck].beatGrid!;
      expect(grid.bpm).toBeCloseTo(bpm, 0);
      expect(grid.confidence).toBeGreaterThanOrEqual(0.5);
    }

    // They play.
    await page.evaluate(() => window.djEngine!.send({ type: 'deck.play', deck: 'left' }));
    await expect.poll(() => snapshot(page).then((s) => s.decks.left.positionSeconds)).toBeGreaterThan(0.2);
  });

  test('says so when a bundled Track fails to download, and lets the player try again', async ({ page }) => {
    await openBooth(page);
    await page.route(/\/tracks\/.+\.(?:opus|m4a)$/, (route) => route.fulfill({ status: 503, body: 'unavailable' }));
    await pressLoad(page, 'right');
    const picker = page.getByRole('dialog', { name: 'Load a Track onto the Right Deck' });
    await picker.getByRole('button', { name: 'Load “Slow Tide” onto the Right Deck' }).click();
    await expect(picker.getByRole('alert')).toHaveText('“Slow Tide” couldn\'t be downloaded (HTTP 503). Check your connection and try again.');
    await page.unroute(/\/tracks\/.+\.(?:opus|m4a)$/);
    await picker.getByRole('button', { name: 'Load “Slow Tide” onto the Right Deck' }).click();
    await expect.poll(() => snapshot(page).then((s) => s.decks.right.track?.fileName), { timeout: 20_000 }).toBe('DJ Experience – Slow Tide');
  });
});
