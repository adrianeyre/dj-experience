import { readFile } from 'node:fs/promises';
import { expect, test, type Download, type Page } from '@playwright/test';
import { browserFixture, drawEveryFrame, loadThroughEngine, send, snapshot, startTheNight, waitForAudio } from './helpers.ts';

/**
 * Recording and capture (#108): record a Set and download it with its
 * Tracklist (#112), and keep Highlight Clips of big Drops to download after
 * the Set (#114).
 */

const recordingHud = (page: Page) => page.getByRole('region', { name: 'Recording' });
const captureState = (page: Page) => page.evaluate(() => window.djCapture!.getState());

/** Opens the recorder, which is folded away in the Booth's corner. */
async function openRecorder(page: Page) {
  const hud = recordingHud(page);
  await hud.getByRole('button', { name: /^Record/ }).click();
  await expect(hud.getByRole('button', { name: 'Fold the recorder away' })).toBeVisible();
  return hud;
}

async function saved(download: Download): Promise<Buffer> {
  const path = await download.path();
  return readFile(path);
}

/** Starts the night and plays a fixture on the left Deck, so the master has music on it. */
async function playSomething(page: Page): Promise<string> {
  await startTheNight(page);
  await expect.poll(() => page.evaluate(() => window.djGame!.getSet().phase)).toBe('playing');
  const fixture = await browserFixture('constant-128');
  await loadThroughEngine(page, 'left', fixture);
  await send(page, { type: 'deck.play', deck: 'left' });
  await expect.poll(() => snapshot(page).then((s) => s.decks.left.playing)).toBe(true);
  return fixture.fileName;
}

/** The loudest sample in a 16-bit PCM WAV, from 0 to 1. */
function wavPeak(bytes: Buffer): number {
  let peak = 0;
  for (let offset = 44; offset + 1 < bytes.length; offset += 2) peak = Math.max(peak, Math.abs(bytes.readInt16LE(offset)) / 32768);
  return peak;
}

test.describe('recording a Set', () => {
  test('records the master as WAV and downloads it with a Tracklist', async ({ page }) => {
    const track = await playSomething(page);
    const hud = await openRecorder(page);
    await hud.getByRole('radio', { name: /WAV/ }).check();
    await hud.getByRole('button', { name: 'Record the Set' }).click();
    await expect(hud.getByRole('status')).toContainText('Recording');
    await waitForAudio(page, 1.5);
    await hud.getByRole('button', { name: 'Stop recording' }).click();

    const files = hud.getByRole('list', { name: 'Recordings this Set' });
    await expect(files.getByRole('listitem')).toHaveCount(1);
    await expect(files).toContainText('WAV');

    const [recording] = await Promise.all([page.waitForEvent('download'), files.getByRole('button', { name: 'Download the recording' }).click()]);
    expect(recording.suggestedFilename()).toMatch(/^dj-experience-set-.+\.wav$/);
    const wav = await saved(recording);
    expect(wav.subarray(0, 4).toString('ascii')).toBe('RIFF');
    expect(wav.subarray(8, 12).toString('ascii')).toBe('WAVE');
    const sampleRate = wav.readUInt32LE(24);
    // At least a second of stereo 16-bit audio, and the music is in it.
    expect(wav.length - 44).toBeGreaterThan(sampleRate * 4);
    expect(wavPeak(wav)).toBeGreaterThan(0.05);

    const [tracklist] = await Promise.all([page.waitForEvent('download'), files.getByRole('button', { name: 'Download the Tracklist' }).click()]);
    expect(tracklist.suggestedFilename()).toMatch(/-tracklist\.txt$/);
    const text = (await saved(tracklist)).toString('utf8');
    expect(text).toContain('Tracklist');
    expect(text).toContain(`01. [0:00] ${track}`);
  });

  test('records in the browser’s compressed format by default, and the Set Summary keeps the recording', async ({ page }) => {
    await playSomething(page);
    const hud = await openRecorder(page);
    const compressed = hud.getByRole('radio', { name: /Compressed/ });
    test.skip(await compressed.isDisabled(), 'This browser has no MediaRecorder audio format; WAV covers it');
    await expect(compressed).toBeChecked();
    await hud.getByRole('button', { name: 'Record the Set' }).click();
    // Folded away, the recorder still shows the recording and can stop it.
    await hud.getByRole('button', { name: 'Fold the recorder away' }).click();
    await expect(hud.getByRole('status')).toContainText('Recording');
    await expect(hud.getByRole('button', { name: 'Stop recording' })).toBeVisible();
    await waitForAudio(page, 1.5);
    // Ending the Set stops the recording; it's on the Set Summary.
    await page.getByRole('button', { name: 'End the Set' }).click();
    const summary = page.getByRole('dialog', { name: 'Set Summary' });
    const files = summary.getByRole('list', { name: 'Recordings' });
    await expect(files.getByRole('listitem')).toHaveCount(1);
    const [download] = await Promise.all([page.waitForEvent('download'), files.getByRole('button', { name: 'Download the recording' }).click()]);
    expect(download.suggestedFilename()).toMatch(/\.(webm|m4a|ogg)$/);
    expect((await saved(download)).length).toBeGreaterThan(1000);
    expect((await captureState(page)).recording).toBeNull();

    // A new Set starts with nothing recorded.
    await summary.getByRole('button', { name: 'Play again' }).click();
    await expect.poll(() => captureState(page).then((state) => state.recordings.length)).toBe(0);
  });
});

