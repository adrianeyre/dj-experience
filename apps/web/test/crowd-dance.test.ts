import { DEFAULT_GAME_PARAMS } from '@dj-experience/game';
import { describe, expect, it } from 'vitest';
import {
  beatError,
  BLEND_ENERGY,
  clipFrame,
  DanceClock,
  danceLevel,
  danceTiming,
  dominant,
  ENERGY_GROUPS,
  FADE_SECONDS,
  groupWeights,
  loopIndex,
  playbackRate,
  PULSE_BPM,
  startBeat,
  stepMix,
  TIMING_BPM,
  type ClipMix,
  type MixClip,
} from '../src/app/booth3d/crowd-dance.ts';
import { crowdLayout } from '../src/app/booth3d/crowd-pose.ts';

// The crowd dancing in time to the Lead Deck (#160, ADR-0054): the dance
// clock, beat phase to clip time, half-time and double-time, each person's
// style, and Crowd Energy to the Energy Groups' weights and crossfades.

const thresholds = DEFAULT_GAME_PARAMS.crowd;

describe('the Dance Clock', () => {
  it('keeps a steady 120 BPM pulse with nothing on the Lead Deck', () => {
    const clock = new DanceClock();
    for (let frame = 0; frame < 60; frame += 1) clock.advance(1 / 60, null);
    expect(clock.beats).toBeCloseTo(PULSE_BPM / 60);
  });

  it('locks on to the Lead Deck’s Beat Grid at once, then runs at its tempo', () => {
    const clock = new DanceClock();
    const bpm = 128;
    let lead = 10.3;
    clock.advance(1 / 60, { beats: lead, bpm });
    expect(beatError(clock.beats - lead)).toBeCloseTo(0);
    for (let frame = 0; frame < 120; frame += 1) {
      lead += bpm / 60 / 60;
      clock.advance(1 / 60, { beats: lead, bpm });
      expect(Math.abs(beatError(clock.beats - lead))).toBeLessThan(1e-9);
    }
    // Two seconds at 128 BPM: the beats went by at the Track's tempo.
    expect(lead - 10.3).toBeCloseTo((2 * bpm) / 60);
  });

  it('eases on to a new Track’s beat without jumping, and lands on it within about a second', () => {
    const clock = new DanceClock();
    clock.advance(1 / 60, { beats: 0, bpm: 120 });
    // A new Track, a quarter of a beat out from the crowd.
    let lead = clock.beats + 0.25;
    let largest = 0;
    for (let frame = 0; frame < 60; frame += 1) {
      const before = clock.beats;
      lead += 2 / 60;
      clock.advance(1 / 60, { beats: lead, bpm: 120 });
      largest = Math.max(largest, clock.beats - before);
    }
    // Never more than a little faster than the beat itself (1/30 of a beat a frame at 120 BPM).
    expect(largest).toBeLessThan(2 / 60 + 0.25 * 0.06);
    expect(Math.abs(beatError(clock.beats - lead))).toBeLessThan(0.02);
  });

  it('keeps time on slow frames, as software-rendered browsers draw', () => {
    const clock = new DanceClock();
    let lead = 3;
    clock.advance(0.25, { beats: lead, bpm: 140 });
    for (let frame = 0; frame < 20; frame += 1) {
      lead += (0.25 * 140) / 60;
      clock.advance(0.25, { beats: lead, bpm: 140 });
    }
    expect(Math.abs(beatError(clock.beats - lead))).toBeLessThan(1e-9);
  });
});

