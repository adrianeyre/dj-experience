/**
 * Tempo and pitch bend maths for the playhead (PRD §4.3). Pure functions, so
 * the worklet and the main thread agree and Vitest can check them.
 */

/**
 * Tempo fader ranges a Deck can select, narrowest first. ±8% and ±16% are a
 * turntable's pitch ranges, ±50% a battle turntable's, and `wide` is ±100%, as
 * on CDJ-style players.
 */
export const TEMPO_RANGES = [6, 8, 10, 16, 50, 'wide'] as const;

export type TempoRange = (typeof TEMPO_RANGES)[number];

export const DEFAULT_TEMPO_RANGE: TempoRange = 10;

/** How far a fully held pitch bend moves the rate: ±4%. */
export const PITCH_BEND_MAX = 0.04;

/** The fraction a fader at full travel adds to or takes off the rate. */
export function tempoRangeFraction(range: TempoRange): number {
  return range === 'wide' ? 1 : range / 100;
}

export function isTempoRange(value: unknown): value is TempoRange {
  return TEMPO_RANGES.some((range) => range === value);
}

/**
 * The rate the tempo fader asks for. `fader` runs from -1 (slowest) to 1
 * (fastest) and 0 is the centre detent. The rate never goes below zero, so the
 * `wide` range bottoms out at a standstill.
 */
export function tempoRate(fader: number, range: TempoRange): number {
  const clamped = clamp(fader, -1, 1);
  return Math.max(0, 1 + clamped * tempoRangeFraction(range));
}

/** The fractional rate change of a pitch bend `amount` from -1 to 1. */
export function pitchBendOffset(amount: number): number {
  return clamp(amount, -1, 1) * PITCH_BEND_MAX;
}

/**
 * The rate a free-running (untouched) playhead heads for: the tempo rate,
 * bent by pitch bend and jog nudges. Never negative.
 */
export function freeRunningRate(tempo: number, bendOffset: number, nudgeOffset: number): number {
  return Math.max(0, tempo * (1 + bendOffset + nudgeOffset));
}

/**
 * The per-sample coefficient of a one-pole smoother with time constant
 * `seconds`: `value += (target - value) * coefficient`. Zero time means jump.
 */
export function smoothingCoefficient(seconds: number, sampleRate: number): number {
  if (seconds <= 0) return 1;
  return 1 - Math.exp(-1 / (seconds * sampleRate));
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
