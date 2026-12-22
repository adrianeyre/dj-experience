import { expect, test, type Page } from '@playwright/test';
import type { DeckId, EngineEvent } from '@dj-experience/audio-engine';
import { browserFixture, loadThroughEngine, send, snapshot, startWithDebugPanel } from './helpers.ts';

/**
 * Track analysis, sync and beat jump in real browsers (PRD §4.3, §4.7,
 * §12.5). Phase is measured on the audio each Deck actually renders. Runs against
 * the Engine Debug Panel in dev builds (ADR-0032).
 */

/** Taps both Decks' outputs and timestamps their kick onsets on the audio clock. */
async function tapBothDecks(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const source = `
      registerProcessor('analysis-test-tap', class extends AudioWorkletProcessor {
        constructor() { super(); this.lastLoud = -Infinity; this.frame = 0; }
        process(inputs) {
          const samples = inputs[0] && inputs[0][0];
          if (samples) {
            for (let i = 0; i < samples.length; i += 1) {
              if (Math.abs(samples[i]) > 0.2) {
                if (this.frame + i - this.lastLoud > sampleRate * 0.15) this.port.postMessage(currentTime + i / sampleRate);
                this.lastLoud = this.frame + i;
              }
            }
          }
          this.frame += 128;
          return true;
        }
      });`;
    const backend = window.djBackend!;
    const context = backend.context!;
    await context.audioWorklet.addModule(URL.createObjectURL(new Blob([source], { type: 'text/javascript' })));
    const onsets: Record<string, number[]> = { left: [], right: [] };
    for (const deck of ['left', 'right'] as const) {
      const tap = new AudioWorkletNode(context, 'analysis-test-tap', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1] });
      const silent = context.createGain();
      silent.gain.value = 0;
      backend.deckOutput(deck).connect(tap).connect(silent).connect(context.destination);
      tap.port.addEventListener('message', (event: MessageEvent<number>) => onsets[deck]!.push(event.data));
      tap.port.start();
    }
    (window as unknown as { djDeckOnsets: typeof onsets }).djDeckOnsets = onsets;
  });
}

/** Onsets heard on each Deck over the next `seconds`. */
async function onsetsOver(page: Page, seconds: number): Promise<Record<DeckId, number[]>> {
  await page.evaluate(() => {
    const onsets = (window as unknown as { djDeckOnsets: Record<string, number[]> }).djDeckOnsets;
    onsets['left']!.length = 0;
    onsets['right']!.length = 0;
  });
  await page.waitForTimeout(seconds * 1000);
  return page.evaluate(() => {
    const onsets = (window as unknown as { djDeckOnsets: Record<DeckId, number[]> }).djDeckOnsets;
    return { left: [...onsets.left], right: [...onsets.right] };
  });
}

/** The largest gap between a right-Deck kick and the nearest left-Deck kick. */
function worstPhaseGap({ left, right }: Record<DeckId, number[]>): number {
  return Math.max(...right.map((kick) => Math.min(...left.map((other) => Math.abs(other - kick)))));
}

async function waitForAnalysis(page: Page, deck: DeckId): Promise<void> {
  await expect.poll(() => snapshot(page).then((s) => s.decks[deck].analysis), { timeout: 15_000 }).toBe('ready');
}

test.describe('Track analysis', () => {
  test('runs in a Web Worker while the Track plays, and shows the BPM and waveform', async ({ page }) => {
    // Count the Workers the page starts.
    await page.addInitScript(() => {
      const created: string[] = [];
      (window as unknown as { djWorkers: string[] }).djWorkers = created;
      const Original = window.Worker;
      window.Worker = class extends Original {
        constructor(url: string | URL, options?: WorkerOptions) {
          super(url, options);
          created.push(String(url));
        }
      };
    });
    await startWithDebugPanel(page);
    await send(page, { type: 'mixer.setMasterLevel', level: 0 });
    const fixture = await browserFixture('constant-128');
    await loadThroughEngine(page, 'left', fixture);
    await send(page, { type: 'deck.play', deck: 'left' });
    await waitForAnalysis(page, 'left');

    // Playback carries on: the playhead reports playing and keeps moving.
    await expect.poll(() => snapshot(page).then((s) => s.decks.left.playing)).toBe(true);
    await expect.poll(() => snapshot(page).then((s) => s.decks.left.positionSeconds)).toBeGreaterThan(0.5);
    const { left } = (await snapshot(page)).decks;
    expect(left.beatGrid!.bpm).toBeCloseTo(128, 1);
    expect(left.beatGrid!.firstDownbeatSeconds).toBeCloseTo(fixture.truth.firstDownbeatSeconds, 2);
    expect(left.waveform!.overview.peak.length).toBe(1024);
    const deck = page.getByRole('region', { name: 'Left Deck' });
    await expect(deck.getByTestId('bpm')).toHaveText('128.00');
    await expect(deck.locator('.deck-waveform[data-ready]')).toBeVisible();
    expect(await page.evaluate(() => (window as unknown as { djWorkers: string[] }).djWorkers.length)).toBeGreaterThanOrEqual(1);
  });

  test('marks the Drop and reports crossing it once', async ({ page }) => {
    await startWithDebugPanel(page);
    await send(page, { type: 'mixer.setMasterLevel', level: 0 });
    const fixture = await browserFixture('drop-128');
    await loadThroughEngine(page, 'left', fixture);
    await waitForAnalysis(page, 'left');
    const drops = (await snapshot(page)).decks.left.drops;
    expect(drops).toHaveLength(1);
    expect(drops[0]).toBeCloseTo(fixture.truth.drops[0]!.time, 2);

    await page.evaluate(() => {
      const crossed: EngineEvent[] = [];
      (window as unknown as { djCrossed: EngineEvent[] }).djCrossed = crossed;
      window.djEngine!.subscribe((event) => {
        if (event.type === 'DropCrossed') crossed.push(event);
      });
    });
    await send(page, { type: 'deck.seek', deck: 'left', seconds: drops[0]! - 0.3 });
    await send(page, { type: 'deck.play', deck: 'left' });
    await expect.poll(() => snapshot(page).then((s) => s.decks.left.positionSeconds)).toBeGreaterThan(drops[0]! + 0.5);
    const crossed = await page.evaluate(() => (window as unknown as { djCrossed: EngineEvent[] }).djCrossed);
    expect(crossed).toEqual([{ type: 'DropCrossed', deck: 'left', index: 0, seconds: drops[0] }]);
  });
});