describe('beat phase to clip time', () => {
  const clip = { beats: 8, frames: 64 };

  it('plays a loop in beats, so it runs at the Track’s tempo whatever its reference tempo', () => {
    // One beat of the Dance Clock is always 8 frames of an 8-beat, 64-frame loop.
    expect(clipFrame(clip, 1, 0) - clipFrame(clip, 0, 0)).toBe(8);
    // So a loop recorded at 126 BPM plays a little slower under a 120 BPM Track, and faster under 140.
    expect(playbackRate({ bpm: 126 }, 120)).toBeCloseTo(0.952, 3);
    expect(playbackRate({ bpm: 126 }, 140)).toBeCloseTo(1.111, 3);
  });

  it('lands every step on a beat: whole beats of the clock are whole beats of the loop', () => {
    for (let beat = 0; beat < 20; beat += 1) for (const offset of [0, 3, 7]) expect(clipFrame(clip, beat, offset) % 8).toBe(0);
    // Halfway through a beat is halfway between two of the loop's beats.
    expect(clipFrame(clip, 2.5, 3)).toBe(44);
  });

  it('wraps round the loop, from any start beat', () => {
    expect(clipFrame(clip, 8, 0)).toBe(0);
    expect(clipFrame(clip, 7, 3)).toBe(16);
    expect(clipFrame({ beats: 16, frames: 64 }, 1, 0)).toBe(4);
  });

  it('starts each person on a whole beat of their own, so neighbours are out of step', () => {
    const people = crowdLayout();
    const starts = people.map((person) => startBeat(person, clip));
    for (const start of starts) {
      expect(Number.isInteger(start)).toBe(true);
      expect(start).toBeGreaterThanOrEqual(0);
      expect(start).toBeLessThan(8);
    }
    expect(new Set(starts).size).toBe(8);
  });
});

describe('half-time and double-time', () => {
  it('dances as recorded in the usual club range, half-time above about 150 BPM and double-time below about 90', () => {
    for (const bpm of [90, 100, 120, 128, 140, 150]) expect(danceTiming(bpm, 'adult')).toBeNull();
    expect(danceTiming(174, 'adult')).toBe('half-time');
    expect(danceTiming(155, 'adult')).toBe('half-time');
    expect(danceTiming(85, 'adult')).toBe('double-time');
    expect(danceTiming(64, 'adult')).toBe('double-time');
  });

  it('dances the steady pulse as recorded', () => {
    expect(danceTiming(PULSE_BPM, 'adult')).toBeNull();
  });

  it('doesn’t flip back and forth for a Track on the edge', () => {
    expect(danceTiming(151, 'adult', null)).toBe('half-time');
    expect(danceTiming(149, 'adult', 'half-time')).toBe('half-time');
    expect(danceTiming(146, 'adult', 'half-time')).toBeNull();
    expect(danceTiming(91, 'adult', 'double-time')).toBe('double-time');
    expect(danceTiming(94, 'adult', 'double-time')).toBeNull();
  });

  it('keeps children livelier and older guests gentler: double-time sooner for children, half-time sooner for older guests', () => {
    expect(TIMING_BPM.child.doubleBelow).toBeGreaterThan(TIMING_BPM.adult.doubleBelow);
    expect(TIMING_BPM.older.halfAbove).toBeLessThan(TIMING_BPM.adult.halfAbove);
    expect(danceTiming(100, 'child')).toBe('double-time');
    expect(danceTiming(100, 'adult')).toBeNull();
    expect(danceTiming(130, 'older')).toBe('half-time');
    expect(danceTiming(130, 'adult')).toBeNull();
  });
});

describe('a personal style', () => {
  it('picks each person’s loop in each group from their own seed, the same every time', () => {
    const people = crowdLayout();
    const again = crowdLayout();
    for (const group of ENERGY_GROUPS) {
      const picks = people.map((person) => loopIndex(person, group, 3));
      expect(again.map((person) => loopIndex(person, group, 3))).toEqual(picks);
      // Spread over all three loops.
      for (const loop of [0, 1, 2]) expect(picks.filter((pick) => pick === loop).length).toBeGreaterThan(people.length / 6);
    }
  });

  it('doesn’t pick the same loop in every group for the same person', () => {
    const people = crowdLayout();
    const same = people.filter((person) => new Set(ENERGY_GROUPS.map((group) => loopIndex(person, group, 3))).size === 1);
    expect(same.length / people.length).toBeLessThan(0.2);
  });

  it('leaves few neighbours dancing the same loop from the same beat', () => {
    const people = crowdLayout();
    const clip = { beats: 8 };
    let alike = 0;
    for (const person of people) {
      const nearest = people.filter((other) => other !== person).reduce((best, other) => (Math.hypot(other.x - person.x, other.z - person.z) < Math.hypot(best.x - person.x, best.z - person.z) ? other : best));
      if (loopIndex(person, 'dance', 4) === loopIndex(nearest, 'dance', 4) && startBeat(person, clip) === startBeat(nearest, clip)) alike += 1;
    }
    expect(alike / people.length).toBeLessThan(0.1);
  });
});

