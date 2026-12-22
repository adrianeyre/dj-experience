import { describe, expect, it } from 'vitest';
import { loadFixture } from '#fixtures';
import { SCRATCH_TUNING } from '../src/dsp/jog.ts';
import { PlayheadKernel } from '../src/playhead/kernel.ts';
import type { FromPlayhead, PlayheadReport } from '../src/playhead/messages.ts';
import { largestStep, onsets, realStretcher, SAMPLE_RATE, sine, toneFrequency } from './helpers.ts';

const BLOCK = 128;

function render(kernel: PlayheadKernel, seconds: number) {
  const blocks = Math.ceil((seconds * kernel.sampleRate) / BLOCK);
  const left = new Float32Array(blocks * BLOCK);
  const messages: FromPlayhead[] = [];
  const rates: number[] = [];
  const out = [new Float32Array(BLOCK), new Float32Array(BLOCK)];
  for (let b = 0; b < blocks; b += 1) {
    messages.push(...kernel.process(out, BLOCK, 0));
    left.set(out[0]!, b * BLOCK);
    rates.push(kernel.rate);
  }
  return { left, messages, rates, reports: messages.filter((m): m is PlayheadReport => m.type === 'report') };
}

async function clickKernel() {
  const fixture = await loadFixture('constant-120');
  const kernel = new PlayheadKernel({ sampleRate: SAMPLE_RATE });
  kernel.handle({ type: 'load', channels: [fixture.samples], sampleRate: fixture.sampleRate });
  return { kernel, fixture };
}

function toneKernel(frequency = 440) {
  const kernel = new PlayheadKernel({ sampleRate: SAMPLE_RATE });
  kernel.handle({ type: 'load', channels: [sine(frequency, 20, SAMPLE_RATE)], sampleRate: SAMPLE_RATE });
  return kernel;
}

