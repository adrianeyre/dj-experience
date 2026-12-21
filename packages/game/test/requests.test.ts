import { describe, expect, it } from 'vitest';
import { DEFAULT_GAME_PARAMS } from '../src/params.ts';
import { difficultyParams } from '../src/difficulty.ts';
import { replay } from '../src/simulation.ts';
import { Scenario } from './scenario.ts';

const { requests } = DEFAULT_GAME_PARAMS;
/** Every Request is made by the longest gap. */
const LONGEST_GAP = requests.gapMaxSeconds + 1;

/** A Set with music on the left Deck, a House Track, and the given Genres loaded. */
function set({ seed = 1, loaded = ['House', 'Techno'] as const, params }: { seed?: number; loaded?: readonly ('House' | 'Techno' | 'Disco')[]; params?: Parameters<typeof difficultyParams>[0] } = {}) {
  const scenario = new Scenario({ seed, ...(params ? { params: difficultyParams(params) } : {}) });
  scenario.set('left', { trackName: 'house.wav', genre: 'House' });
  scenario.play('left', null, { gain: 1 });
  scenario.loadedGenres = [...loaded];
  return scenario;
}

/** Makes the right Deck the Lead Deck with a Track of a Genre. */
function mixIn(scenario: Scenario, genre: 'House' | 'Techno' | 'Disco', trackName = `${genre}.wav`) {
  scenario.set('right', { trackName, genre });
  scenario.play('right', null, { gain: 1 });
  scenario.set('left', { gain: 0.5 });
}

/** The tick the first Request is made on, for a seed. */
function firstRequestTick(seed: number) {
  const scenario = set({ seed });
  scenario.run(LONGEST_GAP);
  return scenario.snapshots.find((snapshot) => snapshot.events.some((event) => event.type === 'RequestMade'))?.tick;
}