test.describe('Highlight Clips', () => {
  test('a Drop landing at high Crowd Energy keeps a clip, downloadable after the Set', async ({ page }) => {
    // A clip needs pictures from the start, and drawing them all on CI's CPU is slow.
    test.slow();
    await drawEveryFrame(page);
    await startTheNight(page);
    await expect.poll(() => page.evaluate(() => window.djGame!.getSet().phase)).toBe('playing');
    const state = await captureState(page);
    test.skip(state.highlights === 'unsupported', 'This browser can’t record the 3D view');
    await expect.poll(() => captureState(page).then((s) => s.highlights)).toBe('on');

    const fixture = await browserFixture('drop-128');
    await loadThroughEngine(page, 'left', fixture);
    await expect.poll(() => snapshot(page).then((s) => s.decks.left.drops.length), { timeout: 20_000 }).toBe(1);
    const [drop] = (await snapshot(page)).decks.left.drops;
    await page.evaluate(() => window.djGame!.send({ type: 'game.setCrowdEnergy', value: 95 }));
    await send(page, { type: 'deck.seek', deck: 'left', seconds: drop! - 1 });
    await send(page, { type: 'deck.play', deck: 'left' });

    await expect.poll(() => captureState(page).then((s) => s.clips.length), { timeout: 20_000 }).toBe(1);
    await expect(await openRecorder(page)).toContainText('Highlight Clips kept: 1');
    const [clip] = (await captureState(page)).clips;
    expect(clip!.label).toMatch(/^Drop at \d+:\d\d · drop-128\.wav$/);
    expect(clip!.seconds).toBeGreaterThan(1);
    // The clip is video of the 3D view with the music on it.
    const contents = await page.evaluate(async () => {
      const { blob } = window.djCapture!.getState().clips[0]!;
      const url = URL.createObjectURL(blob);
      const video = document.createElement('video');
      video.muted = true;
      video.src = url;
      await new Promise((resolve, reject) => {
        video.addEventListener('loadedmetadata', resolve);
        video.addEventListener('error', reject);
      });
      const audio = await new OfflineAudioContext(2, 1, 44_100).decodeAudioData(await blob.arrayBuffer());
      const samples = audio.getChannelData(0);
      let peak = 0;
      for (const sample of samples) peak = Math.max(peak, Math.abs(sample));
      URL.revokeObjectURL(url);
      return { width: video.videoWidth, height: video.videoHeight, audioSeconds: audio.duration, peak };
    });
    expect(contents.width).toBeGreaterThan(100);
    expect(contents.height).toBeGreaterThan(100);
    expect(contents.audioSeconds).toBeGreaterThan(1);
    expect(contents.peak).toBeGreaterThan(0.05);

    await page.getByRole('button', { name: 'End the Set' }).click();
    const clips = page.getByRole('dialog', { name: 'Set Summary' }).getByRole('list', { name: 'Highlight Clips' });
    await expect(clips.getByRole('listitem')).toHaveCount(1);
    const [download] = await Promise.all([page.waitForEvent('download'), clips.getByRole('button', { name: 'Download the clip' }).click()]);
    expect(download.suggestedFilename()).toMatch(/-highlight-1-drop-at-\d+-\d\d\.(webm|mp4)$/);
    expect((await saved(download)).length).toBeGreaterThan(1000);
  });

  test('can be turned off in the settings', async ({ page }) => {
    await startTheNight(page);
    await page.getByRole('button', { name: 'Settings' }).click();
    await page.getByRole('checkbox', { name: 'Highlight Clips' }).uncheck();
    await expect.poll(() => captureState(page).then((s) => s.highlights)).toBe('off');
    await page.getByRole('button', { name: 'Settings' }).click();
    await expect(await openRecorder(page)).toContainText('Highlight Clips are off in the settings.');
  });
});
