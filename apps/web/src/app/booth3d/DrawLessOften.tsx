import { useFrame } from '@react-three/fiber';
import { useRef } from 'react';

/** Drawing takes about one part in this many of the time. */
const DRAW_SHARE = 10;
/** The longest wait between pictures: the first one, which prepares every material, takes far longer than the rest. */
const LONGEST_WAIT_MS = 10_000;

/**
 * Draws the scene every `interval` milliseconds in place of every frame, and
 * less often still when a picture takes long to draw, so drawing
 * doesn't starve the page. Mounted inside the Canvas, only when the
 * switch is on.
 */
export function DrawLessOften({ interval }: { interval: number }) {
  const drawNextAt = useRef(0);
  // A positive priority takes drawing over from React Three Fiber.
  useFrame(({ gl, scene, camera }) => {
    // A headset needs every frame.
    if (gl.xr.isPresenting) {
      gl.render(scene, camera);
      return;
    }
    const start = performance.now();
    if (start >= drawNextAt.current) {
      gl.render(scene, camera);
      // Reading a pixel back waits for the picture, which the browser otherwise draws behind the page's back.
      const context = gl.getContext();
      context.readPixels(0, 0, 1, 1, context.RGBA, context.UNSIGNED_BYTE, new Uint8Array(4));
      const now = performance.now();
      drawNextAt.current = now + Math.max(interval, Math.min(LONGEST_WAIT_MS, (now - start) * (DRAW_SHARE - 1)));
      return;
    }
    // Drawing also places everything, which pointing at a control relies on.
    scene.updateMatrixWorld();
    if (camera.parent === null) camera.updateMatrixWorld();
  }, 1);
  return null;
}
