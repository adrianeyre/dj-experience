/**
 * Loop maths (PRD §4.1). Positions are in source samples and may be fractional,
 * so loops are sample-accurate whatever the playback rate.
 */

export interface LoopRegion {
  start: number;
  end: number;
}

/** The shortest loop allowed, in seconds. Shorter loops just buzz. */
export const MIN_LOOP_SECONDS = 0.01;

export function loopLength(loop: LoopRegion): number {
  return loop.end - loop.start;
}

/**
 * Halves or doubles a loop, anchored at loop-in. Returns null if the result
 * would be shorter than `minLength` or run past `maxEnd`.
 */
export function resizeLoop(loop: LoopRegion, factor: number, minLength: number, maxEnd: number): LoopRegion | null {
  const length = loopLength(loop) * factor;
  if (length < minLength) return null;
  const end = loop.start + length;
  if (end > maxEnd) return null;
  return { start: loop.start, end };
}

/**
 * Wraps a position that has run past loop-out back into the loop, keeping the
 * overshoot so the loop length stays exact.
 */
export function wrapIntoLoop(position: number, loop: LoopRegion): number {
  const length = loopLength(loop);
  if (position < loop.end) return position;
  return loop.start + ((position - loop.start) % length);
}
