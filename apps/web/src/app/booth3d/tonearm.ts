/**
 * Tonearm geometry (PRD §3.3): where the arm points to put its stylus on a
 * given groove, and which groove a pointed arm's stylus is over. Pure maths in
 * panel coordinates (metres, x right and z towards the player), so Vitest
 * checks it. Angles are in radians: 0 points along +x, π/2 along +z.
 */
import type { Vec2 } from '../gear/manifest.ts';

/** The smallest signed difference between two angles. */
export function angleDifference(a: number, b: number): number {
  let difference = (a - b) % (2 * Math.PI);
  if (difference > Math.PI) difference -= 2 * Math.PI;
  if (difference < -Math.PI) difference += 2 * Math.PI;
  return difference;
}

/** Where the stylus is with the arm at `angle`. */
export function stylusPoint(pivot: Vec2, length: number, angle: number): Vec2 {
  return [pivot[0] + length * Math.cos(angle), pivot[1] + length * Math.sin(angle)];
}

/** How far the stylus is from the spindle, as a fraction of the record's radius, with the arm at `angle`. */
export function stylusRadius(pivot: Vec2, length: number, angle: number, spindle: Vec2, recordRadius: number): number {
  const [x, z] = stylusPoint(pivot, length, angle);
  return Math.hypot(x - spindle[0], z - spindle[1]) / recordRadius;
}

/**
 * The arm's angle that puts the stylus `radius` (a fraction of the record's
 * radius) from the spindle. The stylus's circle round the pivot crosses that
 * groove twice; the arm takes the crossing nearer its rest, as a real arm
 * only swings one way over the record. Null if the arm can't reach.
 */
export function tonearmAngle(radius: number, pivot: Vec2, length: number, spindle: Vec2, recordRadius: number, restAngle: number): number | null {
  const dx = spindle[0] - pivot[0];
  const dz = spindle[1] - pivot[1];
  const distance = Math.hypot(dx, dz);
  const r = radius * recordRadius;
  const cosine = (length * length + distance * distance - r * r) / (2 * length * distance);
  if (cosine < -1 || cosine > 1) return null;
  const towardSpindle = Math.atan2(dz, dx);
  const swing = Math.acos(cosine);
  const a = towardSpindle + swing;
  const b = towardSpindle - swing;
  return Math.abs(angleDifference(a, restAngle)) <= Math.abs(angleDifference(b, restAngle)) ? a : b;
}

/** The arm's angle to point at a panel point (where the player has dragged the headshell). */
export function angleToward(pivot: Vec2, point: Vec2): number {
  return Math.atan2(point[1] - pivot[1], point[0] - pivot[0]);
}
