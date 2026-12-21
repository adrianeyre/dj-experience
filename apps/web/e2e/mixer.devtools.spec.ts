import { expect, test, type Page } from '@playwright/test';
import { choose, installTap, loadThroughEngine, recordTap, send, snapshot, startWithDebugPanel, toneWav, waitForAudio } from './helpers.ts';

/**
 * Real-browser checks of the Mixer graph (ADR-0025). The Channel meters read
 * what each Channel sends to the master bus, after its fader and the
 * crossfader, so the blend is measured on real audio.
 */

/** The highest meter readings over a short window, so a single quiet frame can't mislead. */
async function peakLevels(page: Page, milliseconds = 300): Promise<{ left: number; right: number; master: number }> {
  return page.evaluate(async (duration) => {
    const peak = { left: 0, right: 0, master: 0 };
    const end = performance.now() + duration;
    while (performance.now() < end) {
      await new Promise(requestAnimationFrame);
      const { levels } = window.djEngine!.getSnapshot().mixer;
      peak.left = Math.max(peak.left, levels.left);
      peak.right = Math.max(peak.right, levels.right);
      peak.master = Math.max(peak.master, levels.master);
    }
    return peak;
  }, milliseconds);
}

async function playTones(page: Page): Promise<void> {
  await loadThroughEngine(page, 'left', toneWav(220, 20));
  await loadThroughEngine(page, 'right', toneWav(880, 20));
  await send(page, { type: 'deck.play', deck: 'left' });
  await send(page, { type: 'deck.play', deck: 'right' });
  await expect.poll(() => snapshot(page).then((s) => s.decks.left.playing && s.decks.right.playing)).toBe(true);
}

