/**
 * The Sampler Models' follow-ups (ADR-0057): the touch strip's Pad Roll
 * (#182), the on-board effects (#183), the player's own samples on pads
 * (#184) and whole patterns loaded at once, as a saved pattern is (#185).
 */
import { describe, expect, it } from 'vitest';
import { validateCommand } from '../src/protocol.ts';
import { renderSamplerSound, SAMPLER_KITS } from '../src/sampler/kits.ts';
import { MAX_PAD_SAMPLE_SECONDS } from '../src/sampler/runtime.ts';
import { DEFAULT_SAMPLER_UNIT, NO_SAMPLES } from '../src/sampler/state.ts';
import { applyUnitEffect, DEFAULT_UNIT_EFFECT } from '../src/sampler/unit-effects.ts';
import { SAMPLE_RATE, startTestEngine, wavBlob, type TestEngine } from './helpers.ts';

function manualRepeater() {
  const callbacks = new Set<() => void>();
  return {
    repeat: (tick: () => void) => {
      callbacks.add(tick);
      return () => {
        callbacks.delete(tick);
      };
    },
    tick: () => {
      for (const callback of callbacks) callback();
    },
  };
}
type Timer = ReturnType<typeof manualRepeater>;

function run(test: TestEngine, timer: Timer, seconds: number): void {
  for (let elapsed = 0; elapsed < seconds - 1e-9; elapsed += 0.025) {
    test.backend.advance(0.025);
    timer.tick();
  }
}

/** A started engine with the left unit free-running at 120 BPM and its Step Sequencer stopped. */
async function freeUnit(timer: Timer) {
  const test = await startTestEngine({ repeat: timer.repeat });
  test.engine.send({ type: 'sampler.setSync', sampler: 'left', sync: 'free' });
  return test;
}

/** Waits for a sample to decode and land on its pad. */
async function loaded(test: TestEngine) {
  for (let i = 0; i < 20; i += 1) await Promise.resolve();
  await test.settle();
}

describe('the new unit commands', () => {
  it('accepts each one', () => {
    const steps = Array.from({ length: 16 }, () => 'x...............');
    for (const command of [
      { type: 'sampler.startRoll', sampler: 'left', pad: 2, division: 32 },
      { type: 'sampler.stopRoll', sampler: 'right' },
      { type: 'sampler.setEffect', sampler: 'left', effect: 'pingPong' },
      { type: 'sampler.setEffectBeats', sampler: 'left', beats: 0.75 },
      { type: 'sampler.setEffectDepth', sampler: 'right', depth: 0.3 },
      { type: 'sampler.setEffectOn', sampler: 'right', on: true },
      { type: 'sampler.setSteps', sampler: 'left', steps },
      { type: 'sampler.clearSample', sampler: 'left', pad: 15 },
    ]) {
      expect(validateCommand(command)).toEqual({ ok: true, command });
    }
    expect(validateCommand({ type: 'sampler.loadSample', sampler: 'left', pad: 0, file: new Blob(['x']), fileName: 'a.wav' })).toMatchObject({ ok: true });
  });

  it('refuses each with a reason', () => {
    const refusals: [unknown, string][] = [
      [{ type: 'sampler.startRoll', sampler: 'left', pad: 16, division: 16 }, 'pad must be a whole number from 0 to 15'],
      [{ type: 'sampler.startRoll', sampler: 'left', pad: 0, division: 12 }, 'division must be one of 4, 8, 16, 32'],
      [{ type: 'sampler.stopRoll' }, 'sampler must be "left" or "right"'],
      [{ type: 'sampler.setEffect', sampler: 'left', effect: 'reverb' }, 'effect must be one of echo, pingPong, trans'],
      [{ type: 'sampler.setEffectBeats', sampler: 'left', beats: 2 }, 'beats must be one of 0.25, 0.5, 0.75, 1'],
      [{ type: 'sampler.setEffectDepth', sampler: 'left', depth: 1.5 }, 'depth must be between 0 and 1'],
      [{ type: 'sampler.setEffectOn', sampler: 'left', on: 1 }, 'on must be true or false'],
      [{ type: 'sampler.setSteps', sampler: 'left', steps: ['x'] }, 'steps must be 16 rows of 16 steps, each "x" or "."'],
      [{ type: 'sampler.setSteps', sampler: 'left', steps: Array.from({ length: 16 }, () => 'o...............') }, 'steps must be 16 rows of 16 steps, each "x" or "."'],
      [{ type: 'sampler.loadSample', sampler: 'left', pad: 0, file: 'a.wav', fileName: 'a.wav' }, 'file must be a Blob or File'],
      [{ type: 'sampler.loadSample', sampler: 'left', pad: 0, file: new Blob(['x']) }, 'fileName must be a string'],
      [{ type: 'sampler.clearSample', sampler: 'left', pad: -1 }, 'pad must be a whole number from 0 to 15'],
    ];
    for (const [command, reason] of refusals) expect(validateCommand(command), JSON.stringify(command)).toEqual({ ok: false, reason });
  });

  it('start each unit with no roll, its effect off and every pad on its kit sound', async () => {
    const test = await startTestEngine();
    const { left, right } = test.engine.getSnapshot().sampler.units;
    for (const unit of [left, right]) expect(unit).toMatchObject({ roll: null, effect: DEFAULT_UNIT_EFFECT, samples: NO_SAMPLES });
    expect(DEFAULT_SAMPLER_UNIT.effect.on).toBe(false);
  });
});

