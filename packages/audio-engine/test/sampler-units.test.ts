/**
 * The Sampler Models' units (#173, ADR-0056): two independent units keyed by
 * side, each with 16 pads from its kit, a level, a sync source and a Step
 * Sequencer scheduled ahead on the audio clock. The HUD Sampler keeps working
 * beside them.
 */
import { describe, expect, it } from 'vitest';
import { beatSeconds } from '../src/analysis/beat-grid.ts';
import type { BeatGrid } from '../src/analysis/types.ts';
import type { DeckSnapshot, EngineSnapshot } from '../src/protocol.ts';
import { validateCommand } from '../src/protocol.ts';
import { DRUM_PATTERN_NAMES, DRUM_PATTERNS } from '../src/sampler/drums.ts';
import { EMPTY_STEPS, SAMPLER_KITS, SEQUENCER_PRESETS, SOUND_TIMING } from '../src/sampler/kits.ts';
import { DEFAULT_SAMPLER_UNIT } from '../src/sampler/state.ts';
import type { RenderedSound } from '../src/sampler/synth.ts';
import { loadFixtureOnto, SAMPLE_RATE, startTestEngine, type TestEngine } from './helpers.ts';

/** A repeater the test drives: `tick()` runs every running scheduler once. */
function manualRepeater() {
  const callbacks = new Set<() => void>();
  return {
    repeat: (tick: () => void) => {
      callbacks.add(tick);
      return () => {
        callbacks.delete(tick);
      };
    },
    get running() {
      return callbacks.size;
    },
    tick: () => {
      for (const callback of callbacks) callback();
    },
  };
}

type Timer = ReturnType<typeof manualRepeater>;

function run(test: TestEngine, timer: Timer, seconds: number): void {
  for (let elapsed = 0; elapsed < seconds; elapsed += 0.025) {
    test.backend.advance(0.025);
    timer.tick();
  }
}

/** How far a time on the audio clock is from the nearest sixteenth of a Deck's Beat Grid, in sixteenths. */
function offGrid(when: number, snapshot: EngineSnapshot, deck: DeckSnapshot, grid: BeatGrid): number {
  const trackSeconds = deck.positionSeconds + (when - snapshot.contextTime) * deck.rate;
  const sixteenths = ((trackSeconds - grid.firstDownbeatSeconds) / beatSeconds(grid)) * 4;
  return Math.abs(sixteenths - Math.round(sixteenths));
}

const seconds = (sound: RenderedSound) => sound.channels[0]!.length / SAMPLE_RATE;

/** Two Decks playing different tempos, started at different moments so their grids are out of phase. */
async function twoDecksPlaying(timer: Timer) {
  const test = await startTestEngine({ repeat: timer.repeat });
  await loadFixtureOnto(test, 'left', 'constant-120');
  await loadFixtureOnto(test, 'right', 'constant-128');
  await test.settle();
  test.engine.send({ type: 'deck.play', deck: 'left' });
  test.backend.advance(0.37);
  test.engine.send({ type: 'deck.play', deck: 'right' });
  test.backend.advance(0.2);
  return test;
}

