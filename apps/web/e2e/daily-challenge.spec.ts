import { expect, test, type Browser, type Page, type Request } from '@playwright/test';
import { assetSite, send, snapshot } from './helpers.ts';

/**
 * The Daily Challenge (#84, #90, ADR-0022): the date seeds two bundled Tracks
 * and a challenge, so everyone gets the same one on the same date. The best
 * Score for each date is saved in this browser, and there's no global ranking.
 */

/** Midday on a date in the browser's own time zone, so the date is the same wherever the test runs. */
const midday = (date: string) => new Date(`${date}T12:00:00`);

const setState = (page: Page) => page.evaluate(() => window.djGame!.getSet());
const panel = (page: Page) => page.getByRole('region', { name: 'Today’s Daily Challenge' });

/** Opens the menu on a date, with the Tutorial offer already seen, and picks the Daily Challenge. */
async function openDaily(page: Page, date: string): Promise<void> {
  await page.clock.setFixedTime(midday(date));
  await page.goto('/app/');
  await expect(page.getByRole('button', { name: 'Start the night' })).toBeVisible();
  const offer = page.getByRole('region', { name: 'New to DJing?' });
  if (await offer.isVisible()) await offer.getByRole('button', { name: 'Not now' }).click();
  await page.getByRole('group', { name: 'Mode' }).getByRole('radio', { name: /^Daily Challenge/ }).check();
  await expect(panel(page)).toBeVisible();
}

async function start(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Start the night', exact: true }).click();
  await expect.poll(() => snapshot(page).then((s) => s.audio)).toBe('running');
  await expect.poll(() => setState(page).then((s) => s.phase)).toBe('playing');
  await send(page, { type: 'mixer.setMasterLevel', level: 0.2 });
}

/** The Daily Challenge a fresh player gets on a date, from the menu and the Set it starts. */
async function dailyOn(browser: Browser, date: string) {
  const context = await browser.newContext();
  const page = await context.newPage();
  try {
    await openDaily(page, date);
    const shown = await panel(page).innerText();
    await start(page);
    const { daily } = await setState(page);
    return { shown, daily: daily!, seed: (await page.evaluate(() => window.djGame!.getSnapshot()!.seed)) as number };
  } finally {
    await context.close();
  }
}

