import { describe, expect, it } from 'vitest';
import { readHermite } from '../src/dsp/interpolate.ts';
import { jogModeFor, nudgeOffset, revolutionsToSeconds, SCRATCH_TUNING, scratchTargetRate } from '../src/dsp/jog.ts';
import { keyLockEngaged, KeyLockMix, stretchWindowEnd } from '../src/dsp/key-lock.ts';
import { resizeLoop, wrapIntoLoop } from '../src/dsp/loop.ts';
import { freeRunningRate, PITCH_BEND_MAX, pitchBendOffset, smoothingCoefficient, TEMPO_RANGES, tempoRate, tempoRangeFraction } from '../src/dsp/rate.ts';

describe('tempo fader rate maths', () => {
  it.each([
    [6, 1.06, 0.94],
    [10, 1.1, 0.9],
    [16, 1.16, 0.84],
    ['wide', 2, 0],
  ] as const)('±%s range runs from %s at full speed-up to %s at full slow-down', (range, fastest, slowest) => {
    expect(tempoRate(1, range)).toBeCloseTo(fastest, 12);
    expect(tempoRate(-1, range)).toBeCloseTo(slowest, 12);
    expect(tempoRate(0, range)).toBe(1);
    expect(tempoRate(0.5, range)).toBeCloseTo(1 + tempoRangeFraction(range) / 2, 12);
  });

  it('offers exactly the ±6%, ±10%, ±16% and wide ranges', () => {
    expect(TEMPO_RANGES).toEqual([6, 8, 10, 16, 50, 'wide']);
  });

  it('clamps the fader to its travel', () => {
    expect(tempoRate(3, 10)).toBeCloseTo(1.1, 12);
    expect(tempoRate(-3, 10)).toBeCloseTo(0.9, 12);
  });
});

describe('pitch bend maths', () => {
  it('bends by up to ±4% of the rate and releases to nothing', () => {
    expect(pitchBendOffset(1)).toBe(PITCH_BEND_MAX);
    expect(pitchBendOffset(-1)).toBe(-PITCH_BEND_MAX);
    expect(pitchBendOffset(0)).toBe(0);
    expect(pitchBendOffset(5)).toBe(PITCH_BEND_MAX);
  });

  it('bends relative to the tempo rate and never goes negative', () => {
    expect(freeRunningRate(1.1, pitchBendOffset(1), 0)).toBeCloseTo(1.1 * 1.04, 12);
    expect(freeRunningRate(1.1, pitchBendOffset(-1), 0)).toBeCloseTo(1.1 * 0.96, 12);
    expect(freeRunningRate(0.1, 0, -2)).toBe(0);
  });

  it('smooths with a one-pole coefficient that reaches 63% after one time constant', () => {
    const sampleRate = 48_000;
    const k = smoothingCoefficient(0.08, sampleRate);
    let value = 0;
    for (let i = 0; i < 0.08 * sampleRate; i += 1) value += (1 - value) * k;
    expect(value).toBeCloseTo(1 - Math.exp(-1), 3);
    expect(smoothingCoefficient(0, sampleRate)).toBe(1);
  });
});

describe('jog mapping', () => {
  it('scratches only from the top of the jog in vinyl mode', () => {
    expect(jogModeFor('top', true)).toBe('scratch');
    expect(jogModeFor('top', false)).toBe('nudge');
    expect(jogModeFor('edge', true)).toBe('nudge');
    expect(jogModeFor('edge', false)).toBe('nudge');
  });

  it('maps one revolution to 1.8 s of audio, as a 33⅓ RPM record', () => {
    expect(revolutionsToSeconds(1)).toBeCloseTo(1.8, 12);
    expect(revolutionsToSeconds(-0.5)).toBeCloseTo(-0.9, 12);
  });

  it('holds still when the hand holds still and runs backwards when the hand is behind', () => {
    expect(scratchTargetRate(10, 10)).toBe(0);
    expect(scratchTargetRate(10.006, 10)).toBeCloseTo(0.006 / SCRATCH_TUNING.followSeconds, 9);
    expect(scratchTargetRate(9.99, 10)).toBeLessThan(0);
    expect(scratchTargetRate(20, 10)).toBe(SCRATCH_TUNING.maxRate);
    expect(scratchTargetRate(0, 10)).toBe(-SCRATCH_TUNING.maxRate);
  });

  it('is critically damped, so the playhead never overshoots the hand', () => {
    expect(SCRATCH_TUNING.followSeconds).toBeCloseTo(4 * SCRATCH_TUNING.rateSmoothingSeconds, 12);
  });

  it('turns jog edge speed into a bounded nudge', () => {
    expect(nudgeOffset(1)).toBeCloseTo(0.2, 12);
    expect(nudgeOffset(-1)).toBeCloseTo(-0.2, 12);
    expect(nudgeOffset(100)).toBe(0.5);
  });
});

