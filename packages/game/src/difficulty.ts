/**
 * Difficulty (PRD §8.4, ADR-0038): from forgiving to tough crowd, so the same
 * game works as a relaxing toy or a challenge. Each level is a set of game
 * parameters: the Clash tolerance, the Trainwreck grace period, how fast
 * Crowd Energy falls (energy decay) and how long Requests stay open. The
 * default is forgiving, the simulation's own defaults.
 */
import { DEFAULT_GAME_PARAMS, type GameParamsOverrides } from './params.ts';

export const DIFFICULTIES = ['forgiving', 'normal', 'tough'] as const;
export type Difficulty = (typeof DIFFICULTIES)[number];

export const DEFAULT_DIFFICULTY: Difficulty = 'forgiving';

/** What the player sees for each level. */
export const DIFFICULTY_LABELS: Record<Difficulty, string> = { forgiving: 'Forgiving', normal: 'Normal', tough: 'Tough crowd' };

export function isDifficulty(value: unknown): value is Difficulty {
  return DIFFICULTIES.some((difficulty) => difficulty === value);
}

interface DifficultyLevel {
  /** Beat drift, in seconds, above which a Transition is a Clash. */
  clashToleranceSeconds: number;
  /** How long a Clash may last before it becomes a Trainwreck. */
  trainwreckGraceSeconds: number;
  /** Multiplies every fall in Crowd Energy: Clashes, Trainwrecks, Dead Air, boredom, missed Requests, overused extras and Random Events. */
  energyDecay: number;
  /** How long a Request stays open. */
  requestWindowSeconds: number;
}

const { detection, requests } = DEFAULT_GAME_PARAMS;

export const DIFFICULTY_LEVELS: Record<Difficulty, DifficultyLevel> = {
  forgiving: {
    clashToleranceSeconds: detection.clashToleranceSeconds,
    trainwreckGraceSeconds: detection.trainwreckGraceSeconds,
    energyDecay: 1,
    requestWindowSeconds: requests.windowSeconds,
  },
  normal: { clashToleranceSeconds: 0.025, trainwreckGraceSeconds: 2, energyDecay: 1.5, requestWindowSeconds: 90 },
  tough: { clashToleranceSeconds: 0.015, trainwreckGraceSeconds: 1, energyDecay: 2, requestWindowSeconds: 60 },
};

/** The game parameters for a Difficulty, to pass to the simulation at Set start. */
export function difficultyParams(difficulty: Difficulty): GameParamsOverrides {
  const level = DIFFICULTY_LEVELS[difficulty];
  const { energy, extras } = DEFAULT_GAME_PARAMS;
  const decay = (value: number) => value * level.energyDecay;
  return {
    detection: { clashToleranceSeconds: level.clashToleranceSeconds, trainwreckGraceSeconds: level.trainwreckGraceSeconds },
    energy: {
      clashStart: decay(energy.clashStart),
      clashPerSecond: decay(energy.clashPerSecond),
      trainwreckStart: decay(energy.trainwreckStart),
      trainwreckPerSecond: decay(energy.trainwreckPerSecond),
      deadAirPerSecond: decay(energy.deadAirPerSecond),
      monotonyPerSecond: decay(energy.monotonyPerSecond),
    },
    requests: { windowSeconds: level.requestWindowSeconds, missedEnergy: decay(DEFAULT_GAME_PARAMS.requests.missedEnergy) },
    extras: {
      effect: { overusePerSecond: decay(extras.effect.overusePerSecond) },
      samplePad: { overuseEnergy: decay(extras.samplePad.overuseEnergy) },
      mc: { overuseEnergy: decay(extras.mc.overuseEnergy) },
    },
    randomEvents: { energyScale: decay(DEFAULT_GAME_PARAMS.randomEvents.energyScale) },
  };
}
