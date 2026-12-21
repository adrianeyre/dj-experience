/**
 * First-person look maths (PRD §10): pure, so it is unit-tested and the frame
 * loop only applies it.
 */

/** Degrees the view turns per pixel of mouse movement, at a sensitivity of 1. */
export const DEGREES_PER_PIXEL = 0.2;
/** How far the player can turn either way from facing the Mixer. */
export const MAX_YAW_DEGREES = 110;
export const MIN_PITCH_DEGREES = -75;
export const MAX_PITCH_DEGREES = 55;
/** Looking down at the Booth, as a DJ does. */
export const START_PITCH_DEGREES = -45;

export const SENSITIVITY_MIN = 0.1;
export const SENSITIVITY_MAX = 3;
export const SENSITIVITY_DEFAULT = 1;

export interface Look {
  /** Radians; positive turns left. */
  yaw: number;
  /** Radians; positive looks up. */
  pitch: number;
}

const radians = (degrees: number) => (degrees * Math.PI) / 180;
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export const START_LOOK: Look = { yaw: 0, pitch: radians(START_PITCH_DEGREES) };

export function clampSensitivity(value: number): number {
  return Number.isFinite(value) ? clamp(value, SENSITIVITY_MIN, SENSITIVITY_MAX) : SENSITIVITY_DEFAULT;
}

/**
 * Turns the view by a mouse movement in pixels. Moving the mouse right turns
 * right and moving it up looks up, scaled by the sensitivity setting, and the
 * view stays within reach of the Booth.
 */
export function applyLook(look: Look, dxPixels: number, dyPixels: number, sensitivity: number): Look {
  const step = radians(DEGREES_PER_PIXEL * clampSensitivity(sensitivity));
  return {
    yaw: clamp(look.yaw - dxPixels * step, -radians(MAX_YAW_DEGREES), radians(MAX_YAW_DEGREES)),
    pitch: clamp(look.pitch - dyPixels * step, radians(MIN_PITCH_DEGREES), radians(MAX_PITCH_DEGREES)),
  };
}

/** The camera's vertical field of view, in degrees, and how far a pinch or the mouse wheel can zoom in (#122): about twelve times, close enough to read a knob's label. */
export const FOV_DEGREES = 62;
export const MIN_FOV_DEGREES = 5;

/**
 * Turns the view by a one-finger drag on a touch screen (#122). The finger
 * drags the scene, as a photo is dragged, so moving it right turns the view
 * left. Zoomed in, the same drag turns the view less, so the Booth stays
 * under the finger.
 */
export function applyTouchLook(look: Look, dxPixels: number, dyPixels: number, sensitivity: number, fovDegrees = FOV_DEGREES, widestDegrees = FOV_DEGREES): Look {
  const zoom = clamp(fovDegrees, MIN_FOV_DEGREES, widestDegrees) / widestDegrees;
  return applyLook(look, -dxPixels * zoom, -dyPixels * zoom, sensitivity);
}

/** Zooms by a two-finger pinch: spreading the fingers to twice as far apart halves the field of view, down to the minimum and back out to the Booth's framing. */
export function applyPinch(fovDegrees: number, fromDistance: number, toDistance: number, widestDegrees = FOV_DEGREES): number {
  if (!(fromDistance > 0) || !(toDistance > 0)) return fovDegrees;
  return clamp((fovDegrees * fromDistance) / toDistance, MIN_FOV_DEGREES, widestDegrees);
}

/** How much the mouse wheel zooms, per pixel of scroll: one notch (100 px) narrows or widens the view by about a tenth. */
export const WHEEL_ZOOM_PER_PIXEL = 0.001;

/** A wheel turn's distance in pixels, whether the browser reports pixels, lines or pages. */
export function wheelPixels(event: Pick<WheelEvent, 'deltaY' | 'deltaMode'>, pageHeight = 800): number {
  if (event.deltaMode === 1) return event.deltaY * 40;
  if (event.deltaMode === 2) return event.deltaY * pageHeight;
  return event.deltaY;
}

/** Zooms by the mouse wheel: scrolling up zooms in, down zooms back out, between the minimum and the Booth's framing, as a pinch does. */
export function applyWheelZoom(fovDegrees: number, deltaPixels: number, widestDegrees = FOV_DEGREES): number {
  if (!Number.isFinite(deltaPixels)) return fovDegrees;
  return clamp(fovDegrees * Math.exp(deltaPixels * WHEEL_ZOOM_PER_PIXEL), MIN_FOV_DEGREES, widestDegrees);
}

/** Metres the player steps sideways per pixel of a left-button drag, at a sensitivity of 1, and how far they can step either way from the middle of the Booth. */
export const METRES_PER_PIXEL = 0.002;
export const MAX_STEP_METRES = 0.8;

/**
 * Steps the player along the Booth by a left-button drag in pixels: dragging
 * right moves them right and left moves them left, scaled by the sensitivity
 * setting, and never further than `MAX_STEP_METRES` from the middle.
 */
export function applyStep(stepMetres: number, dxPixels: number, sensitivity: number): number {
  return clamp(stepMetres + dxPixels * METRES_PER_PIXEL * clampSensitivity(sensitivity), -MAX_STEP_METRES, MAX_STEP_METRES);
}
