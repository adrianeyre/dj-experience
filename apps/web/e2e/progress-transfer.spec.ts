import { readFile } from 'node:fs/promises';
import { expect, test, type Page, type TestInfo } from '@playwright/test';

/**
 * Progress portability (#85, #91, ADR-0020, ADR-0044): export Progress to a
 * JSON file, clear the browser's data, and import it again, here or in
 * another browser. Older files are migrated; newer ones are refused. Export
 * and import are on the Settings page; XP shows on the "Start the night" screen.
 */

const progress = (page: Page) => page.evaluate(() => window.djProgress!.get());
const panel = (page: Page) => page.getByRole('region', { name: 'Progress' });
const replaceDialog = (page: Page) => page.getByRole('dialog', { name: 'Replace your progress?' });
const importInput = (page: Page) => page.getByTestId('import-progress-file');

/** A progress record as saved in IndexedDB. */
const savedProgress = (page: Page, key: string) =>
  page.evaluate(
    (progressKey) =>
      new Promise<unknown>((resolve) => {
        const open = indexedDB.open('dj-experience');
        open.addEventListener('success', () => {
          const get = open.result.transaction('progress', 'readonly').objectStore('progress').get(progressKey);
          get.addEventListener('success', () => {
            resolve(get.result as unknown);
            open.result.close();
          });
        });
      }),
    key,
  );

/** Opens the Settings page, where Progress is exported and imported. */
async function toSettings(page: Page): Promise<void> {
  await page.goto('/app/#/settings');
  await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
}

/** Goes back from the Settings page to the "Start the night" screen, where the XP shows. */
async function toBooth(page: Page): Promise<void> {
  await page.getByRole('link', { name: 'Back to the Booth' }).click();
  await expect(page.getByTestId('career-xp')).toBeVisible();
}

/** Saves progress records straight into IndexedDB, as an earlier visit would have, then reloads to read them. */
async function seedProgress(page: Page, values: Record<string, unknown>, schemaVersion = 2): Promise<void> {
  await page.goto('/app/');
  await expect(panel(page)).toBeVisible();
  await page.evaluate(
    ({ entries, version }) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('dj-experience');
        open.addEventListener('success', () => {
          const transaction = open.result.transaction('progress', 'readwrite');
          for (const [key, value] of entries) transaction.objectStore('progress').put({ key, schemaVersion: version, value });
          transaction.addEventListener('complete', () => {
            open.result.close();
            resolve();
          });
          transaction.addEventListener('error', () => reject(transaction.error));
        });
      }),
    { entries: Object.entries(values), version: schemaVersion },
  );
  await page.reload();
}

/** Clears the site's saved data, as the player clearing their browser data would. */
async function clearBrowserData(page: Page): Promise<void> {
  // Away from the app first, so nothing holds the database open.
  await page.goto('/favicon.svg');
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const request = indexedDB.deleteDatabase('dj-experience');
        request.addEventListener('success', () => resolve());
        request.addEventListener('error', () => reject(request.error));
      }),
  );
  await page.goto('/app/');
}

/** Chooses a file to import, and confirms the replacement. */
async function importAndReplace(page: Page, file: string | { name: string; mimeType: string; buffer: Buffer }): Promise<void> {
  await importInput(page).setInputFiles(file);
  const dialog = replaceDialog(page);
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Replace my progress' }).click();
  await expect(dialog).toBeHidden();
  await expect(panel(page).getByRole('status')).toHaveText('Progress imported.');
}

const progressFile = (schemaVersion: number, values: Record<string, unknown>) => ({
  name: 'dj-experience-progress.json',
  mimeType: 'application/json',
  buffer: Buffer.from(JSON.stringify({ app: 'dj-experience', kind: 'progress', schemaVersion, exportedAt: '2026-12-01T10:00:00.000Z', progress: values })),
});

const played = { xp: 640, setsPlayed: 2, unlocks: ['neon-booth-trim', 'house-party'], reputation: { club: 14 }, achievements: { 'first-transition': '2026-12-18' }, dailyBests: { '2026-12-18': 512 } };

