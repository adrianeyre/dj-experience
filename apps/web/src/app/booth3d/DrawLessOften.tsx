import { useFrame } from '@react-three/fiber';
import { useRef } from 'react';

/**
 * Set this localStorage key to a number of milliseconds to draw the 3D view
 * only that often. The browser tests do: CI draws WebGL on the CPU, where
 * drawing is nearly all of a frame and starves the page. Everything the Booth
 * does each frame still runs every frame; only the picture waits (ADR-0055).
 */
export const DRAW_EVERY_SWITCH = 'dj-experience:draw-every';

/** How long to leave between pictures, in milliseconds: 0, every frame, unless `DRAW_EVERY_SWITCH` says otherwise. */
export function drawEvery(storage: Pick<Storage, 'getItem'> | undefined = globalThis.localStorage): number {
  try {
    const interval = Number(storage?.getItem(DRAW_EVERY_SWITCH) ?? 0);
    return interval > 0 && interval <= 1000 ? interval : 0;
  } catch {
    return 0;
  }
}

/** Draws the scene every `interval` milliseconds in place of every frame. Mounted inside the Canvas, only when the switch is on. */
export function DrawLessOften({ interval }: { interval: number }) {
  const drawnAt = useRef(Number.NEGATIVE_INFINITY);
  // A positive priority takes drawing over from React Three Fiber.
  useFrame(({ gl, scene, camera }) => {
    const now = performance.now();
    // A headset needs every frame.
    if (gl.xr.isPresenting || now - drawnAt.current >= interval) {
      drawnAt.current = now;
      gl.render(scene, camera);
      return;
    }
    // Drawing also places everything, which pointing at a control relies on.
    scene.updateMatrixWorld();
    if (camera.parent === null) camera.updateMatrixWorld();
  }, 1);
  return null;
}
