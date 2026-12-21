/**
 * Set challenges (#80, PRD §8.1): goals and failure conditions as data,
 * evaluated on recorded event streams. The simulation evaluates the challenge
 * every tick, so a replay gives the same progress and the same result.
 */
import type { BeatGrid, DeckId } from '@dj-experience/audio-engine';
import { describe, expect, it } from 'vitest';
import {
  CHALLENGES,
  describeFailure,
  describeGoal,
  describeProgress,
  evaluateChallenge,
  findChallenge,
  replay,
  startChallenge,
  type ChallengeDefinition,
  type GameSnapshot,
} from '../src/index.ts';
import { fixtureGrid, Scenario } from './scenario.ts';

const challenge = (id: string): ChallengeDefinition => {
  const found = findChallenge(id);
  if (!found) throw new Error(`No challenge ${id}`);
  return found;
};

const other = (deck: DeckId): DeckId => (deck === 'left' ? 'right' : 'left');

/** A clean Transition from `from` to the other Deck, in time, over 8 seconds. Returns the Deck now playing. */
function cleanTransition(scenario: Scenario, grid: BeatGrid, from: DeckId): DeckId {
  const to = other(from);
  scenario.play(to, grid, { positionSeconds: scenario.decks[from].positionSeconds, gain: 0.8 });
  scenario.run(8);
  scenario.set(from, { gain: 0, playing: false });
  scenario.run(1);
  return to;
}

/** A Transition that clashes for `seconds`, then ends. */
function clashingTransition(scenario: Scenario, grid: BeatGrid, from: DeckId, seconds: number): DeckId {
  const to = other(from);
  scenario.play(to, grid, { positionSeconds: scenario.decks[from].positionSeconds + 0.1, gain: 0.8 });
  scenario.run(seconds);
  scenario.set(from, { gain: 0, playing: false });
  scenario.run(1);
  return to;
}

const status = (scenario: Scenario) => scenario.simulation.getSnapshot().challenge!;

/** A Request for Techno while House plays, met by loading a Techno Track onto the Lead Deck. */
function meetRequest(scenario: Scenario): void {
  scenario.set('left', { genre: 'House', trackName: 'house' }).command({ type: 'game.makeRequest' }).run(1);
  expect(scenario.simulation.getSnapshot().request?.genre).toBe('Techno');
  scenario.set('left', { genre: 'Techno', trackName: `techno-${scenario.snapshots.length}` }).run(1);
}

describe('The challenges at launch', () => {
  it('are at least five, each with a goal and failure conditions, as data', () => {
    expect(CHALLENGES.length).toBeGreaterThanOrEqual(5);
    expect(new Set(CHALLENGES.map((definition) => definition.id)).size).toBe(CHALLENGES.length);
    for (const definition of CHALLENGES) {
      expect(definition.name).not.toBe('');
      expect(definition.description).not.toBe('');
      expect(definition.failures.length).toBeGreaterThan(0);
      expect(describeGoal(definition.goal)).not.toBe('');
      for (const failure of definition.failures) expect(describeFailure(failure)).not.toBe('');
      // Plain data, so challenges can be listed, saved and replayed.
      expect(JSON.parse(JSON.stringify(definition))).toEqual(definition);
    }
  });

  it('include the PRD’s examples', () => {
    expect(challenge('keep-it-up').goal).toEqual({ type: 'sustainEnergy', energy: 70, seconds: 1200 });
    expect(challenge('three-track-blend')).toMatchObject({ goal: { type: 'cleanTransitions', count: 2 }, failures: [{ type: 'trainwreck' }] });
  });

  it('start running with no progress, and a time limit counting down where there is one', () => {
    expect(startChallenge(challenge('three-track-blend'))).toEqual({
      id: 'three-track-blend',
      status: 'running',
      current: 0,
      target: 2,
      progress: 0,
      secondsLeft: null,
      failedBy: null,
      endedAtSeconds: null,
    });
    expect(startChallenge(challenge('score-rush')).secondsLeft).toBe(600);
  });
});

