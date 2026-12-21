/**
 * Achievements (#77, PRD §8.2): defined as data with conditions on game
 * events, checked tick by tick during a Set and at its end. Also the game
 * events they read: a Scratch starting, and whether a clean Transition was a
 * smooth EQ blend.
 */
import { describe, expect, it } from 'vitest';
import {
  ACHIEVEMENTS,
  achievementsAtSetEnd,
  CAREER_STATS,
  createAchievementTracker,
  EMPTY_PROGRESS,
  eventMatches,
  inRange,
  SET_STATS,
  withAchievements,
  type Achievement,
  type GameEvent,
  type GameSnapshot,
} from '../src/index.ts';
import { fixtureGrid, Scenario } from './scenario.ts';
import { setSummary } from './set-summary.ts';

const KNOWN_EVENTS: readonly GameEvent['type'][] = [
  'RandomEventStarted',
  'RandomEventRecovered',
  'TransitionStarted',
  'TransitionEnded',
  'ClashStarted',
  'ClashEnded',
  'TrainwreckStarted',
  'TrainwreckEnded',
  'DropLanded',
  'DeadAirStarted',
  'DeadAirEnded',
  'LeadDeckChanged',
  'Scratched',
  'RequestMade',
  'RequestMet',
  'RequestMissed',
  'RequestWithdrawn',
  'CrowdBooed',
  'CrowdCheered',
  'CrowdRoared',
];

type Tick = Pick<GameSnapshot, 'events' | 'crowdEnergy' | 'musicStarted' | 'score'>;
const tick = (changes: Partial<Tick> = {}): Tick => ({ events: [], crowdEnergy: 50, musicStarted: true, score: { points: 0, combo: 0, bestCombo: 0, multiplier: 1 }, ...changes });
const ids = (achievements: readonly Achievement[]) => achievements.map((achievement) => achievement.id);
const byId = (id: string) => ACHIEVEMENTS.find((achievement) => achievement.id === id)!;

describe('Achievements as data', () => {
  it('has at least 10 at launch, each with a unique id, a name and a description', () => {
    expect(ACHIEVEMENTS.length).toBeGreaterThanOrEqual(10);
    expect(new Set(ids(ACHIEVEMENTS)).size).toBe(ACHIEVEMENTS.length);
    for (const { id, name, description } of ACHIEVEMENTS) {
      expect(id).toMatch(/^[a-z][a-z0-9-]*$/);
      expect(name.length).toBeGreaterThan(0);
      expect(description.length).toBeGreaterThan(0);
    }
    // The examples the PRD gives.
    expect(ACHIEVEMENTS.map((achievement) => achievement.name)).toEqual(expect.arrayContaining(['First scratch', 'Perfect blend', 'Cleared the floor']));
  });

  it('has conditions only on known game events and stats', () => {
    for (const { condition } of ACHIEVEMENTS) {
      if (condition.type === 'event') expect(KNOWN_EVENTS).toContain(condition.event);
      if (condition.type === 'setEnd') for (const stat of Object.keys(condition.stats)) expect(SET_STATS).toContain(stat);
      if (condition.type === 'career') for (const stat of Object.keys(condition.stats)) expect(CAREER_STATS).toContain(stat);
    }
  });
});

