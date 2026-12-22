/**
 * The Drop camera (PRD §10, #121): when a Drop lands, the view leaves the
 * Booth for a few seconds, to the crowd or a cinematic sweep past the Booth,
 * then comes back to exactly where the player was looking. It can be turned
 * off in the settings. The maths is pure, so Vitest checks it and the frame
 * loop only applies it.
 */
import type { CrowdArea } from './crowd-pose.ts';

export type Vec3 = readonly [number, number, number];

/** How long the whole cut lasts, there and back, in seconds. */
export const DROP_CAMERA_SECONDS = 4.5;
/** How long the move away from the Booth, and back to it, take. */
export const DROP_CAMERA_EASE_SECONDS = 0.6;

export const DROP_SHOTS = ['crowd', 'cinematic'] as const;
/** The crowd view looks out over the dance floor from above the stage edge; the cinematic one sweeps past the front of the Booth, looking back at the DJ. */
export type DropShot = (typeof DROP_SHOTS)[number];

/** A camera position and the point it looks at. */
export interface CameraPose {
  position: Vec3;
  target: Vec3;
}

/** Where a shot starts and ends: the camera moves from one to the other while it holds. */
export interface ShotPath {
  from: CameraPose;
  to: CameraPose;
}

/** The Venue as the shots need it: where the crowd stands, and whether there's one in the room. */
export interface ShotVenue {
  area: CrowdArea;
  floor: number;
  /** A Stream has no crowd in the room, so only the cinematic shot. */
  roomCrowd: boolean;
}

/**
 * The shot for the `index`th Drop of the Set: the crowd and the cinematic
 * sweep take turns, starting with the crowd. A Stream has no crowd in the
 * room to look at, so it's always the sweep.
 */
export function dropShot(index: number, venue: Pick<ShotVenue, 'roomCrowd'>): DropShot {
  if (!venue.roomCrowd) return 'cinematic';
  return DROP_SHOTS[Math.abs(Math.trunc(index)) % DROP_SHOTS.length]!;
}

/** Where each shot's camera goes in a Venue. Coordinates are the Booth's: x right, y up, the crowd towards -z. */
export function shotPath(shot: DropShot, venue: ShotVenue): ShotPath {
  const middle = (venue.area.front + venue.area.back) / 2;
  const headHeight = venue.floor + 1.5;
  if (shot === 'crowd') {
    // High over the stage edge, pushing in slowly over the crowd's heads.
    return {
      from: { position: [0, 2.6, venue.area.front + 0.6], target: [0, headHeight, middle] },
      to: { position: [0, 2.3, venue.area.front - 0.4], target: [0, headHeight, middle - 0.5] },
    };
  }
  // A sweep across the front of the Booth at chest height, looking back at the gear and the DJ.
  return {
    from: { position: [-2.2, 1.5, -2.1], target: [0, 1.1, 0] },
    to: { position: [2.2, 1.8, -2.3], target: [0, 1.15, 0] },
  };
}

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));
/** Eases in and out, so the camera never starts or stops with a jolt. */
export const smoothstep = (t: number) => {
  const x = clamp01(t);
  return x * x * (3 - 2 * x);
};
const mix = (a: Vec3, b: Vec3, t: number): Vec3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const mixPose = (a: CameraPose, b: CameraPose, t: number): CameraPose => ({ position: mix(a.position, b.position, t), target: mix(a.target, b.target, t) });

/**
 * Where the camera is `seconds` into a Drop cut, from the player's own view
 * (`eye`) out to the shot and back. Null once the cut is over: the
 * first-person view is back in charge. With reduced motion the camera cuts
 * straight to the shot, holds still there and cuts back, with no moves.
 */
export function dropCameraPose(path: ShotPath, eye: CameraPose, seconds: number, { reducedMotion = false }: { reducedMotion?: boolean } = {}): CameraPose | null {
  if (!(seconds >= 0) || seconds >= DROP_CAMERA_SECONDS) return null;
  if (reducedMotion) return path.from;
  const hold = DROP_CAMERA_SECONDS - DROP_CAMERA_EASE_SECONDS * 2;
  // The shot moves the whole time, so it's already under way as the camera arrives and still moving as it leaves.
  const along = mixPose(path.from, path.to, smoothstep(seconds / DROP_CAMERA_SECONDS));
  if (seconds < DROP_CAMERA_EASE_SECONDS) return mixPose(eye, along, smoothstep(seconds / DROP_CAMERA_EASE_SECONDS));
  if (seconds < DROP_CAMERA_EASE_SECONDS + hold) return along;
  return mixPose(along, eye, smoothstep((seconds - DROP_CAMERA_EASE_SECONDS - hold) / DROP_CAMERA_EASE_SECONDS));
}

/** The point a first-person look (yaw, pitch in radians; yaw positive turns left) is looking at, one metre from the eye. */
export function lookTarget(eye: Vec3, yaw: number, pitch: number): Vec3 {
  return [eye[0] - Math.sin(yaw) * Math.cos(pitch), eye[1] + Math.sin(pitch), eye[2] - Math.cos(yaw) * Math.cos(pitch)];
}