describe('the Pad Roll', () => {
  it('repeats its pad on the unit’s clock, at the division, until it stops', async () => {
    const timer = manualRepeater();
    const test = await freeUnit(timer);
    // 120 BPM: a bar is 2 seconds.
    for (const [division, gap] of [
      [4, 0.5],
      [8, 0.25],
      [16, 0.125],
      [32, 0.0625],
    ] as const) {
      (test.backend.samplerPlays as unknown[]).length = 0;
      test.engine.send({ type: 'sampler.startRoll', sampler: 'left', pad: 1, division });
      run(test, timer, 2);
      const times = test.backend.samplerPlays.map((play) => play.when);
      const gaps = times.slice(1).map((time, i) => time - times[i]!);
      expect(gaps.length, `1/${division}`).toBeGreaterThanOrEqual(division - 2);
      for (const each of gaps) expect(each, `1/${division}`).toBeCloseTo(gap, 6);
    }
    expect(test.engine.getSnapshot().sampler.units.left.roll).toEqual({ pad: 1, division: 32 });
    test.engine.send({ type: 'sampler.stopRoll', sampler: 'left' });
    run(test, timer, 0.2);
    const count = test.backend.samplerPlays.length;
    run(test, timer, 1);
    expect(test.backend.samplerPlays.length).toBe(count);
    expect(test.engine.getSnapshot().sampler.units.left.roll).toBeNull();
  });

  it('lands on the same sixteenths as the Step Sequencer, plays the pad’s sound at the unit’s level, and sends no pad events', async () => {
    const timer = manualRepeater();
    const test = await freeUnit(timer);
    test.engine.send({ type: 'sampler.setLevel', sampler: 'left', level: 0.3 });
    test.engine.send({ type: 'sampler.setSteps', sampler: 'left', steps: Array.from({ length: 16 }, (_, pad) => (pad === 0 ? 'x...x...x...x...' : '................')) });
    test.engine.send({ type: 'sampler.setPlaying', sampler: 'left', playing: true });
    test.engine.send({ type: 'sampler.startRoll', sampler: 'left', pad: 2, division: 16 });
    run(test, timer, 1);
    const kick = renderSamplerSound(SAMPLER_KITS.drums[0], SAMPLE_RATE, 0.5).channels[0]!.length;
    const kicks = test.backend.samplerPlays.filter((play) => play.sound.channels[0]!.length === kick).map((play) => play.when);
    const rolls = test.backend.samplerPlays.filter((play) => play.sound.channels[0]!.length !== kick).map((play) => play.when);
    expect(kicks.length).toBeGreaterThan(1);
    // Every kick falls on a roll hit: the same clock.
    for (const time of kicks.slice(1)) expect(rolls.some((roll) => Math.abs(roll - time) < 1e-9)).toBe(true);
    expect(test.backend.samplerPlays.every((play) => play.gain === 0.3)).toBe(true);
    expect(test.events.some((event) => event.type === 'SamplePadTriggered')).toBe(false);
  });

  it('waits for the night to start, like the Step Sequencer', async () => {
    const timer = manualRepeater();
    const { createEngine } = await import('../src/engine.ts');
    const { createFakeBackend } = await import('../src/testing/fake-backend.ts');
    const backend = createFakeBackend({ decode: () => Promise.reject(new Error('no')) });
    const engine = createEngine({ backend, repeat: timer.repeat });
    engine.send({ type: 'sampler.startRoll', sampler: 'right', pad: 0, division: 16 });
    expect(engine.getSnapshot().sampler.units.right.roll).toEqual({ pad: 0, division: 16 });
    timer.tick();
    expect(backend.samplerPlays).toHaveLength(0);
  });
});

