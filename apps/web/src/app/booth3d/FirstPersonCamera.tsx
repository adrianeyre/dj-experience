import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useRef } from 'react';
import { PerspectiveCamera, type Camera } from 'three';
import { game } from '../game.ts';
import { applyPhotoCamera, photoMode } from './photo-mode.ts';
import { getSettings } from '../settings/settings.ts';
import { controlRegistry, isClaimed } from './controls/interaction.ts';
import { dropCameraPose, dropShot, lookTarget, shotPath, type DropShot, type ShotPath, type ShotVenue } from './drop-camera.ts';
import { DEFAULT_FRAMING, EYE_POSITION, type Framing, type Vec3 } from './framing.ts';
import { applyLook, applyPinch, applyStep, applyTouchLook, applyWheelZoom, FOV_DEGREES, START_LOOK, wheelPixels, type Look } from './look.ts';

export { EYE_POSITION } from './framing.ts';

/** Where the player's eyes are now: `EYE_POSITION`, or stepped back to frame Sampler Models (ADR-0056). */
export const eyeState: { current: Vec3 } = { current: EYE_POSITION };

/** How far the player has stepped along the Booth from the middle, in metres (positive is to their right), by a left-button drag off the controls. */
export const stepState: { current: number } = { current: 0 };

/** Where the player's eyes are, after stepping along the Booth. */
export function steppedEye(): Vec3 {
  const [x, y, z] = eyeState.current;
  return [x + stepState.current, y, z];
}

/** The current look, for the browser tests. */
export const lookState: { current: Look } = { current: START_LOOK };
/** The current field of view in degrees, which a pinch or the mouse wheel narrows (#122), for the browser tests. */
export const fovState: { current: number } = { current: FOV_DEGREES };

/** Puts a camera at the player's eyes, wherever they've stepped to, looking along `look`. Yaw first, then pitch, so looking up and down never rolls the view. */
export function aimCamera(camera: Camera, look: Look): void {
  camera.position.set(...steppedEye());
  camera.rotation.set(look.pitch, look.yaw, 0, 'YXZ');
}

/** What the Drop camera is doing, for the browser tests. */
export interface DropCameraView {
  /** The shot on screen, while the camera is away from the Booth. */
  shot: DropShot | null;
  /** Cuts so far. */
  cuts: number;
}

export const dropCameraState: { current: DropCameraView } = { current: { shot: null, cuts: 0 } };

interface Cut {
  path: ShotPath;
  shot: DropShot;
  /** The frame clock when the cut was first drawn. */
  startedAt: number | null;
}

/** Brings the camera back to the Booth. */
function endCut(cut: { current: Cut | null }): void {
  cut.current = null;
  dropCameraState.current = { ...dropCameraState.current, shot: null };
}

const prefersReducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * First-person POV (PRD §10). Hold the right mouse button (or the middle one)
 * and move the mouse to look around. Hold the left button anywhere off the
 * controls and drag to step the DJ left and right along the Booth, which moves
 * the viewpoint with them; on a control, the left button works the control as
 * before. The mouse wheel zooms in and out, except over a knob, fader or
 * jog, which the wheel turns instead. On a touch screen (#122), drag one finger anywhere off the
 * controls to look around, and pinch with two to zoom in on the gear. The
 * look lives in a ref and is applied in the frame loop, so looking around
 * never re-renders React (ADR-0005). In a WebXR headset (#123) the headset
 * moves the camera instead.
 *
 * The Drop camera (#121): when a Drop lands in a Set, and the setting is on,
 * the camera cuts to the crowd or a cinematic sweep past the Booth for a few
 * seconds, then comes back to where the player was looking. It waits if the
 * player is holding a control, any click or touch brings the view straight
 * back, and it never moves the camera in a headset.
 */
export function FirstPersonCamera({ venue, framing = DEFAULT_FRAMING }: { venue: ShotVenue; framing?: Framing }) {
  const canvas = useThree((state) => state.gl.domElement);
  const look = useRef<Look>(START_LOOK);
  const fov = useRef(framing.fovDegrees);
  // The default framing (ADR-0056): wider, and from further back, with Sampler Models either side. A pinch zooms in from it and back out to it.
  const widest = useRef(framing.fovDegrees);
  useEffect(() => {
    widest.current = framing.fovDegrees;
    fov.current = framing.fovDegrees;
    fovState.current = framing.fovDegrees;
    eyeState.current = framing.eye;
    return () => {
      eyeState.current = EYE_POSITION;
    };
  }, [framing]);
  /** A mouse drag: `step` for the left button off the controls, which steps the DJ left and right; otherwise it looks around. */
  const dragging = useRef<{ pointer: number; x: number; y: number; step: boolean } | null>(null);
  const cut = useRef<Cut | null>(null);
  const drops = useRef(0);

  useEffect(() => {
    lookState.current = look.current;
    fovState.current = fov.current;
    stepState.current = 0;
    const onDown = (event: PointerEvent) => {
      // Any click while the camera is away brings it straight back to the Booth.
      if (cut.current) endCut(cut);
      if (event.button !== 2 && event.button !== 1) return;
      // Photo Mode frames its own shot.
      if (photoMode.get().active) return;
      event.preventDefault();
      dragging.current = { pointer: event.pointerId, x: event.clientX, y: event.clientY, step: false };
      canvas.setPointerCapture(event.pointerId);
    };
    // The left button off the controls steps the DJ along the Booth. R3F handles the controls on the canvas's parent first, so by the
    // time a press bubbles to the window, a control that took it has claimed it.
    const onLeftDown = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse' || event.button !== 0 || event.target !== canvas || isClaimed(event) || photoMode.get().active || dragging.current) return;
      dragging.current = { pointer: event.pointerId, x: event.clientX, y: event.clientY, step: true };
      canvas.setPointerCapture(event.pointerId);
    };
    const onMove = (event: PointerEvent) => {
      const drag = dragging.current;
      if (drag?.pointer !== event.pointerId) return;
      // Deltas from client positions rather than movementX/Y, which some browsers leave at 0 for synthetic input.
      if (drag.step) stepState.current = applyStep(stepState.current, event.clientX - drag.x, getSettings().cameraSensitivity);
      else {
        // Zoomed in, the same drag turns the view less, so what's under the pointer stays near it.
        const zoom = fov.current / widest.current;
        look.current = applyLook(look.current, (event.clientX - drag.x) * zoom, (event.clientY - drag.y) * zoom, getSettings().cameraSensitivity);
        lookState.current = look.current;
      }
      drag.x = event.clientX;
      drag.y = event.clientY;
    };
    const onUp = (event: PointerEvent) => {
      if (dragging.current?.pointer !== event.pointerId) return;
      dragging.current = null;
      if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
    };
    const onContextMenu = (event: MouseEvent) => event.preventDefault();

    // Touch: fingers that land off the controls. R3F handles the controls on the canvas's parent first, so by the
    // time a press bubbles to the window, a control that took it has claimed it.
    const touches = new Map<number, { x: number; y: number }>();
    const spread = () => {
      const [a, b] = [...touches.values()];
      return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
    };
    const onTouchDown = (event: PointerEvent) => {
      if (event.pointerType !== 'touch' || event.target !== canvas || isClaimed(event)) return;
      touches.set(event.pointerId, { x: event.clientX, y: event.clientY });
    };
    const onTouchMove = (event: PointerEvent) => {
      const touch = touches.get(event.pointerId);
      if (!touch) return;
      if (touches.size === 1) {
        look.current = applyTouchLook(look.current, event.clientX - touch.x, event.clientY - touch.y, getSettings().cameraSensitivity, fov.current, widest.current);
        lookState.current = look.current;
      } else {
        const from = spread();
        touch.x = event.clientX;
        touch.y = event.clientY;
        fov.current = applyPinch(fov.current, from, spread(), widest.current);
        fovState.current = fov.current;
      }
      touch.x = event.clientX;
      touch.y = event.clientY;
    };
    const onTouchUp = (event: PointerEvent) => {
      touches.delete(event.pointerId);
    };

    // The mouse wheel zooms, unless a control under the pointer took it first (R3F handles them on the canvas's parent).
    const onWheel = (event: WheelEvent) => {
      if (event.target !== canvas || isClaimed(event) || event.ctrlKey || photoMode.get().active) return;
      event.preventDefault();
      fov.current = applyWheelZoom(fov.current, wheelPixels(event, canvas.clientHeight), widest.current);
      fovState.current = fov.current;
    };

    canvas.addEventListener('pointerdown', onDown);
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerup', onUp);
    canvas.addEventListener('pointercancel', onUp);
    canvas.addEventListener('contextmenu', onContextMenu);
    window.addEventListener('pointerdown', onTouchDown);
    window.addEventListener('pointerdown', onLeftDown);
    window.addEventListener('pointermove', onTouchMove);
    window.addEventListener('pointerup', onTouchUp);
    window.addEventListener('pointercancel', onTouchUp);
    window.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerup', onUp);
      canvas.removeEventListener('pointercancel', onUp);
      canvas.removeEventListener('contextmenu', onContextMenu);
      window.removeEventListener('pointerdown', onTouchDown);
      window.removeEventListener('pointerdown', onLeftDown);
      window.removeEventListener('pointermove', onTouchMove);
      window.removeEventListener('pointerup', onTouchUp);
      window.removeEventListener('pointercancel', onTouchUp);
      window.removeEventListener('wheel', onWheel);
    };
  }, [canvas]);

  useEffect(() => {
    // Each Set's Drops start the turns again with the crowd.
    const unsubscribeSet = game.subscribeSet(() => {
      if (game.getSet().phase !== 'playing') {
        drops.current = 0;
        endCut(cut);
      }
    });
    const unsubscribe = game.onEvent((event) => {
      if (event.type !== 'DropLanded' || !getSettings().dropCamera || game.getSet().phase !== 'playing' || cut.current || photoMode.get().active) return;
      // Never pull the view away while the player has hold of a control.
      if ([...controlRegistry.values()].some((control) => control.state.grabbed) || dragging.current) return;
      const shot = dropShot(drops.current, venue);
      drops.current += 1;
      cut.current = { path: shotPath(shot, venue), shot, startedAt: null };
      dropCameraState.current = { shot, cuts: dropCameraState.current.cuts + 1 };
    });
    return () => {
      unsubscribe();
      unsubscribeSet();
    };
  }, [venue]);

  useFrame(({ camera, clock, gl }) => {
    if (gl.xr.isPresenting) {
      // The headset moves the camera: no Drop cuts there.
      if (cut.current) endCut(cut);
      return;
    }
    // In Photo Mode the camera frames the shot; the player's own look and zoom, and any Drop cut, wait for them to come back.
    if (photoMode.get().active) {
      if (cut.current) endCut(cut);
      applyPhotoCamera(camera);
      return;
    }
    const away = cut.current;
    if (away && !getSettings().dropCamera) endCut(cut);
    else if (away) {
      away.startedAt ??= clock.elapsedTime;
      const position = steppedEye();
      const eye = { position, target: lookTarget(position, look.current.yaw, look.current.pitch) };
      const pose = dropCameraPose(away.path, eye, clock.elapsedTime - away.startedAt, { reducedMotion: prefersReducedMotion() });
      if (pose) {
        camera.position.set(...pose.position);
        camera.lookAt(...pose.target);
        return;
      }
      endCut(cut);
    }
    aimCamera(camera, look.current);
    if (camera instanceof PerspectiveCamera && camera.fov !== fov.current) {
      camera.fov = fov.current;
      camera.updateProjectionMatrix();
    }
  });

  return null;
}
