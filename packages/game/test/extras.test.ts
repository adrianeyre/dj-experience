/**
 * Effects and extras on the crowd (#103, #104, #105, ADR-0049): good use of
 * an effect, a well-timed sample pad or MC shout lifts Crowd Energy, and
 * overuse lowers it.
 */
import type { BeatGrid } from '@dj-experience/audio-engine';
import { describe, expect, it } from 'vitest';
import { difficultyParams } from '../src/difficulty.ts';
import { beatsFromBoundary, landsOnBoundary } from '../src/extras.ts';
import { DEFAULT_GAME_PARAMS } from '../src/params.ts';
import { replay } from '../src/simulation.ts';
import { Scenario } from './scenario.ts';

/** 120 BPM from 0 s: a beat is 0.5 s, so a 16-beat boundary every 8 s. */
const GRID: BeatGrid = { bpm: 120, firstDownbeatSeconds: 0, beatsPerBar: 4, confidence: 1, edited: false };
const { extras } = DEFAULT_GAME_PARAMS;

/** One Deck playing on the master from `beat` beats into its Track. */
function playingFrom(beat: number, options: ConstructorParameters<typeof Scenario>[0] = {}) {
  const scenario = new Scenario(options).play('left', GRID, { positionSeconds: beat * 0.5 });
  // One tick, so the Deck is the Lead Deck before anything is judged.
  scenario.run(0.05);
  return scenario;
}

/** How far Crowd Energy falls over three more shouts, a second apart, after a first. */
function spamFall(difficulty: 'forgiving' | 'tough'): number {
  const scenario = playingFrom(6, { params: difficultyParams(difficulty) });
  scenario.event({ type: 'McShouted', shout: 'hey' }).run(1);
  const before = scenario.simulation.getSnapshot().crowdEnergy;
  for (let i = 0; i < 3; i += 1) scenario.event({ type: 'McShouted', shout: 'hey' }).run(1);
  return before - scenario.simulation.getSnapshot().crowdEnergy;
}

const judgements = (scenario: Scenario) => scenario.events().flatMap((event) => (event.type === 'ExtraUsed' ? [`${event.extra}:${event.name}:${event.judgement}`] : []));

describe('the timing rule', () => {
  it('measures beats to the nearest boundary of the Beat Grid', () => {
    expect(beatsFromBoundary(13, 0, 16)).toBe(-3);
    expect(beatsFromBoundary(16.5, 0, 16)).toBe(0.5);
    expect(beatsFromBoundary(8, 8, 16)).toBe(0);
    expect(beatsFromBoundary(40, 0, 16)).toBe(-8);
  });

  it('lands well from a few beats before a boundary to a beat after it, and never without a Beat Grid', () => {
    const rule = { earlyBeats: 4, lateBeats: 1 };
    expect(landsOnBoundary(12, 0, 16, rule)).toBe(true);
    expect(landsOnBoundary(16.9, 0, 16, rule)).toBe(true);
    expect(landsOnBoundary(11.5, 0, 16, rule)).toBe(false);
    expect(landsOnBoundary(17.5, 0, 16, rule)).toBe(false);
    expect(landsOnBoundary(null, 0, 16, rule)).toBe(false);
  });
});