describe('loops', () => {
  it('loop in/out repeats the loop with sample-accurate length', async () => {
    const { kernel } = await clickKernel();
    // Clicks every 0.5 s from 0.25 s. Loop from 1.1 s to 1.6 s holds exactly one click (1.25 s).
    kernel.handle({ type: 'setLoop', startSeconds: 1.1, endSeconds: 1.6 });
    kernel.handle({ type: 'play' });
    const { left, messages } = render(kernel, 4);
    expect(messages).toContainEqual({ type: 'loopSet', startSeconds: 1.1, endSeconds: 1.6 });
    const found = onsets(left, SAMPLE_RATE).filter((n) => n > 1.3 * SAMPLE_RATE);
    expect(found.length).toBeGreaterThanOrEqual(4);
    for (let i = 1; i < found.length; i += 1) expect(Math.abs(found[i]! - found[i - 1]! - 0.5 * SAMPLE_RATE)).toBeLessThanOrEqual(1);
  });

  it('keeps an exact loop length at a non-unity rate', async () => {
    const { kernel } = await clickKernel();
    kernel.handle({ type: 'setTempoRate', rate: 1.08 });
    kernel.handle({ type: 'setLoop', startSeconds: 1.1, endSeconds: 1.6 });
    kernel.handle({ type: 'play' });
    const { left } = render(kernel, 4);
    const found = onsets(left, SAMPLE_RATE).filter((n) => n > 1.3 * SAMPLE_RATE);
    for (let i = 1; i < found.length; i += 1) expect(Math.abs(found[i]! - found[i - 1]! - (0.5 / 1.08) * SAMPLE_RATE)).toBeLessThanOrEqual(1);
  });

  it('sets a loop from loop-in and loop-out at the playhead', async () => {
    const { kernel } = await clickKernel();
    kernel.handle({ type: 'seek', seconds: 2 });
    kernel.handle({ type: 'play' });
    kernel.handle({ type: 'loopIn' });
    render(kernel, 1);
    kernel.handle({ type: 'loopOut' });
    const { messages } = render(kernel, 2);
    const set = messages.find((m) => m.type === 'loopSet');
    expect(set).toMatchObject({ startSeconds: 2 });
    expect(kernel.positionSeconds).toBeGreaterThanOrEqual(2);
    expect(kernel.positionSeconds).toBeLessThan((set as { endSeconds: number }).endSeconds);
  });

  it('exits the loop and keeps playing past it', async () => {
    const { kernel } = await clickKernel();
    kernel.handle({ type: 'setLoop', startSeconds: 1, endSeconds: 1.5 });
    kernel.handle({ type: 'play' });
    render(kernel, 2);
    kernel.handle({ type: 'loopExit' });
    const { messages } = render(kernel, 1);
    expect(messages).toContainEqual({ type: 'loopExited' });
    expect(kernel.positionSeconds).toBeGreaterThan(1.9);
  });

  it('halves and doubles the loop anchored at loop-in', async () => {
    const { kernel } = await clickKernel();
    kernel.handle({ type: 'setLoop', startSeconds: 1, endSeconds: 2 });
    kernel.handle({ type: 'loopResize', factor: 0.5 });
    kernel.handle({ type: 'loopResize', factor: 0.5 });
    const halved = render(kernel, 0.05).reports.at(-1)!.loop!;
    expect(halved.startSeconds).toBe(1);
    expect(halved.endSeconds).toBeCloseTo(1.25, 12);
    kernel.handle({ type: 'loopResize', factor: 2 });
    expect(render(kernel, 0.05).reports.at(-1)!.loop!.endSeconds).toBeCloseTo(1.5, 12);
  });

  it('wraps the playhead into a halved loop it has run past', async () => {
    const { kernel } = await clickKernel();
    kernel.handle({ type: 'setLoop', startSeconds: 1, endSeconds: 2 });
    kernel.handle({ type: 'seek', seconds: 1.8 });
    kernel.handle({ type: 'loopResize', factor: 0.5 });
    render(kernel, 0.01);
    expect(kernel.positionSeconds).toBeCloseTo(1.3, 9);
  });

  it('rejects loop-out without loop-in', async () => {
    const { kernel } = await clickKernel();
    kernel.handle({ type: 'loopOut' });
    expect(render(kernel, 0.01).messages.some((m) => m.type === 'loopRejected')).toBe(true);
  });

  it('has no click at the loop boundary, even when the loop cuts a waveform mid-cycle', () => {
    const kernel = toneKernel(220);
    // 0.3013 s is not a whole number of cycles, so a hard wrap would jump.
    kernel.handle({ type: 'setLoop', startSeconds: 1, endSeconds: 1.3013 });
    kernel.handle({ type: 'seek', seconds: 1 });
    kernel.handle({ type: 'play' });
    const { left } = render(kernel, 2);
    const smoothStep = (2 * Math.PI * 220 * 0.5) / SAMPLE_RATE;
    expect(largestStep(left, 400)).toBeLessThan(smoothStep * 2.5);
  });
});

