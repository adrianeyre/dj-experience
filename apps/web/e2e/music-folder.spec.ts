import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import type { EngineEvent } from '@dj-experience/audio-engine';
import { browserFixture, send, snapshot, startTheNight } from './helpers.ts';

/**
 * The Music Folder in the Tracks in this Set panel: the player's own audio
 * files as a tree, dragged onto a Deck; and game mode's view: hiding the HUD,
 * full screen, and Home stopping the music.
 */

declare global {
  interface Window {
    /** The file names of TrackLoading events, by Deck. */
    djLoading?: { deck: string; fileName: string }[];
    showDirectoryPicker?: unknown;
  }
}

/** Records each Track the engine starts loading: whether it finishes doesn't matter here. */
async function watchLoads(page: Page): Promise<void> {
  await page.evaluate(() => {
    window.djLoading = [];
    window.djEngine!.subscribe((event: EngineEvent) => {
      if (event.type === 'TrackLoading') window.djLoading!.push({ deck: event.deck, fileName: event.fileName });
    });
  });
}

const loading = (page: Page) => page.evaluate(() => window.djLoading ?? []);

async function openPanel(page: Page) {
  const panel = page.locator('details.set-tracks');
  if (!(await panel.evaluate((element) => (element as HTMLDetailsElement).open))) await panel.locator('summary').click();
  return panel;
}

test.describe('the Music Folder', () => {
  let folder: string;

  test.beforeEach(async () => {
    // A folder of music on disk: a file at the top, one in a subfolder, and a file that isn't audio.
    const wav = (await browserFixture('constant-128')).bytes;
    folder = await mkdtemp(join(tmpdir(), 'music-folder-'));
    await mkdir(join(folder, 'House'));
    await writeFile(join(folder, 'opener.wav'), wav);
    await writeFile(join(folder, 'House', 'deep.wav'), wav);
    await writeFile(join(folder, 'cover.txt'), 'not audio');
  });

  test.afterEach(async () => {
    await rm(folder, { recursive: true, force: true });
  });

  test('shows a folder of audio files as a tree, and a file dragged onto the Booth loads onto that half’s Deck', async ({ page }) => {
    // Playwright can't drive the directory picker, so every browser uses the folder input here.
    await page.addInitScript(() => delete window.showDirectoryPicker);
    await startTheNight(page);
    await watchLoads(page);
    const panel = await openPanel(page);
    const tree = panel.getByRole('region', { name: 'Music Folder' });
    await tree.getByLabel('Choose a Music Folder').setInputFiles(folder);

    await expect(tree).toContainText('2 audio files');
    await expect(tree).not.toContainText('cover.txt');
    // A folder opens to show its files.
    await expect(tree.locator('[data-path="House/deep.wav"]')).toHaveCount(0);
    await tree.locator('[data-path="House"] > details > summary').click();
    const deep = tree.locator('[data-path="House/deep.wav"]');
    await expect(deep).toBeVisible();

    // Dragged onto the right half of the Booth: the Right Deck.
    const booth = page.locator('section.booth3d');
    const box = (await booth.boundingBox())!;
    await deep.locator('.music-folder-file-name').dragTo(booth, { targetPosition: { x: box.width * 0.75, y: box.height * 0.6 } });
    await expect.poll(() => loading(page)).toEqual([{ deck: 'right', fileName: 'deep.wav' }]);

    // Its L button loads it onto the Left Deck, from the keyboard or a touch screen.
    await tree.getByRole('button', { name: 'Load opener.wav onto the Left Deck' }).click();
    await expect.poll(() => loading(page)).toContainEqual({ deck: 'left', fileName: 'opener.wav' });
  });
});

test.describe('game mode’s view', () => {
  test('U hides every bit of text and every button, and brings them back', async ({ page }) => {
    await startTheNight(page);
    const hud = page.locator('.booth3d-hud');
    await expect(hud).toBeVisible();
    await page.keyboard.press('KeyU');
    await expect(hud).toBeHidden();
    await expect(page.locator('.capture-corner')).toBeHidden();
    await expect(page.locator('section.booth3d')).toHaveAttribute('data-hud', 'hidden');
    // The music still plays from the keyboard, and a faint button brings the HUD back.
    await page.getByRole('button', { name: /Show HUD/ }).click();
    await expect(hud).toBeVisible();
    await page.getByRole('button', { name: /Hide HUD/ }).click();
    await expect(hud).toBeHidden();
    await page.keyboard.press('KeyU');
    await expect(hud).toBeVisible();
  });

  test('goes full screen and back', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'Headless WebKit and Firefox don’t enter full screen');
    await startTheNight(page);
    await page.getByRole('button', { name: /^Full screen/ }).click();
    await expect.poll(() => page.evaluate(() => document.fullscreenElement !== null)).toBe(true);
    await page.getByRole('button', { name: /Exit full screen/ }).click();
    await expect.poll(() => page.evaluate(() => document.fullscreenElement !== null)).toBe(false);
  });

  test('Home stops the music: the Step Sequencers, the Drum Machine and the room fall quiet', async ({ page }) => {
    await startTheNight(page);
    await send(page, { type: 'sampler.setPlaying', sampler: 'left', playing: true });
    await send(page, { type: 'drumMachine.setOn', enabled: true });
    await expect.poll(() => snapshot(page).then((s) => [s.sampler.units.left.playing, s.sampler.drumMachine.on])).toEqual([true, true]);

    await page.getByRole('link', { name: 'Home' }).click();
    await expect(page.getByRole('button', { name: 'Start the night' })).toBeVisible();
    await expect.poll(() => snapshot(page).then((s) => [s.sampler.units.left.playing, s.sampler.drumMachine.on, s.decks.left.playing, s.decks.right.playing])).toEqual([false, false, false, false]);
    await expect.poll(() => page.evaluate(() => window.djVenueAudio!.state())).toMatchObject({ crowdLevel: 0, ambienceLevel: 0 });
  });
});