describe('the MC button', () => {
  it('lifts Crowd Energy and gets a cheer when it shouts in the run-up to a boundary', () => {
    const scenario = playingFrom(13);
    const before = scenario.simulation.getSnapshot().crowdEnergy;
    const snapshot = scenario.event({ type: 'McShouted', shout: 'hey' }).run(0.05);
    expect(snapshot.crowdEnergy).toBeCloseTo(before + extras.mc.energy, 9);
    expect(judgements(scenario)).toEqual(['mc:hey:good']);
    expect(snapshot.events.map((event) => event.type)).toContain('CrowdCheered');
    expect(snapshot.counts.goodExtras).toBe(1);
  });

  it('does nothing for a shout in the middle of a section, or with nothing playing', () => {
    const scenario = playingFrom(6);
    const before = scenario.simulation.getSnapshot().crowdEnergy;
    expect(scenario.event({ type: 'McShouted', shout: 'yeah' }).run(0.05).crowdEnergy).toBeCloseTo(before, 9);
    const silent = new Scenario();
    silent.run(0.05);
    silent.event({ type: 'McShouted', shout: 'yeah' }).run(0.05);
    expect(judgements(scenario)).toEqual(['mc:yeah:neutral']);
    expect(judgements(silent)).toEqual(['mc:yeah:neutral']);
  });

  it('lowers Crowd Energy when it shouts again too soon, however well-timed, and the crowd murmurs', () => {
    const scenario = playingFrom(13);
    scenario.event({ type: 'McShouted', shout: 'hey' }).run(5);
    const before = scenario.simulation.getSnapshot().crowdEnergy;
    // 10 beats on, 3 beats before the next boundary: well-timed, but only 5 seconds later.
    const snapshot = scenario.event({ type: 'McShouted', shout: 'yeah' }).run(0.05);
    expect(snapshot.crowdEnergy).toBeCloseTo(before - extras.mc.overuseEnergy, 9);
    expect(snapshot.crowd.uneasy).toBe(true);
    expect(judgements(scenario)).toEqual(['mc:hey:good', 'mc:yeah:overused']);
  });

  it('keeps counting spam as overuse, and costs more on a tougher crowd', () => {
    expect(spamFall('forgiving')).toBeCloseTo(3 * extras.mc.overuseEnergy, 9);
    expect(spamFall('tough')).toBeCloseTo(2 * spamFall('forgiving'), 9);
  });

  it('scores a good shout in a Mode with a Score, but not in Free Play', () => {
    const career = playingFrom(13);
    const free = playingFrom(13, { mode: 'freePlay' });
    for (const scenario of [career, free]) scenario.event({ type: 'McShouted', shout: 'hey' }).run(0.05);
    expect(career.simulation.getSnapshot().score.points).toBeGreaterThanOrEqual(DEFAULT_GAME_PARAMS.score.extra);
    expect(free.simulation.getSnapshot().score.points).toBe(0);
  });
});

describe('the sample pads', () => {
  it('lift Crowd Energy for an airhorn on a boundary, and a riser that peaks on one', () => {
    const airhorn = playingFrom(15.6);
    const before = airhorn.simulation.getSnapshot().crowdEnergy;
    expect(airhorn.event({ type: 'SamplePadTriggered', pad: 'airhorn', landsInBeats: 0, seconds: 1.25 }).run(0.05).crowdEnergy).toBeCloseTo(before + extras.samplePad.energy, 9);
    // Eight beats before the boundary: the riser's peak lands on it.
    const riser = playingFrom(8.2);
    riser.event({ type: 'SamplePadTriggered', pad: 'riser', landsInBeats: 8, seconds: 4 }).run(0.05);
    expect(judgements(airhorn)).toEqual(['samplePad:airhorn:good']);
    expect(judgements(riser)).toEqual(['samplePad:riser:good']);
  });

  it('reward a riser into an impact on the boundary', () => {
    const scenario = playingFrom(8);
    scenario.event({ type: 'SamplePadTriggered', pad: 'riser', landsInBeats: 8, seconds: 4 }).run(3.95);
    scenario.event({ type: 'SamplePadTriggered', pad: 'impact', landsInBeats: 0, seconds: 2.5 }).run(0.05);
    expect(judgements(scenario)).toEqual(['samplePad:riser:good', 'samplePad:impact:good']);
  });

  it('do nothing off the boundary, and a riser pressed on the boundary peaks halfway through the section', () => {
    const scenario = playingFrom(16);
    scenario.event({ type: 'SamplePadTriggered', pad: 'riser', landsInBeats: 8, seconds: 4 }).run(10);
    // Then an impact mid-section.
    scenario.event({ type: 'SamplePadTriggered', pad: 'impact', landsInBeats: 0, seconds: 2.5 }).run(0.05);
    expect(judgements(scenario)).toEqual(['samplePad:riser:neutral', 'samplePad:impact:neutral']);
  });

  it('lower Crowd Energy when hammered', () => {
    const scenario = playingFrom(15.6);
    scenario.event({ type: 'SamplePadTriggered', pad: 'airhorn', landsInBeats: 0, seconds: 1.25 }).run(1);
    scenario.event({ type: 'SamplePadTriggered', pad: 'airhorn', landsInBeats: 0, seconds: 1.25 }).run(1);
    const before = scenario.simulation.getSnapshot().crowdEnergy;
    const snapshot = scenario.event({ type: 'SamplePadTriggered', pad: 'airhorn', landsInBeats: 0, seconds: 1.25 }).run(0.05);
    expect(snapshot.crowdEnergy).toBeCloseTo(before - extras.samplePad.overuseEnergy, 9);
    expect(judgements(scenario)).toEqual(['samplePad:airhorn:good', 'samplePad:airhorn:neutral', 'samplePad:airhorn:overused']);
  });
});

