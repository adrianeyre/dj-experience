/**
 * Score with a combo multiplier (#70, PRD §8.2): scenario tests on scripted
 * and recorded event streams. Score accrues for beat-match accuracy, clean
 * Transitions, smooth EQ blends and landed Drops; consecutive clean
 * Transitions build a combo that a Trainwreck resets; and a fuller room scores
 * faster.
 */
import type { BeatGrid, DeckId, EngineEvent } from '@dj-experience/audio-engine';
import { describe, expect, it } from 'vitest';
import { beatMatchAccuracy, comboMultiplier, crowdEnergyMultiplier, DEFAULT_GAME_PARAMS, replay } from '../src/index.ts';
import type { GameParamsOverrides } from '../src/params.ts';
import { fixtureGrid, Scenario } from './scenario.ts';

const { score: SCORE } = DEFAULT_GAME_PARAMS;
/** No Crowd Energy multiplier, so awards are exact numbers. */
const FLAT: GameParamsOverrides = { score: { crowdEnergyBoost: 0 } };

const dropCrossed = (deck: DeckId): EngineEvent => ({ type: 'DropCrossed', deck, index: 0, seconds: 30 });
const other = (deck: DeckId): DeckId => (deck === 'left' ? 'right' : 'left');

/** Moves a Deck's gain in a straight line over `seconds`, one tick at a time. */
function fade(scenario: Scenario, deck: DeckId, to: number, seconds: number): void {
  const from = scenario.decks[deck].gain;
  const ticks = Math.round(seconds / scenario.dt);
  for (let i = 1; i <= ticks; i += 1) {
    scenario.set(deck, { gain: from + ((to - from) * i) / ticks });
    scenario.run(scenario.dt);
  }
}

/** Starts the other Deck in time with `from` and mixes over to it, slamming the faders or fading them smoothly, optionally killing the incoming bass. */
function mix(scenario: Scenario, grid: BeatGrid, from: DeckId, { smooth = false, eq = false, seconds = 8 } = {}): void {
  const to = other(from);
  scenario.play(to, grid, { positionSeconds: scenario.decks[from].positionSeconds, gain: 0 });
  if (eq) scenario.set(to, { eq: [-1, 0, 0] });
  if (smooth) fade(scenario, to, 0.8, 2);
  else scenario.set(to, { gain: 0.8 });
  scenario.run(seconds);
  if (eq) scenario.set(to, { eq: [0, 0, 0] }).set(from, { eq: [-1, 0, 0] });
  if (smooth) fade(scenario, from, 0, 2);
  else scenario.set(from, { gain: 0 });
  scenario.run(0.5);
  scenario.set(from, { playing: false, eq: [0, 0, 0] });
  scenario.set(to, { gain: 1 });
  scenario.run(0.5);
}

/** The points awarded on each tick a Transition ended. */
function transitionAwards(scenario: Scenario): number[] {
  return scenario.snapshots.flatMap((snapshot, index) =>
    snapshot.events.some((event) => event.type === 'TransitionEnded') ? [snapshot.score.points - (scenario.snapshots[index - 1]?.score.points ?? 0)] : [],
  );
}

describe('Score rules', () => {
  it('multiplies by the combo, up to a cap', () => {
    expect(comboMultiplier(0, SCORE)).toBe(1);
    expect(comboMultiplier(1, SCORE)).toBe(1.5);
    expect(comboMultiplier(2, SCORE)).toBe(2);
    expect(comboMultiplier(100, SCORE)).toBe(SCORE.comboMaxMultiplier);
  });

  it('multiplies by Crowd Energy: 1× with an empty room, 2× with a full one', () => {
    expect(crowdEnergyMultiplier(0, SCORE)).toBe(1);
    expect(crowdEnergyMultiplier(50, SCORE)).toBe(1.5);
    expect(crowdEnergyMultiplier(100, SCORE)).toBe(2);
  });

  it('rates beat matching from perfect at no drift to nothing at the Clash tolerance', () => {
    expect(beatMatchAccuracy(0, 0.035)).toBe(1);
    expect(beatMatchAccuracy(0.0175, 0.035)).toBeCloseTo(0.5, 9);
    expect(beatMatchAccuracy(0.05, 0.035)).toBe(0);
    expect(beatMatchAccuracy(null, 0.035)).toBe(0);
  });
});

