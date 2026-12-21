/**
 * Slip (PRD §3.2): while slip is on, a silent playhead keeps running at the
 * motor's speed whenever the heard one is pulled away from it, by a scratch,
 * an active loop or reverse. When that ends, the heard playhead jumps to the
 * silent one, so the Track carries on as if nothing had happened. Pure
 * functions over positions in source samples, so Vitest checks them directly.
 */

/** What the heard playhead is doing that slip covers for. */
export interface SlipDiversions {
  /** The record or jog top is held (scratching). */
  scratching: boolean;
  /** A loop is active. */
  looping: boolean;
  /** Reverse is on. */
  reversing: boolean;
}

/** Whether the heard playhead is away from where the Track would be: slip only runs its silent playhead then. */
export function slipDiverted({ scratching, looping, reversing }: SlipDiversions): boolean {
  return scratching || looping || reversing;
}

/**
 * Moves the silent playhead on by one output frame. It runs forwards at the
 * motor's rate (`motorStep`, in source samples per output frame), never
 * backwards and never past the end of the Track.
 */
export function advanceSlip(position: number, motorStep: number, length: number): number {
  return Math.min(length, position + Math.max(0, motorStep));
}

/**
 * Where the silent playhead is after `frames` output frames at a steady
 * motor step: the closed form of `advanceSlip`, for tests and estimates.
 */
export function slipPositionAfter(position: number, motorStep: number, frames: number, length: number): number {
  return Math.min(length, position + Math.max(0, motorStep) * Math.max(0, frames));
}