describe('the on-board effect', () => {
  it('is set by its commands, one unit at a time', async () => {
    const test = await startTestEngine();
    test.engine.send({ type: 'sampler.setEffect', sampler: 'right', effect: 'trans' });
    test.engine.send({ type: 'sampler.setEffectBeats', sampler: 'right', beats: 0.25 });
    test.engine.send({ type: 'sampler.setEffectDepth', sampler: 'right', depth: 0.8 });
    test.engine.send({ type: 'sampler.setEffectOn', sampler: 'right', on: true });
    const { left, right } = test.engine.getSnapshot().sampler.units;
    expect(right.effect).toEqual({ type: 'trans', beats: 0.25, depth: 0.8, on: true });
    expect(left.effect).toEqual(DEFAULT_UNIT_EFFECT);
    expect(test.events.filter((event) => event.type === 'SamplerChanged').every((event) => event.type === 'SamplerChanged' && event.sampler === 'right')).toBe(true);
  });

  it('is applied to the unit’s pads at the unit’s tempo, and to nothing else', async () => {
    const timer = manualRepeater();
    const test = await freeUnit(timer);
    test.engine.send({ type: 'sampler.setEffect', sampler: 'left', effect: 'echo' });
    test.engine.send({ type: 'sampler.setEffectBeats', sampler: 'left', beats: 0.5 });
    test.engine.send({ type: 'sampler.setEffectOn', sampler: 'left', on: true });
    test.engine.send({ type: 'sampler.trigger', sampler: 'left', pad: 0 });
    test.engine.send({ type: 'sampler.trigger', sampler: 'right', pad: 0 });
    test.engine.send({ type: 'sampler.trigger', pad: 'airhorn' });
    const [left, right] = test.backend.samplerPlays.map((play) => play.sound);
    const dry = renderSamplerSound('kick', SAMPLE_RATE, 0.5);
    const wet = applyUnitEffect(dry, { type: 'echo', beats: 0.5, depth: 0.5 }, 0.5);
    expect(left!.channels[0]!.length).toBe(wet.channels[0]!.length);
    expect(Array.from(left!.channels[0]!.subarray(0, 4000))).toEqual(Array.from(wet.channels[0]!.subarray(0, 4000)));
    // The echo's first repeat, a quarter of a second later at 120 BPM.
    expect(left!.channels[0]![12_000 + 100]).toBeCloseTo(wet.channels[0]![12_000 + 100]!, 6);
    expect(right!.channels[0]!.length).toBe(dry.channels[0]!.length);
    // The event still says when the pad's moment lands.
    expect(test.events.find((event) => event.type === 'SamplePadTriggered')).toMatchObject({ sampler: 'left', pad: 'kick', landsInBeats: 0 });
    test.engine.send({ type: 'sampler.setEffectOn', sampler: 'left', on: false });
    test.engine.send({ type: 'sampler.trigger', sampler: 'left', pad: 0 });
    expect(test.backend.samplerPlays.at(-1)!.sound.channels[0]!.length).toBe(dry.channels[0]!.length);
  });

  it('chops the Step Sequencer’s hits on the unit’s beat lines with the trans', async () => {
    const timer = manualRepeater();
    const test = await freeUnit(timer);
    test.engine.send({ type: 'sampler.setKit', sampler: 'left', kit: 'fx' });
    // The riser holds for 8 beats, so the trans has something to cut.
    test.engine.send({ type: 'sampler.setSteps', sampler: 'left', steps: Array.from({ length: 16 }, (_, pad) => (pad === 1 ? 'x.......x.......' : '................')) });
    test.engine.send({ type: 'sampler.setEffect', sampler: 'left', effect: 'trans' });
    test.engine.send({ type: 'sampler.setEffectBeats', sampler: 'left', beats: 0.5 });
    test.engine.send({ type: 'sampler.setEffectDepth', sampler: 'left', depth: 1 });
    test.engine.send({ type: 'sampler.setEffectOn', sampler: 'left', on: true });
    test.engine.send({ type: 'sampler.setPlaying', sampler: 'left', playing: true });
    run(test, timer, 2.2);
    const [first, second] = test.backend.samplerPlays;
    const snapshot = test.engine.getSnapshot();
    expect(snapshot.sampler.units.left.bpm).toBe(120);
    // Each hit starts on a beat line, so each is open for its first eighth of a second, then shut for the next.
    for (const play of [first!, second!]) {
      const samples = play.sound.channels[0]!;
      const loudest = (from: number, to: number) => samples.subarray(Math.round(from * SAMPLE_RATE), Math.round(to * SAMPLE_RATE)).reduce((max, s) => Math.max(max, Math.abs(s)), 0);
      expect(loudest(1.13, 1.24)).toBe(0);
      expect(loudest(1.01, 1.12)).toBeGreaterThan(0);
    }
  });
});