describe('Sampler unit commands', () => {
  it('accepts each command for a unit', () => {
    for (const command of [
      { type: 'sampler.trigger', sampler: 'left', pad: 15 },
      { type: 'sampler.setLevel', sampler: 'right', level: 0.3 },
      { type: 'sampler.setKit', sampler: 'left', kit: 'hype' },
      { type: 'sampler.setSync', sampler: 'right', sync: 'free' },
      { type: 'sampler.setPlaying', sampler: 'left', playing: true },
      { type: 'sampler.setStep', sampler: 'left', pad: 3, step: 15, on: true },
      { type: 'sampler.clearSteps', sampler: 'left' },
      { type: 'sampler.clearSteps', sampler: 'left', pad: 2 },
      { type: 'sampler.loadPreset', sampler: 'right', preset: 'breakbeat' },
    ]) {
      expect(validateCommand(command)).toEqual({ ok: true, command });
    }
  });

  it('refuses a bad unit, pad, step, kit, sync source or preset', () => {
    const refusals: [unknown, string][] = [
      [{ type: 'sampler.trigger', sampler: 'middle', pad: 0 }, 'sampler must be "left" or "right"'],
      [{ type: 'sampler.trigger', sampler: 'left', pad: 16 }, 'pad must be a whole number from 0 to 15'],
      [{ type: 'sampler.trigger', sampler: 'left', pad: 'airhorn' }, 'pad must be a whole number from 0 to 15'],
      [{ type: 'sampler.trigger', sampler: 'left', pad: 1.5 }, 'pad must be a whole number from 0 to 15'],
      [{ type: 'sampler.setLevel', sampler: 'up', level: 0.5 }, 'sampler must be "left" or "right"'],
      [{ type: 'sampler.setLevel', sampler: 'left', level: -0.1 }, 'level must be between 0 and 1'],
      [{ type: 'sampler.setKit', sampler: 'left', kit: 'orchestra' }, 'kit must be one of drums, fx, hype'],
      [{ type: 'sampler.setKit', kit: 'fx' }, 'sampler must be "left" or "right"'],
      [{ type: 'sampler.setSync', sampler: 'left', sync: 'master' }, 'sync must be "auto", "left", "right" or "free"'],
      [{ type: 'sampler.setPlaying', sampler: 'left', playing: 'yes' }, 'playing must be true or false'],
      [{ type: 'sampler.setStep', sampler: 'left', pad: 0, step: 16, on: true }, 'step must be a whole number from 0 to 15'],
      [{ type: 'sampler.setStep', sampler: 'left', pad: -1, step: 0, on: true }, 'pad must be a whole number from 0 to 15'],
      [{ type: 'sampler.setStep', sampler: 'left', pad: 0, step: 0 }, 'on must be true or false'],
      [{ type: 'sampler.clearSteps', sampler: 'left', pad: 99 }, 'pad must be a whole number from 0 to 15'],
      [{ type: 'sampler.loadPreset', sampler: 'left', preset: 'polka' }, `preset must be one of ${DRUM_PATTERN_NAMES.join(', ')}`],
    ];
    for (const [command, reason] of refusals) expect(validateCommand(command), JSON.stringify(command)).toEqual({ ok: false, reason });
  });

  it('keeps the HUD Sampler’s commands as they were', () => {
    expect(validateCommand({ type: 'sampler.trigger', pad: 'riser' })).toMatchObject({ ok: true });
    expect(validateCommand({ type: 'sampler.trigger', pad: 3 })).toEqual({ ok: false, reason: 'pad must be one of airhorn, riser, downlifter, impact' });
    expect(validateCommand({ type: 'sampler.setLevel', level: 0.4 })).toMatchObject({ ok: true });
  });
});

describe('Sampler units’ state', () => {
  it('keeps each unit’s settings apart, and the HUD Sampler’s apart from both', async () => {
    const test = await startTestEngine();
    test.engine.send({ type: 'sampler.setKit', sampler: 'left', kit: 'fx' });
    test.engine.send({ type: 'sampler.setLevel', sampler: 'left', level: 0.25 });
    test.engine.send({ type: 'sampler.setSync', sampler: 'left', sync: 'right' });
    test.engine.send({ type: 'sampler.clearSteps', sampler: 'left' });
    test.engine.send({ type: 'sampler.setStep', sampler: 'left', pad: 2, step: 5, on: true });
    test.engine.send({ type: 'sampler.setStep', sampler: 'left', pad: 2, step: 6, on: true });
    test.engine.send({ type: 'sampler.setStep', sampler: 'left', pad: 2, step: 5, on: false });
    const { units, padLevel } = test.engine.getSnapshot().sampler;
    expect(units.left).toMatchObject({ kit: 'fx', pads: SAMPLER_KITS.fx, level: 0.25, sync: 'right', playing: false, step: null });
    expect(units.left.steps[2]).toBe('......x.........');
    expect(units.left.steps.filter((row) => row.includes('x'))).toHaveLength(1);
    expect(units.right).toMatchObject({ kit: 'drums', level: DEFAULT_SAMPLER_UNIT.level, sync: 'auto', steps: SEQUENCER_PRESETS.house });
    expect(padLevel).toBe(0.8);
    const changed = test.events.filter((event) => event.type === 'SamplerChanged');
    expect(changed.every((event) => event.type === 'SamplerChanged' && event.sampler === 'left')).toBe(true);
  });

  it('clears one pad or every pad, and loads the Drum Machine’s patterns as presets on the Drums kit', async () => {
    const test = await startTestEngine();
    test.engine.send({ type: 'sampler.setKit', sampler: 'right', kit: 'hype' });
    test.engine.send({ type: 'sampler.loadPreset', sampler: 'right', preset: 'breakbeat' });
    let unit = test.engine.getSnapshot().sampler.units.right;
    expect(unit.kit).toBe('drums');
    expect(unit.steps).toEqual(SEQUENCER_PRESETS.breakbeat);
    test.engine.send({ type: 'sampler.clearSteps', sampler: 'right', pad: 0 });
    unit = test.engine.getSnapshot().sampler.units.right;
    expect(unit.steps[0]).toBe('................');
    expect(unit.steps[1]).toBe(SEQUENCER_PRESETS.breakbeat[1]);
    test.engine.send({ type: 'sampler.clearSteps', sampler: 'right' });
    expect(test.engine.getSnapshot().sampler.units.right.steps).toEqual(EMPTY_STEPS);
  });

  it('makes each Drum Machine pattern a preset: its voices on their Drums kit pads, the rest empty', () => {
    for (const pattern of DRUM_PATTERN_NAMES) {
      const preset = SEQUENCER_PRESETS[pattern];
      expect(preset).toHaveLength(16);
      SAMPLER_KITS.drums.forEach((sound, pad) => {
        const row = (DRUM_PATTERNS[pattern] as Record<string, string>)[sound] ?? '................';
        expect(preset[pad], `${pattern}: ${sound}`).toBe(row);
      });
    }
  });
});

