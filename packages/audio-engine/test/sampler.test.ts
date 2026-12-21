/**
 * The sampler (#104, #105, ADR-0049): sample pads, the Drum Machine locked to
 * the Beat Grid, and the MC button. Timing is checked on the audio clock with
 * the fake backend; the synthesised sounds are checked for what they contain.
 */
import { describe, expect, it } from 'vitest';
import { beatSeconds, createBeatGrid } from '../src/analysis/beat-grid.ts';
import { validateCommand } from '../src/protocol.ts';
import { DRUM_PATTERN_NAMES, drumHits, drumStepSeconds, lockedDrumClock, renderDrum, voicesOnStep, type DrumClock } from '../src/sampler/drums.ts';
import { MC_SHOUTS, renderShout, shoutSeconds } from '../src/sampler/mc.ts';
import { AIRHORN_HZ, PAD_TIMING, renderPad, SAMPLE_PADS } from '../src/sampler/pads.ts';
import type { RenderedSound } from '../src/sampler/synth.ts';
import { loadFixtureOnto, SAMPLE_RATE, startTestEngine } from './helpers.ts';

/** A repeater the test drives: `tick()` runs the Drum Machine's scheduler once. */
function manualRepeater() {
  let callback: (() => void) | null = null;
  return {
    repeat: (tick: () => void) => {
      callback = tick;
      return () => {
        callback = null;
      };
    },
    get running() {
      return callback !== null;
    },
    tick: () => callback?.(),
  };
}

/** The energy of a signal at one frequency (Goertzel), per sample. */
function energyAt(samples: Float32Array, sampleRate: number, frequency: number): number {
  const coefficient = 2 * Math.cos((2 * Math.PI * frequency) / sampleRate);
  let s1 = 0;
  let s2 = 0;
  for (const sample of samples) {
    const s0 = sample + coefficient * s1 - s2;
    s2 = s1;
    s1 = s0;
  }
  return (s1 * s1 + s2 * s2 - coefficient * s1 * s2) / samples.length ** 2;
}

/** Zero crossings per second: a rough measure of how bright a stretch of sound is. */
function crossingsPerSecond(samples: Float32Array, sampleRate: number): number {
  let crossings = 0;
  for (let i = 1; i < samples.length; i += 1) if (samples[i - 1]! < 0 !== samples[i]! < 0) crossings += 1;
  return (crossings / samples.length) * sampleRate;
}

function rms(samples: Float32Array): number {
  let sum = 0;
  for (const sample of samples) sum += sample * sample;
  return Math.sqrt(sum / Math.max(1, samples.length));
}

function expectClean(sound: RenderedSound, peak: number) {
  const max = sound.channels.reduce((most, samples) => samples.reduce((m, sample) => Math.max(m, Math.abs(sample)), most), 0);
  expect(max).toBeCloseTo(peak, 5);
  for (const samples of sound.channels) {
    expect(samples.every(Number.isFinite)).toBe(true);
    // Edges fade, so nothing clicks.
    expect(Math.abs(samples[0]!)).toBeLessThan(0.01);
    expect(Math.abs(samples.at(-1)!)).toBeLessThan(0.01);
  }
}

