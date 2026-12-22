/**
 * Pure level maths for the Mixer: how each control's position becomes a gain
 * or a filter frequency (ADR-0025). The Web Audio graph only applies the
 * numbers these return.
 */

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export function dbToGain(db: number): number {
  return db === -Infinity ? 0 : 10 ** (db / 20);
}

export function gainToDb(gain: number): number {
  return gain <= 0 ? -Infinity : 20 * Math.log10(gain);
}

/**
 * Channel fader and master level: 0 is silent, 1 is unity. The taper is
 * squared, so halfway is about -12 dB, as on a real fader.
 */
export function faderGain(position: number): number {
  return clamp(position, 0, 1) ** 2;
}

/** Trim from -1 to 1 covers this many dB either side of unity. */
export const TRIM_RANGE_DB = 12;

/** Trim knob from -1 (-12 dB) through 0 (unity) to 1 (+12 dB). */
export function trimGain(knob: number): number {
  return dbToGain(clamp(knob, -1, 1) * TRIM_RANGE_DB);
}

/** The most an EQ band can boost, at a knob value of 1. */
export const EQ_BOOST_DB = 6;

/**
 * EQ knob from -1 (full kill: the band is silent) through 0 (flat) to 1
 * (+6 dB). The cut side tapers in amplitude so it reaches true silence.
 */
export function eqBandGain(knob: number): number {
  const value = clamp(knob, -1, 1);
  return value >= 0 ? dbToGain(value * EQ_BOOST_DB) : (1 + value) ** 2;
}

export const CROSSFADER_CURVES = ['blend', 'cut'] as const;

/**
 * `blend` is a smooth constant-power fade for long mixes. `cut` keeps both
 * channels at full level until the last few percent of travel, for scratching
 * and quick cuts.
 */
export type CrossfaderCurve = (typeof CROSSFADER_CURVES)[number];

export const isCrossfaderCurve = (value: unknown): value is CrossfaderCurve => CROSSFADER_CURVES.some((curve) => curve === value);

/** How much of the crossfader's travel the `cut` curve fades over at each end. */
export const CUT_CURVE_FADE = 0.03;

/**
 * The fade width a curve-shape knob turned fully to sharp gives: 1.2% of the
 * crossfader's travel at each end, the crisp cut-in of a battle mixer.
 */
export const CRISP_CUT_FADE = 0.012;

/**
 * The fade width, as a fraction of travel, for a curve-shape knob from 0
 * (smooth: the fade spans the whole travel) to 1 (crisp). It narrows
 * exponentially, so the knob feels even across its turn.
 */
export function crossfaderFadeWidth(shape: number): number {
  return CRISP_CUT_FADE ** clamp(shape, 0, 1);
}

/**
 * Crossfader gains for a battle mixer's curve-shape knob. Each channel is at
 * full level until the fader is within the fade width of the far end, then
 * fades with a quarter sine. At shape 0 that is exactly the `blend` curve.
 */
export function shapedCrossfaderGains(position: number, shape: number): { left: number; right: number } {
  const t = (clamp(position, -1, 1) + 1) / 2;
  const width = crossfaderFadeWidth(shape);
  const side = (distance: number) => (distance <= 0 ? 0 : distance >= width ? 1 : Math.sin(((distance / width) * Math.PI) / 2));
  return { left: side(1 - t), right: side(t) };
}

/**
 * Crossfader gains for each channel. The position runs from -1 (fully left)
 * through 0 (centre) to 1 (fully right). A curve shape from a curve-shape
 * knob, when there is one, takes over from the named curve.
 */
export function crossfaderGains(position: number, curve: CrossfaderCurve, shape: number | null = null): { left: number; right: number } {
  if (shape !== null) return shapedCrossfaderGains(position, shape);
  // 0 is fully left, 1 fully right.
  const t = (clamp(position, -1, 1) + 1) / 2;
  if (curve === 'cut') {
    return {
      left: t >= 1 ? 0 : t > 1 - CUT_CURVE_FADE ? (1 - t) / CUT_CURVE_FADE : 1,
      right: t <= 0 ? 0 : t < CUT_CURVE_FADE ? t / CUT_CURVE_FADE : 1,
    };
  }
  return {
    left: t >= 1 ? 0 : Math.cos((t * Math.PI) / 2),
    right: t <= 0 ? 0 : Math.sin((t * Math.PI) / 2),
  };
}

/** Knob positions this close to the centre leave the filter out entirely. */
export const FILTER_DEAD_ZONE = 0.02;
/**
 * Past the dead zone, the filtered signal fades in over this much of the
 * knob's travel, while the cutoff is still near its open position, so the
 * filter comes in without a step.
 */
export const FILTER_FADE_IN = 0.05;
/** The low-pass cutoff with the filter turned fully left. */
export const FILTER_LOWPASS_MIN_HZ = 80;
/** The low-pass cutoff where its sweep starts (or less, at low sample rates). */
export const FILTER_LOWPASS_OPEN_HZ = 20_000;
/** The high-pass cutoff where its sweep starts, and fully right. */
export const FILTER_HIGHPASS_OPEN_HZ = 10;
export const FILTER_HIGHPASS_MAX_HZ = 8000;
/** A little resonance at the cutoff, in dB as Web Audio's biquad Q takes it. */
export const FILTER_RESONANCE_DB = 1;

export interface FilterSettings {
  /** Low-pass cutoff. */
  lowpassHz: number;
  /** High-pass cutoff. */
  highpassHz: number;
  /**
   * How much of the output is the filtered signal, from 0 (the filter is
   * bypassed) to 1. The rest is the unfiltered signal.
   */
  wet: number;
}

/** The low-pass cutoff at the start of its sweep: 20 kHz, kept safely below Nyquist. */
export function lowpassOpenHz(sampleRate: number): number {
  return Math.min(FILTER_LOWPASS_OPEN_HZ, 0.45 * sampleRate);
}

/**
 * The single-knob filter: turning left sweeps a low-pass down, turning right
 * sweeps a high-pass up, and the centre bypasses the filter, so it is exactly
 * flat. Sweeps are exponential so they sound even. The cutoffs never reach
 * 0 Hz or Nyquist, where Web Audio's biquads switch to special cases that would
 * click on the way in or out.
 */
export function filterSettings(knob: number, sampleRate: number): FilterSettings {
  const open = lowpassOpenHz(sampleRate);
  const value = clamp(knob, -1, 1);
  const amount = Math.max(0, (Math.abs(value) - FILTER_DEAD_ZONE) / (1 - FILTER_DEAD_ZONE));
  const wet = Math.min(1, amount / FILTER_FADE_IN);
  if (amount === 0) return { lowpassHz: open, highpassHz: FILTER_HIGHPASS_OPEN_HZ, wet: 0 };
  if (value < 0) return { lowpassHz: open * (FILTER_LOWPASS_MIN_HZ / open) ** amount, highpassHz: FILTER_HIGHPASS_OPEN_HZ, wet };
  return { lowpassHz: open, highpassHz: FILTER_HIGHPASS_OPEN_HZ * (FILTER_HIGHPASS_MAX_HZ / FILTER_HIGHPASS_OPEN_HZ) ** amount, wet };
}
