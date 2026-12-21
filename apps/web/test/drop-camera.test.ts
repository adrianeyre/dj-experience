import { describe, expect, it } from 'vitest';
import { DROP_CAMERA_EASE_SECONDS, DROP_CAMERA_SECONDS, dropCameraPose, dropShot, lookTarget, shotPath, type CameraPose, type ShotVenue } from '../src/app/booth3d/drop-camera.ts';
import { START_LOOK } from '../src/app/booth3d/look.ts';

const club: ShotVenue = { area: { front: -1.5, back: -9.2, halfWidth: 5.6, spacing: 0.58 }, floor: -0.9, roomCrowd: true };
/** The player's eyes behind the Booth (`EYE_POSITION`). */
const EYE_POSITION = [0, 1.4, 0.48] as const;
const eye: CameraPose = { position: EYE_POSITION, target: lookTarget(EYE_POSITION, START_LOOK.yaw, START_LOOK.pitch) };

describe('the Drop camera (#121)', () => {
  it('takes turns between the crowd and the cinematic sweep, and only sweeps at a Stream', () => {
    expect([0, 1, 2, 3].map((index) => dropShot(index, club))).toEqual(['crowd', 'cinematic', 'crowd', 'cinematic']);
    expect([0, 1].map((index) => dropShot(index, { roomCrowd: false }))).toEqual(['cinematic', 'cinematic']);
  });

  it('looks at the crowd from over the stage edge, and sweeps past the front of the Booth looking back at it', () => {
    const crowd = shotPath('crowd', club);
    for (const pose of [crowd.from, crowd.to]) {
      expect(pose.position[1]).toBeGreaterThan(2);
      // Looking out, over the crowd, towards -z and down at their heads.
      expect(pose.target[2]).toBeLessThan(club.area.front);
      expect(pose.target[2]).toBeGreaterThan(club.area.back);
      expect(pose.target[1]).toBeLessThan(pose.position[1]);
    }
    const sweep = shotPath('cinematic', club);
    expect(sweep.from.position[0]).toBeLessThan(0);
    expect(sweep.to.position[0]).toBeGreaterThan(0);
    for (const pose of [sweep.from, sweep.to]) {
      expect(pose.position[2]).toBeLessThan(-1); // In front of the Booth, on the crowd's side.
      expect(pose.target[2]).toBeCloseTo(0, 6); // Looking back at the gear.
    }
  });

  it('starts at the player’s own view, moves out to the shot, holds it, and comes back to exactly where the player was looking', () => {
    const path = shotPath('crowd', club);
    expect(dropCameraPose(path, eye, 0)).toEqual(eye);
    const away = dropCameraPose(path, eye, DROP_CAMERA_SECONDS / 2)!;
    expect(away.position[1]).toBeGreaterThan(2);
    const almostBack = dropCameraPose(path, eye, DROP_CAMERA_SECONDS - 1e-6)!;
    almostBack.position.forEach((value, axis) => expect(value).toBeCloseTo(eye.position[axis]!, 4));
    almostBack.target.forEach((value, axis) => expect(value).toBeCloseTo(eye.target[axis]!, 4));
    // Then it's over: the first-person view is back in charge.
    expect(dropCameraPose(path, eye, DROP_CAMERA_SECONDS)).toBeNull();
    expect(dropCameraPose(path, eye, -1)).toBeNull();
  });

  it('moves smoothly: no jump between one frame and the next', () => {
    const path = shotPath('cinematic', club);
    let last = dropCameraPose(path, eye, 0)!;
    for (let seconds = 1 / 60; seconds < DROP_CAMERA_SECONDS; seconds += 1 / 60) {
      const pose = dropCameraPose(path, eye, seconds)!;
      const step = Math.hypot(...pose.position.map((value, axis) => value - last.position[axis]!));
      expect(step, `at ${seconds.toFixed(2)} s`).toBeLessThan(0.15);
      last = pose;
    }
  });

  it('cuts straight to a still shot and back with reduced motion', () => {
    const path = shotPath('cinematic', club);
    expect(dropCameraPose(path, eye, 0, { reducedMotion: true })).toEqual(path.from);
    expect(dropCameraPose(path, eye, DROP_CAMERA_EASE_SECONDS * 3, { reducedMotion: true })).toEqual(path.from);
    expect(dropCameraPose(path, eye, DROP_CAMERA_SECONDS, { reducedMotion: true })).toBeNull();
  });

  it('turns a first-person look into the point it looks at', () => {
    const ahead = lookTarget([0, 1, 0], 0, 0);
    expect(ahead[0]).toBeCloseTo(0, 9);
    expect(ahead[1]).toBeCloseTo(1, 9);
    expect(ahead[2]).toBeCloseTo(-1, 9);
    // Yaw positive turns left.
    expect(lookTarget([0, 1, 0], Math.PI / 2, 0)[0]).toBeCloseTo(-1, 9);
    expect(lookTarget([0, 1, 0], 0, Math.PI / 2)[1]).toBeCloseTo(2, 9);
  });
});