test.describe('Mixer', () => {
  test.beforeEach(async ({ page }) => {
    await startWithDebugPanel(page);
    // These checks use the three-band layout of the battle Mixer Model; the club Mixer Model's four bands have their own test below.
    await send(page, { type: 'mixer.setCapabilities', capabilities: { eqBands: 3, effects: true } });
    await expect.poll(() => snapshot(page).then((s) => s.mixer.eqBands)).toEqual(['low', 'mid', 'high']);
  });

  test('the Mixer panel sends commands and shows the snapshot', async ({ page }) => {
    const mixer = page.getByRole('region', { name: 'Mixer' });
    await expect(mixer).toBeVisible();
    await expect(mixer.getByRole('group', { name: 'Left Channel' })).toBeVisible();
    await expect(mixer.getByRole('group', { name: 'Right Channel' })).toBeVisible();

    await mixer.getByRole('slider', { name: 'Crossfader' }).fill('-1');
    await expect.poll(() => snapshot(page).then((s) => s.mixer.crossfader.position)).toBe(-1);
    await expect(page.getByTestId('audible-gain-right')).toHaveText('0.00');
    await expect(page.getByTestId('audible-gain-left')).toHaveText('1.00');

    await mixer.getByRole('slider', { name: 'Left Channel fader' }).fill('0.5');
    await expect.poll(() => snapshot(page).then((s) => s.mixer.channels.left.audibleGain)).toBeCloseTo(0.25, 6);

    await mixer.getByRole('slider', { name: 'Right Channel high' }).fill('-0.5');
    await mixer.getByRole('slider', { name: 'Right Channel trim' }).fill('0.25');
    await mixer.getByRole('slider', { name: 'Right Channel filter' }).fill('0.75');
    await mixer.getByRole('group', { name: 'Right Channel' }).getByRole('button', { name: 'Kill' }).first().click();
    await choose(mixer.getByRole('combobox', { name: 'Curve' }), 'cut');
    await mixer.getByRole('slider', { name: 'Master' }).fill('0.8');
    const { mixer: state } = await snapshot(page);
    expect(state.channels.right).toMatchObject({ trim: 0.25, eq: [-1, 0, -0.5], filter: 0.75 });
    expect(state.crossfader.curve).toBe('cut');
    expect(state.master.level).toBe(0.8);
  });

  test('both Decks blend on the master through the channel faders and the crossfader', async ({ page }) => {
    // Silence the output: the Channel meters sit before the master level.
    await send(page, { type: 'mixer.setMasterLevel', level: 0 });
    await playTones(page);

    // Centred on the blend curve, both Decks are on the master at -3 dB (a 0.5 tone peaks at about 0.35).
    let levels = await peakLevels(page);
    expect(levels.left).toBeGreaterThan(0.3);
    expect(levels.right).toBeGreaterThan(0.3);
    expect(levels.master).toBe(0);

    await send(page, { type: 'mixer.setCrossfader', position: -1 });
    await page.waitForTimeout(150);
    levels = await peakLevels(page);
    expect(levels.left).toBeGreaterThan(0.45);
    expect(levels.right).toBeLessThan(0.001);

    await send(page, { type: 'mixer.setCrossfader', position: 1 });
    await page.waitForTimeout(150);
    levels = await peakLevels(page);
    expect(levels.left).toBeLessThan(0.001);
    expect(levels.right).toBeGreaterThan(0.45);

    // Back in the middle, the channel faders choose what's heard.
    await send(page, { type: 'mixer.setCrossfader', position: 0 });
    await send(page, { type: 'mixer.setFader', deck: 'right', position: 0 });
    await page.waitForTimeout(150);
    levels = await peakLevels(page);
    expect(levels.left).toBeGreaterThan(0.3);
    expect(levels.right).toBeLessThan(0.001);

    // And the snapshot's Audible Gain agrees with what's on the master.
    const { mixer } = await snapshot(page);
    expect(mixer.channels.left.audibleGain).toBeCloseTo(Math.SQRT1_2, 6);
    expect(mixer.channels.right.audibleGain).toBe(0);
  });

  test('a full kill silences its band on the master', async ({ page }) => {
    await send(page, { type: 'mixer.setMasterLevel', level: 0 });
    await playTones(page);
    // Kill the right Channel's mids (300 Hz to 3 kHz). The left Channel is untouched.
    await send(page, { type: 'mixer.setEq', deck: 'right', band: 'mid', value: -1 });
    await page.waitForTimeout(150);
    const levels = await peakLevels(page);
    expect(levels.left).toBeGreaterThan(0.3);
    // 880 Hz is in the middle of the mid band; the kill takes it down by more than 30 dB.
    expect(levels.right).toBeLessThan(0.35 * 10 ** (-30 / 20));
  });

  test('the club Mixer Model’s four-band EQ kills its low-mid band on the master', async ({ page }) => {
    await send(page, { type: 'mixer.setCapabilities', capabilities: { eqBands: 4, effects: true } });
    await expect.poll(() => snapshot(page).then((s) => s.mixer.eqBands)).toEqual(['low', 'lowMid', 'highMid', 'high']);
    await send(page, { type: 'mixer.setMasterLevel', level: 0 });
    // 450 Hz is in the middle of the low-mid band (200 Hz to 1 kHz).
    await loadThroughEngine(page, 'left', toneWav(220, 20));
    await loadThroughEngine(page, 'right', toneWav(450, 20));
    await send(page, { type: 'deck.play', deck: 'left' });
    await send(page, { type: 'deck.play', deck: 'right' });
    await expect.poll(() => snapshot(page).then((s) => s.decks.left.playing && s.decks.right.playing)).toBe(true);
    await send(page, { type: 'mixer.setEq', deck: 'right', band: 'lowMid', value: -1 });
    await page.waitForTimeout(150);
    const levels = await peakLevels(page);
    expect(levels.left).toBeGreaterThan(0.3);
    // The four bands are narrower than the three, so their neighbours pass more of a mid-band tone: down by more than 18 dB.
    expect(levels.right).toBeLessThan(0.35 * 10 ** (-18 / 20));
  });

  test('the effects section echoes the master in time with the music', async ({ page }) => {
    // The master meter reads after the master level, so keep it low rather than off.
    await send(page, { type: 'mixer.setMasterLevel', level: 0.2 });
    await loadThroughEngine(page, 'left', toneWav(440, 20));
    await send(page, { type: 'deck.play', deck: 'left' });
    await expect.poll(() => snapshot(page).then((s) => s.decks.left.playing)).toBe(true);
    await send(page, { type: 'mixer.setEffect', effect: 'echo' });
    await send(page, { type: 'mixer.setEffectLevel', level: 1 });
    await send(page, { type: 'mixer.setEffectOn', enabled: true });
    await expect.poll(() => snapshot(page).then((s) => s.mixer.effects)).toMatchObject({ type: 'echo', target: 'master', on: true, available: true });
    // Let the echo build up (three-quarters of a beat at 120 BPM is 0.375 s), then stop the Deck:
    // the echo's tail keeps sounding on the master after the Channel goes quiet.
    await page.waitForTimeout(600);
    await send(page, { type: 'deck.pause', deck: 'left' });
    await page.waitForTimeout(150);
    const levels = await peakLevels(page, 250);
    expect(levels.left).toBeLessThan(0.01);
    expect(levels.master).toBeGreaterThan(0.005);
  });

  test('the reverb rings on after the music stops', async ({ page }) => {
    await send(page, { type: 'mixer.setMasterLevel', level: 0.2 });
    await loadThroughEngine(page, 'left', toneWav(440, 20));
    await send(page, { type: 'deck.play', deck: 'left' });
    await expect.poll(() => snapshot(page).then((s) => s.decks.left.playing)).toBe(true);
    await send(page, { type: 'mixer.setEffect', effect: 'reverb' });
    // Four beats at 120 BPM: a two-second tail.
    await send(page, { type: 'mixer.setEffectBeats', beats: 4 });
    await send(page, { type: 'mixer.setEffectLevel', level: 1 });
    await send(page, { type: 'mixer.setEffectOn', enabled: true });
    await expect.poll(() => snapshot(page).then((s) => s.mixer.effects)).toMatchObject({ type: 'reverb', on: true });
    await page.waitForTimeout(600);
    await send(page, { type: 'deck.pause', deck: 'left' });
    await page.waitForTimeout(150);
    const levels = await peakLevels(page, 250);
    expect(levels.left).toBeLessThan(0.01);
    expect(levels.master).toBeGreaterThan(0.002);
  });

  test('the sweep filter takes over its Channel: a high tone is filtered away as the sweep starts low', async ({ page }) => {
    await send(page, { type: 'mixer.setMasterLevel', level: 0.2 });
    await loadThroughEngine(page, 'left', toneWav(7000, 20));
    await send(page, { type: 'deck.play', deck: 'left' });
    await expect.poll(() => snapshot(page).then((s) => s.decks.left.playing)).toBe(true);
    await page.waitForTimeout(200);
    const dry = await peakLevels(page, 250);
    // A slow sweep (16 beats is 8 s at 120 BPM) starts at its centre, about 1.3 kHz, far below the tone.
    await send(page, { type: 'mixer.setEffect', effect: 'sweep' });
    await send(page, { type: 'mixer.setEffectBeats', beats: 16 });
    await send(page, { type: 'mixer.setEffectTarget', target: 'left' });
    await send(page, { type: 'mixer.setEffectLevel', level: 1 });
    await send(page, { type: 'mixer.setEffectOn', enabled: true });
    await waitForAudio(page, 0.08);
    const swept = await peakLevels(page, 200);
    // The Channel meter reads before the effect, so it's unchanged; the master has lost the tone.
    expect(swept.left).toBeGreaterThan(0.3);
    expect(swept.master).toBeLessThan(dry.master * 0.4);
  });

  test('the master limiter keeps the output below full scale', async ({ page, browserName }) => {
    test.skip(browserName === 'webkit', 'This test drives the master hard, and Playwright cannot mute WebKit; the limiter is the same Web Audio graph in every browser.');
    for (const deck of ['left', 'right'] as const) {
      await send(page, { type: 'mixer.setTrim', deck, value: 1 });
      for (const band of ['low', 'mid', 'high'] as const) await send(page, { type: 'mixer.setEq', deck, band, value: 1 });
    }
    await send(page, { type: 'mixer.setCrossfaderCurve', curve: 'cut' });
    await playTones(page);
    await page.waitForTimeout(200);
    // Each Channel sends a 0.5 tone boosted by 18 dB: about 4 times full scale.
    const levels = await peakLevels(page, 1000);
    expect(levels.left).toBeGreaterThan(2);
    expect(levels.right).toBeGreaterThan(2);
    expect(levels.master).toBeGreaterThan(0.5);
    expect(levels.master).toBeLessThan(1);
  });

  test('moving the controls never clicks', async ({ page, browserName }) => {
    test.skip(browserName === 'webkit', 'This test listens to the master output, and Playwright cannot mute WebKit; the smoothing is the same Web Audio graph in every browser.');
    // A real bug: Firefox applies a change to an AudioParam a batch of audio or two late, so a glide timed from `renderTime()` (mixer/graph.ts)
    // starts part-way through, which is a step. Timing changes 40 ms ahead nearly stops it, but every control would lag by that much.
    test.fixme(browserName === 'firefox', 'Moving a Mixer control can click in Firefox.');
    await installTap(page, 'master');
    await send(page, { type: 'mixer.setCrossfader', position: -1 });
    await loadThroughEngine(page, 'left', toneWav(220, 20));
    await send(page, { type: 'deck.play', deck: 'left' });
    await page.waitForTimeout(200);

    // Slam controls between extremes while recording the master.
    const recording = recordTap(page, 1.6);
    const moves: Parameters<typeof send>[1][] = [
      { type: 'mixer.setFader', deck: 'left', position: 0 },
      { type: 'mixer.setFader', deck: 'left', position: 1 },
      { type: 'mixer.setEq', deck: 'left', band: 'low', value: -1 },
      { type: 'mixer.setEq', deck: 'left', band: 'low', value: 0 },
      { type: 'mixer.setFilter', deck: 'left', value: -1 },
      { type: 'mixer.setFilter', deck: 'left', value: 0 },
      { type: 'mixer.setCrossfaderCurve', curve: 'cut' },
      { type: 'mixer.setCrossfader', position: 1 },
      { type: 'mixer.setCrossfader', position: -1 },
    ];
    for (const move of moves) {
      await page.waitForTimeout(120);
      await send(page, move);
    }
    const { samples, sampleRate } = await recording;

    // A 0.5 sine at 220 Hz moves at most this much between samples; a click would jump far more.
    const toneStep = 0.5 * 2 * Math.PI * (220 / sampleRate);
    let largest = 0;
    for (let i = 1; i < samples.length; i += 1) largest = Math.max(largest, Math.abs(samples[i]! - samples[i - 1]!));
    expect(largest).toBeLessThan(toneStep * 1.5);
    // The fader really closed: there's a stretch of silence in the recording.
    let quietRun = 0;
    let longestQuietRun = 0;
    for (const sample of samples) {
      quietRun = Math.abs(sample) < 0.005 ? quietRun + 1 : 0;
      longestQuietRun = Math.max(longestQuietRun, quietRun);
    }
    expect(longestQuietRun).toBeGreaterThan(sampleRate * 0.03);
  });
});
