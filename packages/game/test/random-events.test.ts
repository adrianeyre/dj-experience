import { describe, expect, it } from 'vitest';
import { difficultyParams } from '../src/difficulty.ts';
import { findRandomEvent, hasRandomEvents, pickRandomEvent, RANDOM_EVENT_IDS, RANDOM_EVENTS } from '../src/random-events.ts';
import { replay, type GameEvent } from '../src/simulation.ts';
import { fixtureGrid, Scenario } from './scenario.ts';

/** Random Events come every 20 to 40 s of music here, so a few minutes shows several. */
const OFTEN = { randomEvents: { gapMinSeconds: 20, gapMaxSeconds: 40 } };

type Started = Extract<GameEvent, { type: 'RandomEventStarted' }>;
const started = (scenario: Scenario) => scenario.events().filter((event): event is Started => event.type === 'RandomEventStarted');

/** When each Random Event started, and what it was. */
const moments = (scenario: Scenario) =>
  scenario.snapshots.flatMap((snapshot) => snapshot.events.filter((event) => event.type === 'RandomEventStarted').map((event) => ({ tick: snapshot.tick, event })));
const startTicks = (scenario: Scenario) => moments(scenario).map((moment) => moment.tick);

/** The Requests made over 400 s of music, with Random Events on or off, recovering from each straight away. */
async function requests(randomEvents: boolean) {
  const grid = await fixtureGrid('constant-128');
  const scenario = new Scenario({ seed: 7, params: OFTEN, randomEvents }).play('left', grid);
  scenario.loadedGenres = ['House', 'Techno', 'Disco'];
  scenario.set('left', { genre: 'House', trackName: 'house' });
  for (let second = 0; second < 400; second += 1) {
    scenario.run(1);
    if (scenario.simulation.getSnapshot().randomEvent) scenario.command({ type: 'game.recoverRandomEvent' });
  }
  return scenario.events().filter((event) => event.type === 'RequestMade');
}

/** Plays music for `seconds`, recovering from each Random Event 5 s after it happens. */
async function playSet(seed: number, seconds: number, options: ConstructorParameters<typeof Scenario>[0] = {}) {
  const grid = await fixtureGrid('constant-128');
  const scenario = new Scenario({ seed, params: OFTEN, ...options }).play('left', grid);
  for (let elapsed = 0; elapsed < seconds; elapsed += 1) {
    scenario.run(1);
    const event = scenario.simulation.getSnapshot().randomEvent;
    if (event && event.seconds >= 5) scenario.command({ type: 'game.recoverRandomEvent' });
  }
  return scenario;
}

describe('Random Events as data', () => {
  it('defines a power cut, a spilled drink and a stage invader, each with a way to recover', () => {
    expect(RANDOM_EVENTS.map((event) => event.id)).toEqual([...RANDOM_EVENT_IDS]);
    for (const event of RANDOM_EVENTS) {
      expect(event.name, event.id).toBeTruthy();
      expect(event.description, event.id).toBeTruthy();
      expect(event.recoverLabel, event.id).toBeTruthy();
      expect(event.weight, event.id).toBeGreaterThan(0);
      expect(event.energyPerSecond, event.id).toBeGreaterThan(0);
    }
    expect(findRandomEvent('drinkSpill')?.hitsChannel).toBe(true);
    expect(findRandomEvent('nope')).toBeNull();
  });

  it('picks by weight', () => {
    const weighted = [
      { ...RANDOM_EVENTS[0]!, weight: 1 },
      { ...RANDOM_EVENTS[1]!, weight: 3 },
      { ...RANDOM_EVENTS[2]!, weight: 0 },
    ];
    expect(pickRandomEvent(weighted, 0)?.id).toBe('powerCut');
    expect(pickRandomEvent(weighted, 0.24)?.id).toBe('powerCut');
    expect(pickRandomEvent(weighted, 0.25)?.id).toBe('drinkSpill');
    expect(pickRandomEvent(weighted, 0.999)?.id).toBe('drinkSpill');
    expect(pickRandomEvent([{ ...RANDOM_EVENTS[0]!, weight: 0 }], 0.5)).toBeNull();
  });

  it('is off in the Tutorial only', () => {
    expect(hasRandomEvents('tutorial')).toBe(false);
    for (const mode of ['career', 'challenge', 'freePlay', 'dailyChallenge'] as const) expect(hasRandomEvents(mode)).toBe(true);
  });
});

