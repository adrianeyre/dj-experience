/**
 * The WebXR Booth prototype (#123): enter the first-person Booth in a VR
 * headset. three.js's WebXRManager draws the scene for the headset and R3F
 * switches to the session's frame loop, so all this module does is ask for
 * the session and stand the player behind the Booth.
 */
import { useSyncExternalStore } from 'react';
import type { WebGLRenderer } from 'three';

export type XrStatus = 'unsupported' | 'available' | 'entering' | 'presenting';

/** The reference spaces tried in order: standing, with the floor at y = 0, then seated, with the origin at the head. */
export type XrSpace = 'local-floor' | 'local';

let status: XrStatus = 'unsupported';
let renderer: WebGLRenderer | null = null;
const listeners = new Set<() => void>();

function setStatus(next: XrStatus): void {
  status = next;
  for (const listener of listeners) listener();
}

export function xrStatus(): XrStatus {
  return status;
}

export function useXrStatus(): XrStatus {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    xrStatus,
    () => 'unsupported' as const,
  );
}

/**
 * Where the reference space's origin moves to so that the player stands at
 * the Booth's eye position. A pose `p` in the offset space is `p - offset`
 * in the space it came from, so the offset is the eye position negated. In a
 * standing space the headset brings its own height above the floor; in a
 * seated one the origin is the head, so the eye height is added too.
 */
export function xrOriginOffset(space: XrSpace, eye: readonly [number, number, number]): { x: number; y: number; z: number } {
  return { x: -eye[0], y: space === 'local' ? -eye[1] : 0, z: -eye[2] };
}

/** Gives the module the Booth's renderer and checks whether this browser has a VR headset. */
export function attachXrRenderer(gl: WebGLRenderer): () => void {
  renderer = gl;
  let cancelled = false;
  void (navigator.xr?.isSessionSupported('immersive-vr') ?? Promise.resolve(false))
    .catch(() => false)
    .then((supported) => {
      if (!cancelled && status === 'unsupported' && supported) setStatus('available');
    });
  return () => {
    cancelled = true;
    // Leaving the Booth leaves the headset too.
    void gl.xr.getSession()?.end().catch(() => {});
    if (renderer === gl) renderer = null;
    setStatus('unsupported');
  };
}

/** Enters the Booth in the headset, standing behind the gear at `eye`. Resolves once the session is drawing. */
export async function enterXr(eye: readonly [number, number, number]): Promise<void> {
  const gl = renderer;
  if (!gl || !navigator.xr || status !== 'available') return;
  setStatus('entering');
  try {
    const session = await navigator.xr.requestSession('immersive-vr', { optionalFeatures: ['local-floor'] });
    const space: XrSpace = await session.requestReferenceSpace('local-floor').then(
      () => 'local-floor' as const,
      () => 'local' as const,
    );
    gl.xr.setReferenceSpaceType(space);
    // Back to the screen; unless the Booth has gone, in which case there is nothing to enter from.
    session.addEventListener('end', () => {
      if (renderer === gl) setStatus('available');
    });
    await gl.xr.setSession(session);
    const base = gl.xr.getReferenceSpace();
    if (base) gl.xr.setReferenceSpace(base.getOffsetReferenceSpace(new XRRigidTransform(xrOriginOffset(space, eye))));
    setStatus('presenting');
  } catch (error) {
    setStatus('available');
    throw error;
  }
}

/** Leaves the headset session, back to the screen. */
export async function exitXr(): Promise<void> {
  await renderer?.xr.getSession()?.end();
}
