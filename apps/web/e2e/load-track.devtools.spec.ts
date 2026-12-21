import { expect, test } from '@playwright/test';
import { browserFixture, snapshot, startWithDebugPanel } from './helpers.ts';

test.describe('loading a local file into a Deck', () => {
  test('picks a file into the left Deck and drops one onto the right Deck, with no uploads', async ({ page }) => {
    const left = await browserFixture('constant-120');
    const right = await browserFixture('constant-128');
    await startWithDebugPanel(page);

    const requests: string[] = [];
    page.on('request', (request) => requests.push(`${request.method()} ${request.url()}`));

    await page.getByLabel('Choose a file for the Left Deck').setInputFiles({ name: left.fileName, mimeType: 'audio/wav', buffer: left.bytes });
    const leftDeck = page.getByRole('region', { name: 'Left Deck' });
    await expect(leftDeck.getByTestId('track-name')).toHaveText(left.fileName);
    await expect(leftDeck.getByText(`/ 0:16.5`)).toBeVisible();

    await page.evaluate(
      ({ base64, fileName }) => {
        const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
        const transfer = new DataTransfer();
        transfer.items.add(new File([bytes], fileName, { type: 'audio/wav' }));
        const target = document.querySelector('[data-deck="right"]')!;
        target.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: transfer }));
        target.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: transfer }));
      },
      { base64: right.base64, fileName: right.fileName },
    );
    const rightDeck = page.getByRole('region', { name: 'Right Deck' });
    await expect(rightDeck.getByTestId('track-name')).toHaveText(right.fileName);

    const { decks } = await snapshot(page);
    // An untagged WAV: no Genre or Key, which come only from tags (ADR-0021).
    expect(decks.left.track).toEqual({
      fileName: left.fileName,
      // WebKit on Linux decodes to a few samples' worth of rounding.
      durationSeconds: expect.closeTo(left.truth.durationSeconds, 3),
      tags: { title: null, artist: null, genre: null, key: null },
      // The SHA-256 of the file's bytes (ADR-0018).
      trackId: expect.stringMatching(/^[0-9a-f]{64}$/),
    });
    expect(decks.right.track?.durationSeconds).toBeCloseTo(right.truth.durationSeconds, 3);
    // Decoding happens in the browser: loading made no network requests at all.
    expect(requests).toEqual([]);
  });

  test('a file that is not audio shows a clear error and keeps the previous Track', async ({ page }) => {
    const fixture = await browserFixture('constant-120');
    await startWithDebugPanel(page);
    const input = page.getByLabel('Choose a file for the Left Deck');
    await input.setInputFiles({ name: fixture.fileName, mimeType: 'audio/wav', buffer: fixture.bytes });
    const deck = page.getByRole('region', { name: 'Left Deck' });
    await expect(deck.getByTestId('track-name')).toHaveText(fixture.fileName);

    await input.setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('not audio at all') });
    await expect(deck.getByRole('alert')).toHaveText("“notes.txt” isn't an audio format this browser can play. Try an MP3, WAV, AAC or FLAC file.");
    await expect(deck.getByTestId('track-name')).toHaveText(fixture.fileName);

    await input.setInputFiles({ name: 'broken.mp3', mimeType: 'audio/mpeg', buffer: Buffer.from([0xff, 0xfb, 0x90, 0x00, 1, 2, 3, 4]) });
    await expect(deck.getByRole('alert')).toContainText('“broken.mp3” couldn\'t be decoded');
    await expect(deck.getByTestId('track-name')).toHaveText(fixture.fileName);
  });
});