describe('Crowd Energy to the Energy Groups’ weights', () => {
  const adult = { keen: 0.5 };

  it('rises from idle through nodding and dancing to jumping as Crowd Energy rises', () => {
    let last = -1;
    for (let energy = 0; energy <= 100; energy += 1) {
      const level = danceLevel(energy, thresholds, adult, 'adult', true);
      expect(level).toBeGreaterThanOrEqual(last);
      last = level;
    }
    expect(danceLevel(5, thresholds, adult, 'adult', true)).toBe(0);
    expect(danceLevel(thresholds.noddingAt + BLEND_ENERGY, thresholds, adult, 'adult', true)).toBe(1);
    expect(danceLevel((thresholds.noddingAt + thresholds.jumpingAt) / 2 + BLEND_ENERGY, thresholds, adult, 'adult', true)).toBe(2);
    expect(danceLevel(thresholds.jumpingAt + BLEND_ENERGY, thresholds, adult, 'adult', true)).toBe(3);
  });

  it('blends half and half on each threshold, and moves the keenest up first', () => {
    expect(danceLevel(thresholds.noddingAt, thresholds, adult, 'adult', true)).toBeCloseTo(0.5);
    expect(danceLevel(thresholds.jumpingAt, thresholds, adult, 'adult', true)).toBeCloseTo(2.5);
    expect(danceLevel(thresholds.jumpingAt, thresholds, { keen: 0.9 }, 'adult', true)).toBeGreaterThan(2.9);
    expect(danceLevel(thresholds.jumpingAt, thresholds, { keen: 0.1 }, 'adult', true)).toBeLessThan(2.1);
  });

  it('gives at most two neighbouring groups, adding up to 1', () => {
    for (let level = 0; level <= 3; level += 0.05) {
      const weights = groupWeights(level);
      const used = ENERGY_GROUPS.filter((group) => weights[group] > 0);
      expect(ENERGY_GROUPS.reduce((sum, group) => sum + weights[group], 0)).toBeCloseTo(1);
      expect(used.length).toBeLessThanOrEqual(2);
      if (used.length === 2) expect(ENERGY_GROUPS.indexOf(used[1]!) - ENERGY_GROUPS.indexOf(used[0]!)).toBe(1);
    }
    expect(groupWeights(0)).toEqual({ idle: 1, groove: 0, dance: 0, jump: 0 });
    expect(groupWeights(2.25)).toEqual({ idle: 0, groove: 0, dance: 0.75, jump: 0.25 });
    expect(groupWeights(3)).toEqual({ idle: 0, groove: 0, dance: 0, jump: 1 });
  });

  it('starts children sooner, keeps older guests nodding until the jumping threshold, and stops non-jumpers at dancing', () => {
    const energy = thresholds.noddingAt - 3;
    expect(danceLevel(energy, thresholds, adult, 'child', true)).toBeGreaterThan(danceLevel(energy, thresholds, adult, 'adult', true));
    const middling = (thresholds.noddingAt + thresholds.jumpingAt) / 2 + BLEND_ENERGY;
    expect(danceLevel(middling, thresholds, adult, 'older', false)).toBe(1);
    expect(danceLevel(95, thresholds, adult, 'older', false)).toBe(2);
    expect(danceLevel(95, thresholds, adult, 'adult', false)).toBe(2);
  });
});

