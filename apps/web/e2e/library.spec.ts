import { expect, test, type Locator, type Page } from '@playwright/test';
import type { DeckId, EngineEvent } from '@dj-experience/audio-engine';
import { boothSettled, type BrowserFixture, browserFixture, choose, snapshot } from './helpers.ts';

// Wide enough that the HUD's buttons stay clear of the Booth's controls.
test.use({ viewport: { width: 1600, height: 1000 } });

/**
 * The Library (#83): Tracks the player loads are kept on the device by
 * TrackId with their analysis (#87), as a file handle on Chromium and the
 * file's Blob elsewhere (#88), and browsed, searched, sorted and edited from
 * the Track picker a Deck's LOAD button opens (#89).
 */

const DECK_NAMES: Record<DeckId, string> = { left: 'Left Deck', right: 'Right Deck' };

declare global {
  interface Window {
    /** The file the stubbed `showOpenFilePicker` hands back next. */
    djPick?: { name: string; base64: string };
    /** Whether each TrackAnalysed event came from the cache. */
    djAnalysed?: boolean[];
  }
}

/**
 * Chromium has the File System Access API, but Playwright can't drive its
 * picker. The stub writes the chosen file into the origin private file system
 * and returns that file's real `FileSystemFileHandle`, which IndexedDB stores
 * like any other handle.
 */
async function stubFilePicker(page: Page, browserName: string): Promise<void> {
  if (browserName !== 'chromium') return;
  await page.addInitScript(() => {
    window.showOpenFilePicker = async () => {
      const pick = window.djPick!;
      const root = await navigator.storage.getDirectory();
      const handle = await root.getFileHandle(pick.name, { create: true });
      const writable = await handle.createWritable();
      await writable.write(Uint8Array.from(atob(pick.base64), (c) => c.charCodeAt(0)));
      await writable.close();
      return [handle];
    };
  });
}

declare global {
  interface Window {
    showOpenFilePicker?: () => Promise<FileSystemFileHandle[]>;
  }
}

async function openBooth(page: Page): Promise<void> {
  await page.goto('/app/#/booth');
  await expect.poll(() => page.evaluate(() => window.djBooth?.controls().length ?? 0)).toBeGreaterThan(60);
  await page.getByRole('button', { name: 'Start the night' }).click();
  await expect.poll(() => snapshot(page).then((s) => s.audio)).toBe('running');
  await boothSettled(page);
  // Muted browsers still render audio; keep the master low anyway.
  await page.evaluate(() => window.djEngine!.send({ type: 'mixer.setMasterLevel', level: 0.2 }));
  await page.evaluate(() => {
    window.djAnalysed = [];
    window.djEngine!.subscribe((event: EngineEvent) => {
      if (event.type === 'TrackAnalysed') window.djAnalysed!.push(event.cached === true);
    });
  });
}

/** Presses a control on the 3D Booth, as a player would. */
async function press(page: Page, key: string): Promise<void> {
  const at = await page.evaluate((control) => window.djBooth!.screenPoint(control), key);
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.mouse.up();
}

async function openPicker(page: Page, deck: DeckId): Promise<Locator> {
  await press(page, `${deck}/load`);
  const picker = page.getByRole('dialog', { name: `Load a Track onto the ${DECK_NAMES[deck]}` });
  await expect(picker).toBeVisible();
  return picker;
}

/** Chooses one of the player's own files from the Track picker: the file picker on Chromium, a file input elsewhere. */
async function chooseOwnFile(page: Page, browserName: string, deck: DeckId, fixture: BrowserFixture): Promise<void> {
  const picker = await openPicker(page, deck);
  if (browserName === 'chromium') {
    await page.evaluate((pick) => (window.djPick = pick), { name: fixture.fileName, base64: fixture.base64 });
    await picker.getByRole('button', { name: 'Choose your own file…' }).click();
  } else {
    const chooser = page.waitForEvent('filechooser');
    await picker.getByRole('button', { name: 'Choose your own file…' }).click();
    await (await chooser).setFiles({ name: fixture.fileName, mimeType: 'audio/wav', buffer: fixture.bytes });
  }
  await expect.poll(() => snapshot(page).then((s) => s.decks[deck].track?.fileName), { timeout: 20_000 }).toBe(fixture.fileName);
  await expect.poll(() => snapshot(page).then((s) => s.decks[deck].analysis), { timeout: 20_000 }).toBe('ready');
}