describe('Sampler unit pads', () => {
  it('play the unit’s kit at its level, and say which unit and sound they were', async () => {
    const test = await startTestEngine();
    test.engine.send({ type: 'sampler.setLevel', sampler: 'left', level: 0.4 });
    test.engine.send({ type: 'sampler.setKit', sampler: 'right', kit: 'fx' });
    test.engine.send({ type: 'sampler.setLevel', sampler: 'right', level: 0.6 });
    test.engine.send({ type: 'sampler.trigger', sampler: 'left', pad: 0 });
    test.engine.send({ type: 'sampler.trigger', sampler: 'right', pad: 1 });
    test.engine.send({ type: 'sampler.trigger', sampler: 'right', pad: 8 });
    expect(test.backend.samplerPlays.map((play) => play.gain)).toEqual([0.4, 0.6, 0.6]);
    const triggered = test.events.flatMap((event) => (event.type === 'SamplePadTriggered' ? [event] : []));
    expect(triggered.map(({ sampler, pad, landsInBeats }) => ({ sampler, pad, landsInBeats }))).toEqual([
      { sampler: 'left', pad: 'kick', landsInBeats: 0 },
      { sampler: 'right', pad: 'riser', landsInBeats: SOUND_TIMING.riser.landsInBeats },
      { sampler: 'right', pad: 'sweepUp', landsInBeats: SOUND_TIMING.sweepUp.landsInBeats },
    ]);
    // The HUD Sampler's pads still carry no unit.
    test.engine.send({ type: 'sampler.trigger', pad: 'airhorn' });
    expect(test.events.at(-1)).toMatchObject({ type: 'SamplePadTriggered', pad: 'airhorn' });
    expect(test.events.at(-1)).not.toHaveProperty('sampler');
  });

  it('renders a synced sound at the unit’s own tempo, not the Deck heard loudest', async () => {
    const timer = manualRepeater();
    const test = await twoDecksPlaying(timer);
    // The left Deck is louder; the right unit follows the right Deck anyway.
    test.engine.send({ type: 'mixer.setFader', deck: 'right', position: 0.2 });
    test.engine.send({ type: 'sampler.setKit', sampler: 'right', kit: 'fx' });
    test.engine.send({ type: 'sampler.setSync', sampler: 'right', sync: 'right' });
    test.engine.send({ type: 'sampler.trigger', sampler: 'right', pad: 1 });
    test.engine.send({ type: 'sampler.setKit', sampler: 'left', kit: 'fx' });
    test.engine.send({ type: 'sampler.trigger', sampler: 'left', pad: 1 });
    const [right, left] = test.backend.samplerPlays.map((play) => play.sound);
    const { decks, sampler } = test.engine.getSnapshot();
    expect(sampler.units.right.syncDeck).toBe('right');
    expect(sampler.units.left.syncDeck).toBe('left');
    expect(seconds(right!)).toBeCloseTo((8 * 60) / decks.right.bpm!, 2);
    expect(seconds(left!)).toBeCloseTo((8 * 60) / decks.left.bpm!, 2);
  });

  it('wait for the night to start; settings don’t', async () => {
    const { createEngine } = await import('../src/engine.ts');
    const test = await startTestEngine();
    const idle = createEngine({ backend: test.backend, repeat: manualRepeater().repeat });
    const events: string[] = [];
    idle.subscribe((event) => events.push(event.type === 'CommandRejected' ? `${event.command}: ${event.reason}` : event.type));
    idle.send({ type: 'sampler.setPlaying', sampler: 'left', playing: true });
    idle.send({ type: 'sampler.trigger', sampler: 'left', pad: 0 });
    expect(events).toEqual(['SamplerChanged', 'sampler.trigger: Start the night first']);
    expect(idle.getSnapshot().sampler.units.left).toMatchObject({ playing: true, step: null });
  });
});