/** A pad played on a Sampler Model's unit. */
const pad = (sound: 'airhorn' | 'riser' | 'impact' | 'kick', sampler: 'left' | 'right', landsInBeats = 0) =>
  ({ type: 'SamplePadTriggered', pad: sound, sampler, landsInBeats, seconds: 1 }) as const;

describe('the Sampler Models’ pads (#178)', () => {

  it('judge a good pad from either unit by the same rules as the HUD Sampler', () => {
    for (const sampler of ['left', 'right'] as const) {
      const scenario = playingFrom(15.6);
      const before = scenario.simulation.getSnapshot().crowdEnergy;
      expect(scenario.event(pad('airhorn', sampler)).run(0.05).crowdEnergy).toBeCloseTo(before + extras.samplePad.energy, 9);
      expect(judgements(scenario)).toEqual(['samplePad:airhorn:good']);
    }
    // Off the boundary, a unit's pad earns nothing, as the HUD Sampler's doesn't.
    const off = playingFrom(10);
    off.event(pad('airhorn', 'right')).run(0.05);
    expect(judgements(off)).toEqual(['samplePad:airhorn:neutral']);
  });

  it('use each sound’s moment: a riser on one unit into an impact on the other counts as two good pads', () => {
    const scenario = playingFrom(8);
    scenario.event(pad('riser', 'left', 8)).run(3.95);
    scenario.event(pad('impact', 'right')).run(0.05);
    expect(judgements(scenario)).toEqual(['samplePad:riser:good', 'samplePad:impact:good']);
  });

  it('share one overuse budget across both units, so two units don’t double the allowance', () => {
    const split = playingFrom(15.6);
    split.event(pad('airhorn', 'left')).run(1);
    split.event(pad('airhorn', 'right')).run(1);
    const before = split.simulation.getSnapshot().crowdEnergy;
    // A third pad inside the window is overuse, though neither unit has played more than two.
    expect(split.event(pad('airhorn', 'left')).run(0.05).crowdEnergy).toBeCloseTo(before - extras.samplePad.overuseEnergy, 9);
    expect(judgements(split).at(-1)).toBe('samplePad:airhorn:overused');
    // The same as three pads on one unit, and the same as the HUD Sampler's.
    const one = playingFrom(15.6);
    for (const wait of [1, 1, 0.05]) one.event(pad('airhorn', 'left')).run(wait);
    expect(judgements(one)).toEqual(judgements(split));
    expect(one.simulation.getSnapshot().crowdEnergy).toBeCloseTo(split.simulation.getSnapshot().crowdEnergy, 9);
  });

  it('ignore the Step Sequencer: running it on both units sends only setting changes, which the crowd doesn’t judge', () => {
    const quiet = playingFrom(15.6);
    quiet.run(4);
    const sequenced = playingFrom(15.6);
    // Starting a unit's Step Sequencer, editing a step and switching its kit: the engine plays the steps with no pad events.
    for (const sampler of ['left', 'right'] as const) sequenced.event({ type: 'SamplerChanged', sampler });
    sequenced.run(2);
    sequenced.event({ type: 'SamplerChanged', sampler: 'left' }).run(2);
    expect(judgements(sequenced)).toEqual([]);
    expect(sequenced.simulation.getSnapshot().crowdEnergy).toBeCloseTo(quiet.simulation.getSnapshot().crowdEnergy, 9);
    expect(sequenced.simulation.getSnapshot().counts.goodExtras).toBe(0);
  });

  it('replay exactly, pads from both units included (ADR-0014)', () => {
    const scenario = playingFrom(8, { seed: 7 });
    scenario.event(pad('riser', 'left', 8)).run(3.95);
    scenario.event(pad('impact', 'right')).run(0.5);
    scenario.event(pad('airhorn', 'left')).event({ type: 'SamplerChanged', sampler: 'right' }).run(0.5);
    scenario.event(pad('kick', 'right')).run(0.5);
    expect(replay(scenario.recording())).toEqual(scenario.snapshots);
  });
});

