/**
 * Transition, Clash and Trainwreck scenarios (#44, ADR-0013): fixture Beat
 * Grids and scripted gains.
 */
import { describe, expect, it } from 'vitest';
import { fixtureGrid, Scenario } from './scenario.ts';

const PARAMS = { detection: { clashToleranceSeconds: 0.03, trainwreckGraceSeconds: 2 } };

describe('Transition, Clash and Trainwreck detection', () => {
  it('clean blend: a Transition with no Clash', async () => {
    const grid = await fixtureGrid('constant-128');
    const scenario = new Scenario({ params: PARAMS }).play('left', grid, { positionSeconds: 4 });
    scenario.run(2);
    expect(scenario.simulation.getSnapshot().transition.active).toBe(false);

    // Bring the right Deck in on the beat, a little quieter so the left Deck still leads.
    scenario.play('right', grid, { positionSeconds: scenario.decks.left.positionSeconds - 4 * (60 / 128), gain: 0.8 });
    const during = scenario.run(8);
    expect(during.transition).toMatchObject({ active: true, clean: true });
    expect(during.clash.active).toBe(false);
    expect(during.clash.driftSeconds).toBeCloseTo(0, 6);

    scenario.set('left', { gain: 0 });
    const after = scenario.run(0.5);
    expect(after.transition.active).toBe(false);
    // The crowd cheers a clean Transition (#64).
    expect(scenario.eventTypes()).toEqual(['TransitionStarted', 'TransitionEnded', 'CrowdCheered']);
    expect(scenario.events()).toContainEqual({ type: 'TransitionEnded', seconds: expect.closeTo(8, 0), clean: true, eqBlend: false });
    expect(after.counts).toMatchObject({ transitions: 1, cleanTransitions: 1, clashes: 0, trainwrecks: 0 });
  });

  it('small drift: within tolerance is no Clash', async () => {
    const grid = await fixtureGrid('constant-124');
    const scenario = new Scenario({ params: PARAMS }).play('left', grid, { positionSeconds: 2 }).play('right', grid, { positionSeconds: 2.02 });
    const snapshot = scenario.run(10);
    expect(snapshot.clash.driftSeconds).toBeCloseTo(0.02, 6);
    expect(snapshot.counts.clashes).toBe(0);
  });

  it('small drift: a Clash corrected before the grace period never becomes a Trainwreck', async () => {
    const grid = await fixtureGrid('constant-124');
    const scenario = new Scenario({ params: PARAMS }).play('left', grid, { positionSeconds: 2 }).play('right', grid, { positionSeconds: 2.05 });
    expect(scenario.run(1).clash.active).toBe(true);
    // The player nudges the right Deck back into line.
    scenario.set('right', { positionSeconds: scenario.decks.left.positionSeconds });
    const snapshot = scenario.run(5);
    expect(snapshot.clash.active).toBe(false);
    expect(snapshot.trainwreck.active).toBe(false);
    expect(scenario.eventTypes()).toEqual(['TransitionStarted', 'ClashStarted', 'ClashEnded']);
    expect(snapshot.counts).toMatchObject({ clashes: 1, trainwrecks: 0 });
    expect(snapshot.transition.clean).toBe(false);
  });

  it('sustained drift: a tempo mismatch grows into a Clash and then a Trainwreck after the grace period', async () => {
    const left = await fixtureGrid('constant-124');
    const right = await fixtureGrid('constant-128');
    const scenario = new Scenario({ params: PARAMS }).play('left', left, { positionSeconds: left.firstDownbeatSeconds }).play('right', right, {
      positionSeconds: right.firstDownbeatSeconds,
    });
    scenario.run(12);
    const types = scenario.eventTypes();
    expect(types.slice(0, 4)).toEqual(['TransitionStarted', 'ClashStarted', 'TrainwreckStarted', 'CrowdBooed']);
    const clashTick = scenario.snapshots.findIndex((snapshot) => snapshot.events.some((event) => event.type === 'ClashStarted'));
    const wreckTick = scenario.snapshots.findIndex((snapshot) => snapshot.events.some((event) => event.type === 'TrainwreckStarted'));
    // The Trainwreck comes the tick after the Clash outlasts its grace period.
    expect((wreckTick - clashTick) * scenario.dt).toBeCloseTo(2 + scenario.dt, 6);
    expect(scenario.snapshots[wreckTick]!.crowd.booing).toBe(true);
  });

  it('cue-only drift: a Deck only in the headphones is never a Clash', async () => {
    const left = await fixtureGrid('constant-124');
    const right = await fixtureGrid('constant-128');
    // The right Deck is cued with its channel fader down: drifting, and heard only in the headphones.
    const scenario = new Scenario({ params: PARAMS })
      .play('left', left, { positionSeconds: 1 })
      .play('right', right, { positionSeconds: 1.2, gain: 0 })
      .set('right', { cue: true });
    const snapshot = scenario.run(30);
    expect(snapshot.counts).toMatchObject({ transitions: 0, clashes: 0, trainwrecks: 0 });
    expect(scenario.eventTypes()).not.toContain('ClashStarted');
  });

  it('takes the tolerance and grace period as parameters', async () => {
    const grid = await fixtureGrid('constant-124');
    const run = (params: typeof PARAMS) => new Scenario({ params }).play('left', grid, { positionSeconds: 2 }).play('right', grid, { positionSeconds: 2.05 }).run(4);
    // 50 ms of drift is a Clash at 30 ms tolerance, and not at 60 ms.
    expect(run(PARAMS).counts.clashes).toBe(1);
    expect(run({ detection: { clashToleranceSeconds: 0.06, trainwreckGraceSeconds: 2 } }).counts.clashes).toBe(0);
    // A held Clash becomes a Trainwreck after 2 s of grace, and not after 10 s.
    expect(run(PARAMS).counts.trainwrecks).toBe(1);
    expect(run({ detection: { clashToleranceSeconds: 0.03, trainwreckGraceSeconds: 10 } }).counts.trainwrecks).toBe(0);
  });

  it('ends the Clash and Trainwreck when the Transition ends', async () => {
    const grid = await fixtureGrid('constant-124');
    const scenario = new Scenario({ params: PARAMS }).play('left', grid, { positionSeconds: 2 }).play('right', grid, { positionSeconds: 2.05 });
    expect(scenario.run(3).trainwreck.active).toBe(true);
    scenario.set('right', { gain: 0 });
    const snapshot = scenario.run(0.1);
    expect(snapshot.trainwreck.active).toBe(false);
    expect(snapshot.clash.active).toBe(false);
    expect(scenario.eventTypes().slice(-3)).toEqual(['TrainwreckEnded', 'ClashEnded', 'TransitionEnded']);
    expect(scenario.events().at(-1)).toMatchObject({ type: 'TransitionEnded', clean: false });
  });
});
