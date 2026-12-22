import { describe, expect, it } from 'vitest';
import { revolutionsToSeconds } from '../src/dsp/jog.ts';
import { advanceSlip, slipDiverted, slipPositionAfter } from '../src/dsp/slip.ts';
import {
  brakeDistanceSeconds,
  motorRampRate,
  needleDropSeconds,
  needleRadius,
  onRecord,
  platterSpeedFactor,
  TWELVE_INCH_GROOVES,
} from '../src/dsp/turntable.ts';
import { PlayheadKernel } from '../src/playhead/kernel.ts';
import type { PlayheadReport } from '../src/playhead/messages.ts';
import { ANY_DECK_MODEL, type DeckModelCapabilities } from '../src/protocol.ts';
import { decodeWavBytes, loadFixtureOnto, SAMPLE_RATE, sine, startTestEngine } from './helpers.ts';

const BLOCK = 128;

/** A kernel playing a 20-second tone, which has something to hear at every position. */
function toneKernel(seconds = 20) {
  const kernel = new PlayheadKernel({ sampleRate: SAMPLE_RATE });
  kernel.handle({ type: 'load', channels: [sine(440, seconds, SAMPLE_RATE)], sampleRate: SAMPLE_RATE });
  return kernel;
}

/** Renders `seconds` and returns the last report and every block's rate. */
function render(kernel: PlayheadKernel, seconds: number) {
  const blocks = Math.round((seconds * SAMPLE_RATE) / BLOCK);
  const out = [new Float32Array(BLOCK), new Float32Array(BLOCK)];
  const rates: number[] = [];
  let report: PlayheadReport | null = null;
  let peak = 0;
  for (let b = 0; b < blocks; b += 1) {
    for (const message of kernel.process(out, BLOCK, 0)) if (message.type === 'report') report = message;
    rates.push(kernel.rate);
    for (const sample of out[0]!) peak = Math.max(peak, Math.abs(sample));
  }
  return { report: report!, rates, peak };
}

describe('turntable maths', () => {
  it('plays 45 RPM 1.35 times as fast as 33⅓', () => {
    expect(platterSpeedFactor(33)).toBe(1);
    expect(platterSpeedFactor(45)).toBeCloseTo(1.35, 10);
  });

  it('ramps the motor at a steady rate, and holds it at each end', () => {
    expect(motorRampRate(1, 0, 0, 0.8)).toBe(1);
    expect(motorRampRate(1, 0, 0.4, 0.8)).toBeCloseTo(0.5, 10);
    expect(motorRampRate(1, 0, 0.8, 0.8)).toBe(0);
    expect(motorRampRate(1, 0, 2, 0.8)).toBe(0);
    expect(motorRampRate(0, 1.35, 0.25, 0.5)).toBeCloseTo(0.675, 10);
    // No ramp time means an instant change.
    expect(motorRampRate(0, 1, 0, 0)).toBe(1);
  });

  it('works out how far the record travels while braking', () => {
    expect(brakeDistanceSeconds(1, 1)).toBe(0.5);
    expect(brakeDistanceSeconds(1.35, 0.4)).toBeCloseTo(0.27, 10);
    expect(brakeDistanceSeconds(1, 0)).toBe(0);
  });

  it('maps the needle between the lead-in and run-out grooves, both ways', () => {
    const { startRadius, endRadius } = TWELVE_INCH_GROOVES;
    expect(needleRadius(0, 300)).toBe(startRadius);
    expect(needleRadius(300, 300)).toBe(endRadius);
    expect(needleRadius(150, 300)).toBeCloseTo((startRadius + endRadius) / 2, 10);
    for (const seconds of [0, 12.5, 90, 299.9]) expect(needleDropSeconds(needleRadius(seconds, 300), 300)).toBeCloseTo(seconds, 8);
  });

  it('drops the needle at the start when it lands outside the grooves, and at the end in the run-out', () => {
    expect(needleDropSeconds(0.99, 240)).toBe(0);
    expect(needleDropSeconds(0.2, 240)).toBe(240);
    expect(needleDropSeconds(0.5, 0)).toBe(0);
    expect(onRecord(0.9)).toBe(true);
    expect(onRecord(0.1)).toBe(false);
    expect(onRecord(1.1)).toBe(false);
  });
});