/** Waits until the Library has the Deck's Track, with its analysis saved. Returns its TrackId. */
async function savedInLibrary(page: Page, deck: DeckId): Promise<string> {
  const trackId = (await snapshot(page)).decks[deck].track?.trackId;
  expect(trackId).toMatch(/^[0-9a-f]{64}$/);
  await expect.poll(() => page.evaluate((id) => window.djLibrary!.get(id)?.bpm ?? null, trackId!)).not.toBeNull();
  await expect.poll(() => page.evaluate((id) => window.djLibrary!.analysis(id).then((analysis) => analysis !== null), trackId!)).toBe(true);
  return trackId!;
}

function libraryRow(picker: Locator, title: RegExp | string): Locator {
  return picker.getByRole('table', { name: 'Your Library' }).getByRole('row', { name: title });
}

test.describe('the Library (#83)', () => {
  test('a Track from your own files reloads from the Library and plays, without being analysed again (#88)', async ({ page, browserName }) => {
    const fixture = await browserFixture('constant-124');
    await stubFilePicker(page, browserName);
    await openBooth(page);
    await chooseOwnFile(page, browserName, 'left', fixture);
    const trackId = await savedInLibrary(page, 'left');
    // Chromium keeps the file's handle; other browsers keep the file itself.
    const entries = await page.evaluate(() => window.djLibrary!.entries().map((entry) => ({ trackId: entry.trackId, source: entry.source })));
    expect(entries).toEqual([{ trackId, source: browserName === 'chromium' ? 'handle' : 'blob' }]);
    expect(await page.evaluate(() => window.djAnalysed)).toEqual([false]);

    await page.reload();
    await openBooth(page);
    const picker = await openPicker(page, 'left');
    const row = libraryRow(picker, /constant-124\.wav/);
    await expect(row.getByRole('cell', { name: '124', exact: true })).toBeVisible();
    await row.getByRole('button', { name: 'Load “constant-124.wav” onto the Left Deck' }).click();
    await expect(picker).toBeHidden();
    await expect.poll(() => snapshot(page).then((s) => s.decks.left.analysis), { timeout: 20_000 }).toBe('ready');
    const deck = (await snapshot(page)).decks.left;
    expect(deck.track).toMatchObject({ fileName: fixture.fileName, trackId });
    expect(deck.beatGrid?.bpm).toBeCloseTo(124, 0);
    // Its analysis came from the Library: nothing was analysed this time.
    expect(await page.evaluate(() => window.djAnalysed)).toEqual([true]);

    await press(page, 'left/play');
    await expect.poll(() => snapshot(page).then((s) => s.decks.left.playing)).toBe(true);
    await expect.poll(() => snapshot(page).then((s) => s.decks.left.positionSeconds)).toBeGreaterThan(0.5);
  });

  test('Settings show the storage used and remove a Track from the Library (#88)', async ({ page, browserName }) => {
    const fixture = await browserFixture('constant-128');
    await stubFilePicker(page, browserName);
    await openBooth(page);
    await chooseOwnFile(page, browserName, 'right', fixture);
    const trackId = await savedInLibrary(page, 'right');

    await page.getByRole('button', { name: 'Settings' }).click();
    const settings = page.getByRole('group', { name: 'Settings' });
    await expect(settings.getByText(/^Storage used: (\d|unknown)/)).toBeVisible();
    const list = settings.getByRole('list', { name: 'Tracks in your Library' });
    await expect(list.getByRole('listitem')).toHaveCount(1);
    await settings.getByRole('button', { name: 'Remove “constant-128.wav” from the Library' }).click();
    await expect(settings.getByText('Your Library is empty.', { exact: false })).toBeVisible();
    expect(await page.evaluate(() => window.djLibrary!.entries().length)).toBe(0);

    // Gone after a reload too, once the browser has deleted it.
    await expect.poll(() => page.evaluate((id) => window.djLibrary!.analysis(id), trackId)).toBeNull();
    await page.reload();
    await openBooth(page);
    const picker = await openPicker(page, 'left');
    await expect(picker.getByRole('table', { name: 'Your Library' })).toContainText('Tracks you load from your own files are kept here');
  });

  test('finds a Track by search and loads it, and sorts by BPM, Key and Genre (#89)', async ({ page }) => {
    await openBooth(page);
    const picker = await openPicker(page, 'left');
    const bundled = picker.getByRole('table', { name: 'Bundled Tracks' });
    for (const column of ['Track', 'Genre', 'BPM', 'Key']) await expect(bundled.getByRole('columnheader', { name: column })).toBeVisible();
    const firstTitle = () => bundled.locator('tbody tr').first().locator('.track-picker-title');

    await choose(picker.getByLabel('Sort by'), { label: 'BPM' });
    await expect(firstTitle()).toHaveText('Dusty Crates');
    await choose(picker.getByLabel('Sort by'), { label: 'Key' });
    // Round the Camelot wheel: B♭ minor is 3A, the lowest of the bundled Keys.
    await expect(firstTitle()).toHaveText('Broken Neon');
    await choose(picker.getByLabel('Sort by'), { label: 'Genre' });
    await expect(firstTitle()).toHaveText('Broken Neon');
    await expect(bundled.locator('tbody tr').nth(1).locator('.track-picker-title')).toHaveText('Mirrorball Sunrise');

    await picker.getByLabel('Search').fill('glass');
    await expect(bundled.locator('tbody tr')).toHaveCount(1);
    const row = bundled.getByRole('row', { name: /Glasswing/ });
    await expect(row.getByRole('cell', { name: 'Trance', exact: true })).toBeVisible();
    await expect(row.getByRole('cell', { name: '138', exact: true })).toBeVisible();
    await expect(row.getByRole('cell', { name: 'E minor', exact: true })).toBeVisible();
    await picker.getByLabel('Search').fill('Em');
    await expect(bundled.locator('tbody tr')).toHaveCount(1);
    await picker.getByLabel('Search').fill('techno');
    await expect(bundled.locator('tbody tr')).toHaveCount(2);
    await picker.getByLabel('Search').fill('glass');
    await row.getByRole('button', { name: 'Load “Glasswing” onto the Left Deck' }).click();
    await expect(picker).toBeHidden();
    await expect.poll(() => snapshot(page).then((s) => s.decks.left.track?.fileName), { timeout: 20_000 }).toBe('DJ Experience – Glasswing');
  });

  test('edits a Track’s Genre, Key and Drops and keeps them in the Library (#89)', async ({ page, browserName }) => {
    const fixture = await browserFixture('constant-124');
    await stubFilePicker(page, browserName);
    await openBooth(page);
    await chooseOwnFile(page, browserName, 'left', fixture);
    const trackId = await savedInLibrary(page, 'left');

    let picker = await openPicker(page, 'left');
    await libraryRow(picker, /constant-124\.wav/)
      .getByRole('button', { name: 'Edit “constant-124.wav”' })
      .click();
    let editor = picker.getByRole('region', { name: 'Edit “constant-124.wav”' });
    await choose(editor.getByLabel('Genre'), 'Techno');
    await editor.getByLabel('Key').fill('8A');
    await editor.getByRole('button', { name: 'Add a Drop' }).click();
    await editor.getByLabel('Drop 1, in seconds').fill('8');
    await editor.getByRole('button', { name: 'Save' }).click();
    await expect(editor).toBeHidden();
    const row = libraryRow(picker, /constant-124\.wav/);
    await expect(row.getByRole('cell', { name: 'Techno', exact: true })).toBeVisible();
    await expect(row.getByRole('cell', { name: 'A minor', exact: true })).toBeVisible();
    // The Track is on the Left Deck, so its Drop moves there at once.
    await expect.poll(() => snapshot(page).then((s) => s.decks.left.drops)).toEqual([8]);
    await expect.poll(() => page.evaluate((id) => window.djLibrary!.analysis(id).then((analysis) => analysis?.drops), trackId)).toEqual([8]);

    // After a reload the Library still has them.
    await page.reload();
    await openBooth(page);
    picker = await openPicker(page, 'left');
    await expect(libraryRow(picker, /constant-124\.wav/).getByRole('cell', { name: 'Techno', exact: true })).toBeVisible();
    await libraryRow(picker, /constant-124\.wav/)
      .getByRole('button', { name: 'Edit “constant-124.wav”' })
      .click();
    editor = picker.getByRole('region', { name: 'Edit “constant-124.wav”' });
    await expect(editor.getByLabel('Genre')).toHaveAttribute('data-value', 'Techno');
    await expect(editor.getByLabel('Key')).toHaveValue('A minor');
    await expect(editor.getByLabel('Drop 1, in seconds')).toHaveValue('8');
  });
});
