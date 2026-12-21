import { describe, expect, it } from 'vitest';
import type { BeatGrid } from '@dj-experience/audio-engine';
import { beatDriftSeconds, isAudibleOnMaster, isMasterSilent, isTransition } from '../src/index.ts';
import { fixtureGrid, Scenario } from './scenario.ts';

const deck = (grid: BeatGrid | null, positionSeconds: number, rate = 1) => ({
  track: { fileName: 'a.wav', durationSeconds: 60 },
  playing: true,
  positionSeconds,
  rate,
  beatGrid: grid,
});

describe('beatDriftSeconds', () => {
  it('is 0 for two Decks on the same beat, even on different Tracks', async () => {
    const a = await fixtureGrid('constant-128');
    // constant-128 has its first downbeat at 0.1 s; two beats later is on the beat too.
    expect(beatDriftSeconds(deck(a, 0.1 + 2 * (60 / 128)), deck(a, 0.1))).toBeCloseTo(0, 9);
  });

  it('measures the offset in real seconds, wrapped to half a beat', async () => {
    const grid = await fixtureGrid('constant-128');
    expect(beatDriftSeconds(deck(grid, 0.12), deck(grid, 0.1))).toBeCloseTo(0.02, 9);
    expect(beatDriftSeconds(deck(grid, 0.1), deck(grid, 0.12))).toBeCloseTo(0.02, 9);
    // Nearly a whole beat ahead is just behind the next beat.
    expect(beatDriftSeconds(deck(grid, 0.1 + 60 / 128 - 0.01), deck(grid, 0.1))).toBeCloseTo(0.01, 9);
  });

  it('measures time as heard: a Deck sped up has shorter beats', async () => {
    const grid = await fixtureGrid('constant-128');
    // 0.04 s of Track at double speed is 0.02 s of real time.
    expect(beatDriftSeconds(deck(grid, 0.14, 2), deck(grid, 0.1, 2))).toBeCloseTo(0.02, 9);
  });

  it('lines up a Track at half the tempo with the other on every other beat', async () => {
    const fast = await fixtureGrid('constant-140');
    const slow: BeatGrid = { ...fast, bpm: 70, firstDownbeatSeconds: 0 };
    expect(beatDriftSeconds(deck(fast, fast.firstDownbeatSeconds + 3 * (60 / 140)), deck(slow, 60 / 70))).toBeCloseTo(0, 9);
  });

  it('cannot be measured without a Beat Grid or while a Deck is stopped', async () => {
    const grid = await fixtureGrid('constant-128');
    expect(beatDriftSeconds(deck(null, 1), deck(grid, 1))).toBeNull();
    expect(beatDriftSeconds(deck(grid, 1, 0), deck(grid, 1))).toBeNull();
  });
});

describe('Transitions', () => {
  it('needs both Decks moving and audible on the master above the threshold', async () => {
    const grid = await fixtureGrid('constant-128');
    const scenario = new Scenario().play('left', grid).play('right', grid, { gain: 0.5 });
    expect(isTransition(scenario.input(), 0.1)).toBe(true);
    scenario.set('right', { gain: 0.05 });
    expect(isTransition(scenario.input(), 0.1)).toBe(false);
    scenario.set('right', { gain: 1, playing: false });
    expect(isTransition(scenario.input(), 0.1)).toBe(false);
  });

  it('never counts a Deck that is only in the headphones', async () => {
    const grid = await fixtureGrid('constant-128');
    const scenario = new Scenario().play('left', grid).play('right', grid, { gain: 0 }).set('right', { cue: true });
    expect(isAudibleOnMaster(scenario.input(), 'right', 0.01)).toBe(false);
    expect(isTransition(scenario.input(), 0.1)).toBe(false);
  });

  it('hears nothing with the master level at 0', async () => {
    const grid = await fixtureGrid('constant-128');
    const scenario = new Scenario().play('left', grid);
    expect(isMasterSilent(scenario.input(), 0.01)).toBe(false);
    scenario.masterLevel = 0;
    expect(isMasterSilent(scenario.input(), 0.01)).toBe(true);
  });
});