describe('the Drum Machine’s timing', () => {
  const grid = createBeatGrid({ bpm: 128, firstDownbeatSeconds: 0.3, confidence: 1 });

  it('locks its steps to the Beat Grid: every step on a sixteenth of the grid, every bar from a downbeat', () => {
    const rate = 1.04;
    const now = 10;
    const position = 37.123;
    const clock = lockedDrumClock(grid, position, rate, now);
    expect(clock.bpm).toBeCloseTo(128 * rate, 9);
    const { hits } = drumHits('techno', clock, now, now + 4, now);
    expect(hits.length).toBeGreaterThan(30);
    for (const hit of hits) {
      // Where the Track is when the step plays.
      const trackSeconds = position + (hit.time - now) * rate;
      const sixteenths = ((trackSeconds - grid.firstDownbeatSeconds) / beatSeconds(grid)) * 4;
      expect(sixteenths).toBeCloseTo(hit.step, 6);
      if (hit.voices.includes('kick')) expect(hit.step % 4).toBe(0);
      if (hit.step % 16 === 0) expect(hit.voices).toContain('kick');
    }
  });

  it('never plays a step twice when the clock wobbles between looks ahead, nor misses one', () => {
    const base: DrumClock = { bpm: 124, originTime: 0.0 };
    const step = drumStepSeconds(base);
    let after = 1;
    const steps: number[] = [];
    for (let now = 1; now < 5; now += 0.025) {
      // Each new playhead estimate moves the clock by up to a millisecond.
      const clock = { ...base, originTime: base.originTime + Math.sin(now * 7) * 0.001 };
      const { hits, lastTime } = drumHits('techno', clock, after, now + 0.15, now);
      steps.push(...hits.map((hit) => hit.step));
      after = lastTime;
    }
    expect(new Set(steps).size).toBe(steps.length);
    const first = steps[0]!;
    // Techno plays a closed hat on every step.
    expect(steps).toEqual(Array.from({ length: steps.length }, (_, i) => first + i));
    expect(steps.at(-1)! * step).toBeGreaterThan(4.9);
  });

  it('skips steps that are already past instead of playing them late', () => {
    const clock: DrumClock = { bpm: 120, originTime: 0 };
    const { hits } = drumHits('techno', clock, 0, 2.1, 2);
    expect(hits.every((hit) => hit.time >= 2)).toBe(true);
  });

  it('plays each pattern from the downbeat, one bar long', () => {
    for (const pattern of DRUM_PATTERN_NAMES) {
      expect(voicesOnStep(pattern, 0)).toContain('kick');
      expect(voicesOnStep(pattern, 16)).toEqual(voicesOnStep(pattern, 0));
      expect(voicesOnStep(pattern, -3)).toEqual(voicesOnStep(pattern, 13));
    }
  });
});

describe('the Drum Machine in the engine', () => {
  it('plays locked to the Beat Grid of the Deck heard on the master, and stops when switched off', async () => {
    const timer = manualRepeater();
    const test = await startTestEngine({ repeat: timer.repeat });
    await loadFixtureOnto(test, 'left', 'constant-120');
    await test.settle();
    const grid = test.engine.getSnapshot().decks.left.beatGrid!;
    expect(grid).not.toBeNull();
    test.engine.send({ type: 'deck.play', deck: 'left' });
    test.backend.advance(0.5);
    test.engine.send({ type: 'drumMachine.setPattern', pattern: 'fourToTheFloor' });
    test.engine.send({ type: 'drumMachine.setLevel', level: 0.5 });
    test.engine.send({ type: 'drumMachine.setOn', enabled: true });
    expect(timer.running).toBe(true);
    for (let i = 0; i < 80; i += 1) {
      test.backend.advance(0.025);
      timer.tick();
    }
    const snapshot = test.engine.getSnapshot();
    expect(snapshot.sampler.syncDeck).toBe('left');
    expect(snapshot.sampler.bpm).toBeCloseTo(grid.bpm, 6);
    expect(snapshot.sampler.drumMachine).toMatchObject({ on: true, pattern: 'fourToTheFloor', level: 0.5 });
    expect(snapshot.sampler.drumMachine.step).not.toBeNull();

    // Every kick lands on one of the Deck's beats, as heard at that moment.
    const deck = snapshot.decks.left;
    const kicks = test.backend.samplerPlays.filter((play) => play.sound.channels.length === 1 && play.gain === 0.5);
    expect(kicks.length).toBeGreaterThan(8);
    for (const play of kicks) {
      const trackSeconds = deck.positionSeconds + (play.when - snapshot.contextTime) * deck.rate;
      const beats = (trackSeconds - grid.firstDownbeatSeconds) / beatSeconds(grid);
      // Within a quarter of a sixteenth: the playhead estimate is the only error.
      expect(Math.abs(beats * 4 - Math.round(beats * 4))).toBeLessThan(0.25);
    }
    // No two hits of the same sound at the same time.
    const keys = test.backend.samplerPlays.map((play) => `${play.when.toFixed(6)}:${play.sound.channels[0]!.length}`);
    expect(new Set(keys).size).toBe(keys.length);

    test.engine.send({ type: 'drumMachine.setOn', enabled: false });
    expect(timer.running).toBe(false);
    expect(test.engine.getSnapshot().sampler.drumMachine.step).toBeNull();
  });

  it('runs free at 120 BPM when no Deck is playing', async () => {
    const timer = manualRepeater();
    const test = await startTestEngine({ repeat: timer.repeat });
    test.engine.send({ type: 'drumMachine.setOn', enabled: true });
    for (let i = 0; i < 40; i += 1) {
      test.backend.advance(0.025);
      timer.tick();
    }
    const snapshot = test.engine.getSnapshot();
    expect(snapshot.sampler.syncDeck).toBeNull();
    expect(snapshot.sampler.bpm).toBe(120);
    const times = [...new Set(test.backend.samplerPlays.map((play) => play.when))].toSorted((a, b) => a - b);
    // House: something on every eighth note, which is 0.25 s at 120 BPM.
    for (let i = 1; i < times.length; i += 1) expect((times[i]! - times[i - 1]!) / 0.125).toBeCloseTo(Math.round((times[i]! - times[i - 1]!) / 0.125), 6);
  });

  it('waits for the night to start before it plays', async () => {
    const timer = manualRepeater();
    const test = await startTestEngine({ repeat: timer.repeat });
    // A fresh engine that hasn't started yet takes the setting, and refuses the pads.
    const { createEngine } = await import('../src/engine.ts');
    const idle = createEngine({ backend: test.backend, repeat: timer.repeat });
    const events: string[] = [];
    idle.subscribe((event) => events.push(event.type === 'CommandRejected' ? `${event.command}: ${event.reason}` : event.type));
    idle.send({ type: 'drumMachine.setOn', enabled: true });
    idle.send({ type: 'sampler.trigger', pad: 'airhorn' });
    idle.send({ type: 'mc.shout' });
    expect(idle.getSnapshot().sampler.drumMachine.on).toBe(true);
    expect(events).toEqual(['SamplerChanged', 'sampler.trigger: Start the night first', 'mc.shout: Start the night first']);
  });
});

