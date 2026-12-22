/**
 * Graphics Presets (PRD §7.3, §9.4, §12.6): low, medium and high, so weaker
 * machines stay playable. Pure data and maths, so they're unit-tested; the 3D
 * scene only reads them. Medium is the default and the one the performance
 * target is measured at.
 */

export const GRAPHICS_PRESETS = ['low', 'medium', 'high'] as const;
export type GraphicsPresetId = (typeof GRAPHICS_PRESETS)[number];

export interface GraphicsPreset {
  id: GraphicsPresetId;
  label: string;
  /** How many of the Venue's moving heads' beams are drawn. */
  beams: number;
  /** How many of the Venue's lasers are drawn, and how many rays each draws. */
  lasers: { count: number; rays: number };
  /** Layers of haze in the air, so beams show (0 is no haze), and how thick each layer is. */
  haze: { layers: number; opacity: number };
  /** One real-time light casting the crowd's shadows onto the dance floor. */
  shadows: boolean;
  /** The share of the Venue's crowd drawn, before the crowd's own FPS safeguard thins it further. */
  crowdDensity: number;
  /** Multiplies the screen's pixel ratio (itself capped at 2) for the 3D view. */
  resolutionScale: number;
  /** The scaled pixel ratio never goes below this: only the low preset draws below the screen's own resolution. */
  minPixelRatio: number;
}

export const GRAPHICS: Record<GraphicsPresetId, GraphicsPreset> = {
  low: { id: 'low', label: 'Low', beams: 4, lasers: { count: 2, rays: 8 }, haze: { layers: 0, opacity: 0 }, shadows: false, crowdDensity: 0.5, resolutionScale: 0.5, minPixelRatio: 0.5 },
  medium: { id: 'medium', label: 'Medium', beams: 8, lasers: { count: 4, rays: 12 }, haze: { layers: 2, opacity: 0.09 }, shadows: false, crowdDensity: 0.8, resolutionScale: 0.75, minPixelRatio: 1 },
  high: { id: 'high', label: 'High', beams: 12, lasers: { count: 6, rays: 16 }, haze: { layers: 4, opacity: 0.07 }, shadows: true, crowdDensity: 1, resolutionScale: 1, minPixelRatio: 1 },
};

export const DEFAULT_GRAPHICS_PRESET: GraphicsPresetId = 'medium';

export const isGraphicsPreset = (value: unknown): value is GraphicsPresetId => GRAPHICS_PRESETS.some((id) => id === value);

/** The next preset down, or null at the lowest. */
export function lowerPreset(id: GraphicsPresetId): GraphicsPresetId | null {
  const index = GRAPHICS_PRESETS.indexOf(id);
  return index > 0 ? GRAPHICS_PRESETS[index - 1]! : null;
}

/** Screens denser than this don't get more pixels: the cost grows with the square, and the gain is small. */
export const MAX_DEVICE_PIXEL_RATIO = 2;

/** The 3D canvas's pixel ratio for a preset on a screen: the screen's ratio, capped, times the preset's scale, never below the preset's minimum. */
export function canvasPixelRatio(preset: GraphicsPreset, devicePixelRatio: number): number {
  const screen = Math.min(MAX_DEVICE_PIXEL_RATIO, Math.max(1, Number.isFinite(devicePixelRatio) ? devicePixelRatio : 1));
  return Math.max(preset.minPixelRatio, screen * preset.resolutionScale);
}

/**
 * Set this localStorage key to a number from 0 to 1 to draw the 3D view with
 * that share of its pixels each way. The browser tests do: CI draws WebGL on
 * the CPU, where the pixels take most of a frame, and the controls behave the
 * same at any resolution (ADR-0055).
 */
export const RENDER_SCALE_SWITCH = 'dj-experience:render-scale';

/** The share of its pixels the 3D view is drawn with: 1 unless `RENDER_SCALE_SWITCH` says otherwise. */
export function renderScale(storage: Pick<Storage, 'getItem'> | undefined = globalThis.localStorage): number {
  try {
    const scale = Number(storage?.getItem(RENDER_SCALE_SWITCH) ?? 1);
    return scale > 0 && scale <= 1 ? scale : 1;
  } catch {
    return 1;
  }
}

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

/** Below this average frame rate, the FPS safeguard counts a window as slow. */
export const SAFEGUARD_MIN_FPS = 45;
/** Each window the safeguard averages over, in seconds. */
export const SAFEGUARD_WINDOW_SECONDS = 2;
/** How many slow windows in a row before it suggests a lower preset: about 6 seconds. */
export const SAFEGUARD_SLOW_WINDOWS = 3;
/** Seconds ignored after a start or a preset change, while shaders compile and the scene settles. */
export const SAFEGUARD_WARM_UP_SECONDS = 3;

/**
 * The graphics FPS safeguard (PRD §12.6): it watches frame times and, if the
 * frame rate stays low, suggests the next preset down. It only suggests: the
 * player decides. It suggests once per preset, so declining isn't nagged.
 */
export class GraphicsSafeguard {
  private warmUp = SAFEGUARD_WARM_UP_SECONDS;
  private sum = 0;
  private frames = 0;
  private slowWindows = 0;
  private suggested = false;
  /** The last window's average frame rate. */
  lastFps = 0;

  /** Starts watching again, for example after the preset changed. */
  reset(): void {
    this.warmUp = SAFEGUARD_WARM_UP_SECONDS;
    this.sum = 0;
    this.frames = 0;
    this.slowWindows = 0;
    this.suggested = false;
  }

  /**
   * Records one frame's length, in seconds. Returns the preset to suggest
   * when the frame rate has stayed low, once; otherwise null.
   */
  frame(seconds: number, current: GraphicsPresetId): GraphicsPresetId | null {
    if (!(seconds > 0) || !Number.isFinite(seconds)) return null;
    if (this.warmUp > 0) {
      this.warmUp -= seconds;
      return null;
    }
    this.sum += seconds;
    this.frames += 1;
    if (this.sum < SAFEGUARD_WINDOW_SECONDS) return null;
    this.lastFps = this.frames / this.sum;
    this.sum = 0;
    this.frames = 0;
    this.slowWindows = this.lastFps < SAFEGUARD_MIN_FPS ? this.slowWindows + 1 : 0;
    if (this.suggested || this.slowWindows < SAFEGUARD_SLOW_WINDOWS) return null;
    const lower = lowerPreset(current);
    if (lower) this.suggested = true;
    return lower;
  }
}
