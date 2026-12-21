import { expect, test, type Page } from '@playwright/test';
import { browserFixture, choose, loadThroughEngine, send, startTheNight } from './helpers.ts';
import { taggedFixture } from '#fixtures';

/**
 * Genre and Key from tags with a per-Set override (#72), Requests (#73) and
 * Venue Genre fit (#74), in the real app.
 */

const game = (page: Page) => page.evaluate(() => window.djGame!.getSnapshot()!);
const requests = (page: Page) => page.getByRole('region', { name: 'Requests' });
const setTracksPanel = (page: Page) => page.locator('details.set-tracks');
const trackRow = (page: Page, fileName: string) => page.locator(`li.set-track[data-track="${fileName}"]`);

/** A tagged WAV from the fixtures, for loading through the engine. */
function tagged(name: string) {
  const fixture = taggedFixture(name);
  return { fileName: fixture.fileName, base64: Buffer.from(fixture.bytes).toString('base64') };
}

async function openSetTracks(page: Page): Promise<void> {
  const panel = setTracksPanel(page);
  if (!(await panel.evaluate((element) => (element as HTMLDetailsElement).open))) await panel.locator('summary').click();
}

test.describe('Genre, Requests and Genre fit', () => {
  test('a Track’s Genre and Key come from its tags, and the player can change them for the Set', async ({ page }) => {
    await startTheNight(page);
    const file = tagged('wav-id3-tech-house');
    await loadThroughEngine(page, 'left', file);

    await openSetTracks(page);
    const row = trackRow(page, file.fileName);
    await expect(row.getByLabel('Genre')).toHaveAttribute('data-value', 'Tech House');
    await expect(row).toContainText('from the file’s tag');
    await expect(row.getByLabel('Key')).toHaveValue('A minor');

    await choose(row.getByLabel('Genre'), 'Disco');
    await row.getByLabel('Key').fill('8B');
    await row.getByLabel('Key').press('Enter');
    await expect(row.getByLabel('Genre')).toHaveAttribute('data-value', 'Disco');
    await expect(row.getByLabel('Key')).toHaveValue('C major');
    await expect(row).toContainText('your choice for this Set');

    // The game reads the changed Genre.
    await send(page, { type: 'deck.play', deck: 'left' });
    await expect.poll(() => game(page).then((s) => s.genreFit.leadGenre), { timeout: 10_000 }).toBe('Disco');
  });

  test('a favoured Genre on the Lead Deck lifts the crowd at the Club; no Genre gets nothing', async ({ page }) => {
    await startTheNight(page);
    const file = tagged('wav-id3-tech-house');
    await loadThroughEngine(page, 'left', file);
    await send(page, { type: 'deck.play', deck: 'left' });
    await expect.poll(() => game(page).then((s) => s.genreFit), { timeout: 10_000 }).toMatchObject({ favouredGenres: ['House', 'Tech House', 'Techno'], leadGenre: 'Tech House', favoured: true });
    await expect(page.getByTestId('genre-fit')).toHaveText('The Club loves Tech House');

    // A Track with no Genre: no bonus.
    await openSetTracks(page);
    await choose(trackRow(page, file.fileName).getByLabel('Genre'), '');
    await expect.poll(() => game(page).then((s) => s.genreFit.favoured)).toBe(false);
    await expect(page.getByTestId('genre-fit')).toHaveText('The Club loves House, Tech House and Techno');
  });

  test('a Request for a loaded Genre appears in the HUD with a shout, and is met by mixing in that Genre', async ({ page }) => {
    await startTheNight(page);
    const techHouse = tagged('wav-id3-tech-house');
    await loadThroughEngine(page, 'left', techHouse);
    const plain = await browserFixture('constant-128');
    await loadThroughEngine(page, 'right', plain);
    // The untagged fixture has no Genre until the player gives it one.
    await openSetTracks(page);
    await expect(trackRow(page, plain.fileName).getByLabel('Genre')).toHaveAttribute('data-value', '');
    await choose(trackRow(page, plain.fileName).getByLabel('Genre'), 'Disco');

    await send(page, { type: 'mixer.setCrossfader', position: -1 });
    await send(page, { type: 'deck.play', deck: 'left' });
    await expect.poll(() => game(page).then((s) => s.leadDeck), { timeout: 10_000 }).toBe('left');
    const requestsBefore = await page.evaluate(() => window.djCrowdAudio?.requests ?? 0);
    await page.evaluate(() => window.djGame!.send({ type: 'game.makeRequest' }));

    // Tech House is playing, so the crowd asks for the other loaded Genre.
    await expect.poll(() => game(page).then((s) => s.request?.genre)).toBe('Disco');
    await expect(requests(page).getByTestId('request-genre')).toHaveText('Disco');
    await expect(page.getByTestId('request-shout')).toContainText('Disco');
    await expect.poll(() => page.evaluate(() => window.djCrowdAudio?.requests ?? 0)).toBe(requestsBefore + 1);

    await send(page, { type: 'deck.play', deck: 'right' });
    await send(page, { type: 'mixer.setCrossfader', position: 1 });
    await expect.poll(() => game(page).then((s) => s.counts.requestsMet), { timeout: 10_000 }).toBe(1);
    await expect(requests(page)).toContainText('Request met: Disco');
    expect((await game(page)).request).toBeNull();
  });
});
