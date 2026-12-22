/**
 * The Set Summary (#78) and XP earned from a Score (PRD §8.2).
 */
import { describe, expect, it } from 'vitest';
import { addGenreFit, averageCrowdEnergy, emptyGenreFitTotals, favouredGenreShare, sampleCrowdEnergy, SCORE_PER_XP, summariseSet, xpForScore, type EnergySample, type Genre } from '../src/index.ts';
import { fixtureGrid, Scenario } from './scenario.ts';

describe('XP from a Score', () => {
  it('is whole points of XP, one per ten points of Score, never negative', () => {
    expect(SCORE_PER_XP).toBe(10);
    expect(xpForScore(0)).toBe(0);
    expect(xpForScore(9)).toBe(0);
    expect(xpForScore(1234)).toBe(123);
    expect(xpForScore(-50)).toBe(0);
    expect(xpForScore(Number.NaN)).toBe(0);
  });
});

describe('Crowd Energy samples', () => {
  it('takes the first snapshot, then one a second', () => {
    const samples: EnergySample[] = [];
    for (let tick = 1; tick <= 60; tick += 1) sampleCrowdEnergy(samples, { seconds: tick / 20, crowdEnergy: tick });
    expect(samples.map((sample) => sample.seconds)).toEqual([0.05, 1.05, 2.05]);
    expect(samples.map((sample) => sample.energy)).toEqual([1, 21, 41]);
  });
});

/** A snapshot's Lead Deck and Genre fit at a moment of the Set. */
const at = (seconds: number, lead: boolean, favoured: boolean, favouredGenres: readonly Genre[] = ['Techno']) => ({
  seconds,
  leadDeck: lead ? ('left' as const) : null,
  genreFit: { favouredGenres, leadGenre: favoured ? ('Techno' as const) : null, favoured },
});

describe('Genre fit over a Set', () => {
  it('is the share of Lead Deck time on a favoured Genre', () => {
    const totals = emptyGenreFitTotals();
    for (const snapshot of [at(1, false, false), at(2, true, false), at(5, true, true), at(6, true, false), at(8, false, false)]) addGenreFit(totals, snapshot);
    expect(totals).toMatchObject({ leadSeconds: 5, favouredSeconds: 3 });
    expect(favouredGenreShare(totals)).toBeCloseTo(3 / 5, 9);
  });

  it('is null when the Venue favours no Genre, or nothing played', () => {
    const none = emptyGenreFitTotals();
    addGenreFit(none, at(4, true, false, []));
    expect(favouredGenreShare(none)).toBeNull();
    const silent = emptyGenreFitTotals();
    addGenreFit(silent, at(4, false, false));
    expect(favouredGenreShare(silent)).toBeNull();
  });
});

describe('Crowd Energy averaged over a Set', () => {
  it('weights each sample by how long it held', () => {
    expect(averageCrowdEnergy([])).toBe(0);
    expect(averageCrowdEnergy([{ seconds: 3, energy: 40 }])).toBe(40);
    // 50 for 1 s, then 80 for 3 s, then the end.
    expect(
      averageCrowdEnergy([
        { seconds: 0, energy: 50 },
        { seconds: 1, energy: 80 },
        { seconds: 4, energy: 10 },
      ]),
    ).toBeCloseTo((50 * 1 + 80 * 3) / 4, 9);
  });
});

describe('Set Summary', () => {
  it('has the Score, best combo, Trainwrecks, Crowd Energy over the Set, XP earned and unlocks', async () => {
    const left = await fixtureGrid('constant-128');
    const right = await fixtureGrid('constant-124');
    const scenario = new Scenario().play('left', left, { positionSeconds: 4 });
    const samples: EnergySample[] = [];
    const run = (seconds: number) => {
      const from = scenario.snapshots.length;
      scenario.run(seconds);
      for (const snapshot of scenario.snapshots.slice(from)) sampleCrowdEnergy(samples, snapshot);
    };
    run(2);
    // A clean Transition, then a Trainwreck.
    scenario.play('right', left, { positionSeconds: scenario.decks.left.positionSeconds, gain: 0.8 });
    run(6);
    scenario.set('left', { gain: 0 });
    run(1);
    scenario.play('left', right, { positionSeconds: 1, gain: 0.8 });
    run(10.5);

    const last = scenario.simulation.getSnapshot();
    const summary = summariseSet(last, samples, { difficulty: 'normal', unlocks: ['Warehouse'] });
    expect(summary).toMatchObject({
      difficulty: 'normal',
      seconds: last.seconds,
      score: Math.round(last.score.points),
      mode: 'career',
      bestCombo: 1,
      trainwrecks: 1,
      transitions: last.counts.transitions,
      cleanTransitions: 1,
      clashes: last.counts.clashes,
      dropsLanded: 0,
      deadAirs: 0,
      requestsMet: 0,
      requestsMissed: 0,
      favouredGenreShare: null,
      xpEarned: xpForScore(Math.round(last.score.points)),
      unlocks: ['Warehouse'],
      reputation: null,
      achievements: [],
    });
    expect(summary.averageEnergy).toBeCloseTo(averageCrowdEnergy(summary.energy), 9);
    expect(summary.score).toBeGreaterThan(0);
    // One sample a second, ending with Crowd Energy as the Set ended.
    expect(summary.energy.length).toBe(Math.ceil(last.seconds) + 1);
    expect(summary.energy.at(-1)).toEqual({ seconds: last.seconds, energy: last.crowdEnergy });
    expect(Math.max(...summary.energy.map((sample) => sample.energy))).toBeGreaterThan(summary.energy.at(-1)!.energy);
  });

  it('has no unlocks unless given some', () => {
    const scenario = new Scenario();
    scenario.run(1);
    expect(summariseSet(scenario.simulation.getSnapshot(), [], { difficulty: 'forgiving' })).toMatchObject({ score: 0, xpEarned: 0, unlocks: [], energy: [{ seconds: 1, energy: 50 }] });
  });
});
