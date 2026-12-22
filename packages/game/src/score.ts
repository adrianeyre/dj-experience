/**
 * Score rules (PRD §8.2, ADR-0038): pure functions the simulation uses each
 * tick. Score accrues for beat-match accuracy during a Transition, clean
 * Transitions, smooth EQ blends and landed Drops (bigger at high Crowd
 * Energy). Every award is multiplied by the combo multiplier, which grows with
 * each consecutive clean Transition, and by the Crowd Energy multiplier, so a
 * full room scores faster. A met Request adds to it too (PRD §6.5).
 */
import type { GameParams } from './params.ts';

export interface ScoreSnapshot {
  /** Points so far this Set. Kept unrounded; the HUD rounds it. */
  points: number;
  /** Consecutive clean Transitions since the last Trainwreck or Clash-hit Transition. */
  combo: number;
  /** The longest combo this Set. */
  bestCombo: number;
  /** What an award is multiplied by right now: the combo multiplier times the Crowd Energy multiplier. */
  multiplier: number;
}

export const EMPTY_SCORE: ScoreSnapshot = { points: 0, combo: 0, bestCombo: 0, multiplier: 1 };

/** 1 with no combo, rising by `comboStep` for each consecutive clean Transition, up to `comboMaxMultiplier`. */
export function comboMultiplier(combo: number, params: GameParams['score']): number {
  return Math.min(params.comboMaxMultiplier, 1 + params.comboStep * Math.max(0, combo));
}

/** 1 at Crowd Energy 0, rising in a straight line to 1 + `crowdEnergyBoost` at 100. */
export function crowdEnergyMultiplier(crowdEnergy: number, params: GameParams['score']): number {
  return 1 + params.crowdEnergyBoost * (Math.min(100, Math.max(0, crowdEnergy)) / 100);
}

/** How well two Decks' beats line up: 1 with no drift, falling to 0 at the Clash tolerance. 0 when drift can't be measured. */
export function beatMatchAccuracy(driftSeconds: number | null, clashToleranceSeconds: number): number {
  if (driftSeconds === null || !(clashToleranceSeconds > 0)) return 0;
  return Math.max(0, 1 - driftSeconds / clashToleranceSeconds);
}