/** A 440 Hz tone, as a pad sample. */
const tone = (seconds: number, sampleRate = 8000) => Float32Array.from({ length: Math.round(seconds * sampleRate) }, (_, i) => 0.5 * Math.sin((2 * Math.PI * 440 * i) / sampleRate));

describe('the player’s own samples', () => {

  it('play in place of the pad’s kit sound, from a hit and from the Step Sequencer, until cleared', async () => {
    const timer = manualRepeater();
    const test = await freeUnit(timer);
    test.engine.send({ type: 'sampler.loadSample', sampler: 'left', pad: 3, file: wavBlob(tone(0.3), 8000), fileName: 'my-vocal.wav' });
    await loaded(test);
    expect(test.engine.getSnapshot().sampler.units.left.samples[3]).toBe('my-vocal.wav');
    expect(test.engine.getSnapshot().sampler.units.right.samples).toEqual(NO_SAMPLES);
    // The kit stays: the pad's sound name is still the kit's.
    expect(test.engine.getSnapshot().sampler.units.left.pads[3]).toBe('openHat');
    test.engine.send({ type: 'sampler.trigger', sampler: 'left', pad: 3 });
    const hit = test.backend.samplerPlays.at(-1)!;
    expect(hit.sound.sampleRate).toBe(8000);
    expect(hit.sound.channels[0]!.length).toBe(2400);
    expect(test.events.at(-1)).toMatchObject({ type: 'SamplePadTriggered', sampler: 'left', pad: 'openHat', sample: 'my-vocal.wav', landsInBeats: 0 });
    test.engine.send({ type: 'sampler.setSteps', sampler: 'left', steps: Array.from({ length: 16 }, (_, pad) => (pad === 3 ? 'x...............' : '................')) });
    test.engine.send({ type: 'sampler.setPlaying', sampler: 'left', playing: true });
    (test.backend.samplerPlays as unknown[]).length = 0;
    run(test, timer, 2.1);
    expect(test.backend.samplerPlays.length).toBeGreaterThan(0);
    expect(test.backend.samplerPlays.every((play) => play.sound.sampleRate === 8000)).toBe(true);
    test.engine.send({ type: 'sampler.setPlaying', sampler: 'left', playing: false });
    test.engine.send({ type: 'sampler.clearSample', sampler: 'left', pad: 3 });
    expect(test.engine.getSnapshot().sampler.units.left.samples[3]).toBeNull();
    test.engine.send({ type: 'sampler.trigger', sampler: 'left', pad: 3 });
    expect(test.backend.samplerPlays.at(-1)!.sound.sampleRate).toBe(SAMPLE_RATE);
    expect(test.events.at(-1)).not.toHaveProperty('sample');
  });

  it('wait for the night to start before they decode, and a cleared pad forgets its wait', async () => {
    const { createEngine } = await import('../src/engine.ts');
    const { createFakeBackend } = await import('../src/testing/fake-backend.ts');
    const { decodeWavBytes } = await import('./helpers.ts');
    const backend = createFakeBackend({ decode: decodeWavBytes });
    const engine = createEngine({ backend });
    const events: string[] = [];
    engine.subscribe((event) => events.push(event.type));
    engine.send({ type: 'sampler.loadSample', sampler: 'left', pad: 1, file: wavBlob(tone(0.1), 8000), fileName: 'early.wav' });
    engine.send({ type: 'sampler.loadSample', sampler: 'left', pad: 2, file: wavBlob(tone(0.1), 8000), fileName: 'cleared.wav' });
    engine.send({ type: 'sampler.clearSample', sampler: 'left', pad: 2 });
    for (let i = 0; i < 20; i += 1) await Promise.resolve();
    expect(engine.getSnapshot().sampler.units.left.samples[1]).toBeNull();
    engine.send({ type: 'engine.start' });
    for (let i = 0; i < 60; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
    expect(engine.getSnapshot().sampler.units.left.samples.slice(0, 3)).toEqual([null, 'early.wav', null]);
    expect(events).not.toContain('SampleLoadFailed');
  });

  it('go through the unit’s effect too', async () => {
    const timer = manualRepeater();
    const test = await freeUnit(timer);
    test.engine.send({ type: 'sampler.loadSample', sampler: 'left', pad: 0, file: wavBlob(tone(0.1), 8000), fileName: 'hit.wav' });
    await loaded(test);
    test.engine.send({ type: 'sampler.setEffectOn', sampler: 'left', on: true });
    test.engine.send({ type: 'sampler.trigger', sampler: 'left', pad: 0 });
    const expected = applyUnitEffect({ sampleRate: 8000, channels: [tone(0.1)] }, { type: 'echo', beats: 0.5, depth: 0.5 }, 0.5);
    expect(test.backend.samplerPlays.at(-1)!.sound.channels[0]!.length).toBe(expected.channels[0]!.length);
  });

  it('leave the pad as it was when the file can’t be decoded, and say why', async () => {
    const test = await startTestEngine();
    test.engine.send({ type: 'sampler.loadSample', sampler: 'right', pad: 5, file: new Blob(['not audio'], { type: 'text/plain' }), fileName: 'notes.txt' });
    await loaded(test);
    test.engine.send({ type: 'sampler.loadSample', sampler: 'right', pad: 6, file: new Blob([]), fileName: 'empty.wav' });
    await loaded(test);
    expect(test.engine.getSnapshot().sampler.units.right.samples).toEqual(NO_SAMPLES);
    const failed = test.events.filter((event) => event.type === 'SampleLoadFailed');
    expect(failed).toEqual([
      { type: 'SampleLoadFailed', sampler: 'right', pad: 5, fileName: 'notes.txt', message: expect.stringContaining('isn\'t an audio format') },
      { type: 'SampleLoadFailed', sampler: 'right', pad: 6, fileName: 'empty.wav', message: expect.stringContaining('is empty') },
    ]);
  });

  it(`cut a sample longer than ${MAX_PAD_SAMPLE_SECONDS} seconds down to size`, async () => {
    const test = await startTestEngine();
    const rate = 2000;
    test.engine.send({ type: 'sampler.loadSample', sampler: 'left', pad: 0, file: wavBlob(tone(MAX_PAD_SAMPLE_SECONDS + 2, rate), rate), fileName: 'long.wav' });
    await loaded(test);
    test.engine.send({ type: 'sampler.trigger', sampler: 'left', pad: 0 });
    const sound = test.backend.samplerPlays.at(-1)!.sound;
    expect(sound.channels[0]!.length).toBe(MAX_PAD_SAMPLE_SECONDS * rate);
    expect(Math.abs(sound.channels[0]!.at(-1)!)).toBe(0);
  });
});

describe('a whole pattern', () => {
  it('replaces the unit’s steps at once, keeping its kit', async () => {
    const test = await startTestEngine();
    const steps = Array.from({ length: 16 }, (_, pad) => (pad % 2 === 0 ? 'x.x.x.x.x.x.x.x.' : '................'));
    test.engine.send({ type: 'sampler.setKit', sampler: 'right', kit: 'hype' });
    test.engine.send({ type: 'sampler.setSteps', sampler: 'right', steps });
    expect(test.engine.getSnapshot().sampler.units.right).toMatchObject({ kit: 'hype', steps });
    expect(test.engine.getSnapshot().sampler.units.left.steps).toEqual(DEFAULT_SAMPLER_UNIT.steps);
  });
});