describe('Sampler units’ Step Sequencers', () => {
  it('run two patterns at once, each locked to its own Deck’s Beat Grid', async () => {
    const timer = manualRepeater();
    const test = await twoDecksPlaying(timer);
    const grids = { left: test.engine.getSnapshot().decks.left.beatGrid!, right: test.engine.getSnapshot().decks.right.beatGrid! };
    test.engine.send({ type: 'sampler.loadPreset', sampler: 'left', preset: 'fourToTheFloor' });
    test.engine.send({ type: 'sampler.setSync', sampler: 'left', sync: 'left' });
    test.engine.send({ type: 'sampler.setLevel', sampler: 'left', level: 0.5 });
    test.engine.send({ type: 'sampler.loadPreset', sampler: 'right', preset: 'techno' });
    test.engine.send({ type: 'sampler.setSync', sampler: 'right', sync: 'right' });
    test.engine.send({ type: 'sampler.setLevel', sampler: 'right', level: 0.3 });
    test.engine.send({ type: 'sampler.setPlaying', sampler: 'left', playing: true });
    test.engine.send({ type: 'sampler.setPlaying', sampler: 'right', playing: true });
    expect(timer.running).toBe(2);
    run(test, timer, 2);

    const snapshot = test.engine.getSnapshot();
    const { left, right } = snapshot.sampler.units;
    expect(left).toMatchObject({ syncDeck: 'left', playing: true });
    expect(right).toMatchObject({ syncDeck: 'right', playing: true });
    expect(left.bpm).toBeCloseTo(grids.left.bpm, 6);
    expect(right.bpm).toBeCloseTo(grids.right.bpm, 6);
    expect(left.step).not.toBeNull();
    expect(right.step).not.toBeNull();

    const leftPlays = test.backend.samplerPlays.filter((play) => play.gain === 0.5);
    const rightPlays = test.backend.samplerPlays.filter((play) => play.gain === 0.3);
    // Two seconds is four beats at 120 BPM: four to the floor has a kick and an off-beat hat each beat; techno a hat on every sixteenth.
    expect(leftPlays.length).toBeGreaterThanOrEqual(7);
    expect(rightPlays.length).toBeGreaterThan(30);
    for (const play of leftPlays) expect(offGrid(play.when, snapshot, snapshot.decks.left, grids.left)).toBeLessThan(0.25);
    for (const play of rightPlays) expect(offGrid(play.when, snapshot, snapshot.decks.right, grids.right)).toBeLessThan(0.25);
    // The grids are out of phase, so the right unit's steps are off the left Deck's sixteenths.
    expect(Math.max(...rightPlays.map((play) => offGrid(play.when, snapshot, snapshot.decks.left, grids.left)))).toBeGreaterThan(0.25);
    // No step twice.
    const keys = test.backend.samplerPlays.map((play) => `${play.gain}:${play.when.toFixed(6)}:${play.sound.channels[0]!.length}`);
    expect(new Set(keys).size).toBe(keys.length);

    test.engine.send({ type: 'sampler.setPlaying', sampler: 'left', playing: false });
    expect(timer.running).toBe(1);
    expect(test.engine.getSnapshot().sampler.units.left.step).toBeNull();
    const before = test.backend.samplerPlays.filter((play) => play.gain === 0.5).length;
    run(test, timer, 0.5);
    expect(test.backend.samplerPlays.filter((play) => play.gain === 0.5).length).toBe(before);
  });

  it('plays the steps of every pad from its kit, and an edited step at once', async () => {
    const timer = manualRepeater();
    const test = await startTestEngine({ repeat: timer.repeat });
    test.engine.send({ type: 'sampler.clearSteps', sampler: 'left' });
    test.engine.send({ type: 'sampler.setKit', sampler: 'left', kit: 'hype' });
    test.engine.send({ type: 'sampler.setStep', sampler: 'left', pad: 8, step: 0, on: true });
    test.engine.send({ type: 'sampler.setPlaying', sampler: 'left', playing: true });
    run(test, timer, 2.1);
    // Free at 120 BPM: one bar is 2 seconds, so the stab plays once or twice.
    const stabs = test.backend.samplerPlays.map((play) => play.when);
    expect(stabs.length).toBeGreaterThanOrEqual(1);
    for (let i = 1; i < stabs.length; i += 1) expect(stabs[i]! - stabs[i - 1]!).toBeCloseTo(2, 6);
    test.engine.send({ type: 'sampler.setStep', sampler: 'left', pad: 15, step: 8, on: true });
    const count = test.backend.samplerPlays.length;
    run(test, timer, 2.1);
    expect(test.backend.samplerPlays.length).toBeGreaterThanOrEqual(count + 2);
    // The sequencer isn't a pad press: it sends no pad events.
    expect(test.events.some((event) => event.type === 'SamplePadTriggered')).toBe(false);
  });
});

