/**
 * A Sampler Model's on-board effects (#183, ADR-0057): what each one does to
 * a sound, checked on the samples themselves (ADR-0025).
 */
import { describe, expect, it } from 'vitest';
import type { RenderedSound } from '../src/sampler/synth.ts';
import {
  applyUnitEffect,
  ECHO_FEEDBACK_MAX,
  ECHO_FEEDBACK_MIN,
  ECHO_FLOOR,
  echoFeedback,
  echoRepeats,
  MAX_ECHO_REPEATS,
  quantiseDepth,
  transGain,
} from '../src/sampler/unit-effects.ts';

const RATE = 8000;
/** One beat at 120 BPM. */
const BEAT = 0.5;

function impulse(seconds = 0.1, channels = 1): RenderedSound {
  return {
    sampleRate: RATE,
    channels: Array.from({ length: channels }, () => {
      const samples = new Float32Array(Math.round(seconds * RATE));
      samples[0] = 1;
      return samples;
    }),
  };
}

function constant(seconds: number, value = 1): RenderedSound {
  return { sampleRate: RATE, channels: [new Float32Array(Math.round(seconds * RATE)).fill(value)] };
}

/** Where a channel has a sample above the threshold, in samples. */
const peaks = (samples: Float32Array, threshold = 1e-6) => [...samples.keys()].filter((i) => Math.abs(samples[i]!) > threshold);

describe('the echo', () => {
  it('repeats the sound every beat length, each repeat quieter by the feedback', () => {
    const out = applyUnitEffect(impulse(), { type: 'echo', beats: 0.5, depth: 0.5 }, BEAT);
    const delay = 0.5 * BEAT * RATE;
    const feedback = echoFeedback(0.5);
    const repeats = echoRepeats(feedback);
    expect(peaks(out.channels[0]!)).toEqual(Array.from({ length: repeats + 1 }, (_, k) => k * delay));
    for (let k = 0; k <= repeats; k += 1) expect(out.channels[0]![k * delay]).toBeCloseTo(feedback ** k, 5);
    expect(out.channels[0]!.length).toBe(impulse().channels[0]!.length + repeats * delay);
  });

  it('follows the tempo: the same beat length is a shorter delay at a faster tempo', () => {
    const slow = applyUnitEffect(impulse(), { type: 'echo', beats: 1, depth: 0 }, 60 / 100);
    const fast = applyUnitEffect(impulse(), { type: 'echo', beats: 1, depth: 0 }, 60 / 150);
    expect(peaks(slow.channels[0]!)[1]).toBe(Math.round((60 / 100) * RATE));
    expect(peaks(fast.channels[0]!)[1]).toBe(Math.round((60 / 150) * RATE));
  });

  it('rings longer with more depth, but always dies away below −60 dB', () => {
    expect(echoFeedback(0)).toBeCloseTo(ECHO_FEEDBACK_MIN);
    expect(echoFeedback(1)).toBeCloseTo(ECHO_FEEDBACK_MAX);
    expect(ECHO_FEEDBACK_MAX).toBeLessThan(1);
    expect(echoRepeats(echoFeedback(1))).toBeGreaterThan(echoRepeats(echoFeedback(0)));
    for (const depth of [0, 0.5, 1]) {
      const feedback = echoFeedback(depth);
      const repeats = echoRepeats(feedback);
      expect(repeats).toBeLessThanOrEqual(MAX_ECHO_REPEATS);
      expect(feedback ** repeats).toBeLessThan(ECHO_FLOOR * 1.0001);
    }
  });

  it('keeps stereo sounds in stereo, each side echoing itself', () => {
    const sound: RenderedSound = { sampleRate: RATE, channels: [new Float32Array([1, 0, 0, 0]), new Float32Array([0, 0.5, 0, 0])] };
    const out = applyUnitEffect(sound, { type: 'echo', beats: 0.25, depth: 0 }, BEAT);
    const delay = 0.25 * BEAT * RATE;
    expect(out.channels).toHaveLength(2);
    expect(out.channels[0]![delay]).toBeCloseTo(echoFeedback(0));
    expect(out.channels[0]![delay + 1]).toBe(0);
    expect(out.channels[1]![delay + 1]).toBeCloseTo(0.5 * echoFeedback(0));
  });
});

