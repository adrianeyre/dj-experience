/** Crowd Energy rules (#45, PRD §6.1): one scenario for each rise and fall. */
import type { DeckId, EngineEvent } from '@dj-experience/audio-engine';
import { describe, expect, it } from 'vitest';
import { CROWD_ENERGY_MAX, CROWD_ENERGY_MIN, DEFAULT_GAME_PARAMS } from '../src/index.ts';
import { fixtureGrid, Scenario } from './scenario.ts';

const dropCrossed = (deck: DeckId): EngineEvent => ({ type: 'DropCrossed', deck, index: 0, seconds: 30 });

/** One Deck playing alone on the master, as most of a Set is. */
async function soloSet(params = {}) {
  const grid = await fixtureGrid('constant-128');
  return new Scenario({ params }).play('left', grid, { positionSeconds: 1 });
}

/** Crowd Energy after 4 s of silence, at a given Dead Air rate. */
async function energyAfterDeadAir(deadAirPerSecond: number): Promise<number> {
  const scenario = await soloSet({ energy: { deadAirPerSecond } });
  scenario.run(1);
  scenario.set('left', { playing: false });
  return scenario.run(4).crowdEnergy;
}

describe('Crowd Energy', () => {
  it('starts at the configured level and is in the game snapshot', async () => {
    const scenario = await soloSet({ energy: { start: 42 } });
    expect(scenario.simulation.getSnapshot().crowdEnergy).toBe(42);
    expect(scenario.run(0.05).crowdEnergy).toBe(42);
  });

  describe('rises', () => {
    it('during a clean Transition, with a bonus when it ends', async () => {
      const grid = await fixtureGrid('constant-128');
      const scenario = new Scenario().play('left', grid, { positionSeconds: 2 }).play('right', grid, { positionSeconds: 2 + 60 / 128, gain: 0.5 });
      const during = scenario.run(10);
      expect(during.crowdEnergy).toBeCloseTo(50 + 10 * DEFAULT_GAME_PARAMS.energy.cleanTransitionPerSecond, 6);
      scenario.set('left', { gain: 0 });
      const after = scenario.run(0.05);
      expect(after.crowdEnergy).toBeCloseTo(during.crowdEnergy + DEFAULT_GAME_PARAMS.energy.cleanTransitionBonus, 6);
    });

    it('gives no bonus for a Transition too short to be a blend', async () => {
      const grid = await fixtureGrid('constant-128');
      const scenario = new Scenario().play('left', grid, { positionSeconds: 2 }).play('right', grid, { positionSeconds: 2, gain: 0.5 });
      const during = scenario.run(1);
      scenario.set('right', { gain: 0 });
      expect(scenario.run(0.05).crowdEnergy).toBeCloseTo(during.crowdEnergy, 6);
      expect(scenario.events()).toContainEqual(expect.objectContaining({ type: 'TransitionEnded', clean: false }));
    });

    it('a lot when a Drop lands at high energy, a little at low energy', async () => {
      const high = await soloSet({ energy: { start: 80 } });
      high.run(0.5);
      expect(high.event(dropCrossed('left')).run(0.05).crowdEnergy).toBe(80 + DEFAULT_GAME_PARAMS.energy.dropAtHighEnergy);
      expect(high.events()).toContainEqual({ type: 'DropLanded', deck: 'left', highEnergy: true });
      // The crowd roars only for a Drop at high energy (#64).
      expect(high.events()).toContainEqual({ type: 'CrowdRoared', seed: expect.any(Number) });

      const low = await soloSet({ energy: { start: 20 } });
      low.run(0.5);
      expect(low.event(dropCrossed('left')).run(0.05).crowdEnergy).toBe(20 + DEFAULT_GAME_PARAMS.energy.drop);
      expect(low.eventTypes()).not.toContain('CrowdRoared');
    });

    it('not for a Drop on a Deck that is not the Lead Deck', async () => {
      const scenario = await soloSet({ energy: { start: 80 } });
      expect(scenario.event(dropCrossed('right')).run(0.05).crowdEnergy).toBe(80);
      expect(scenario.eventTypes()).not.toContain('DropLanded');
    });
  });

  describe('falls', () => {
    it('a little on a Clash', async () => {
      const grid = await fixtureGrid('constant-124');
      const scenario = new Scenario({ params: { detection: { trainwreckGraceSeconds: 60 } } })
        .play('left', grid, { positionSeconds: 2 })
        .play('right', grid, { positionSeconds: 2.06, gain: 0.5 });
      const start = scenario.run(0.05);
      // The Clash costs its start, plus its first tick.
      expect(start.crowdEnergy).toBeCloseTo(50 - DEFAULT_GAME_PARAMS.energy.clashStart - 0.05 * DEFAULT_GAME_PARAMS.energy.clashPerSecond, 6);
      const later = scenario.run(5);
      expect(later.crowdEnergy).toBeCloseTo(start.crowdEnergy - 5 * DEFAULT_GAME_PARAMS.energy.clashPerSecond, 6);
    });

    it('a lot on a Trainwreck', async () => {
      const grid = await fixtureGrid('constant-124');
      const { energy, detection } = DEFAULT_GAME_PARAMS;
      const scenario = new Scenario({ params: { energy: { start: 90 } } }).play('left', grid, { positionSeconds: 2 }).play('right', grid, { positionSeconds: 2.06, gain: 0.5 });
      const graceTicks = Math.round(detection.trainwreckGraceSeconds * 20) + 1;
      const beforeWreck = scenario.run(graceTicks / 20);
      expect(beforeWreck.trainwreck.active).toBe(false);
      const wreck = scenario.run(0.05);
      expect(wreck.trainwreck.active).toBe(true);
      const fall = beforeWreck.crowdEnergy - wreck.crowdEnergy;
      expect(fall).toBeCloseTo(energy.trainwreckStart + energy.trainwreckPerSecond * 0.05, 6);
      // A Trainwreck costs far more than a Clash.
      expect(fall).toBeGreaterThan(5 * energy.clashStart);
      expect(scenario.run(2).crowdEnergy).toBeCloseTo(wreck.crowdEnergy - 2 * energy.trainwreckPerSecond, 6);
    });

    it('on Dead Air: the master silent for over 2 s', async () => {
      const scenario = await soloSet();
      scenario.run(1);
      scenario.set('left', { playing: false });
      const silentFor2 = scenario.run(2);
      expect(silentFor2.deadAir.active).toBe(false);
      expect(silentFor2.crowdEnergy).toBe(50);
      const deadAir = scenario.run(3);
      expect(deadAir.deadAir.active).toBe(true);
      expect(deadAir.crowdEnergy).toBeCloseTo(50 - 3 * DEFAULT_GAME_PARAMS.energy.deadAirPerSecond, 6);
      expect(deadAir.crowd.turnedAway).toBeGreaterThan(0);

      scenario.set('left', { playing: true });
      const back = scenario.run(0.05);
      expect(back.deadAir.active).toBe(false);
      expect(scenario.eventTypes()).toEqual(['DeadAirStarted', 'DeadAirEnded']);
    });

    it('not before the music has started', async () => {
      const scenario = new Scenario();
      const snapshot = scenario.run(30);
      expect(snapshot.musicStarted).toBe(false);
      expect(snapshot.deadAir.active).toBe(false);
      expect(snapshot.crowdEnergy).toBe(50);
    });

    it('also when the master level is down to nothing', async () => {
      const scenario = await soloSet();
      scenario.run(1);
      scenario.masterLevel = 0;
      expect(scenario.run(3).deadAir.active).toBe(true);
    });

    it('on long periods without variation, until something changes', async () => {
      const scenario = await soloSet({ energy: { monotonyAfterSeconds: 10, monotonyPerSecond: 1 } });
      expect(scenario.run(10).crowdEnergy).toBe(50);
      const bored = scenario.run(5);
      expect(bored.crowdEnergy).toBeCloseTo(45, 0);
      // A landed Drop is variation: the boredom stops.
      scenario.event(dropCrossed('left')).run(0.05);
      const after = scenario.run(5);
      expect(after.sinceVariationSeconds).toBeLessThan(10);
      expect(after.crowdEnergy).toBeCloseTo(bored.crowdEnergy + DEFAULT_GAME_PARAMS.energy.drop, 1);
    });
  });

  it('is clamped to 0–100', async () => {
    const high = await soloSet({ energy: { start: 99 } });
    expect(high.event(dropCrossed('left')).run(0.05).crowdEnergy).toBe(CROWD_ENERGY_MAX);
    const low = await soloSet({ energy: { start: 1 } });
    low.run(1);
    low.set('left', { playing: false });
    expect(low.run(10).crowdEnergy).toBe(CROWD_ENERGY_MIN);
    expect(high.command({ type: 'game.setCrowdEnergy', value: 500 }).run(0.05).crowdEnergy).toBe(CROWD_ENERGY_MAX);
  });

  it('takes its rates from data', async () => {
    expect(50 - (await energyAfterDeadAir(10))).toBeCloseTo(2 * (50 - (await energyAfterDeadAir(5))), 6);
  });
});