describe('jog', () => {
  it('in vinyl mode, touching the top holds the playhead', async () => {
    const { kernel } = await clickKernel();
    kernel.handle({ type: 'play' });
    render(kernel, 1);
    kernel.handle({ type: 'jogTouch', mode: 'scratch' });
    const held = render(kernel, 0.5);
    expect(Math.abs(held.rates.at(-1)!)).toBeLessThan(1e-3);
    const position = kernel.positionSeconds;
    render(kernel, 0.2);
    expect(kernel.positionSeconds).toBeCloseTo(position, 4);
  });

  it('moving the touched jog scratches at a variable rate, including backwards', async () => {
    const { kernel } = await clickKernel();
    kernel.handle({ type: 'seek', seconds: 4 });
    kernel.handle({ type: 'jogTouch', mode: 'scratch' });
    // Pull back a quarter turn (0.45 s of audio) in 60 Hz steps over 0.25 s.
    for (let i = 0; i < 15; i += 1) {
      kernel.handle({ type: 'jogMove', revolutions: -0.25 / 15 });
      render(kernel, 1 / 60);
    }
    render(kernel, 0.1);
    expect(kernel.positionSeconds).toBeCloseTo(4 - 0.45, 3);
    // Push forward faster than normal speed.
    const rates: number[] = [];
    for (let i = 0; i < 6; i += 1) {
      kernel.handle({ type: 'jogMove', revolutions: 0.5 / 6 });
      rates.push(...render(kernel, 1 / 60).rates);
    }
    expect(Math.max(...rates)).toBeGreaterThan(2);
    expect(Math.max(...rates)).toBeLessThanOrEqual(SCRATCH_TUNING.maxRate);
  });

  it('barely overshoots when the hand stops dead after a fast stroke', async () => {
    const { kernel } = await clickKernel();
    kernel.handle({ type: 'seek', seconds: 4 });
    kernel.handle({ type: 'jogTouch', mode: 'scratch' });
    // A fast stroke: a third of a turn (0.6 s of audio) in 100 ms, at 60 Hz.
    for (let i = 0; i < 6; i += 1) {
      kernel.handle({ type: 'jogMove', revolutions: 1 / 18 });
      render(kernel, 1 / 60);
    }
    let furthest = 0;
    for (let i = 0; i < 30; i += 1) {
      render(kernel, 0.01);
      furthest = Math.max(furthest, kernel.positionSeconds);
    }
    // Prediction may run on by at most half an event's movement (0.05 s of audio here) before settling back.
    expect(furthest - 4.6).toBeLessThan(0.05);
    expect(kernel.positionSeconds).toBeCloseTo(4.6, 3);
  });

  it('returns smoothly to the tempo rate on release', async () => {
    const { kernel } = await clickKernel();
    kernel.handle({ type: 'setTempoRate', rate: 1.05 });
    kernel.handle({ type: 'play' });
    kernel.handle({ type: 'jogTouch', mode: 'scratch' });
    render(kernel, 0.3);
    kernel.handle({ type: 'jogRelease' });
    const { rates } = render(kernel, 0.6);
    for (let i = 1; i < rates.length; i += 1) {
      expect(rates[i]!).toBeGreaterThanOrEqual(rates[i - 1]!);
      expect(rates[i]! - rates[i - 1]!).toBeLessThan(0.1);
    }
    expect(rates.at(-1)).toBeCloseTo(1.05, 2);
  });

  it('nudging bends the rate instead of scratching, then settles back', async () => {
    const { kernel } = await clickKernel();
    kernel.handle({ type: 'play' });
    kernel.handle({ type: 'jogTouch', mode: 'nudge' });
    const rates: number[] = [];
    for (let i = 0; i < 20; i += 1) {
      kernel.handle({ type: 'jogMove', revolutions: 0.5 / 60 });
      rates.push(...render(kernel, 1 / 60).rates);
    }
    expect(Math.max(...rates)).toBeGreaterThan(1.05);
    expect(Math.max(...rates)).toBeLessThan(1.15);
    kernel.handle({ type: 'jogRelease' });
    const after = render(kernel, 1);
    expect(after.rates.at(-1)).toBeCloseTo(1, 2);
  });

  it('is silent while the record is held still', async () => {
    const kernel = toneKernel();
    kernel.handle({ type: 'play' });
    render(kernel, 0.2);
    kernel.handle({ type: 'jogTouch', mode: 'scratch' });
    const { left } = render(kernel, 0.3);
    expect(Math.max(...left.subarray(-4800).map(Math.abs))).toBe(0);
  });
});

describe('pitch bend', () => {
  it('speeds up while held and returns smoothly on release', async () => {
    const { kernel } = await clickKernel();
    kernel.handle({ type: 'play' });
    kernel.handle({ type: 'setBend', offset: 0.04 });
    const held = render(kernel, 0.5).rates;
    expect(held.at(-1)).toBeCloseTo(1.04, 3);
    kernel.handle({ type: 'setBend', offset: 0 });
    const released = render(kernel, 0.5).rates;
    for (let i = 1; i < released.length; i += 1) expect(released[i]!).toBeLessThanOrEqual(released[i - 1]!);
    expect(released[0]!).toBeGreaterThan(1.03);
    expect(released.at(-1)).toBeCloseTo(1, 3);
  });
});

