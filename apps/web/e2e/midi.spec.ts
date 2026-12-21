import { expect, test, type Locator, type Page } from '@playwright/test';
import { browserFixture, loadThroughEngine, snapshot } from './helpers.ts';

/**
 * Web MIDI (#115, PRD §3.7): a fake controller stands in for the browser's
 * Web MIDI, so the test runs in every browser. It's detected, a control is
 * learned on the mapping screen, and its messages then work the Booth.
 */

declare global {
  interface Window {
    /** The fake controller: sends MIDI bytes as if from a hardware controller. */
    fakeMidi?: { send(data: number[]): void };
  }
}

/** Installs a fake `navigator.requestMIDIAccess` with one controller, "Test Controller". */
async function fakeWebMidi(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const messageListeners: ((event: { data: Uint8Array }) => void)[] = [];
    const input = {
      id: 'test-1',
      name: 'Test Controller',
      state: 'connected',
      addEventListener: (_type: string, listener: (event: { data: Uint8Array }) => void) => messageListeners.push(listener),
    };
    const access = {
      inputs: new Map([[input.id, input]]),
      addEventListener: () => {},
    };
    Object.defineProperty(navigator, 'requestMIDIAccess', { configurable: true, value: () => Promise.resolve(access) });
    window.fakeMidi = { send: (data) => messageListeners.forEach((listener) => listener({ data: Uint8Array.from(data) })) };
  });
}

/** The mapping table's row for a control, by its name. */
const row = (screen: Locator, name: string) => screen.getByRole('row').filter({ has: screen.page().getByRole('rowheader', { name, exact: true }) });

async function openMappingScreen(page: Page) {
  // From the keyboard: the "Start the night" menu covers the Booth, but Settings stays reachable.
  await page.getByRole('button', { name: 'Settings' }).press('Enter');
  await page.getByRole('button', { name: 'MIDI mapping…' }).press('Enter');
  const screen = page.getByRole('dialog', { name: 'MIDI mapping' });
  await expect(screen).toBeVisible();
  return screen;
}

test.describe('Web MIDI (#115)', () => {
  test('detects a controller, learns a mapping that is saved, and plays the Deck from it', async ({ page }) => {
    await fakeWebMidi(page);
    await page.goto('/app/#/booth');
    await page.getByRole('button', { name: 'Start the night' }).click();
    await expect.poll(() => snapshot(page).then((s) => s.audio)).toBe('running');
    await loadThroughEngine(page, 'left', await browserFixture('constant-120'));

    const screen = await openMappingScreen(page);
    await screen.getByRole('button', { name: 'Connect a MIDI controller' }).click();
    await expect(screen.getByText('Connected: Test Controller.')).toBeVisible();

    // Learn the Left Deck's Play/pause from the controller's note 11.
    await screen.getByRole('button', { name: 'Learn Play/pause' }).click();
    await expect(row(screen, 'Play/pause')).toContainText('Listening');
    await page.evaluate(() => window.fakeMidi!.send([0x90, 0x0b, 0x7f]));
    await expect(row(screen, 'Play/pause')).toContainText('Note 11 (channel 1)');
    // Learning didn't play the Deck.
    expect((await snapshot(page)).decks.left.playing).toBe(false);
    await page.evaluate(() => window.fakeMidi!.send([0x80, 0x0b, 0x00]));

    // Learn the crossfader from CC 31 on the Mixer's list.
    await screen.getByRole('radio', { name: 'Mixer' }).check();
    await screen.getByRole('button', { name: 'Learn Crossfader' }).click();
    await page.evaluate(() => window.fakeMidi!.send([0xb6, 0x1f, 0x40]));
    await expect(row(screen, 'Crossfader')).toContainText('CC 31 (channel 7)');
    await screen.getByRole('button', { name: 'Close' }).click();

    // The mapping works the Booth: note 11 plays, CC 31 moves the crossfader.
    await page.evaluate(() => window.fakeMidi!.send([0x90, 0x0b, 0x7f]));
    await expect.poll(() => snapshot(page).then((s) => s.decks.left.playing)).toBe(true);
    await page.evaluate(() => window.fakeMidi!.send([0xb6, 0x1f, 0x7f]));
    await expect.poll(() => snapshot(page).then((s) => s.mixer.crossfader.position)).toBe(1);

    // After a reload the mapping is still there and MIDI reconnects by itself.
    await page.reload();
    const again = await openMappingScreen(page);
    await expect(again.getByText('Connected: Test Controller.')).toBeVisible();
    await expect(row(again, 'Play/pause')).toContainText('Note 11 (channel 1)');
  });

  test('says when the browser has no Web MIDI', async ({ page }) => {
    await page.addInitScript(() => Object.defineProperty(navigator, 'requestMIDIAccess', { configurable: true, value: undefined }));
    await page.goto('/app/#/booth');
    const screen = await openMappingScreen(page);
    await expect(screen.getByText("This browser doesn't support Web MIDI", { exact: false })).toBeVisible();
  });
});