describe('Score', () => {
  it('starts at nothing, and one Deck playing alone scores nothing', async () => {
    const grid = await fixtureGrid('constant-128');
    const scenario = new Scenario();
    expect(scenario.simulation.getSnapshot().score).toEqual({ points: 0, combo: 0, bestCombo: 0, multiplier: 1.5 });
    scenario.play('left', grid);
    expect(scenario.run(30).score.points).toBe(0);
  });

  it('accrues for beat-match accuracy during a Transition and for a clean Transition when it ends', async () => {
    const grid = await fixtureGrid('constant-128');
    const scenario = new Scenario({ params: FLAT }).play('left', grid, { positionSeconds: 4 });
    scenario.run(2);
    scenario.play('right', grid, { positionSeconds: scenario.decks.left.positionSeconds, gain: 0.8 });
    const during = scenario.run(8);
    // 8 seconds in perfect time at 10 points a second.
    expect(during.score.points).toBeCloseTo(8 * SCORE.beatMatchPerSecond, 6);

    scenario.set('left', { gain: 0 });
    const after = scenario.run(0.5);
    expect(after.score.points).toBeCloseTo(8 * SCORE.beatMatchPerSecond + SCORE.cleanTransition, 6);
    expect(after.score).toMatchObject({ combo: 1, bestCombo: 1, multiplier: 1.5 });
  });

  it('pays less for beat matching the further the beats drift apart', async () => {
    const grid = await fixtureGrid('constant-124');
    const scenario = new Scenario({ params: FLAT }).play('left', grid, { positionSeconds: 2 }).play('right', grid, { positionSeconds: 2.02 });
    const snapshot = scenario.run(10);
    expect(snapshot.counts.clashes).toBe(0);
    expect(snapshot.score.points).toBeCloseTo(10 * SCORE.beatMatchPerSecond * (1 - 0.02 / DEFAULT_GAME_PARAMS.detection.clashToleranceSeconds), 1);
  });

  it('scores nothing for beat matching while the Decks clash', async () => {
    const grid = await fixtureGrid('constant-124');
    const scenario = new Scenario({ params: FLAT }).play('left', grid, { positionSeconds: 2 }).play('right', grid, { positionSeconds: 2.06 });
    const snapshot = scenario.run(2);
    expect(snapshot.clash.active).toBe(true);
    expect(snapshot.score.points).toBe(0);
  });

  it('adds a bonus for a smooth EQ blend, but not for slammed faders or a blend without the EQ', async () => {
    const grid = await fixtureGrid('constant-128');
    const award = (options: { smooth: boolean; eq: boolean }) => {
      const scenario = new Scenario({ params: FLAT }).play('left', grid, { positionSeconds: 4 });
      scenario.run(1);
      mix(scenario, grid, 'left', options);
      expect(scenario.simulation.getSnapshot().counts.cleanTransitions).toBe(1);
      return transitionAwards(scenario)[0];
    };
    expect(award({ smooth: true, eq: true })).toBeCloseTo(SCORE.cleanTransition + SCORE.eqBlend, 9);
    expect(award({ smooth: true, eq: false })).toBeCloseTo(SCORE.cleanTransition, 9);
    expect(award({ smooth: false, eq: true })).toBeCloseTo(SCORE.cleanTransition, 9);
  });

  it('pays for Drops landing, far more at high Crowd Energy', async () => {
    const grid = await fixtureGrid('constant-128');
    const scenario = new Scenario({ params: FLAT }).play('left', grid);
    scenario.run(1);
    expect(scenario.event(dropCrossed('left')).run(scenario.dt).score.points).toBe(SCORE.drop);
    scenario.command({ type: 'game.setCrowdEnergy', value: 80 }).run(scenario.dt);
    expect(scenario.event(dropCrossed('left')).run(scenario.dt).score.points).toBe(SCORE.drop + SCORE.dropAtHighEnergy);
    // A Drop on a Deck that isn't leading the master never lands, and scores nothing.
    expect(scenario.event(dropCrossed('right')).run(scenario.dt).score.points).toBe(SCORE.drop + SCORE.dropAtHighEnergy);
  });

  it('scores faster as Crowd Energy rises', async () => {
    const grid = await fixtureGrid('constant-128');
    const dropAt = (energy: number) => {
      const scenario = new Scenario().play('left', grid);
      scenario.command({ type: 'game.setCrowdEnergy', value: energy }).run(1);
      // The same Drop below the high-energy line, so only the multiplier differs.
      return scenario.event(dropCrossed('left')).run(scenario.dt).score.points;
    };
    expect(dropAt(0)).toBeCloseTo(SCORE.drop, 9);
    expect(dropAt(50)).toBeCloseTo(SCORE.drop * 1.5, 9);
    expect(dropAt(50)).toBeGreaterThan(dropAt(20));

    const blendAt = (energy: number) => {
      const scenario = new Scenario().play('left', grid, { positionSeconds: 4 });
      scenario.command({ type: 'game.setCrowdEnergy', value: energy }).run(1);
      mix(scenario, grid, 'left');
      return scenario.simulation.getSnapshot().score.points;
    };
    expect(blendAt(90)).toBeGreaterThan(blendAt(20) * 1.4);
  });

  it('builds a combo multiplier with consecutive clean Transitions, and a Trainwreck resets it', async () => {
    const grid = await fixtureGrid('constant-128');
    const scenario = new Scenario({ params: FLAT }).play('left', grid, { positionSeconds: 4 });
    scenario.run(1);
    mix(scenario, grid, 'left');
    mix(scenario, grid, 'right');
    mix(scenario, grid, 'left');
    expect(transitionAwards(scenario)).toEqual([SCORE.cleanTransition, SCORE.cleanTransition * 1.5, SCORE.cleanTransition * 2].map((n) => expect.closeTo(n, 9)));
    expect(scenario.simulation.getSnapshot().score).toMatchObject({ combo: 3, bestCombo: 3, multiplier: 2.5 });

    // A tempo mismatch on the master grows into a Trainwreck.
    scenario.play('left', await fixtureGrid('constant-124'), { positionSeconds: 1, gain: 0.8 });
    const wreck = scenario.run(8);
    expect(wreck.trainwreck.active).toBe(true);
    expect(wreck.score).toMatchObject({ combo: 0, bestCombo: 3, multiplier: 1 });
  });

  it('breaks the combo on a Transition with a Clash in it, even one that never becomes a Trainwreck', async () => {
    const grid = await fixtureGrid('constant-128');
    const scenario = new Scenario({ params: FLAT }).play('left', grid, { positionSeconds: 4 });
    scenario.run(1);
    mix(scenario, grid, 'left');
    expect(scenario.simulation.getSnapshot().score.combo).toBe(1);

    // Bring the left Deck in off the beat, then nudge it back in line.
    scenario.play('left', grid, { positionSeconds: scenario.decks.right.positionSeconds + 0.1, gain: 0.8 });
    expect(scenario.run(1).clash.active).toBe(true);
    scenario.set('left', { positionSeconds: scenario.decks.right.positionSeconds });
    scenario.run(6);
    scenario.set('right', { gain: 0 });
    const after = scenario.run(0.5);
    expect(after.counts).toMatchObject({ trainwrecks: 0, cleanTransitions: 1 });
    expect(after.score).toMatchObject({ combo: 0, bestCombo: 1 });
  });

  it('replays a recorded Set to exactly the same Score', async () => {
    const grid = await fixtureGrid('constant-128');
    const scenario = new Scenario({ seed: 7 }).play('left', grid, { positionSeconds: 4 });
    scenario.run(1);
    mix(scenario, grid, 'left', { smooth: true, eq: true });
    scenario.event(dropCrossed('right')).run(1);
    mix(scenario, grid, 'right');
    const live = scenario.simulation.getSnapshot().score;
    expect(live.points).toBeGreaterThan(0);
    expect(replay(scenario.recording()).at(-1)!.score).toEqual(live);
  });
});
