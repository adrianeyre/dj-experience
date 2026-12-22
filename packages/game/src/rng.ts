/**
 * The simulation's only source of randomness (ADR-0014): a small seeded
 * generator (mulberry32) whose whole state is one 32-bit number. The state
 * lives in the game state, so a Set replayed from the same seed and the same
 * recorded engine stream draws the same numbers.
 */

/** Turns any number into a 32-bit seed, so a date or `Math.random()` output both work. */
export function normaliseSeed(seed: number): number {
  if (!Number.isFinite(seed)) throw new RangeError(`A seed must be a finite number, got ${seed}`);
  // Fractions (such as Math.random()) keep their digits instead of all becoming 0.
  const whole = Number.isInteger(seed) ? seed : Math.floor(seed * 2 ** 32);
  return whole >>> 0;
}

/** One draw: a number from 0 up to (not including) 1, and the generator's next state. */
export function nextRandom(state: number): { value: number; state: number } {
  const next = (state + 0x6d2b79f5) >>> 0;
  let t = next;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  const value = ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  return { value, state: next };
}

/** A stateful wrapper, for code that only needs a stream of numbers (tests, the web app's per-person variety). */
export function createRng(seed: number): () => number {
  let state = normaliseSeed(seed);
  return () => {
    const draw = nextRandom(state);
    state = draw.state;
    return draw.value;
  };
}
