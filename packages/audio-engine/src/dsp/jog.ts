/**
 * Jog and platter maths (ADR-0007, ADR-0028). Jog input arrives as touch, move
 * and release, whatever the device. Moves are measured in revolutions.
 */
import { clamp } from './rate.ts';

/** One revolution of a 33⅓ RPM record, in seconds of audio. Jogs use the same scale. */
export const SECONDS_PER_REVOLUTION = 1.8;

/**
 * Scratch tuning from the scratch-feel spike (ADR-0028). The playhead chases
 * the hand's position: its target rate is the distance to the hand divided by
 * `followSeconds`, and the rate itself is smoothed with `rateSmoothingSeconds`.
 * `followSeconds = 4 × rateSmoothingSeconds` makes the chase critically damped,
 * so it never overshoots the hand.
 */
export interface ScratchTuning {
  followSeconds: number;
  rateSmoothingSeconds: number;
  /** Fastest the playhead may move while scratching, in either direction. */
  maxRate: number;
  /** How long the platter takes to get back to speed after release. */
  releaseSeconds: number;
  /**
   * Pointer events arrive only 60 to 120 times a second. Between them the
   * playhead predicts the hand from its last speed, fading that speed out
   * until the next move is due, and feeds it forward; this removes most of
   * the lag. Moves further apart than this many seconds count as a fresh
   * start from rest. Zero turns prediction off.
   */
  predictSeconds: number;
}

export const SCRATCH_TUNING: Readonly<ScratchTuning> = {
  followSeconds: 0.012,
  rateSmoothingSeconds: 0.003,
  maxRate: 8,
  releaseSeconds: 0.06,
  predictSeconds: 0.025,
};

/** Nudge tuning: rotating the jog edge at one revolution a second bends the rate by 20%. */
export const NUDGE_TUNING = {
  ratePerRevolutionPerSecond: 0.2,
  maxOffset: 0.5,
  /** Spreads the bursty move messages into a smooth bend. */
  smoothingSeconds: 0.08,
} as const;

/** Where on the jog the player touched. The top scratches in vinyl mode; the edge always nudges. */
export type JogZone = 'top' | 'edge';

/** What a touch does: scratch (hold and drag the playhead) or nudge (bend the rate). */
export type JogMode = 'scratch' | 'nudge';

export function jogModeFor(zone: JogZone, vinylMode: boolean): JogMode {
  return zone === 'top' && vinylMode ? 'scratch' : 'nudge';
}

/** Seconds of audio a jog movement of `revolutions` covers. */
export function revolutionsToSeconds(revolutions: number): number {
  return revolutions * SECONDS_PER_REVOLUTION;
}

/**
 * The rate a scratching playhead aims for: proportional to how far it lags the
 * hand, so it holds still when the hand holds still and runs backwards when
 * the hand moves back.
 */
export function scratchTargetRate(handSeconds: number, playheadSeconds: number, tuning: Readonly<ScratchTuning> = SCRATCH_TUNING): number {
  return clamp((handSeconds - playheadSeconds) / tuning.followSeconds, -tuning.maxRate, tuning.maxRate);
}

/** The rate offset a nudge at `revolutionsPerSecond` asks for. */
export function nudgeOffset(revolutionsPerSecond: number): number {
  return clamp(revolutionsPerSecond * NUDGE_TUNING.ratePerRevolutionPerSecond, -NUDGE_TUNING.maxOffset, NUDGE_TUNING.maxOffset);
}
