/**
 * Modes (#79, PRD §8.1, ADR-0014): every Mode runs the same simulation. Free
 * Play turns off the Score, XP and Reputation, but keeps Crowd Energy.
 */
import type { BeatGrid, DeckId } from '@dj-experience/audio-engine';
import { describe, expect, it } from 'vitest';
import { earnsProgress, EMPTY_PROGRESS, isMode, recordSet, PICKABLE_MODES, replay, sampleCrowdEnergy, scoresSet, summariseSet, unlocksEverything, type EnergySample, type Mode } from '../src/index.ts';
import { fixtureGrid, Scenario } from './scenario.ts';

/** A Set with two clean Transitions and a landed Drop, played in a Mode. */
function playSet(grid: BeatGrid, mode?: Mode): Scenario {
  const scenario = new Scenario(mode ? { mode } : {}).play('left', grid, { positionSeconds: 4 });
  scenario.run(2);
  let from: DeckId = 'left';
  for (let i = 0; i < 2; i += 1) {
    const to: DeckId = from === 'left' ? 'right' : 'left';
    scenario.play(to, grid, { positionSeconds: scenario.decks[from].positionSeconds, gain: 0.8 });
    scenario.run(8);
    scenario.set(from, { gain: 0, playing: false });
    scenario.run(1);
    from = to;
  }
  scenario.event({ type: 'DropCrossed', deck: from, index: 0, seconds: 30 });
  scenario.run(1);
  return scenario;
}

function summary(scenario: Scenario) {
  const samples: EnergySample[] = [];
  for (const snapshot of scenario.snapshots) sampleCrowdEnergy(samples, snapshot);
  return summariseSet(scenario.simulation.getSnapshot(), samples, { difficulty: 'forgiving' });
}

describe('Modes', () => {
  it('picked on the menu are Career, Challenge, the Daily Challenge, Free Play and the Tutorial', () => {
    expect(PICKABLE_MODES).toEqual(['career', 'challenge', 'dailyChallenge', 'freePlay', 'tutorial']);
    expect(isMode('freePlay')).toBe(true);
    expect(isMode('arcade')).toBe(false);
  });

  it('turn the Score, XP and Reputation off only in Free Play; only Free Play unlocks everything', () => {
    for (const mode of PICKABLE_MODES) {
      const free = mode === 'freePlay';
      expect(scoresSet(mode)).toBe(!free);
      expect(earnsProgress(mode)).toBe(!free);
      expect(unlocksEverything(mode)).toBe(free);
    }
  });

  it('a Set with no Mode is a Career Set, as recordings made before Modes are', async () => {
    const grid = await fixtureGrid('constant-128');
    expect(playSet(grid).simulation.getSnapshot().mode).toBe('career');
  });
});

describe('Free Play', () => {
  it('awards no Score and no XP, and unlocks nothing', async () => {
    const grid = await fixtureGrid('constant-128');
    const career = summary(playSet(grid, 'career'));
    const freePlay = summary(playSet(grid, 'freePlay'));

    // The same mixing earns Score and XP in a Career Set...
    expect(career.score).toBeGreaterThan(200);
    expect(career.xpEarned).toBeGreaterThan(0);

    // ...and none in Free Play.
    expect(freePlay.mode).toBe('freePlay');
    expect(freePlay.score).toBe(0);
    expect(freePlay.xpEarned).toBe(0);
    expect(freePlay.bestCombo).toBe(0);
    // And recording the Set changes nothing in the player's progress.
    const recorded = recordSet(EMPTY_PROGRESS, freePlay, null);
    expect(recorded.progress).toBe(EMPTY_PROGRESS);
    expect(recorded.summary).toMatchObject({ xpEarned: 0, unlocks: [], reputation: null });
  });

  it('keeps Crowd Energy running, exactly as in a Career Set, so the crowd and lights still react', async () => {
    const grid = await fixtureGrid('constant-128');
    const career = playSet(grid, 'career');
    const freePlay = playSet(grid, 'freePlay');
    expect(freePlay.snapshots.map((snapshot) => snapshot.crowdEnergy)).toEqual(career.snapshots.map((snapshot) => snapshot.crowdEnergy));
    expect(freePlay.simulation.getSnapshot().crowdEnergy).toBeGreaterThan(50);
    expect(freePlay.eventTypes()).toEqual(career.eventTypes());
    expect(freePlay.simulation.getSnapshot().counts.cleanTransitions).toBe(2);
  });

  it('replays exactly from a recording, Mode and all', async () => {
    const grid = await fixtureGrid('constant-128');
    const scenario = playSet(grid, 'freePlay');
    expect(replay(scenario.recording())).toEqual(scenario.snapshots);
  });
});

describe('Challenge Mode and the Tutorial', () => {
  it('score and earn XP like a Career Set', async () => {
    const grid = await fixtureGrid('constant-128');
    for (const mode of ['challenge', 'tutorial'] as const) {
      const played = summary(playSet(grid, mode));
      expect(played.mode).toBe(mode);
      expect(played.score).toBeGreaterThan(0);
      expect(played.xpEarned).toBeGreaterThan(0);
    }
  });
});