test.describe('sync and beat jump', () => {
  test('sync lines up the kicks of two fixtures within 5 ms, and beat jump keeps them lined up', async ({ page }) => {
    await startWithDebugPanel(page);
    await send(page, { type: 'mixer.setMasterLevel', level: 0 });
    await loadThroughEngine(page, 'left', await browserFixture('constant-128'));
    await loadThroughEngine(page, 'right', await browserFixture('constant-124'));
    await waitForAnalysis(page, 'left');
    await waitForAnalysis(page, 'right');
    await tapBothDecks(page);

    await send(page, { type: 'deck.play', deck: 'left' });
    await page.waitForTimeout(700);
    await send(page, { type: 'deck.play', deck: 'right' });
    await page.waitForTimeout(400);
    // Before sync the two tempos differ, so the kicks drift apart.
    await send(page, { type: 'deck.sync', deck: 'right' });
    const synced = (await snapshot(page)).decks.right;
    expect(synced.bpm).toBeCloseTo(128, 6);

    await page.waitForTimeout(300);
    const afterSync = await onsetsOver(page, 2.5);
    expect(afterSync.right.length).toBeGreaterThanOrEqual(4);
    expect(worstPhaseGap(afterSync)).toBeLessThan(0.005);

    await send(page, { type: 'deck.beatJump', deck: 'right', beats: 4 });
    await send(page, { type: 'deck.beatJump', deck: 'left', beats: -1 });
    await page.waitForTimeout(300);
    const afterJump = await onsetsOver(page, 2.5);
    expect(afterJump.right.length).toBeGreaterThanOrEqual(4);
    expect(worstPhaseGap(afterJump)).toBeLessThan(0.005);
  });

  test('quantised loops snap to the Beat Grid', async ({ page }) => {
    await startWithDebugPanel(page);
    await send(page, { type: 'mixer.setMasterLevel', level: 0 });
    await loadThroughEngine(page, 'left', await browserFixture('constant-120'));
    await waitForAnalysis(page, 'left');
    const grid = (await snapshot(page)).decks.left.beatGrid!;
    await send(page, { type: 'deck.setQuantize', deck: 'left', enabled: true });
    await send(page, { type: 'deck.seek', deck: 'left', seconds: 2.1 });
    await expect.poll(() => snapshot(page).then((s) => s.decks.left.positionSeconds)).toBeCloseTo(2.1, 2);
    await send(page, { type: 'deck.loopIn', deck: 'left' });
    await send(page, { type: 'deck.seek', deck: 'left', seconds: 3.9 });
    await expect.poll(() => snapshot(page).then((s) => s.decks.left.positionSeconds)).toBeCloseTo(3.9, 2);
    await send(page, { type: 'deck.loopOut', deck: 'left' });
    await expect.poll(() => snapshot(page).then((s) => s.decks.left.loop?.active)).toBe(true);
    const loop = (await snapshot(page)).decks.left.loop!;
    // In at 2.1 s snaps to the beat at 2.25 s; out at 3.9 s makes a 3-beat loop.
    expect(loop.startSeconds).toBeCloseTo(grid.firstDownbeatSeconds + 2, 3);
    expect(loop.endSeconds! - loop.startSeconds).toBeCloseTo(1.5, 3);
  });
});