async function stretchedTone(rate: number, keyLock: boolean) {
  const kernel = toneKernel(440);
  kernel.setStretcher(await realStretcher());
  kernel.handle({ type: 'setKeyLock', enabled: keyLock });
  kernel.handle({ type: 'setTempoRate', rate });
  kernel.handle({ type: 'play' });
  render(kernel, 0.3);
  return { kernel, left: render(kernel, 1).left };
}

describe('key lock with Signalsmith Stretch', () => {
  it.each([1.08, 0.92, 1.16, 0.84])('holds pitch at rate %s with key lock on', async (rate) => {
    const { left } = await stretchedTone(rate, true);
    expect(toneFrequency(left, SAMPLE_RATE)).toBeCloseTo(440, -0.3);
  });

  it.each([1.08, 0.84])('lets pitch follow tempo at rate %s with key lock off', async (rate) => {
    const { left } = await stretchedTone(rate, false);
    expect(toneFrequency(left, SAMPLE_RATE)).toBeCloseTo(440 * rate, -0.3);
  });

  it('keeps pitch steady across the tempo fader range, including the wide range', async () => {
    for (const rate of [0.5, 0.75, 0.9, 0.95, 1, 1.05, 1.1, 1.25, 1.5, 2]) {
      const { left } = await stretchedTone(rate, true);
      expect(Math.abs(toneFrequency(left, SAMPLE_RATE) - 440)).toBeLessThan(2);
    }
  });

  it('is bypassed while the jog is touched and comes back on release, without clicks', async () => {
    const { kernel } = await stretchedTone(1.16, true);
    expect(render(kernel, 0.05).reports.at(-1)!.keyLockActive).toBe(true);
    kernel.handle({ type: 'jogTouch', mode: 'nudge' });
    const touched = render(kernel, 0.5);
    expect(touched.reports.at(-1)!.keyLockActive).toBe(false);
    expect(toneFrequency(touched.left.subarray(9600), SAMPLE_RATE)).toBeCloseTo(440 * 1.16, -0.3);
    kernel.handle({ type: 'jogRelease' });
    const released = render(kernel, 0.5);
    expect(released.reports.at(-1)!.keyLockActive).toBe(true);
    const smoothStep = (2 * Math.PI * 440 * 1.16 * 0.5) / SAMPLE_RATE;
    expect(largestStep(touched.left)).toBeLessThan(smoothStep * 1.5);
    expect(largestStep(released.left)).toBeLessThan(smoothStep * 1.5);
  });

  it('switches on and off mid-playback without clicks', async () => {
    const { kernel } = await stretchedTone(1.08, false);
    kernel.handle({ type: 'setKeyLock', enabled: true });
    const on = render(kernel, 0.3).left;
    kernel.handle({ type: 'setKeyLock', enabled: false });
    const off = render(kernel, 0.3).left;
    const smoothStep = (2 * Math.PI * 440 * 1.08 * 0.5) / SAMPLE_RATE;
    expect(largestStep(on)).toBeLessThan(smoothStep * 1.5);
    expect(largestStep(off)).toBeLessThan(smoothStep * 1.5);
  });

  it('lines the stretched signal up with the raw playhead, so the crossfade does not echo', async () => {
    const fixture = await loadFixture('constant-128');
    const play = async (keyLock: boolean) => {
      const kernel = new PlayheadKernel({ sampleRate: SAMPLE_RATE });
      kernel.setStretcher(await realStretcher());
      kernel.handle({ type: 'load', channels: [fixture.samples], sampleRate: fixture.sampleRate });
      kernel.handle({ type: 'setKeyLock', enabled: keyLock });
      kernel.handle({ type: 'setTempoRate', rate: 1.08 });
      kernel.handle({ type: 'play' });
      return onsets(render(kernel, 4).left, SAMPLE_RATE, 0.1);
    };
    const raw = await play(false);
    const stretched = await play(true);
    // Skip the first click while the crossfade to the stretched signal settles.
    for (let i = 1; i < 5; i += 1) expect(Math.abs(stretched[i]! - raw[i]!)).toBeLessThan(0.003 * SAMPLE_RATE);
  });
});