describe('the sample pads', () => {
  it('play at the pad level, and say when their moment lands', async () => {
    const test = await startTestEngine();
    test.engine.send({ type: 'sampler.setLevel', level: 0.6 });
    for (const pad of SAMPLE_PADS) test.engine.send({ type: 'sampler.trigger', pad });
    expect(test.backend.samplerPlays.map((play) => play.gain)).toEqual([0.6, 0.6, 0.6, 0.6]);
    const triggered = test.events.filter((event) => event.type === 'SamplePadTriggered');
    expect(triggered.map((event) => event.type === 'SamplePadTriggered' && [event.pad, event.landsInBeats])).toEqual([
      ['airhorn', 0],
      ['riser', 8],
      ['downlifter', 0],
      ['impact', 0],
    ]);
  });

  it('makes a riser two bars long at the tempo of the Deck heard, so it peaks on a downbeat', async () => {
    const test = await startTestEngine();
    await loadFixtureOnto(test, 'left', 'constant-128');
    await test.settle();
    test.engine.send({ type: 'deck.setTempo', deck: 'left', fader: 0.5 });
    test.engine.send({ type: 'deck.play', deck: 'left' });
    test.backend.advance(0.2);
    const bpm = test.engine.getSnapshot().decks.left.bpm!;
    test.engine.send({ type: 'sampler.trigger', pad: 'riser' });
    const riser = test.backend.samplerPlays.at(-1)!.sound;
    expect(riser.channels[0]!.length / SAMPLE_RATE).toBeCloseTo((8 * 60) / bpm, 2);
    expect(test.engine.getSnapshot().sampler.syncDeck).toBe('left');
  });

  it('refuses a pad it doesn’t have', () => {
    expect(validateCommand({ type: 'sampler.trigger', pad: 'cowbell' })).toEqual({ ok: false, reason: 'pad must be one of airhorn, riser, downlifter, impact' });
    expect(validateCommand({ type: 'sampler.setLevel', level: 2 })).toEqual({ ok: false, reason: 'level must be between 0 and 1' });
    expect(validateCommand({ type: 'drumMachine.setPattern', pattern: 'polka' })).toMatchObject({ ok: false });
  });
});