describe('the ping pong', () => {
  it('bounces the repeats between the speakers, right first, and keeps the dry sound in the middle', () => {
    const out = applyUnitEffect(impulse(), { type: 'pingPong', beats: 0.5, depth: 1 }, BEAT);
    const delay = 0.5 * BEAT * RATE;
    const feedback = echoFeedback(1);
    const [left, right] = out.channels as [Float32Array, Float32Array];
    expect(out.channels).toHaveLength(2);
    expect(left[0]).toBe(1);
    expect(right[0]).toBe(1);
    expect(right[delay]).toBeCloseTo(feedback, 5);
    expect(left[delay]).toBe(0);
    expect(left[2 * delay]).toBeCloseTo(feedback ** 2, 5);
    expect(right[2 * delay]).toBe(0);
    expect(right[3 * delay]).toBeCloseTo(feedback ** 3, 5);
  });
});

describe('the trans', () => {
  it('opens for the first half of each beat length and cuts the rest by the depth', () => {
    const period = 0.5 * BEAT;
    expect(transGain(0.25 * period, period, 1)).toBeCloseTo(1);
    expect(transGain(0.75 * period, period, 1)).toBeCloseTo(0);
    expect(transGain(0.75 * period, period, 0.5)).toBeCloseTo(0.5);
    expect(transGain(1.25 * period, period, 1)).toBeCloseTo(1);
    // Depth 0 leaves the sound alone.
    expect(transGain(0.75 * period, period, 0)).toBeCloseTo(1);
  });

  it('chops a held sound on the unit’s beat lines, wherever on the clock the hit starts', () => {
    const period = 0.25 * BEAT;
    const onBeat = applyUnitEffect(constant(1), { type: 'trans', beats: 0.25, depth: 1 }, BEAT, 0).channels[0]!;
    const late = applyUnitEffect(constant(1), { type: 'trans', beats: 0.25, depth: 1 }, BEAT, period / 2).channels[0]!;
    const at = (seconds: number) => Math.round(seconds * RATE);
    expect(onBeat[at(period * 0.25)]).toBeCloseTo(1);
    expect(onBeat[at(period * 0.75)]).toBeCloseTo(0);
    // Started half a period in, the hit starts closed and opens on the next beat line.
    expect(late[at(period * 0.25)]).toBeCloseTo(0);
    expect(late[at(period * 0.75)]).toBeCloseTo(1);
    expect(onBeat.length).toBe(RATE);
  });

  it('ramps its cuts so they don’t click', () => {
    const out = applyUnitEffect(constant(1), { type: 'trans', beats: 0.5, depth: 1 }, BEAT).channels[0]!;
    let largest = 0;
    for (let i = 1; i < out.length; i += 1) largest = Math.max(largest, Math.abs(out[i]! - out[i - 1]!));
    // A 2 ms ramp at 8 kHz is 16 samples.
    expect(largest).toBeLessThanOrEqual(1 / 15);
  });
});

describe('every effect', () => {
  it('leaves the sound it was given untouched', () => {
    for (const type of ['echo', 'pingPong', 'trans'] as const) {
      const sound = constant(0.05, 0.5);
      applyUnitEffect(sound, { type, beats: 0.25, depth: 1 }, BEAT);
      expect(sound.channels[0]!.every((sample) => sample === 0.5)).toBe(true);
    }
  });

  it('applies the depth in steps, so the runtime can keep what it rendered', () => {
    expect(quantiseDepth(0.52)).toBeCloseTo(0.5);
    expect(quantiseDepth(0.53)).toBeCloseTo(0.55);
    expect(quantiseDepth(2)).toBe(1);
    expect(quantiseDepth(-1)).toBe(0);
  });
});