describe('Condition evaluation', () => {
  it('checks ranges and event fields', () => {
    expect(inRange(5, { atLeast: 5 })).toBe(true);
    expect(inRange(4, { atLeast: 5 })).toBe(false);
    expect(inRange(0, { atMost: 0 })).toBe(true);
    expect(inRange(3, { atLeast: 1, atMost: 2 })).toBe(false);
    const perfect = { type: 'event', event: 'TransitionEnded', match: { clean: true, eqBlend: true } } as const;
    expect(eventMatches({ type: 'TransitionEnded', seconds: 9, clean: true, eqBlend: true }, perfect)).toBe(true);
    expect(eventMatches({ type: 'TransitionEnded', seconds: 9, clean: true, eqBlend: false }, perfect)).toBe(false);
    expect(eventMatches({ type: 'TransitionStarted' }, perfect)).toBe(false);
  });

  it('unlocks an event Achievement on the tick its event happens, once', () => {
    const tracker = createAchievementTracker();
    expect(tracker.tick(tick())).toEqual([]);
    expect(ids(tracker.tick(tick({ events: [{ type: 'Scratched', deck: 'left' }] })))).toEqual(['first-scratch']);
    expect(tracker.tick(tick({ events: [{ type: 'Scratched', deck: 'right' }] }))).toEqual([]);
    expect(ids(tracker.unlockedThisSet())).toEqual(['first-scratch']);
  });

  it('tells a Perfect blend from a plain clean Transition', () => {
    const tracker = createAchievementTracker();
    expect(ids(tracker.tick(tick({ events: [{ type: 'TransitionEnded', seconds: 8, clean: true, eqBlend: false }] })))).toEqual(['first-transition']);
    expect(ids(tracker.tick(tick({ events: [{ type: 'TransitionEnded', seconds: 8, clean: false, eqBlend: false }] })))).toEqual([]);
    expect(ids(tracker.tick(tick({ events: [{ type: 'TransitionEnded', seconds: 8, clean: true, eqBlend: true }] })))).toEqual(['perfect-blend']);
  });

  it('counts events across a Set when a condition needs several', () => {
    const three: Achievement = { id: 'three-drops', name: 'Three drops', description: 'Land 3 Drops.', condition: { type: 'event', event: 'DropLanded', count: 3 } };
    const tracker = createAchievementTracker({ definitions: [three] });
    expect(byId('crowd-pleaser').condition).toEqual({ type: 'event', event: 'RequestMet', count: 3 });
    const drop: GameEvent = { type: 'DropLanded', deck: 'left', highEnergy: false };
    expect(tracker.tick(tick({ events: [drop] }))).toEqual([]);
    expect(tracker.tick(tick({ events: [drop] }))).toEqual([]);
    expect(ids(tracker.tick(tick({ events: [drop] })))).toEqual(['three-drops']);
  });

  it('unlocks Crowd Energy and Combo Achievements as they are reached, once the music has started', () => {
    const tracker = createAchievementTracker();
    // Crowd Energy at 0 before the music has started is the empty room, not a cleared floor.
    expect(tracker.tick(tick({ crowdEnergy: 0, musicStarted: false }))).toEqual([]);
    expect(ids(tracker.tick(tick({ crowdEnergy: 0 })))).toEqual(['cleared-the-floor']);
    expect(ids(tracker.tick(tick({ crowdEnergy: 100 })))).toEqual(['full-house']);
    expect(ids(tracker.tick(tick({ score: { points: 900, combo: 3, bestCombo: 3, multiplier: 2.5 } })))).toEqual(['on-a-roll']);
    expect(ids(tracker.tick(tick({ score: { points: 9000, combo: 6, bestCombo: 6, multiplier: 4 } })))).toEqual(['maxed-out']);
  });

  it('skips Achievements the player already has', () => {
    const tracker = createAchievementTracker({ unlocked: ['first-scratch'] });
    expect(tracker.tick(tick({ events: [{ type: 'Scratched', deck: 'left' }] }))).toEqual([]);
  });

  it('checks a finished Set and the career at the end of a Set', () => {
    const summary = setSummary({ seconds: 3700, score: 12_000, cleanTransitions: 4, trainwrecks: 0 });
    const progress = { ...EMPTY_PROGRESS, xp: 1200, setsPlayed: 10, reputation: { club: 55 } };
    const tracker = createAchievementTracker();
    expect(ids(tracker.endSet(summary, progress))).toEqual(['clean-sheet', 'big-night', 'marathon', 'regular', 'rising-star', 'local-favourite']);
    // A Trainwreck spoils the clean sheet; a short Set isn't a marathon.
    expect(ids(achievementsAtSetEnd({ ...summary, trainwrecks: 1, seconds: 700 }, EMPTY_PROGRESS, new Set()))).toEqual(['big-night']);
    expect(ids(achievementsAtSetEnd(summary, progress, new Set(['big-night', 'regular'])))).not.toContain('big-night');
  });

  it('counts events in Free Play, but not Set or career conditions', () => {
    const tracker = createAchievementTracker();
    expect(ids(tracker.tick(tick({ events: [{ type: 'Scratched', deck: 'left' }] })))).toEqual(['first-scratch']);
    expect(tracker.endSet(setSummary({ mode: 'freePlay', score: 50_000, seconds: 4000 }), { ...EMPTY_PROGRESS, xp: 5000 })).toEqual([]);
  });

  it('saves when each Achievement unlocked, keeping the first time', () => {
    const first = withAchievements(EMPTY_PROGRESS, [byId('first-scratch')], '2026-12-18T10:00:00.000Z');
    expect(first.achievements).toEqual({ 'first-scratch': '2026-12-18T10:00:00.000Z' });
    const second = withAchievements(first, [byId('first-scratch'), byId('full-house')], '2026-12-19T10:00:00.000Z');
    expect(second.achievements).toEqual({ 'first-scratch': '2026-12-18T10:00:00.000Z', 'full-house': '2026-12-19T10:00:00.000Z' });
    expect(withAchievements(second, [], 'now')).toBe(second);
  });
});