describe('slip maths', () => {
  it('runs the silent playhead only while a scratch, loop or reverse pulls the heard one away', () => {
    expect(slipDiverted({ scratching: false, looping: false, reversing: false })).toBe(false);
    expect(slipDiverted({ scratching: true, looping: false, reversing: false })).toBe(true);
    expect(slipDiverted({ scratching: false, looping: true, reversing: false })).toBe(true);
    expect(slipDiverted({ scratching: false, looping: false, reversing: true })).toBe(true);
  });

  it('moves the silent playhead forwards at the motor speed, stopping at the end of the Track', () => {
    expect(advanceSlip(100, 1.1, 1000)).toBeCloseTo(101.1, 10);
    expect(advanceSlip(100, -1, 1000)).toBe(100);
    expect(advanceSlip(999.5, 1, 1000)).toBe(1000);
    expect(slipPositionAfter(0, 1.08, SAMPLE_RATE, 10 * SAMPLE_RATE)).toBeCloseTo(1.08 * SAMPLE_RATE, 6);
    let position = 0;
    for (let i = 0; i < 4800; i += 1) position = advanceSlip(position, 0.92, Infinity);
    expect(position).toBeCloseTo(slipPositionAfter(0, 0.92, 4800, Infinity), 6);
  });
});

describe('the playhead on a turntable: start-up and brake', () => {
  it('brakes to a standstill over the brake time, covering half the distance of full speed', () => {
    const kernel = toneKernel();
    kernel.handle({ type: 'play' });
    render(kernel, 1);
    const before = kernel.positionSeconds;
    kernel.handle({ type: 'pause', rampSeconds: 0.5 });
    const halfway = render(kernel, 0.25);
    expect(halfway.report.playing).toBe(false);
    expect(halfway.report.motorRate).toBeCloseTo(0.5, 1);
    expect(kernel.rate).toBeGreaterThan(0.4);
    expect(kernel.rate).toBeLessThan(0.6);
    const stopped = render(kernel, 0.5);
    expect(kernel.rate).toBeCloseTo(0, 3);
    expect(stopped.report.motorRate).toBe(0);
    // Half of 0.5 s at full speed, give or take the motor's 8 ms smoothing.
    expect(Math.abs(kernel.positionSeconds - before - brakeDistanceSeconds(1, 0.5))).toBeLessThan(0.015);
  });

  it('stops dead without a brake time, as a CDJ does', () => {
    const kernel = toneKernel();
    kernel.handle({ type: 'play' });
    render(kernel, 0.5);
    kernel.handle({ type: 'pause' });
    render(kernel, 0.01);
    expect(kernel.rate).toBe(0);
  });

  it('spins up to speed over the start-up time', () => {
    const kernel = toneKernel();
    kernel.handle({ type: 'play', rampSeconds: 0.4 });
    const early = render(kernel, 0.2);
    expect(early.report.playing).toBe(true);
    expect(kernel.rate).toBeGreaterThan(0.4);
    expect(kernel.rate).toBeLessThan(0.6);
    render(kernel, 0.4);
    expect(kernel.rate).toBeCloseTo(1, 3);
    // The ramp covers half its 0.4 s at full speed, then 0.2 s more at full speed.
    expect(Math.abs(kernel.positionSeconds - (0.2 + 0.2))).toBeLessThan(0.015);
  });

  it('keeps the motor turning under a held record, so the platter spins while the player scratches', () => {
    const kernel = toneKernel();
    kernel.handle({ type: 'play' });
    render(kernel, 0.5);
    kernel.handle({ type: 'jogTouch', mode: 'scratch' });
    const held = render(kernel, 0.3);
    expect(Math.abs(kernel.rate)).toBeLessThan(0.01);
    expect(held.report.motorRate).toBe(1);
  });
});

