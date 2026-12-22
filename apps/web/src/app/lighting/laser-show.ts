/**
 * The Laser Show: the player kills the room's lights and the lasers take
 * over. The house lights, moving heads, LED walls, strobes and every other
 * Club Light fade to black, the haze stays up so the rays show, and every
 * laser in the Venue (its own lasers and its laser Club Lights) fires, each
 * at an angle of its own. On each bar the lasers move to a new Laser Angle
 * scene: fanned out, crossed, up at the ceiling, down over the crowd, in a
 * zigzag or a spiral.
 *
 * The angles are pure functions of the laser's place in the rig and the bar,
 * with no randomness, so Vitest checks them and the same music gives the same
 * show. The switch is a tiny store the HUD button and the Shift+L shortcut
 * share; the lighting system reads it every frame.
 */

/** How the lasers are arranged on a bar of the Laser Show. */
export const LASER_ANGLE_SCENES = ['fan', 'cross', 'ceiling', 'crowd', 'zigzag', 'spiral'] as const;
export type LaserAngleScene = (typeof LASER_ANGLE_SCENES)[number];

/** Seconds the room takes to go dark when the Laser Show starts, and to light again when it stops: a fade, never a flash. */
export const LASER_SHOW_FADE_SECONDS = 0.8;
/** How bright the room's own light (the baked Venue, its fill lights) stays at the darkest: just enough to see the gear by. */
export const LASER_SHOW_ROOM_LEVEL = 0.12;
/** How bright the haze glows in a Laser Show, so the rays have something to light. */
export const LASER_SHOW_HAZE = 0.75;

/** A laser's turn away from where it normally points, in radians: yaw is left and right, pitch up (+) and down (−). */
export interface LaserAngle {
  yaw: number;
  pitch: number;
}

const wrap = (value: number, size: number) => ((value % size) + size) % size;

/** The scene the lasers are in on a bar of the Laser Show: a new one every bar, round in turn. */
export function laserAngleScene(bar: number): LaserAngleScene {
  return LASER_ANGLE_SCENES[wrap(Math.floor(bar), LASER_ANGLE_SCENES.length)]!;
}

/**
 * Where laser `index` of `count` points on a bar of the Laser Show, as a
 * turn from its normal aim. `sway` (radians) swings the whole scene gently
 * through the bar so it never stands still. No two lasers in a rig of more
 * than one share an angle.
 */
export function laserShowAngle(index: number, count: number, bar: number, sway = 0): LaserAngle {
  const across = count > 1 ? index / (count - 1) - 0.5 : 0;
  const side = index % 2 === 0 ? 1 : -1;
  // Each laser's own small offset, so even a scene that lines them up keeps them apart.
  const own = (index - (count - 1) / 2) * 0.05;
  switch (laserAngleScene(bar)) {
    case 'fan':
      // Spread evenly across the room, level with the crowd's heads.
      return { yaw: across * 1.5 + sway * 0.4, pitch: -0.05 + own * 0.3 };
    case 'cross':
      // The left lasers aim right and the right ones left, crossing over the floor.
      return { yaw: -across * 1.3 + sway * 0.3, pitch: 0.08 * side + own * 0.2 };
    case 'ceiling':
      // Up over the room in a wide crown.
      return { yaw: across * 1.1 - sway * 0.3, pitch: 0.38 + 0.12 * Math.abs(across) + own * 0.1 };
    case 'crowd':
      // Down through the haze over the dance floor.
      return { yaw: across * 0.9 + sway * 0.5, pitch: -0.42 + 0.1 * Math.abs(across) + own * 0.1 };
    case 'zigzag':
      // Alternate lasers high and low, fanned.
      return { yaw: across * 1.2 + sway * 0.2, pitch: 0.26 * side + own * 0.15 };
    case 'spiral': {
      // Round a circle, each laser a step further on, the circle turning with the sway.
      const around = (count > 0 ? index / count : 0) * Math.PI * 2 + sway * 2;
      return { yaw: 0.55 * Math.cos(around), pitch: 0.3 * Math.sin(around) };
    }
  }
}

/** Moves `from` towards `on` (1) or off (0) by a frame's share of the fade. */
export function laserShowFade(from: number, on: boolean, frameSeconds: number): number {
  const step = Math.max(0, frameSeconds) / LASER_SHOW_FADE_SECONDS;
  return on ? Math.min(1, from + step) : Math.max(0, from - step);
}

// ---- The switch ----

type Listener = () => void;
let on = false;
const listeners = new Set<Listener>();

/** Whether the player has the Laser Show on. */
export function laserShowOn(): boolean {
  return on;
}

/** Turns the Laser Show on or off. */
export function setLaserShow(next: boolean): void {
  if (next === on) return;
  on = next;
  for (const listener of listeners) listener();
}

/** Turns the Laser Show on if it's off, and off if it's on. */
export function toggleLaserShow(): void {
  setLaserShow(!on);
}

/** Calls `listener` whenever the Laser Show is turned on or off. */
export function onLaserShowChange(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
