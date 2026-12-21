/**
 * Turntable maths (PRD §3.3, ADR-0007): platter speeds, the motor's start-up
 * and brake, and the needle drop. Pure functions, so the playhead kernel, the
 * 3D tonearm and Vitest all agree.
 *
 * A vinyl Deck Model plays "digital vinyl": the audio file drives the record
 * as timecode vinyl would. At 33⅓ RPM the file plays at its own speed and one
 * revolution covers `SECONDS_PER_REVOLUTION` of audio; at 45 RPM the platter
 * turns faster, so the file plays 45 / 33⅓ = 1.35 times as fast.
 */
import { clamp } from './rate.ts';

/** The speeds a turntable's 33 and 45 buttons select. */
export const PLATTER_SPEEDS = [33, 45] as const;

export type PlatterSpeed = (typeof PLATTER_SPEEDS)[number];

export const DEFAULT_PLATTER_SPEED: PlatterSpeed = 33;

export function isPlatterSpeed(value: unknown): value is PlatterSpeed {
  return PLATTER_SPEEDS.some((speed) => speed === value);
}

/** How much faster than the file's own speed a platter speed plays it: 1 at 33⅓ RPM, 1.35 at 45. */
export function platterSpeedFactor(speed: PlatterSpeed): number {
  return speed === 45 ? 45 / (100 / 3) : 1;
}

/** The longest a start-up or brake may take, in seconds. */
export const MAX_MOTOR_RAMP_SECONDS = 5;

/**
 * The rate a motor reaches `elapsed` seconds into a ramp from `from` to `to`
 * that takes `seconds` in all. A direct-drive motor's torque is roughly
 * constant, so the platter speeds up or slows down at a steady rate.
 */
export function motorRampRate(from: number, to: number, elapsed: number, seconds: number): number {
  if (seconds <= 0 || elapsed >= seconds) return to;
  if (elapsed <= 0) return from;
  return from + (to - from) * (elapsed / seconds);
}

/** How far the record travels while braking from `rate` to a standstill over `brakeSeconds`: the area under the ramp. */
export function brakeDistanceSeconds(rate: number, brakeSeconds: number): number {
  return (rate * Math.max(0, brakeSeconds)) / 2;
}

/**
 * The record's grooves, as fractions of its radius. The lead-in groove (where
 * the Track starts) is near the edge and the run-out (where it ends) near the
 * label, as on a 12-inch record.
 */
export interface RecordGrooves {
  /** Where the Track starts: the outermost groove, as a fraction of the record's radius. */
  startRadius: number;
  /** Where the Track ends: the innermost groove, as a fraction of the record's radius. */
  endRadius: number;
}

/** A 12-inch record: 146 mm to 60 mm from the spindle on a 152 mm radius. */
export const TWELVE_INCH_GROOVES: Readonly<RecordGrooves> = { startRadius: 146 / 152, endRadius: 60 / 152 };

/**
 * Where on the record the needle reads `seconds` into a Track of
 * `durationSeconds`, as a fraction of the record's radius. The grooves are
 * evenly spaced, so the radius moves in a straight line with time.
 */
export function needleRadius(seconds: number, durationSeconds: number, grooves: Readonly<RecordGrooves> = TWELVE_INCH_GROOVES): number {
  if (!(durationSeconds > 0)) return grooves.startRadius;
  const t = clamp(seconds / durationSeconds, 0, 1);
  return grooves.startRadius + (grooves.endRadius - grooves.startRadius) * t;
}

/**
 * The needle drop: the playback position the needle sets when it lands
 * `radius` (a fraction of the record's radius) from the spindle. Outside the
 * grooves it lands on the lead-in (the start) or the run-out (the end).
 */
export function needleDropSeconds(radius: number, durationSeconds: number, grooves: Readonly<RecordGrooves> = TWELVE_INCH_GROOVES): number {
  if (!(durationSeconds > 0)) return 0;
  const t = clamp((grooves.startRadius - radius) / (grooves.startRadius - grooves.endRadius), 0, 1);
  return t * durationSeconds;
}

/** Whether a needle at `radius` lands on the record's grooves rather than beside them. */
export function onRecord(radius: number, grooves: Readonly<RecordGrooves> = TWELVE_INCH_GROOVES): boolean {
  return radius <= 1 && radius >= grooves.endRadius * 0.95;
}