test.describe('the Daily Challenge (#90)', () => {
  test('loads the date’s two bundled Tracks and runs its challenge, then saves the best Score for the date', async ({ page, baseURL }) => {
    const requests: string[] = [];
    const elsewhere: Request[] = [];
    const site = assetSite(baseURL);
    page.on('request', (request) => {
      requests.push(request.url());
      // Fetching 3D models sends nothing about the Set (ADR-0048).
      if (request.url().startsWith(`${site}/`) && request.method() === 'GET' && request.postData() === null) return;
      elsewhere.push(request);
    });
    await openDaily(page, '2026-12-18');

    // The menu shows today's challenge, the two Tracks and that best Scores stay in this browser.
    await expect(panel(page)).toContainText('Friday 18 December 2026');
    await expect(panel(page)).toContainText('the same for everyone today');
    await expect(panel(page)).toContainText('There’s no global ranking');
    await expect(panel(page).getByTestId('daily-best')).toHaveText('You haven’t played today’s Daily Challenge yet.');
    await expect(panel(page).getByRole('list', { name: 'Today’s Tracks' }).getByRole('listitem')).toHaveCount(2);
    // Always the Club on Normal, so there's no Venue or Difficulty to pick; the Booth is still the player's.
    await expect(page.getByRole('group', { name: 'Booth' })).toBeVisible();
    await expect(page.getByRole('group', { name: /Venue/ })).toHaveCount(0);
    await expect(page.locator('.set-menu').getByRole('combobox', { name: 'Difficulty' })).toHaveCount(0);

    await start(page);
    const { daily, difficulty, mode } = await setState(page);
    expect(mode).toBe('dailyChallenge');
    expect(difficulty).toBe('normal');
    expect(daily).toMatchObject({ date: '2026-12-18', challenge: { id: 'daily-2026-12-18' } });
    const game = await page.evaluate(() => window.djGame!.getSnapshot()!);
    expect(game.mode).toBe('dailyChallenge');
    expect(game.seed).toBe(daily!.seed);
    expect(game.challenge).toMatchObject({ id: 'daily-2026-12-18', status: 'running' });

    // Both Tracks load onto the Decks, the first on the left, as the menu listed them.
    await expect
      .poll(() => snapshot(page).then((s) => [s.decks.left.track?.fileName ?? null, s.decks.right.track?.fileName ?? null]), { timeout: 30_000 })
      .toEqual([expect.stringContaining('DJ Experience – '), expect.stringContaining('DJ Experience – ')]);
    const { decks } = await snapshot(page);
    expect(decks.left.track!.fileName).not.toBe(decks.right.track!.fileName);
    // Each Deck's Track is the one the date picked, fetched from the bundled Tracks.
    for (const id of daily!.tracks) expect(requests.some((url) => url.includes(`/tracks/${id}.`))).toBe(true);
    await expect(panel(page)).toHaveCount(0);

    // The HUD shows it as the Daily Challenge, with its goal.
    const hud = page.getByRole('region', { name: 'Daily Challenge', exact: true });
    await expect(hud).toContainText(daily!.challenge.name);

    // Ending the Set saves its Score as the best for the date.
    await page.evaluate(() => window.djGame!.endSet());
    const summary = page.getByRole('dialog', { name: 'Set Summary' });
    const best = summary.getByRole('region', { name: 'Daily Challenge best' });
    await expect(best).toContainText('Best Score today');
    await expect(best).toContainText('Your first today');
    await expect(best).toContainText('There’s no global ranking');
    const score = (await setState(page)).summary!.score;
    expect((await setState(page)).summary!.daily).toEqual({ date: '2026-12-18', score, previousBest: null, best: score, newBest: true });
    expect(await page.evaluate(() => window.djProgress!.get().dailyBests)).toEqual({ '2026-12-18': score });

    // Back on the menu, today's best shows, and it survives a reload.
    await summary.getByRole('button', { name: 'Back to the menu' }).click();
    await expect(panel(page).getByTestId('daily-best')).toHaveText(`Your best Score today: ${score}`);
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            new Promise<unknown>((resolve) => {
              const open = indexedDB.open('dj-experience');
              open.addEventListener('success', () => {
                const get = open.result.transaction('progress', 'readonly').objectStore('progress').get('dailyBests');
                get.addEventListener('success', () => {
                  resolve((get.result as { value?: unknown } | undefined)?.value);
                  open.result.close();
                });
              });
            }),
        ),
      )
      .toEqual({ '2026-12-18': score });
    await page.reload();
    await page.getByRole('group', { name: 'Mode' }).getByRole('radio', { name: /^Daily Challenge/ }).check();
    await expect(panel(page).getByTestId('daily-best')).toHaveText(`Your best Score today: ${score}`);

    // No global ranking: nothing about the Set was sent anywhere but this site.
    // Chromium lists requests that the page's own policy blocked, though they never leave the browser (ADR-0063).
    const { origin } = new URL(page.url());
    const sent = elsewhere.filter((request) => request.failure()?.errorText !== 'csp').map((request) => `${request.method()} ${request.url()}`);
    expect(sent.filter((request) => !/^\w+ (data|blob):/.test(request) && !request.includes(` ${origin}/`))).toEqual([]);
  });

  test('is the same for every player on the same date, and different on another date', async ({ browser }) => {
    test.setTimeout(90_000);
    const first = await dailyOn(browser, '2026-12-18');
    const second = await dailyOn(browser, '2026-12-18');
    expect(second.daily).toEqual(first.daily);
    expect(second.seed).toBe(first.seed);
    expect(second.shown).toBe(first.shown);

    const tomorrow = await dailyOn(browser, '2026-12-19');
    expect(tomorrow.daily.date).toBe('2026-12-19');
    expect(tomorrow.seed).not.toBe(first.seed);
    expect({ tracks: tomorrow.daily.tracks, challenge: tomorrow.daily.challenge.name }).not.toEqual({ tracks: first.daily.tracks, challenge: first.daily.challenge.name });
  });
});