describe('reverse', () => {
  it('plays backwards through the playhead at the tempo rate', () => {
    const kernel = toneKernel();
    kernel.handle({ type: 'seek', seconds: 10 });
    kernel.handle({ type: 'setTempoRate', rate: 1.08 });
    kernel.handle({ type: 'play' });
    render(kernel, 0.1);
    kernel.handle({ type: 'setReverse', enabled: true });
    const { report, peak } = render(kernel, 2);
    expect(report.rate).toBeCloseTo(-1.08, 3);
    expect(report.motorRate).toBeCloseTo(-1.08, 6);
    expect(report.reverse).toBe(true);
    expect(peak).toBeGreaterThan(0.4);
    expect(kernel.positionSeconds).toBeCloseTo(10 + 0.1 * 1.08 - 2 * 1.08, 1);
  });

  it('turns round smoothly and plays forwards again when switched off', () => {
    const kernel = toneKernel();
    kernel.handle({ type: 'seek', seconds: 5 });
    kernel.handle({ type: 'play' });
    kernel.handle({ type: 'setReverse', enabled: true });
    render(kernel, 1);
    kernel.handle({ type: 'setReverse', enabled: false });
    const { rates } = render(kernel, 0.2);
    expect(rates.at(-1)).toBeCloseTo(1, 3);
    // The motor smoothing turns it round rather than flipping in one sample.
    expect(rates[0]!).toBeGreaterThan(-1);
  });

  it('stops at the start of the Track', () => {
    const kernel = toneKernel();
    kernel.handle({ type: 'seek', seconds: 0.5 });
    kernel.handle({ type: 'play' });
    kernel.handle({ type: 'setReverse', enabled: true });
    const { report } = render(kernel, 1);
    expect(kernel.positionSeconds).toBe(0);
    expect(report.playing).toBe(false);
    expect(kernel.rate).toBe(0);
  });

  it('wraps from loop-in back to loop-out inside an active loop', () => {
    const kernel = toneKernel();
    kernel.handle({ type: 'setLoop', startSeconds: 2, endSeconds: 3 });
    kernel.handle({ type: 'seek', seconds: 2.5 });
    kernel.handle({ type: 'play' });
    kernel.handle({ type: 'setReverse', enabled: true });
    render(kernel, 0.8);
    // 0.5 s back to loop-in, then 0.3 s back from loop-out.
    expect(kernel.positionSeconds).toBeCloseTo(2.7, 1);
  });
});

describe('slip', () => {
  it('returns to where the Track would have been after a scratch', () => {
    const kernel = toneKernel();
    kernel.handle({ type: 'setSlip', enabled: true });
    kernel.handle({ type: 'seek', seconds: 4 });
    kernel.handle({ type: 'play' });
    render(kernel, 0.5);
    kernel.handle({ type: 'jogTouch', mode: 'scratch' });
    kernel.handle({ type: 'jogMove', revolutions: -0.5 });
    const during = render(kernel, 1);
    // The heard playhead is held back by the scratch; the silent one has run on for the whole second.
    expect(kernel.positionSeconds).toBeCloseTo(4.5 - revolutionsToSeconds(0.5), 1);
    expect(during.report.slipSeconds).toBeCloseTo(5.5, 2);
    kernel.handle({ type: 'jogRelease' });
    const after = render(kernel, 0.25);
    expect(kernel.positionSeconds).toBeCloseTo(5.75, 2);
    expect(after.report.slipSeconds).toBeNull();
    expect(kernel.rate).toBeCloseTo(1, 3);
  });

  it('carries on from the silent playhead when a loop is exited', () => {
    const kernel = toneKernel();
    kernel.handle({ type: 'setSlip', enabled: true });
    kernel.handle({ type: 'seek', seconds: 2 });
    kernel.handle({ type: 'play' });
    render(kernel, 0.25);
    kernel.handle({ type: 'setLoop', startSeconds: 2, endSeconds: 2.5 });
    render(kernel, 2);
    expect(kernel.positionSeconds).toBeGreaterThanOrEqual(2);
    expect(kernel.positionSeconds).toBeLessThan(2.5);
    kernel.handle({ type: 'loopExit' });
    render(kernel, 0.01);
    expect(kernel.positionSeconds).toBeCloseTo(2.25 + 2 + 0.01, 2);
  });

  it('carries on from the silent playhead when reverse is switched off, at the tempo rate', () => {
    const kernel = toneKernel();
    kernel.handle({ type: 'setSlip', enabled: true });
    kernel.handle({ type: 'setTempoRate', rate: 0.92 });
    kernel.handle({ type: 'seek', seconds: 6 });
    kernel.handle({ type: 'play' });
    render(kernel, 0.5);
    kernel.handle({ type: 'setReverse', enabled: true });
    const reversing = render(kernel, 1);
    expect(reversing.report.slipSeconds).toBeCloseTo(6 + 1.5 * 0.92, 2);
    kernel.handle({ type: 'setReverse', enabled: false });
    render(kernel, 0.5);
    expect(kernel.positionSeconds).toBeCloseTo(6 + 2 * 0.92, 2);
  });

  it('stays where the scratch left it with slip off', () => {
    const kernel = toneKernel();
    kernel.handle({ type: 'seek', seconds: 4 });
    kernel.handle({ type: 'play' });
    render(kernel, 0.5);
    kernel.handle({ type: 'jogTouch', mode: 'scratch' });
    render(kernel, 1);
    kernel.handle({ type: 'jogRelease' });
    const { report } = render(kernel, 0.5);
    expect(report.slipSeconds).toBeNull();
    expect(kernel.positionSeconds).toBeLessThan(5);
  });

  it('starts again from a jump, such as a seek, instead of returning to before it', () => {
    const kernel = toneKernel();
    kernel.handle({ type: 'setSlip', enabled: true });
    kernel.handle({ type: 'play' });
    kernel.handle({ type: 'jogTouch', mode: 'scratch' });
    render(kernel, 0.5);
    kernel.handle({ type: 'seek', seconds: 12 });
    render(kernel, 0.5);
    kernel.handle({ type: 'jogRelease' });
    render(kernel, 0.5);
    expect(kernel.positionSeconds).toBeCloseTo(12.5 + 0.5, 1);
  });
});