describe('the MC button', () => {
  it('shouts to the crowd, taking turns through the shouts', async () => {
    const test = await startTestEngine();
    test.engine.send({ type: 'mc.setLevel', level: 0.7 });
    for (let i = 0; i < 4; i += 1) test.engine.send({ type: 'mc.shout' });
    const shouts = test.events.flatMap((event) => (event.type === 'McShouted' ? [event.shout] : []));
    expect(shouts).toEqual([...MC_SHOUTS, MC_SHOUTS[0]]);
    expect(test.backend.samplerPlays.map((play) => play.gain)).toEqual([0.7, 0.7, 0.7, 0.7]);
    // The same shout is rendered once and reused.
    expect(test.backend.samplerPlays[3]!.sound).toBe(test.backend.samplerPlays[0]!.sound);
    expect(test.engine.getSnapshot().sampler.mc).toEqual({ level: 0.7, lastShout: MC_SHOUTS[0] });
  });
});

describe('the synthesised sounds', () => {
  it('are clean: finite, at their peak level, and fading in and out', () => {
    for (const pad of SAMPLE_PADS) expectClean(renderPad(pad, SAMPLE_RATE, 0.5), 0.7);
    for (const shout of MC_SHOUTS) expectClean(renderShout(shout, SAMPLE_RATE), 0.75);
    for (const voice of ['kick', 'clap', 'closedHat', 'openHat'] as const) {
      const [samples] = renderDrum(voice, SAMPLE_RATE).channels;
      expect(samples!.every(Number.isFinite)).toBe(true);
    }
  });

  it('sounds an airhorn at its pitch, in three blasts', () => {
    const [left] = renderPad('airhorn', SAMPLE_RATE, 0.5).channels;
    expect(energyAt(left!, SAMPLE_RATE, AIRHORN_HZ)).toBeGreaterThan(20 * energyAt(left!, SAMPLE_RATE, AIRHORN_HZ * 0.73));
    // Quiet between the blasts.
    const gap = left!.subarray(Math.round(0.18 * SAMPLE_RATE), Math.round(0.21 * SAMPLE_RATE));
    expect(rms(gap)).toBeLessThan(0.02);
  });

  it('makes the riser build in level and brightness, and the downlifter fall', () => {
    const [riser] = renderPad('riser', SAMPLE_RATE, 0.5).channels;
    const quarter = riser!.length / 4;
    const early = riser!.subarray(quarter * 0.5, quarter);
    const late = riser!.subarray(quarter * 3, quarter * 3.8);
    expect(rms(late)).toBeGreaterThan(4 * rms(early));
    expect(crossingsPerSecond(late, SAMPLE_RATE)).toBeGreaterThan(2 * crossingsPerSecond(early, SAMPLE_RATE));
    expect(riser!.length).toBe(Math.round(PAD_TIMING.riser.lengthBeats! * 0.5 * SAMPLE_RATE));

    const [down] = renderPad('downlifter', SAMPLE_RATE, 0.5).channels;
    const start = down!.subarray(Math.round(0.01 * SAMPLE_RATE), Math.round(0.3 * SAMPLE_RATE));
    const end = down!.subarray(down!.length - Math.round(0.4 * SAMPLE_RATE), down!.length - Math.round(0.1 * SAMPLE_RATE));
    expect(crossingsPerSecond(start, SAMPLE_RATE)).toBeGreaterThan(2 * crossingsPerSecond(end, SAMPLE_RATE));
  });

  it('puts the kick low and the hats high', () => {
    const [kick] = renderDrum('kick', SAMPLE_RATE).channels;
    const [hat] = renderDrum('closedHat', SAMPLE_RATE).channels;
    expect(crossingsPerSecond(kick!, SAMPLE_RATE)).toBeLessThan(300);
    expect(crossingsPerSecond(hat!, SAMPLE_RATE)).toBeGreaterThan(5000);
  });

  it('shouts with a voice’s pitch, as long as the shout', () => {
    for (const shout of MC_SHOUTS) {
      const sound = renderShout(shout, SAMPLE_RATE);
      expect(sound.channels[0]!.length / SAMPLE_RATE).toBeCloseTo(shoutSeconds(shout) + 0.05, 3);
      const [left] = sound.channels;
      // More energy around a shouting man's pitch than an octave below it.
      const voice = Math.max(...[200, 220, 240].map((hz) => energyAt(left!, SAMPLE_RATE, hz)));
      expect(voice).toBeGreaterThan(energyAt(left!, SAMPLE_RATE, 100));
    }
  });
});