describe('loop boundary maths', () => {
  const loop = { start: 1000, end: 2000 };

  it('wraps an overshoot back to loop-in, keeping the remainder so the length is exact', () => {
    expect(wrapIntoLoop(2000, loop)).toBe(1000);
    expect(wrapIntoLoop(2000.25, loop)).toBeCloseTo(1000.25, 12);
    expect(wrapIntoLoop(3500, loop)).toBe(1500);
    expect(wrapIntoLoop(1999.5, loop)).toBe(1999.5);
  });

  it('halves and doubles anchored at loop-in', () => {
    expect(resizeLoop(loop, 0.5, 10, 1e6)).toEqual({ start: 1000, end: 1500 });
    expect(resizeLoop(loop, 2, 10, 1e6)).toEqual({ start: 1000, end: 3000 });
  });

  it('refuses loops that are too short or run off the end', () => {
    expect(resizeLoop({ start: 0, end: 15 }, 0.5, 10, 1e6)).toBeNull();
    expect(resizeLoop(loop, 2, 10, 2500)).toBeNull();
  });
});

describe('interpolation', () => {
  it('passes through the samples and reads silence outside the buffer', () => {
    const samples = Float32Array.from([0, 1, 0, -1, 0]);
    expect(readHermite(samples, 1)).toBe(1);
    expect(readHermite(samples, 3)).toBe(-1);
    expect(readHermite(samples, -5)).toBe(0);
    expect(readHermite(samples, 10)).toBe(0);
  });

  it('reproduces a smooth signal between samples', () => {
    const samples = Float32Array.from({ length: 64 }, (_, i) => Math.sin(i / 8));
    expect(readHermite(samples, 20.5)).toBeCloseTo(Math.sin(20.5 / 8), 4);
  });
});

describe('key lock bypass state', () => {
  const base = { enabled: true, available: true, touched: false, rate: 1.08 };

  it('stretches when key lock is on and the jog is untouched', () => {
    expect(keyLockEngaged(base)).toBe(true);
  });

  it('is bypassed while the jog or platter is touched', () => {
    expect(keyLockEngaged({ ...base, touched: true })).toBe(false);
  });

  it('is off when switched off or when Stretch has not loaded', () => {
    expect(keyLockEngaged({ ...base, enabled: false })).toBe(false);
    expect(keyLockEngaged({ ...base, available: false })).toBe(false);
  });

  it('is bypassed when stopped or reversing', () => {
    expect(keyLockEngaged({ ...base, rate: 0 })).toBe(false);
    expect(keyLockEngaged({ ...base, rate: -1 })).toBe(false);
  });

  it('crossfades between raw and stretched signals rather than switching', () => {
    const mix = new KeyLockMix(1000);
    expect(mix.next(true)).toBeCloseTo(0.05, 9);
    for (let i = 0; i < 30; i += 1) mix.next(true);
    expect(mix.value).toBe(1);
    expect(mix.next(false)).toBeCloseTo(0.95, 9);
    expect(mix.needsStretcher(false)).toBe(true);
    for (let i = 0; i < 30; i += 1) mix.next(false);
    expect(mix.needsStretcher(false)).toBe(false);
  });

  it('looks further ahead the faster it plays, to line up with the raw playhead', () => {
    const latency = { inputLatency: 100, outputLatency: 100 };
    expect(stretchWindowEnd(1000, 1, latency)).toBe(1200);
    expect(stretchWindowEnd(1000, 1.5, latency)).toBe(1250);
  });
});