const clip = (id: string): MixClip => ({ id });
const [idle, groove, dance, jump] = ['idle', 'groove', 'dance', 'jump'].map(clip) as [MixClip, MixClip, MixClip, MixClip];
/** How much of each clip a mix shows. */
const shown = (mix: ClipMix) => {
  const weights: Record<string, number> = {};
  if (mix.a) weights[mix.a.id] = (weights[mix.a.id] ?? 0) + 1 - mix.w;
  if (mix.b) weights[mix.b.id] = (weights[mix.b.id] ?? 0) + mix.w;
  return weights;
};
/** The most any clip's weight moved between two mixes. */
const moved = (before: ClipMix, after: ClipMix) => {
  const [x, y] = [shown(before), shown(after)];
  return Math.max(...[...new Set([...Object.keys(x), ...Object.keys(y)])].map((id) => Math.abs((x[id] ?? 0) - (y[id] ?? 0))));
};

describe('crossfading between clips', () => {
  it('takes the first target at once', () => {
    expect(stepMix({ a: null, b: null, w: 0 }, [{ clip: idle, weight: 1 }], 0.1)).toEqual({ a: idle, b: null, w: 0 });
    expect(stepMix({ a: null, b: null, w: 0 }, [{ clip: dance, weight: 0.7 }, { clip: jump, weight: 0.3 }], 0.1)).toEqual({ a: dance, b: jump, w: 0.3 });
  });

  it('fades to a new clip over the fade time, never snapping', () => {
    let mix: ClipMix = { a: idle, b: null, w: 0 };
    const step = 1 / 60 / FADE_SECONDS;
    let frames = 0;
    while (mix.a !== groove && frames < 1000) {
      const next = stepMix(mix, [{ clip: groove, weight: 1 }], step);
      expect(moved(mix, next)).toBeLessThanOrEqual(step + 1e-9);
      mix = next;
      frames += 1;
    }
    expect(mix).toEqual({ a: groove, b: null, w: 0 });
    expect(frames / 60).toBeCloseTo(FADE_SECONDS, 1);
  });

  it('follows a blend of two clips as its weights move', () => {
    let mix: ClipMix = { a: dance, b: jump, w: 0.2 };
    mix = stepMix(mix, [{ clip: dance, weight: 0.6 }, { clip: jump, weight: 0.4 }], 0.5);
    expect(mix).toEqual({ a: dance, b: jump, w: 0.4 });
    // The other way round, in the target's order.
    mix = stepMix(mix, [{ clip: jump, weight: 0.9 }, { clip: dance, weight: 0.1 }], 0.1);
    expect(mix.w).toBeCloseTo(0.5);
  });

  it('fades out the clip a new one replaces before fading the new one in, never more than two at once', () => {
    let mix: ClipMix = { a: groove, b: dance, w: 0.5 };
    const step = 0.05;
    for (let frame = 0; frame < 200; frame += 1) {
      const next = stepMix(mix, [{ clip: dance, weight: 0.5 }, { clip: jump, weight: 0.5 }], step);
      expect(moved(mix, next)).toBeLessThanOrEqual(step + 1e-9);
      mix = next;
    }
    expect(shown(mix)).toEqual({ dance: 0.5, jump: 0.5 });
  });

  it('switches to a third clip mid-crossfade without a jump', () => {
    let mix: ClipMix = { a: idle, b: groove, w: 0.3 };
    const step = 0.05;
    for (let frame = 0; frame < 200; frame += 1) {
      const next = stepMix(mix, [{ clip: jump, weight: 1 }], step);
      expect(moved(mix, next)).toBeLessThanOrEqual(step + 1e-9);
      mix = next;
    }
    expect(mix).toEqual({ a: jump, b: null, w: 0 });
  });

  it('counts a person as the clip with the most weight', () => {
    expect(dominant({ a: dance, b: jump, w: 0.4 })).toBe(dance);
    expect(dominant({ a: dance, b: jump, w: 0.6 })).toBe(jump);
    expect(dominant({ a: dance, b: null, w: 0 })).toBe(dance);
  });
});