describe('Goal evaluation', () => {
  it('"Three-track blend": completes on the second clean Transition, with progress along the way', async () => {
    const grid = await fixtureGrid('constant-128');
    const definition = challenge('three-track-blend');
    const scenario = new Scenario({ mode: 'challenge', challenge: definition }).play('left', grid, { positionSeconds: 4 });
    scenario.run(2);
    let deck = cleanTransition(scenario, grid, 'left');
    expect(status(scenario)).toMatchObject({ status: 'running', current: 1, progress: 0.5 });
    expect(describeProgress(definition, status(scenario))).toBe('1 of 2 clean Transitions');
    deck = cleanTransition(scenario, grid, deck);
    expect(status(scenario)).toMatchObject({ status: 'completed', current: 2, progress: 1 });
    expect(scenario.eventTypes()).toContain('ChallengeCompleted');
  });

  it('"Three-track blend": fails on a Trainwreck, and stays failed', async () => {
    const grid = await fixtureGrid('constant-128');
    const scenario = new Scenario({ mode: 'challenge', challenge: challenge('three-track-blend') }).play('left', grid, { positionSeconds: 4 });
    scenario.run(2);
    const deck = cleanTransition(scenario, grid, 'left');
    clashingTransition(scenario, grid, deck, 6);
    expect(status(scenario)).toMatchObject({ status: 'failed', failedBy: 'trainwreck', current: 1 });
    expect(scenario.events()).toContainEqual({ type: 'ChallengeFailed', id: 'three-track-blend', failedBy: 'trainwreck' });
    // More clean Transitions don't bring it back.
    cleanTransition(scenario, grid, other(deck));
    expect(status(scenario).status).toBe('failed');
  });

  it('"Clean hands": a single Clash fails it, even one too short to be a Trainwreck', async () => {
    const grid = await fixtureGrid('constant-128');
    const scenario = new Scenario({ mode: 'challenge', challenge: challenge('clean-hands') }).play('left', grid, { positionSeconds: 4 });
    scenario.run(2);
    clashingTransition(scenario, grid, 'left', 1);
    expect(scenario.simulation.getSnapshot().counts.trainwrecks).toBe(0);
    expect(status(scenario)).toMatchObject({ status: 'failed', failedBy: 'clash' });
  });

  it('"Keep it up": counts seconds at 70 or more in a row, starting again when Crowd Energy falls below', async () => {
    const grid = await fixtureGrid('constant-128');
    const definition = challenge('keep-it-up');
    // Twenty minutes of music: a Random Event would knock the crowd below 70 part-way through.
    const scenario = new Scenario({ mode: 'challenge', challenge: definition, randomEvents: false }).play('left', grid);
    scenario.command({ type: 'game.setCrowdEnergy', value: 90 }).run(60);
    expect(status(scenario).current).toBeCloseTo(60, 6);
    expect(describeProgress(definition, status(scenario))).toBe('1:00 of 20:00 at 70+ Crowd Energy');
    scenario.command({ type: 'game.setCrowdEnergy', value: 40 }).run(1);
    expect(status(scenario).current).toBe(0);
    scenario.command({ type: 'game.setCrowdEnergy', value: 95 });
    // Boredom sets in after three minutes with no variation; keep the crowd up.
    for (let half = 0; half < 40; half += 1) scenario.command({ type: 'game.setCrowdEnergy', value: 95 }).run(30);
    expect(status(scenario)).toMatchObject({ status: 'completed', progress: 1 });
  });

  it('"Keep it up": Dead Air fails it', async () => {
    const grid = await fixtureGrid('constant-128');
    const scenario = new Scenario({ mode: 'challenge', challenge: challenge('keep-it-up') }).play('left', grid);
    scenario.run(5);
    scenario.set('left', { gain: 0 }).run(3);
    expect(status(scenario)).toMatchObject({ status: 'failed', failedBy: 'deadAir' });
  });

  it('"Request line": completes on the third Request met, and fails on the second missed', async () => {
    const grid = await fixtureGrid('constant-128');
    const definition = challenge('request-line');
    const met = new Scenario({ mode: 'challenge', challenge: definition }).play('left', grid);
    met.loadedGenres = ['House', 'Techno'];
    met.set('left', { genre: 'House', trackName: 'house' }).run(1);
    for (let i = 0; i < 3; i += 1) meetRequest(met);
    expect(status(met)).toMatchObject({ status: 'completed', current: 3 });

    const missed = new Scenario({ mode: 'challenge', challenge: definition }).play('left', grid);
    missed.loadedGenres = ['House', 'Techno'];
    missed.set('left', { genre: 'House', trackName: 'house' }).run(1);
    missed.command({ type: 'game.makeRequest' }).run(121);
    expect(status(missed).status).toBe('running');
    missed.command({ type: 'game.makeRequest' }).run(121);
    expect(status(missed)).toMatchObject({ status: 'failed', failedBy: 'requestsMissed' });
  });

  it('"Big room": counts only Drops at high Crowd Energy, against a time limit', async () => {
    const grid = await fixtureGrid('constant-128');
    const definition = challenge('big-room');
    const drop = { type: 'DropCrossed', deck: 'left', index: 0, seconds: 30 } as const;
    const scenario = new Scenario({ mode: 'challenge', challenge: definition }).play('left', grid);
    scenario.run(1);
    scenario.command({ type: 'game.setCrowdEnergy', value: 20 }).run(scenario.dt);
    scenario.event(drop).run(1);
    expect(status(scenario).current).toBe(0);
    for (let i = 0; i < 3; i += 1) scenario.command({ type: 'game.setCrowdEnergy', value: 80 }).event(drop).run(1);
    expect(status(scenario)).toMatchObject({ status: 'completed', current: 3 });

    const slow = new Scenario({ mode: 'challenge', challenge: definition }).play('left', grid);
    slow.run(14 * 60);
    expect(status(slow).secondsLeft).toBeCloseTo(60, 6);
    slow.run(60);
    expect(status(slow)).toMatchObject({ status: 'failed', failedBy: 'timeLimit', secondsLeft: 0 });
  });

  it('"Score rush" and "Combo run": the Score and the best Combo', async () => {
    const grid = await fixtureGrid('constant-128');
    const rush: ChallengeDefinition = { ...challenge('score-rush'), goal: { type: 'score', points: 200 } };
    const scenario = new Scenario({ mode: 'challenge', challenge: rush }).play('left', grid, { positionSeconds: 4 });
    scenario.run(2);
    cleanTransition(scenario, grid, 'left');
    expect(status(scenario).status).toBe('completed');

    const definition = challenge('combo-run');
    const combo = new Scenario({ mode: 'challenge', challenge: definition }).play('left', grid, { positionSeconds: 4 });
    combo.run(2);
    let deck: DeckId = 'left';
    for (let i = 0; i < 3; i += 1) deck = cleanTransition(combo, grid, deck);
    expect(status(combo)).toMatchObject({ status: 'running', current: 3 });
    expect(describeProgress(definition, status(combo))).toBe('Best Combo 3 of 4');
    cleanTransition(combo, grid, deck);
    expect(status(combo).status).toBe('completed');
  });

  it('"Combo run": Crowd Energy falling below 30 fails it', async () => {
    const grid = await fixtureGrid('constant-128');
    const scenario = new Scenario({ mode: 'challenge', challenge: challenge('combo-run') }).play('left', grid);
    scenario.run(1);
    scenario.command({ type: 'game.setCrowdEnergy', value: 25 }).run(scenario.dt);
    expect(status(scenario)).toMatchObject({ status: 'failed', failedBy: 'energyBelow' });
  });
});