/** Exports progress, checks the download is a JSON file with its schemaVersion, and returns where it was saved. */
async function exportFile(page: Page, testInfo: TestInfo): Promise<string> {
  const downloading = page.waitForEvent('download');
  await panel(page).getByRole('button', { name: 'Export progress' }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toMatch(/^dj-experience-progress-\d{4}-\d{2}-\d{2}\.json$/);
  const file = testInfo.outputPath(download.suggestedFilename());
  await download.saveAs(file);
  const exported = JSON.parse(await readFile(file, 'utf8')) as Record<string, unknown>;
  expect(exported).toMatchObject({ app: 'dj-experience', kind: 'progress', schemaVersion: 3, progress: played });
  expect(exported['exportedAt']).toEqual(expect.any(String));
  // The saved Booth, with each Sampler Model unit's kit and pattern, goes too (#185).
  expect((exported['progress'] as Record<string, unknown>)['booth']).toMatchObject({ choice: { mixer: expect.any(String) }, units: { left: { kit: expect.any(String) }, right: { kit: expect.any(String) } } });
  return file;
}

test.describe('Progress portability', () => {
  test('export, clear the browser data and import: the progress comes back', async ({ page }, testInfo) => {
    await seedProgress(page, played);
    await expect(page.getByTestId('career-xp')).toHaveText('640');
    await toSettings(page);
    await expect(panel(page)).toContainText('Export it to keep a copy, or to carry on in another browser');
    const file = await exportFile(page, testInfo);

    // Clearing the browser's data resets progress.
    await clearBrowserData(page);
    await expect(page.getByTestId('career-xp')).toHaveText('0');

    // Importing asks first, showing both, then replaces progress and saves it.
    await toSettings(page);
    await importInput(page).setInputFiles(file);
    const dialog = replaceDialog(page);
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('region', { name: 'Your progress now' })).toContainText(/XP\s*0/);
    await expect(dialog.getByRole('region', { name: 'Progress in the file' })).toContainText(/XP\s*640/);
    await expect(dialog.getByRole('region', { name: 'Progress in the file' })).toContainText(/Achievements\s*1 of 17/);
    await dialog.getByRole('button', { name: 'Replace my progress' }).click();
    await expect(dialog).toBeHidden();
    await toBooth(page);
    await expect(page.getByTestId('career-xp')).toHaveText('640');
    await expect.poll(() => savedProgress(page, 'xp')).toEqual({ key: 'xp', schemaVersion: 3, value: 640 });
    await expect.poll(() => savedProgress(page, 'dailyBests')).toEqual({ key: 'dailyBests', schemaVersion: 3, value: played.dailyBests });

    await page.reload();
    await expect(page.getByTestId('career-xp')).toHaveText('640');
    expect(await progress(page)).toEqual(played);
    await page.goto('/app/#/achievements');
    await expect(page.locator('[data-achievement="first-transition"]')).toContainText('Unlocked 18 Dec 2026');
  });

  test('progress moves to another browser by file', async ({ page, browser }, testInfo) => {
    await seedProgress(page, played);
    await expect(page.getByTestId('career-xp')).toHaveText('640');
    await toSettings(page);
    const file = await exportFile(page, testInfo);

    // Another browser, with nothing saved, picks up the same progress from the file.
    const { baseURL } = testInfo.project.use;
    const other = await browser.newContext(baseURL ? { baseURL } : {});
    try {
      const otherPage = await other.newPage();
      await otherPage.goto('/app/');
      await expect(otherPage.getByTestId('career-xp')).toHaveText('0');
      await toSettings(otherPage);
      await importAndReplace(otherPage, file);
      await toBooth(otherPage);
      await expect(otherPage.getByTestId('career-xp')).toHaveText('640');
      await otherPage.reload();
      await expect(otherPage.getByTestId('career-xp')).toHaveText('640');
      expect(await progress(otherPage)).toEqual(played);
    } finally {
      await other.close();
    }
  });

  test('a file from schema 1 is migrated as it imports', async ({ page }) => {
    await toSettings(page);
    const unlockedAt = '2026-12-18T12:00:00.000Z';
    await importAndReplace(page, progressFile(1, { ...played, achievements: { 'first-transition': unlockedAt } }));
    await toBooth(page);
    await expect(page.getByTestId('career-xp')).toHaveText('640');
    // The Achievement's ISO timestamp became the date in this browser's calendar.
    const localDate = await page.evaluate((at) => {
      const date = new Date(at);
      return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    }, unlockedAt);
    expect((await progress(page)).achievements).toEqual({ 'first-transition': localDate });
    await expect.poll(() => savedProgress(page, 'achievements')).toEqual({ key: 'achievements', schemaVersion: 3, value: { 'first-transition': localDate } });
  });

  test('a file from a newer version of the app is refused with a clear message, and progress is unchanged', async ({ page }) => {
    await seedProgress(page, { xp: 100 });
    await expect(page.getByTestId('career-xp')).toHaveText('100');
    await toSettings(page);
    await importInput(page).setInputFiles(progressFile(4, { ...played, xp: 9999 }));
    await expect(panel(page).getByRole('alert')).toHaveText(
      "That progress file was exported from a newer version of DJ Experience (schema 4), and this version reads up to schema 3. Reload the page to get the latest version, then import it again. Your progress hasn't changed.",
    );
    await expect(replaceDialog(page)).toHaveCount(0);
    await toBooth(page);
    await expect(page.getByTestId('career-xp')).toHaveText('100');
  });

  test('a file that is not a progress file is refused', async ({ page }) => {
    await toSettings(page);
    await importInput(page).setInputFiles({ name: 'notes.json', mimeType: 'application/json', buffer: Buffer.from('{"hello":"world"}') });
    await expect(panel(page).getByRole('alert')).toHaveText("That file isn't a DJ Experience progress file. Choose a file made with Export progress.");
    await expect(replaceDialog(page)).toHaveCount(0);
  });

  test('keeping progress at the confirmation leaves it as it was', async ({ page }) => {
    await seedProgress(page, { xp: 100 });
    await toSettings(page);
    await importInput(page).setInputFiles(progressFile(2, { ...played, xp: 9999 }));
    const dialog = replaceDialog(page);
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Keep my progress' }).click();
    await expect(dialog).toBeHidden();
    await expect(panel(page).getByRole('status')).toHaveText("Import cancelled. Your progress hasn't changed.");
    await toBooth(page);
    await expect(page.getByTestId('career-xp')).toHaveText('100');
    await page.reload();
    await expect(page.getByTestId('career-xp')).toHaveText('100');
  });
});
