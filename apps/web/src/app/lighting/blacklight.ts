/**
 * The Blacklight as the crowd sees it (#165, ADR-0058). The lighting system plays the
 * blacklight's channel and commits it through the flash limiter (ADR-0016);
 * once a frame it leaves the limited level here, before any crowd draws, so
 * the glow on people's clothes is never brighter, or quicker to flash, than
 * the limiter allows.
 *
 * Which clothes glow is worked out once from their colours: whites and pale
 * fabrics (with their optical brighteners) and fluorescent colours glow;
 * dark ones don't. Pure TypeScript, so Vitest checks it.
 */

/** The blacklight now: its level after the flash limiter (0 is off) and its colour as linear RGB. */
export interface UvLight {
  level: number;
  colour: readonly [number, number, number];
}

const OFF: UvLight = { level: 0, colour: [0, 0, 0] };

/** Written by the lighting system each frame, read by the crowd. Off when no Venue with a blacklight is drawn. */
export const uvLight: { current: UvLight } = { current: OFF };

const live = { level: 0, colour: OFF.colour };

/** The lighting system's blacklight this frame: its level after the flash limiter, and its colour. */
export function setUvLight(level: number, colour: UvLight['colour']): void {
  live.level = level;
  live.colour = colour;
  uvLight.current = live;
}

/** Turns the blacklight off as its Venue goes, unless another Venue's blacklight (a different `colour`) has taken over. */
export function clearUvLight(colour?: UvLight['colour']): void {
  if (colour === undefined || uvLight.current.colour === colour) uvLight.current = OFF;
}

/** Below this glow, a colour counts as not glowing, for the browser tests' count of who glows. */
export const GLOWING = 0.3;

const linear = (value: number) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
const smoothstep = (from: number, to: number, value: number) => {
  const t = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

/**
 * How strongly a fabric of this colour (`#rrggbb`) glows under a blacklight,
 * 0 to 1. A fluorescent fabric glows fully. Otherwise light colours glow, by
 * how light they are, and vivid, bright ones (neon dyes) do too; dark and
 * dull colours don't.
 */
export function uvGlow(hex: string, fluorescent = false): number {
  if (fluorescent) return 1;
  const r = Number.parseInt(hex.slice(1, 3), 16) / 255;
  const g = Number.parseInt(hex.slice(3, 5), 16) / 255;
  const b = Number.parseInt(hex.slice(5, 7), 16) / 255;
  const luminance = 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
  const max = Math.max(r, g, b);
  const saturation = max > 0 ? (max - Math.min(r, g, b)) / max : 0;
  const light = smoothstep(0.3, 0.65, luminance);
  const neon = smoothstep(0.65, 0.9, saturation) * smoothstep(0.8, 0.95, max);
  return Math.max(light, neon);
}