describe('Sampler units’ sync sources', () => {
  it('follows the Deck heard loudest on Auto, as the HUD Sampler does', async () => {
    const timer = manualRepeater();
    const test = await twoDecksPlaying(timer);
    test.engine.send({ type: 'mixer.setCrossfader', position: 1 });
    let units = test.engine.getSnapshot().sampler.units;
    expect([units.left.syncDeck, units.right.syncDeck]).toEqual(['right', 'right']);
    expect(test.engine.getSnapshot().sampler.syncDeck).toBe('right');
    test.engine.send({ type: 'mixer.setCrossfader', position: -1 });
    units = test.engine.getSnapshot().sampler.units;
    expect([units.left.syncDeck, units.right.syncDeck]).toEqual(['left', 'left']);
  });

  it('locks to a named Deck even when the other is louder', async () => {
    const timer = manualRepeater();
    const test = await twoDecksPlaying(timer);
    test.engine.send({ type: 'mixer.setCrossfader', position: -1 });
    test.engine.send({ type: 'sampler.setSync', sampler: 'left', sync: 'right' });
    const { decks, sampler } = test.engine.getSnapshot();
    expect(sampler.units.left.syncDeck).toBe('right');
    expect(sampler.units.left.bpm).toBeCloseTo(decks.right.bpm!, 6);
    expect(sampler.units.right.syncDeck).toBe('left');
  });

  it('carries on at the last tempo when its Deck stops, and on Free', async () => {
    const timer = manualRepeater();
    const test = await twoDecksPlaying(timer);
    test.engine.send({ type: 'sampler.setSync', sampler: 'left', sync: 'right' });
    const locked = test.engine.getSnapshot().sampler.units.left.bpm;
    expect(locked).toBeCloseTo(128, 0);
    test.engine.send({ type: 'deck.pause', deck: 'right' });
    test.backend.advance(0.5);
    let unit = test.engine.getSnapshot().sampler.units.left;
    expect(unit.syncDeck).toBeNull();
    expect(unit.bpm).toBe(locked);
    // Free ignores the playing left Deck and keeps the tempo it had.
    test.engine.send({ type: 'sampler.setSync', sampler: 'left', sync: 'free' });
    unit = test.engine.getSnapshot().sampler.units.left;
    expect(unit.syncDeck).toBeNull();
    expect(unit.bpm).toBe(locked);
  });

  it('runs at 120 BPM when it has never had a Deck to lock to', async () => {
    const test = await startTestEngine();
    test.engine.send({ type: 'sampler.setSync', sampler: 'right', sync: 'free' });
    test.engine.send({ type: 'sampler.setSync', sampler: 'left', sync: 'left' });
    const { units } = test.engine.getSnapshot().sampler;
    expect(units.right).toMatchObject({ bpm: 120, syncDeck: null });
    expect(units.left).toMatchObject({ bpm: 120, syncDeck: null });
  });
});