describe('Random Events in the simulation', () => {
  it('gives the same Random Events at the same moments for the same seed', async () => {
    const first = await playSet(42, 300);
    const second = await playSet(42, 300);
    expect(moments(first).length).toBeGreaterThanOrEqual(3);
    expect(moments(second)).toEqual(moments(first));
    // A replay of the recording has them too.
    expect(replay(first.recording()).map((snapshot) => snapshot.randomEvent)).toEqual(first.snapshots.map((snapshot) => snapshot.randomEvent));
  });

  it('gives different Random Events for a different seed', async () => {
    expect(startTicks(await playSet(1, 300))).not.toEqual(startTicks(await playSet(2, 300)));
  });

  it("never moves the Requests' draws: they're the same with Random Events on or off", async () => {
    const on = await requests(true);
    expect(on.length).toBeGreaterThan(0);
    expect(on).toEqual(await requests(false));
  });

  it('happens only once the music is playing, after the gap drawn from the seed', async () => {
    const grid = await fixtureGrid('constant-128');
    const silent = new Scenario({ params: OFTEN });
    silent.run(120);
    expect(started(silent)).toEqual([]);

    const scenario = new Scenario({ params: OFTEN }).play('left', grid);
    scenario.run(19.9);
    expect(started(scenario)).toEqual([]);
    scenario.run(20.2);
    expect(started(scenario)).toHaveLength(1);
  });

  it('never happens in the Tutorial, or with Random Events turned off', async () => {
    expect(started(await playSet(3, 300, { mode: 'tutorial' }))).toEqual([]);
    expect(started(await playSet(3, 300, { randomEvents: false }))).toEqual([]);
    const grid = await fixtureGrid('constant-128');
    const tutorial = new Scenario({ mode: 'tutorial' }).play('left', grid);
    tutorial.command({ type: 'game.triggerRandomEvent', id: 'powerCut' }).run(1);
    expect(tutorial.simulation.getSnapshot().randomEvent).toBeNull();
  });

  it('happens in Free Play, the Daily Challenge and Challenge Mode too', async () => {
    for (const mode of ['freePlay', 'dailyChallenge', 'challenge'] as const) expect(started(await playSet(5, 300, { mode })).length, mode).toBeGreaterThan(0);
  });

  it('lowers Crowd Energy until the player recovers, then the crowd cheers and it rises', async () => {
    const grid = await fixtureGrid('constant-128');
    const scenario = new Scenario({ params: { energy: { monotonyAfterSeconds: 10_000 } } }).play('left', grid);
    scenario.command({ type: 'game.setCrowdEnergy', value: 80 }).run(1);
    const before = scenario.simulation.getSnapshot().crowdEnergy;
    const powerCut = findRandomEvent('powerCut')!;
    scenario.command({ type: 'game.triggerRandomEvent', id: 'powerCut' }).run(0.05);
    let snapshot = scenario.simulation.getSnapshot();
    expect(snapshot.randomEvent).toMatchObject({ id: 'powerCut', deck: null });
    expect(snapshot.events).toContainEqual(expect.objectContaining({ type: 'RandomEventStarted', id: 'powerCut', deck: null }));
    expect(snapshot.crowd.uneasy).toBe(true);
    expect(snapshot.counts.randomEvents).toBe(1);
    expect(snapshot.crowdEnergy).toBeCloseTo(before - powerCut.startEnergy, 6);

    scenario.run(4);
    snapshot = scenario.simulation.getSnapshot();
    expect(snapshot.randomEvent?.seconds).toBeCloseTo(4, 6);
    expect(snapshot.crowdEnergy).toBeCloseTo(before - powerCut.startEnergy - powerCut.energyPerSecond * 4, 4);

    const low = snapshot.crowdEnergy;
    scenario.command({ type: 'game.recoverRandomEvent' }).run(0.05);
    snapshot = scenario.simulation.getSnapshot();
    expect(snapshot.randomEvent).toBeNull();
    expect(snapshot.events.map((event) => event.type)).toEqual(['RandomEventRecovered', 'CrowdCheered']);
    expect(snapshot.events[0]).toMatchObject({ id: 'powerCut' });
    expect(snapshot.crowdEnergy).toBeCloseTo(low + powerCut.recoveredEnergy, 4);
  });

  it('lets only one Random Event happen at a time, and ignores a recovery with none going on', async () => {
    const grid = await fixtureGrid('constant-128');
    const scenario = new Scenario().play('left', grid);
    scenario.command({ type: 'game.recoverRandomEvent' }).run(1);
    expect(scenario.eventTypes()).not.toContain('RandomEventRecovered');
    scenario.command({ type: 'game.triggerRandomEvent', id: 'stageInvader' }).run(1);
    scenario.command({ type: 'game.triggerRandomEvent', id: 'powerCut' }).run(1);
    expect(scenario.simulation.getSnapshot().randomEvent?.id).toBe('stageInvader');
    expect(started(scenario)).toHaveLength(1);
  });

  it('starts a Random Event asked for on the same tick as a recovery', async () => {
    const grid = await fixtureGrid('constant-128');
    const scenario = new Scenario().play('left', grid);
    scenario.command({ type: 'game.triggerRandomEvent', id: 'stageInvader' }).run(1);
    scenario.command({ type: 'game.recoverRandomEvent' }).command({ type: 'game.triggerRandomEvent', id: 'drinkSpill' }).run(0.05);
    expect(scenario.simulation.getSnapshot().events.map((event) => event.type)).toEqual(['RandomEventRecovered', 'CrowdCheered', 'RandomEventStarted']);
    expect(scenario.simulation.getSnapshot().randomEvent?.id).toBe('drinkSpill');
  });

  it('spills the drink on one Channel, picked by the seed', async () => {
    const grid = await fixtureGrid('constant-128');
    const decks = new Set<string | null>();
    for (let seed = 1; seed <= 12; seed += 1) {
      const scenario = new Scenario({ seed }).play('left', grid);
      scenario.command({ type: 'game.triggerRandomEvent', id: 'drinkSpill' }).run(0.05);
      decks.add(scenario.simulation.getSnapshot().randomEvent!.deck);
    }
    expect(decks).toEqual(new Set(['left', 'right']));
  });

  it('hits harder on a tougher Difficulty', async () => {
    const grid = await fixtureGrid('constant-128');
    const fall = (difficulty: 'forgiving' | 'tough') => {
      const scenario = new Scenario({ params: difficultyParams(difficulty) }).play('left', grid);
      scenario.command({ type: 'game.setCrowdEnergy', value: 80 }).run(0.05);
      scenario.command({ type: 'game.triggerRandomEvent', id: 'powerCut' }).run(5);
      return 80 - scenario.simulation.getSnapshot().crowdEnergy;
    };
    expect(fall('tough')).toBeCloseTo(fall('forgiving') * 2, 1);
  });
});
