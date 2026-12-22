/**
 * What makes each face in the crowd someone's own: the colour of their eyes
 * and when they blink. Pure and seeded by the person's place in the layout,
 * so both crowds give a person the same eyes, and the shaders draw them from
 * the same numbers (`crowd-face-shader.ts`, `Crowd.tsx`).
 */

/**
 * Iris colours, darkest first, in sRGB. Brown eyes are the most common
 * everywhere and almost universal with dark skin; lighter eyes turn up mostly
 * with paler skin.
 */
export const IRIS = ['#2a1609', '#4a2a12', '#6a5024', '#4d6034', '#4f7396', '#6f7a84'] as const;
export type IrisIndex = 0 | 1 | 2 | 3 | 4 | 5;

/** How often people blink, in seconds between blinks, and how long a blink takes to close and to open again. */
export const BLINK = { shortest: 2.6, spread: 3.6, closing: 0.06, opening: 0.11 } as const;

/** A person's own features: their iris (an index into `IRIS`), a seed for when they blink and where they look, and how full their brows are, 0 to 1. */
export interface FaceFeatures {
  iris: IrisIndex;
  seed: number;
  brows: number;
}

/** A well-mixed number from 0 to 1 for a whole number: the same every time. */
export function hashRoll(n: number): number {
  let h = Math.imul((n | 0) ^ 0x9e3779b9, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 2 ** 32;
}

const smoothstep = (from: number, to: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

/**
 * The iris for a roll, 0 to 1, given how dark the person's skin is (their
 * skin roll: 0 palest, 1 darkest). Half of the palest have brown eyes, rising
 * to nearly everyone with dark skin; the rest are hazel, green, blue or grey.
 */
export function irisFor(roll: number, skinRoll: number): IrisIndex {
  const brown = 0.5 + 0.48 * smoothstep(0.15, 0.6, skinRoll);
  if (roll < brown) return roll < brown * 0.55 ? 0 : 1;
  const rest = (roll - brown) / (1 - brown);
  if (rest < 0.35) return 2;
  if (rest < 0.55) return 3;
  if (rest < 0.88) return 4;
  return 5;
}

/** The person at `index` in the layout's features, with their skin roll (`visitSkinRoll`). */
export function faceFeatures(index: number, skinRoll: number): FaceFeatures {
  return { iris: irisFor(hashRoll(index * 3), skinRoll), seed: hashRoll(index * 3 + 1), brows: hashRoll(index * 3 + 2) };
}

/**
 * How closed someone's eyes are at `seconds`, 0 (open) to 1 (shut). Everyone
 * blinks every few seconds, each on their own rhythm from their seed, closing
 * fast and opening a little slower, as people do.
 */
export function blinkClosure(seconds: number, seed: number): number {
  const period = BLINK.shortest + BLINK.spread * seed;
  const shifted = seconds + seed * period * 7;
  const t = shifted - Math.floor(shifted / period) * period;
  if (t < BLINK.closing) return t / BLINK.closing;
  if (t < BLINK.closing + BLINK.opening) return 1 - (t - BLINK.closing) / BLINK.opening;
  return 0;
}

const toLinear = (c: number) => {
  const s = c / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};

/** An sRGB hex colour in linear light, as three.js's colour management turns it. */
export function linearRgb(hex: string): [number, number, number] {
  const value = Number.parseInt(hex.slice(1), 16);
  return [toLinear((value >> 16) & 0xff), toLinear((value >> 8) & 0xff), toLinear(value & 0xff)];
}

const glslFloat = (value: number) => (Number.isInteger(value) ? `${value}.0` : `${value}`);

/** The irises and the blink, for a shader: `crowdIris(index)` and `crowdBlink(seconds, seed)` mirror `IRIS` and `blinkClosure`. */
export const FEATURE_FUNCTIONS = /* glsl */ `
vec3 crowdIris(float index) {
  ${IRIS.map((hex, at) => {
    const [r, g, b] = linearRgb(hex).map((c) => c.toFixed(5));
    return at < IRIS.length - 1 ? `if (index < ${at}.5) return vec3(${r}, ${g}, ${b});` : `return vec3(${r}, ${g}, ${b});`;
  }).join('\n  ')}
}

float crowdBlink(float seconds, float seed) {
  float period = ${glslFloat(BLINK.shortest)} + ${glslFloat(BLINK.spread)} * seed;
  float t = mod(seconds + seed * period * 7.0, period);
  if (t < ${glslFloat(BLINK.closing)}) return t / ${glslFloat(BLINK.closing)};
  if (t < ${(BLINK.closing + BLINK.opening).toFixed(4)}) return 1.0 - (t - ${glslFloat(BLINK.closing)}) / ${glslFloat(BLINK.opening)};
  return 0.0;
}
`;
