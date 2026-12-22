import { expect, test } from '@playwright/test';
import { browserFixture, installTap, loadThroughEngine, recordTap, send, snapshot, startWithDebugPanel, tapOnsets, toneFrequency, toneWav } from './helpers.ts';

/**
 * Real-browser checks of the playhead worklet (ADR-0025): what it renders is
 * measured by a tap on the Deck's output, on the audio clock.
 */
test.describe('playhead in the browser', () => {
  test.beforeEach(async ({ page }) => {
    await startWithDebugPanel(page);
    await installTap(page, 'left');
  });

  test('snapshot positions stay within 5 ms of the audio actually rendered', async ({ page }) => {
    const fixture = await browserFixture('constant-120');
    await loadThroughEngine(page, 'left', fixture);
    await send(page, { type: 'deck.setTempo', deck: 'left', fader: 0.8 }); // +8% on the default ±10% range
    await send(page, { type: 'deck.play', deck: 'left' });

    // Sample the snapshot every animation frame for three seconds: at least 7 a second, on the slowest browser CI has.
    const samples = await page.evaluate(async () => {
      const found: { time: number; position: number }[] = [];
      const end = performance.now() + 3000;
      while (performance.now() < end) {
        await new Promise(requestAnimationFrame);
        const now = window.djEngine!.getSnapshot();
        found.push({ time: now.contextTime, position: now.decks.left.positionSeconds });
      }
      return found;
    });
    const onsets = await tapOnsets(page);
    expect(onsets.length).toBeGreaterThanOrEqual(5);

    // Each click's true position is its beat time; between clicks the playhead runs at 1.08.
    const beatTimes = fixture.truth.beatTimes;
    const rate = 1.08;
    const truth = onsets.map((time) => {
      const estimated = samples.find((s) => s.time >= time) ?? samples.at(-1)!;
      const nearest = beatTimes.reduce((best, beat) => (Math.abs(beat - estimated.position) < Math.abs(best - estimated.position) ? beat : best));
      return { time, position: nearest };
    });
    const errors = samples
      .filter((s) => s.time > truth[0]!.time && s.time < truth.at(-1)!.time)
      .map((s) => {
        const anchor = truth.filter((t) => t.time <= s.time).at(-1)!;
        return Math.abs(s.position - (anchor.position + (s.time - anchor.time) * rate));
      });
    expect(errors.length).toBeGreaterThan(20);
    const worst = Math.max(...errors);
    test.info().annotations.push({ type: 'position error', description: `worst ${(worst * 1000).toFixed(2)} ms over ${errors.length} frames` });
    expect(worst).toBeLessThan(0.005);
  });

  test('play, pause and cue', async ({ page }) => {
    const fixture = await browserFixture('constant-120');
    await loadThroughEngine(page, 'left', fixture);
    await send(page, { type: 'deck.seek', deck: 'left', seconds: 2 });
    await send(page, { type: 'deck.cue', deck: 'left', pressed: true });
    await send(page, { type: 'deck.cue', deck: 'left', pressed: false });
    await page.getByRole('region', { name: 'Left Deck' }).getByRole('button', { name: 'Play' }).click();
    await expect.poll(() => snapshot(page).then((s) => s.decks.left.positionSeconds)).toBeGreaterThan(2.5);
    await page.getByRole('region', { name: 'Left Deck' }).getByRole('button', { name: 'Pause' }).click();
    await expect.poll(() => snapshot(page).then((s) => s.decks.left.playing)).toBe(false);
    const paused = (await snapshot(page)).decks.left;
    await page.waitForTimeout(300);
    expect((await snapshot(page)).decks.left.positionSeconds).toBeCloseTo(paused.positionSeconds, 2);
    await send(page, { type: 'deck.play', deck: 'left' });
    await page.waitForTimeout(300);
    await send(page, { type: 'deck.cue', deck: 'left', pressed: true });
    await expect.poll(() => snapshot(page).then((s) => [s.decks.left.playing, s.decks.left.positionSeconds])).toEqual([false, 2]);
  });

  test('tempo changes the rate the clicks are played at', async ({ page }) => {
    const fixture = await browserFixture('constant-120');
    await loadThroughEngine(page, 'left', fixture);
    await send(page, { type: 'deck.setTempoRange', deck: 'left', range: 16 });
    await send(page, { type: 'deck.setTempo', deck: 'left', fader: 1 });
    await send(page, { type: 'deck.play', deck: 'left' });
    await expect.poll(() => tapOnsets(page).then((o) => o.length), { timeout: 10_000 }).toBeGreaterThanOrEqual(6);
    const onsets = await tapOnsets(page);
    const intervals = onsets.slice(1).map((t, i) => t - onsets[i]!);
    for (const interval of intervals) expect(interval).toBeCloseTo(0.5 / 1.16, 3);
    expect((await snapshot(page)).decks.left.rate).toBeCloseTo(1.16, 3);
  });

  test('pitch bend speeds up while held and comes back on release', async ({ page }) => {
    await loadThroughEngine(page, 'left', await browserFixture('constant-120'));
    await send(page, { type: 'deck.play', deck: 'left' });
    await send(page, { type: 'deck.pitchBend', deck: 'left', amount: 1 });
    await expect.poll(() => snapshot(page).then((s) => s.decks.left.rate)).toBeGreaterThan(1.035);
    await send(page, { type: 'deck.pitchBend', deck: 'left', amount: 0 });
    await expect.poll(() => snapshot(page).then((s) => s.decks.left.rate)).toBeLessThan(1.002);
  });

  test('scratching holds, drags backwards and releases back to speed', async ({ page }) => {
    await loadThroughEngine(page, 'left', await browserFixture('constant-120'));
    await send(page, { type: 'deck.play', deck: 'left' });
    await expect.poll(() => snapshot(page).then((s) => s.decks.left.positionSeconds)).toBeGreaterThan(2);
    await send(page, { type: 'deck.jog', deck: 'left', action: 'touch', zone: 'top' });
    await expect.poll(() => snapshot(page).then((s) => Math.abs(s.decks.left.rate))).toBeLessThan(0.01);
    const held = (await snapshot(page)).decks.left.positionSeconds;
    expect((await snapshot(page)).decks.left.jog).toBe('scratch');

    // Drag back half a turn (0.9 s of audio) over a quarter of a second.
    await page.evaluate(async () => {
      for (let i = 0; i < 15; i += 1) {
        window.djEngine!.send({ type: 'deck.jog', deck: 'left', action: 'move', revolutions: -0.5 / 15 });
        await new Promise((resolve) => setTimeout(resolve, 16));
      }
    });
    await expect.poll(() => snapshot(page).then((s) => s.decks.left.positionSeconds)).toBeCloseTo(held - 0.9, 1);

    await send(page, { type: 'deck.jog', deck: 'left', action: 'release' });
    await expect.poll(() => snapshot(page).then((s) => s.decks.left.rate)).toBeCloseTo(1, 2);
    expect((await snapshot(page)).decks.left.jog).toBeNull();
  });

  test('the jog wheel in the UI scratches when dragged', async ({ page }) => {
    await loadThroughEngine(page, 'left', await browserFixture('constant-120'));
    await send(page, { type: 'deck.seek', deck: 'left', seconds: 5 });
    const jog = page.getByRole('region', { name: 'Left Deck' }).getByRole('slider', { name: /Jog wheel/ });
    await jog.scrollIntoViewIfNeeded();
    const box = (await jog.boundingBox())!;
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;
    const r = box.width * 0.3;
    await page.mouse.move(cx + r, cy);
    await page.mouse.down();
    await expect.poll(() => snapshot(page).then((s) => s.decks.left.jog)).toBe('scratch');
    // A quarter turn clockwise.
    for (let step = 1; step <= 10; step += 1) {
      const angle = (step / 10) * (Math.PI / 2);
      await page.mouse.move(cx + r * Math.cos(angle), cy + r * Math.sin(angle));
    }
    await expect.poll(() => snapshot(page).then((s) => s.decks.left.positionSeconds)).toBeCloseTo(5.45, 1);
    await page.mouse.up();
    await expect.poll(() => snapshot(page).then((s) => s.decks.left.jog)).toBeNull();
  });

  test('loops repeat with the exact loop length', async ({ page }) => {
    await loadThroughEngine(page, 'left', await browserFixture('constant-120'));
    await send(page, { type: 'deck.setLoop', deck: 'left', startSeconds: 1.1, endSeconds: 1.6 });
    await send(page, { type: 'deck.play', deck: 'left' });
    await expect.poll(() => tapOnsets(page).then((o) => o.length), { timeout: 10_000 }).toBeGreaterThanOrEqual(6);
    const onsets = (await tapOnsets(page)).slice(2);
    const sampleRate = (await snapshot(page)).sampleRate!;
    for (let i = 1; i < onsets.length; i += 1) expect(Math.abs(onsets[i]! - onsets[i - 1]! - 0.5)).toBeLessThanOrEqual(1.5 / sampleRate);

    await send(page, { type: 'deck.loopHalve', deck: 'left' });
    await expect.poll(() => snapshot(page).then((s) => s.decks.left.loop?.endSeconds)).toBeCloseTo(1.35, 6);
    await send(page, { type: 'deck.loopExit', deck: 'left' });
    await expect.poll(() => snapshot(page).then((s) => s.decks.left.positionSeconds)).toBeGreaterThan(2);
  });

  test('hot cues set, trigger and clear', async ({ page }) => {
    await loadThroughEngine(page, 'left', await browserFixture('constant-120'));
    const deck = page.getByRole('region', { name: 'Left Deck' });
    await send(page, { type: 'deck.seek', deck: 'left', seconds: 4 });
    await deck.getByRole('button', { name: 'C', exact: true }).click();
    await expect.poll(() => snapshot(page).then((s) => s.decks.left.hotCues[2])).toBe(4);
    await send(page, { type: 'deck.seek', deck: 'left', seconds: 10 });
    await deck.getByRole('button', { name: 'C', exact: true }).click();
    await expect.poll(() => snapshot(page).then((s) => s.decks.left.playing)).toBe(true);
    expect((await snapshot(page)).decks.left.positionSeconds).toBeLessThan(5);
    await deck.getByRole('button', { name: 'Clear hot cue C' }).click();
    await expect.poll(() => snapshot(page).then((s) => s.decks.left.hotCues[2])).toBeNull();
  });

  test('key lock runs Signalsmith Stretch in the worklet and holds pitch', async ({ page }) => {
    await expect.poll(() => snapshot(page).then((s) => s.decks.left.keyLock.available), { timeout: 10_000 }).toBe(true);
    await loadThroughEngine(page, 'left', toneWav(440, 10));
    await send(page, { type: 'deck.setTempoRange', deck: 'left', range: 16 });
    await send(page, { type: 'deck.setTempo', deck: 'left', fader: 1 });
    await send(page, { type: 'deck.play', deck: 'left' });
    await page.waitForTimeout(200);
    const raw = await recordTap(page, 0.5);
    expect(toneFrequency(raw.samples, raw.sampleRate)).toBeCloseTo(440 * 1.16, -0.5);

    await send(page, { type: 'deck.setKeyLock', deck: 'left', enabled: true });
    await expect.poll(() => snapshot(page).then((s) => s.decks.left.keyLock.active)).toBe(true);
    await page.waitForTimeout(100);
    const locked = await recordTap(page, 0.5);
    expect(toneFrequency(locked.samples, locked.sampleRate)).toBeCloseTo(440, -0.5);

    // Touching the jog bypasses key lock until release.
    await send(page, { type: 'deck.jog', deck: 'left', action: 'touch', zone: 'edge' });
    await expect.poll(() => snapshot(page).then((s) => s.decks.left.keyLock.active)).toBe(false);
    await send(page, { type: 'deck.jog', deck: 'left', action: 'release' });
    await expect.poll(() => snapshot(page).then((s) => s.decks.left.keyLock.active)).toBe(true);
  });
});

test('the page is not cross-origin isolated, so nothing relies on SharedArrayBuffer', async ({ page }) => {
  await page.goto('/app/');
  expect(await page.evaluate(() => window.crossOriginIsolated)).toBe(false);
});