describe('the effects section', () => {
  const echo = { on: true, type: 'echo', target: 'master', level: 0.5 } as const;

  it('lifts Crowd Energy when an effect is heard for a while, then switched off', () => {
    const scenario = playingFrom(0);
    scenario.effects = { ...echo };
    scenario.run(4);
    const before = scenario.simulation.getSnapshot().crowdEnergy;
    scenario.effects = { ...echo, on: false };
    const snapshot = scenario.run(0.05);
    expect(snapshot.crowdEnergy).toBeCloseTo(before + extras.effect.energy, 9);
    expect(judgements(scenario)).toEqual(['effect:echo:good']);
  });

  it('ignores a quick stab, an effect too low to hear, and one on a Channel that isn’t on the master', () => {
    const cases = [
      { effects: { ...echo }, seconds: 1 },
      { effects: { ...echo, level: 0.1 }, seconds: 4 },
      { effects: { ...echo, target: 'right' as const }, seconds: 4 },
    ];
    for (const { effects, seconds } of cases) {
      const scenario = playingFrom(0);
      scenario.effects = effects;
      scenario.run(seconds);
      scenario.effects = { ...effects, on: false };
      scenario.run(0.05);
      expect(judgements(scenario)).toEqual([]);
      expect(scenario.simulation.getSnapshot().crowdEnergy).toBe(DEFAULT_GAME_PARAMS.energy.start);
    }
  });

  it('counts switching to another effect as the end of one use, and rewards at most one use in the cooldown', () => {
    const scenario = playingFrom(0);
    scenario.effects = { ...echo };
    scenario.run(3);
    scenario.effects = { ...echo, type: 'reverb' };
    scenario.run(3);
    scenario.effects = { ...echo, on: false };
    scenario.run(0.05);
    expect(judgements(scenario)).toEqual(['effect:echo:good']);
    scenario.run(extras.effect.cooldownSeconds);
    scenario.effects = { ...echo, type: 'sweep' };
    scenario.run(3);
    scenario.effects = { ...echo, on: false };
    scenario.run(0.05);
    expect(judgements(scenario)).toEqual(['effect:echo:good', 'effect:sweep:good']);
  });

  it('tires the crowd when an effect is left on too long', () => {
    const scenario = playingFrom(0);
    scenario.effects = { ...echo, type: 'flanger' };
    scenario.run(extras.effect.maxSeconds);
    const before = scenario.simulation.getSnapshot().crowdEnergy;
    scenario.run(10);
    expect(scenario.simulation.getSnapshot().crowdEnergy).toBeCloseTo(before - 10 * extras.effect.overusePerSecond, 1);
    scenario.effects = { ...echo, type: 'flanger', on: false };
    scenario.run(0.05);
    // Switching it off at last earns nothing.
    expect(judgements(scenario)).toEqual(['effect:flanger:overused']);
  });

  it('replays the same, extras and all', () => {
    const scenario = playingFrom(13);
    scenario.effects = { ...echo };
    scenario.event({ type: 'McShouted', shout: 'hey' }).run(3);
    scenario.effects = { ...echo, on: false };
    scenario.event({ type: 'SamplePadTriggered', pad: 'airhorn', landsInBeats: 0, seconds: 1.25 }).run(2);
    expect(replay(scenario.recording())).toEqual(scenario.snapshots);
  });
});
