/**
 * Photo Mode (PRD §8.6): the player freezes the moment, frames a shot by
 * looking around and zooming, hides the HUD and saves the 3D view as a
 * picture. The music carries on; only the picture stops.
 *
 * The state lives here, outside React, like the first-person look: the
 * camera reads it in the frame loop. While the moment is frozen the Booth's
 * frame loop stops, so moving the camera renders one frame at a time here.
 */
import type { Camera, PerspectiveCamera, Scene, WebGLRenderer } from 'three';
import { useSyncExternalStore } from 'react';
import { applyLook, type Look } from './look.ts';

/** The Booth's field of view, in degrees, outside Photo Mode. */
export const BOOTH_FOV = 62;
/** How far Photo Mode zooms in and out, as a field of view in degrees. */
export const PHOTO_FOV_MIN = 15;
export const PHOTO_FOV_MAX = 90;

export interface PhotoState {
  active: boolean;
  /** The picture is frozen: the 3D view stops moving while the player frames the shot. */
  frozen: boolean;
  /** The HUD is hidden, to see the whole shot. */
  hudHidden: boolean;
  /** Where Photo Mode's camera looks. It starts from the player's own look. */
  look: Look;
  /** The field of view, in degrees: lower is zoomed in. */
  fov: number;
}

export interface PhotoRenderer {
  gl: WebGLRenderer;
  scene: Scene;
  camera: Camera;
  /** Puts the camera where the player's eyes are, looking along `look`. */
  aim(camera: Camera, look: Look): void;
}

const INACTIVE: PhotoState = { active: false, frozen: false, hudHidden: false, look: { yaw: 0, pitch: 0 }, fov: BOOTH_FOV };

let state: PhotoState = INACTIVE;
let renderer: PhotoRenderer | null = null;
const listeners = new Set<() => void>();

const change = (next: Partial<PhotoState>) => {
  state = { ...state, ...next };
  for (const listener of listeners) listener();
  // A frozen picture only changes when the camera moves, so draw that frame now.
  if (state.active && state.frozen) renderFrame();
};

export const clampFov = (fov: number): number => (Number.isFinite(fov) ? Math.min(PHOTO_FOV_MAX, Math.max(PHOTO_FOV_MIN, fov)) : BOOTH_FOV);

/** Points a camera the way Photo Mode wants: its look and zoom. */
export function applyPhotoCamera(camera: Camera, photo: PhotoState = state): void {
  renderer?.aim(camera, photo.look);
  const perspective = camera as PerspectiveCamera;
  if (perspective.isPerspectiveCamera && perspective.fov !== photo.fov) {
    perspective.fov = photo.fov;
    perspective.updateProjectionMatrix();
  }
}

function renderFrame(): void {
  if (!renderer) return;
  applyPhotoCamera(renderer.camera);
  renderer.gl.render(renderer.scene, renderer.camera);
}

export const photoMode = {
  get: (): PhotoState => state,
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  /** The 3D Booth's renderer, set while the canvas is mounted. */
  setRenderer(next: PhotoRenderer | null): void {
    renderer = next;
  },
  /** Enters Photo Mode, looking where the player is looking now. */
  enter(look: Look): void {
    if (state.active) return;
    change({ active: true, frozen: false, hudHidden: false, look, fov: BOOTH_FOV });
  },
  leave(): void {
    if (!state.active) return;
    state = INACTIVE;
    for (const listener of listeners) listener();
    // The Booth's camera goes back to its own zoom.
    const camera = renderer?.camera as PerspectiveCamera | undefined;
    if (camera?.isPerspectiveCamera) {
      camera.fov = BOOTH_FOV;
      camera.updateProjectionMatrix();
    }
  },
  setFrozen: (frozen: boolean) => change({ frozen }),
  setHudHidden: (hudHidden: boolean) => change({ hudHidden }),
  setFov: (fov: number) => change({ fov: clampFov(fov) }),
  /** Turns the camera by a drag of `dx`, `dy` pixels, slower when zoomed in. */
  turn(dx: number, dy: number, sensitivity: number): void {
    change({ look: applyLook(state.look, dx, dy, sensitivity * (state.fov / BOOTH_FOV)) });
  },
  /**
   * The 3D view as a PNG. It draws a frame and reads it in the same task, so
   * the picture is there even though WebGL clears it after showing it.
   */
  capture(): Promise<Blob> {
    const current = renderer;
    if (!current) return Promise.reject(new Error('The 3D view isn’t showing'));
    applyPhotoCamera(current.camera);
    current.gl.render(current.scene, current.camera);
    return new Promise((resolve, reject) => {
      current.gl.domElement.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('The picture couldn’t be made'))), 'image/png');
    });
  },
};

export function usePhotoMode(): PhotoState {
  return useSyncExternalStore(photoMode.subscribe, photoMode.get, photoMode.get);
}