describe('Requests (PRD §6.5, ADR-0021)', () => {
  it('makes no Request when no Genres are loaded', () => {
    const scenario = set({ loaded: [] });
    scenario.run(LONGEST_GAP * 3);
    expect(scenario.eventTypes()).not.toContain('RequestMade');
    expect(scenario.simulation.getSnapshot().request).toBeNull();
  });

  it('makes a Request within the gap once the music starts, for a loaded Genre other than the one playing', () => {
    const scenario = set();
    scenario.run(requests.gapMinSeconds - 1);
    expect(scenario.eventTypes()).not.toContain('RequestMade');
    scenario.run(LONGEST_GAP - requests.gapMinSeconds + 1);
    const made = scenario.events().filter((event) => event.type === 'RequestMade');
    expect(made).toEqual([{ type: 'RequestMade', genre: 'Techno', seed: expect.any(Number) }]);
    expect(scenario.simulation.getSnapshot().request).toMatchObject({ genre: 'Techno', windowSeconds: requests.windowSeconds });
  });

  it('draws Requests only from the Genres loaded for the Set, over many seeds', () => {
    for (let seed = 1; seed <= 40; seed += 1) {
      const scenario = set({ seed, loaded: ['House', 'Techno', 'Disco'] });
      scenario.command({ type: 'game.makeRequest' }).run(0.05);
      const request = scenario.simulation.getSnapshot().request;
      expect(['Techno', 'Disco']).toContain(request?.genre);
    }
  });

  it('asks for the playing Genre when it is the only one loaded, and can still be met', () => {
    const scenario = set({ loaded: ['House'] });
    scenario.command({ type: 'game.makeRequest' }).run(0.05);
    expect(scenario.simulation.getSnapshot().request?.genre).toBe('House');
    // Another House Track becoming the Lead Deck's Track meets it.
    scenario.set('right', { trackName: 'another-house.wav', genre: 'House' });
    scenario.play('right', null, { gain: 1 });
    scenario.set('left', { gain: 0.4 });
    scenario.run(0.1);
    expect(scenario.eventTypes()).toContain('RequestMet');
  });

  it('is met, with a Crowd Energy bonus and points, when a Track of that Genre becomes the Lead Deck’s Track in the window', () => {
    const scenario = set();
    scenario.command({ type: 'game.makeRequest' }).run(10);
    const before = scenario.simulation.getSnapshot();
    expect(before.request?.genre).toBe('Techno');
    mixIn(scenario, 'Techno');
    const after = scenario.run(0.05);
    expect(after.events).toContainEqual({ type: 'RequestMet', genre: 'Techno', seconds: expect.closeTo(10, 1) });
    expect(after.events.map((event) => event.type)).toContain('CrowdCheered');
    // Both Decks are audible, so the Transition adds its own small rise this tick.
    const transitionRise = DEFAULT_GAME_PARAMS.energy.cleanTransitionPerSecond * 0.05;
    expect(after.crowdEnergy).toBeCloseTo(before.crowdEnergy + requests.metEnergy + transitionRise, 5);
    expect(after.score.points).toBeGreaterThan(before.score.points + DEFAULT_GAME_PARAMS.score.requestMet - 1);
    expect(after.request).toBeNull();
    expect(after.counts).toMatchObject({ requestsMade: 1, requestsMet: 1, requestsMissed: 0 });
  });

  it('is not met by a Track of another Genre becoming the Lead Deck’s Track', () => {
    const scenario = set({ loaded: ['House', 'Techno', 'Disco'], seed: 3 });
    scenario.command({ type: 'game.makeRequest' }).run(1);
    const genre = scenario.simulation.getSnapshot().request!.genre;
    mixIn(scenario, genre === 'Techno' ? 'Disco' : 'Techno');
    scenario.run(1);
    expect(scenario.eventTypes()).not.toContain('RequestMet');
    expect(scenario.simulation.getSnapshot().request?.genre).toBe(genre);
  });

  it('reduces Crowd Energy when the window runs out', () => {
    const scenario = set();
    scenario.command({ type: 'game.makeRequest' }).run(1);
    const before = scenario.simulation.getSnapshot();
    scenario.run(requests.windowSeconds - 1.2);
    expect(scenario.eventTypes()).not.toContain('RequestMissed');
    const atEnd = scenario.run(0.4);
    const missedTick = scenario.snapshots.find((snapshot) => snapshot.events.some((event) => event.type === 'RequestMissed'))!;
    const previous = scenario.snapshots[scenario.snapshots.indexOf(missedTick) - 1]!;
    expect(missedTick.events).toContainEqual({ type: 'RequestMissed', genre: 'Techno' });
    expect(missedTick.crowdEnergy).toBeCloseTo(previous.crowdEnergy - requests.missedEnergy, 5);
    // Made on the first tick of the first second; missed a window later, to the tick.
    expect(Math.abs(missedTick.seconds - 0.05 - requests.windowSeconds)).toBeLessThanOrEqual(0.05 + 1e-9);
    expect(before.request?.seconds).toBeCloseTo(0.95, 5);
    expect(atEnd.request).toBeNull();
    expect(atEnd.counts.requestsMissed).toBe(1);
  });

  it('uses the Difficulty’s window, and a tough crowd minds a missed Request more', () => {
    const tough = set({ params: 'tough' });
    tough.command({ type: 'game.makeRequest' }).run(0.05);
    expect(tough.simulation.getSnapshot().request?.windowSeconds).toBe(60);
    expect(tough.simulation.params.requests.missedEnergy).toBe(requests.missedEnergy * 2);
  });

  it('drops a Request with no penalty when its Genre is no longer loaded, so every Request can be met', () => {
    const scenario = set();
    scenario.command({ type: 'game.makeRequest' }).run(1);
    const before = scenario.simulation.getSnapshot();
    scenario.loadedGenres = ['House'];
    const after = scenario.run(0.05);
    expect(after.events).toContainEqual({ type: 'RequestWithdrawn', genre: 'Techno' });
    expect(after.crowdEnergy).toBeCloseTo(before.crowdEnergy, 5);
    expect(after.request).toBeNull();
  });

  it('makes the next Request after another gap', () => {
    const scenario = set();
    scenario.command({ type: 'game.makeRequest' }).run(1);
    mixIn(scenario, 'Techno');
    scenario.run(0.05);
    scenario.run(requests.gapMinSeconds - 1);
    expect(scenario.simulation.getSnapshot().counts.requestsMade).toBe(1);
    scenario.run(LONGEST_GAP - requests.gapMinSeconds + 1);
    expect(scenario.simulation.getSnapshot().counts.requestsMade).toBe(2);
    // Techno is playing now, so the crowd asks for House.
    expect(scenario.simulation.getSnapshot().request?.genre).toBe('House');
  });

  it('replays to exactly the same Requests from the same seed and input', () => {
    const scenario = set({ seed: 99, loaded: ['House', 'Techno', 'Disco'] });
    scenario.run(LONGEST_GAP);
    mixIn(scenario, 'Disco');
    scenario.run(requests.windowSeconds + LONGEST_GAP);
    const replayed = replay(scenario.recording());
    expect(replayed.flatMap((snapshot) => snapshot.events)).toEqual(scenario.events());
    expect(replayed.at(-1)).toEqual(scenario.simulation.getSnapshot());
  });

  it('gives different seeds different timings', () => {
    expect(new Set([1, 2, 3, 4, 5].map(firstRequestTick)).size).toBeGreaterThan(1);
  });
});