describe('Game events Achievements read', () => {
  it('a Scratch starting on a Deck, once per touch', () => {
    const scenario = new Scenario();
    scenario.run(0.2);
    scenario.set('left', { jog: 'nudge' });
    scenario.run(0.2);
    expect(scenario.eventTypes()).not.toContain('Scratched');
    scenario.set('left', { jog: 'scratch' });
    scenario.run(0.5);
    scenario.set('left', { jog: null });
    scenario.run(0.1);
    scenario.set('right', { jog: 'scratch' });
    scenario.run(0.1);
    expect(scenario.events().filter((event) => event.type === 'Scratched')).toEqual([
      { type: 'Scratched', deck: 'left' },
      { type: 'Scratched', deck: 'right' },
    ]);
  });

  it('whether a clean Transition was a smooth EQ blend', async () => {
    const grid = await fixtureGrid('constant-128');
    const transition = (eq: boolean) => {
      const scenario = new Scenario().play('left', grid, { positionSeconds: 4 });
      scenario.run(1);
      scenario.play('right', grid, { positionSeconds: scenario.decks.left.positionSeconds, gain: 0 });
      if (eq) scenario.set('right', { eq: [-1, 0, 0] });
      // Fade in and out slowly: smooth.
      for (let i = 1; i <= 40; i += 1) scenario.set('right', { gain: (0.8 * i) / 40 }).run(scenario.dt);
      scenario.run(6);
      for (let i = 1; i <= 40; i += 1) scenario.set('left', { gain: 1 - i / 40 }).run(scenario.dt);
      scenario.run(0.5);
      return scenario.events().find((event) => event.type === 'TransitionEnded');
    };
    expect(transition(true)).toMatchObject({ clean: true, eqBlend: true });
    expect(transition(false)).toMatchObject({ clean: true, eqBlend: false });
  });
});

describe('Keep calm', () => {
  it('unlocks when the player recovers from a Random Event', () => {
    const tracker = createAchievementTracker();
    expect(tracker.tick({ events: [{ type: 'RandomEventStarted', id: 'powerCut', deck: null, seed: 0 }], crowdEnergy: 50, musicStarted: true, score: { points: 0, combo: 0, bestCombo: 0, multiplier: 1 } })).toEqual([]);
    const unlocked = tracker.tick({ events: [{ type: 'RandomEventRecovered', id: 'powerCut', seconds: 3 }], crowdEnergy: 50, musicStarted: true, score: { points: 0, combo: 0, bestCombo: 0, multiplier: 1 } });
    expect(unlocked.map((achievement) => achievement.id)).toEqual(['keep-calm']);
  });
});
