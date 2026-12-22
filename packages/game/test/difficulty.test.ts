/**
 * Difficulty (#71, PRD §8.4): forgiving (the default), normal and tough crowd
 * set the Clash tolerance, the Trainwreck grace period, energy decay and
 * Request windows.
 */
import { describe, expect, it } from 'vitest';
import { DEFAULT_DIFFICULTY, DEFAULT_GAME_PARAMS, DIFFICULTIES, DIFFICULTY_LABELS, difficultyParams, gameParams, isDifficulty, type Difficulty } from '../src/index.ts';
import { fixtureGrid, Scenario } from './scenario.ts';

/** Two Decks in a Transition at the same tempo, a fixed 30 ms apart, on a Difficulty. */
async function drift(difficulty: Difficulty, seconds: number) {
  const grid = await fixtureGrid('constant-124');
  const scenario = new Scenario({ params: difficultyParams(difficulty) }).play('left', grid, { positionSeconds: 2 }).play('right', grid, { positionSeconds: 2.03 });
  return { scenario, snapshot: scenario.run(seconds) };
}

/** How far Crowd Energy falls in six seconds after the music stops: four seconds of Dead Air. */
async function deadAir(difficulty: Difficulty): Promise<number> {
  const grid = await fixtureGrid('constant-128');
  const scenario = new Scenario({ params: difficultyParams(difficulty) }).play('left', grid);
  scenario.run(1);
  scenario.set('left', { gain: 0 });
  return 50 - scenario.run(6).crowdEnergy;
}

describe('Difficulty', () => {
  it('has three levels, forgiving by default, named for the player', () => {
    expect(DIFFICULTIES).toEqual(['forgiving', 'normal', 'tough']);
    expect(DEFAULT_DIFFICULTY).toBe('forgiving');
    expect(DIFFICULTY_LABELS).toEqual({ forgiving: 'Forgiving', normal: 'Normal', tough: 'Tough crowd' });
    expect(isDifficulty('tough')).toBe(true);
    expect(isDifficulty('nightmare')).toBe(false);
  });

  it('forgiving is the simulation defaults', () => {
    expect(gameParams(difficultyParams('forgiving'))).toEqual(DEFAULT_GAME_PARAMS);
  });

  it('gets stricter at every step: Clash tolerance, Trainwreck grace, energy decay and Request windows', () => {
    const [forgiving, normal, tough] = DIFFICULTIES.map((difficulty) => gameParams(difficultyParams(difficulty)));
    for (const [easier, harder] of [
      [forgiving!, normal!],
      [normal!, tough!],
    ] as const) {
      expect(harder.detection.clashToleranceSeconds).toBeLessThan(easier.detection.clashToleranceSeconds);
      expect(harder.detection.trainwreckGraceSeconds).toBeLessThan(easier.detection.trainwreckGraceSeconds);
      for (const fall of ['clashStart', 'clashPerSecond', 'trainwreckStart', 'trainwreckPerSecond', 'deadAirPerSecond', 'monotonyPerSecond'] as const) {
        expect(harder.energy[fall]).toBeGreaterThan(easier.energy[fall]);
      }
      expect(harder.requests.windowSeconds).toBeLessThan(easier.requests.windowSeconds);
    }
  });

  it('the same drift is a Trainwreck on tough crowd but not on forgiving', async () => {
    const forgiving = await drift('forgiving', 10);
    expect(forgiving.snapshot.clash.driftSeconds).toBeCloseTo(0.03, 6);
    expect(forgiving.snapshot.counts).toMatchObject({ clashes: 0, trainwrecks: 0 });
    expect(forgiving.snapshot.crowd.booing).toBe(false);

    const tough = await drift('tough', 10);
    expect(tough.snapshot.counts).toMatchObject({ clashes: 1, trainwrecks: 1 });
    expect(tough.snapshot.crowd.booing).toBe(true);
    // The Trainwreck comes after tough crowd's one-second grace period.
    const clashTick = tough.scenario.snapshots.findIndex((s) => s.events.some((event) => event.type === 'ClashStarted'));
    const wreckTick = tough.scenario.snapshots.findIndex((s) => s.events.some((event) => event.type === 'TrainwreckStarted'));
    expect((wreckTick - clashTick) * tough.scenario.dt).toBeCloseTo(1 + tough.scenario.dt, 6);

    // Normal sits between: the same drift is a Clash, which a two-second grace period lets run longer before it's a Trainwreck.
    const normal = await drift('normal', 2);
    expect(normal.snapshot.counts).toMatchObject({ clashes: 1, trainwrecks: 0 });
  });

  it('Crowd Energy falls faster on a tougher crowd', async () => {
    const forgiving = await deadAir('forgiving');
    expect(forgiving).toBeGreaterThan(0);
    expect(await deadAir('normal')).toBeCloseTo(forgiving * 1.5, 6);
    expect(await deadAir('tough')).toBeCloseTo(forgiving * 2, 6);
  });
});