describe('Recorded event streams', () => {
  it('replay to the same challenge progress and result, and evaluating the snapshots afresh agrees', async () => {
    const grid = await fixtureGrid('constant-128');
    const definition = challenge('three-track-blend');
    const scenario = new Scenario({ seed: 42, mode: 'challenge', challenge: definition }).play('left', grid, { positionSeconds: 4 });
    scenario.run(2);
    cleanTransition(scenario, grid, cleanTransition(scenario, grid, 'left'));

    const replayed: GameSnapshot[] = replay(scenario.recording());
    expect(replayed).toEqual(scenario.snapshots);
    expect(replayed.at(-1)!.challenge?.status).toBe('completed');
    expect(evaluateChallenge(definition, replayed)).toEqual(replayed.map((snapshot) => snapshot.challenge));
  });

  it('evaluate any challenge over a Set played in another Mode', async () => {
    const grid = await fixtureGrid('constant-128');
    const scenario = new Scenario({ mode: 'career' }).play('left', grid, { positionSeconds: 4 });
    scenario.run(2);
    clashingTransition(scenario, grid, 'left', 1);
    expect(scenario.simulation.getSnapshot().challenge).toBeNull();
    expect(evaluateChallenge(challenge('clean-hands'), scenario.snapshots).at(-1)).toMatchObject({ status: 'failed', failedBy: 'clash' });
    expect(evaluateChallenge(challenge('three-track-blend'), scenario.snapshots).at(-1)).toMatchObject({ status: 'running', current: 0 });
  });
});