describe('Deck Model capabilities in the engine', () => {
  const TURNTABLE: DeckModelCapabilities = { reverse: false, slip: false, keyLock: false, vinylMode: 'always', platterSpeeds: [33, 45], tempoRanges: [8, 16] };

  it('refuses reverse, slip, key lock and 45 RPM on a Deck Model without them, from any input', async () => {
    const test = await startTestEngine();
    test.engine.send({ type: 'deck.setCapabilities', deck: 'left', capabilities: TURNTABLE });
    test.engine.send({ type: 'deck.setCapabilities', deck: 'right', capabilities: { ...ANY_DECK_MODEL, reverse: false, slip: false, platterSpeeds: [33] } });
    test.events.length = 0;
    test.engine.send({ type: 'deck.setReverse', deck: 'right', enabled: true });
    test.engine.send({ type: 'deck.setSlip', deck: 'right', enabled: true });
    test.engine.send({ type: 'deck.setKeyLock', deck: 'left', enabled: true });
    test.engine.send({ type: 'deck.setPlatterSpeed', deck: 'right', speed: 45 });
    test.engine.send({ type: 'deck.setTempoRange', deck: 'left', range: 'wide' });
    test.engine.send({ type: 'deck.setVinylMode', deck: 'left', enabled: false });
    expect(test.events.map((event) => event.type === 'CommandRejected' && event.command)).toEqual([
      'deck.setReverse',
      'deck.setSlip',
      'deck.setKeyLock',
      'deck.setPlatterSpeed',
      'deck.setTempoRange',
      'deck.setVinylMode',
    ]);
    const { left, right } = test.engine.getSnapshot().decks;
    expect(right.reverse).toBe(false);
    expect(right.slip.enabled).toBe(false);
    expect(left.keyLock.enabled).toBe(false);
  });

  it('allows them on a Deck Model that has them', async () => {
    const test = await startTestEngine();
    test.engine.send({ type: 'deck.setCapabilities', deck: 'left', capabilities: { ...ANY_DECK_MODEL, reverse: true, slip: true } });
    test.engine.send({ type: 'deck.setReverse', deck: 'left', enabled: true });
    test.engine.send({ type: 'deck.setSlip', deck: 'left', enabled: true });
    expect(test.events.filter((event) => event.type === 'CommandRejected')).toEqual([]);
    expect(test.engine.getSnapshot().decks.left).toMatchObject({ reverse: true, slip: { enabled: true, positionSeconds: null } });
  });

  it('switches off what a newly placed Deck Model lacks, and moves to its settings', async () => {
    const test = await startTestEngine();
    test.engine.send({ type: 'deck.setReverse', deck: 'left', enabled: true });
    test.engine.send({ type: 'deck.setSlip', deck: 'left', enabled: true });
    test.engine.send({ type: 'deck.setKeyLock', deck: 'left', enabled: true });
    test.engine.send({ type: 'deck.setVinylMode', deck: 'left', enabled: false });
    test.engine.send({ type: 'deck.setTempoRange', deck: 'left', range: 'wide' });
    test.engine.send({ type: 'deck.setCapabilities', deck: 'left', capabilities: TURNTABLE });
    const deck = test.engine.getSnapshot().decks.left;
    expect(deck).toMatchObject({ reverse: false, slip: { enabled: false }, vinylMode: true, platterSpeed: 33, tempo: { range: 16 } });
    expect(deck.keyLock.enabled).toBe(false);
    expect(deck.capabilities).toEqual(TURNTABLE);
  });

  it('takes capabilities before the night starts', async () => {
    const { createEngine } = await import('../src/engine.ts');
    const { createFakeBackend } = await import('../src/testing/fake-backend.ts');
    const engine = createEngine({ backend: createFakeBackend({ decode: decodeWavBytes }) });
    const rejected: string[] = [];
    engine.subscribe((event) => event.type === 'CommandRejected' && rejected.push(event.reason));
    engine.send({ type: 'deck.setCapabilities', deck: 'right', capabilities: TURNTABLE });
    expect(rejected).toEqual([]);
    expect(engine.getSnapshot().decks.right.capabilities).toEqual(TURNTABLE);
  });

  it('plays a turntable at 45 RPM 1.35 times as fast, and its BPM follows', async () => {
    const test = await startTestEngine();
    test.engine.send({ type: 'deck.setCapabilities', deck: 'left', capabilities: TURNTABLE });
    await loadFixtureOnto(test, 'left', 'constant-120');
    test.backend.advance(0.5);
    test.engine.send({ type: 'deck.setPlatterSpeed', deck: 'left', speed: 45 });
    test.engine.send({ type: 'deck.play', deck: 'left' });
    test.backend.advance(1);
    const deck = test.engine.getSnapshot().decks.left;
    expect(deck.tempo.rate).toBeCloseTo(1.35, 6);
    expect(deck.positionSeconds).toBeCloseTo(1.35, 1);
    expect(deck.bpm).toBeCloseTo(120 * 1.35, 0);
  });

  it('brakes a turntable through the engine with the stop button’s brake time', async () => {
    const test = await startTestEngine();
    test.engine.send({ type: 'deck.setCapabilities', deck: 'left', capabilities: TURNTABLE });
    await loadFixtureOnto(test, 'left', 'constant-120');
    test.engine.send({ type: 'deck.play', deck: 'left', motorRampSeconds: 0.3 });
    test.backend.advance(1);
    const before = test.engine.getSnapshot().decks.left.positionSeconds;
    test.engine.send({ type: 'deck.pause', deck: 'left', motorRampSeconds: 0.6 });
    test.backend.advance(0.3);
    const braking = test.engine.getSnapshot().decks.left;
    expect(braking.playing).toBe(false);
    expect(braking.motorRate).toBeGreaterThan(0.3);
    expect(braking.motorRate).toBeLessThan(0.7);
    test.backend.advance(0.5);
    expect(test.engine.getSnapshot().decks.left.positionSeconds - before).toBeCloseTo(0.3, 1);
  });

  it('rejects a bad brake time and bad capabilities', async () => {
    const test = await startTestEngine();
    test.events.length = 0;
    test.engine.send({ type: 'deck.pause', deck: 'left', motorRampSeconds: 9 });
    test.engine.send({ type: 'deck.setCapabilities', deck: 'left', capabilities: { ...TURNTABLE, platterSpeeds: [78] } as unknown as DeckModelCapabilities });
    expect(test.events).toEqual([
      { type: 'CommandRejected', command: 'deck.pause', reason: 'motorRampSeconds must be from 0 to 5' },
      { type: 'CommandRejected', command: 'deck.setCapabilities', reason: 'capabilities.platterSpeeds must list some of 33, 45' },
    ]);
  });
});