describe('crowd reactions', () => {
  it('follow Crowd Energy: idle, nodding, then jumping', async () => {
    const scenario = await soloSet();
    expect(scenario.command({ type: 'game.setCrowdEnergy', value: 10 }).run(0.05).crowd.mood).toBe('idle');
    expect(scenario.command({ type: 'game.setCrowdEnergy', value: 50 }).run(0.05).crowd.mood).toBe('nodding');
    expect(scenario.command({ type: 'game.setCrowdEnergy', value: 85 }).run(0.05).crowd.mood).toBe('jumping');
  });

  it('boo for a while when triggered, then stop', async () => {
    const scenario = await soloSet();
    const booing = scenario.command({ type: 'game.triggerReaction', reaction: 'boo' }).run(0.05);
    expect(booing.crowd.booing).toBe(true);
    expect(booing.events).toContainEqual({ type: 'CrowdBooed', seed: expect.any(Number) });
    expect(scenario.run(DEFAULT_GAME_PARAMS.crowd.booSeconds).crowd.booing).toBe(false);
  });

  it('cheer and roar when triggered, without changing Crowd Energy', async () => {
    const scenario = await soloSet();
    const cheer = scenario.command({ type: 'game.triggerReaction', reaction: 'cheer' }).run(0.05);
    expect(cheer.events).toContainEqual({ type: 'CrowdCheered', seed: expect.any(Number) });
    const roar = scenario.command({ type: 'game.triggerReaction', reaction: 'roar' }).run(0.05);
    expect(roar.events).toContainEqual({ type: 'CrowdRoared', seed: expect.any(Number) });
    expect(roar.crowdEnergy).toBe(cheer.crowdEnergy);
  });

  it('turn away when triggered, and turn back while the music plays', async () => {
    const scenario = await soloSet();
    const away = scenario.command({ type: 'game.triggerReaction', reaction: 'turnAway' }).run(0.05);
    expect(away.crowd.turnedAway).toBeCloseTo(DEFAULT_GAME_PARAMS.crowd.turnAwayMax - 0.05 * DEFAULT_GAME_PARAMS.crowd.turnBackPerSecond, 6);
    expect(scenario.run(10).crowd.turnedAway).toBe(0);
  });

  it('murmur during a Clash', async () => {
    const grid = await fixtureGrid('constant-124');
    const scenario = new Scenario().play('left', grid, { positionSeconds: 2 }).play('right', grid, { positionSeconds: 2.06, gain: 0.5 });
    expect(scenario.run(0.05).crowd.uneasy).toBe(true);
  });
});
