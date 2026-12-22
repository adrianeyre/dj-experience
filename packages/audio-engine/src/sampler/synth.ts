/**
 * Building blocks for the sampler's sounds (PRD §4.4): the sample pads, the
 * Drum Machine's voices and the MC's shouts. Every sound is synthesised here
 * from oscillators and seeded noise, as pure functions over sample arrays, so
 * there is nothing to license (ADR-0001, `docs/sound-sources.md`) and Vitest
 * can check what they contain (ADR-0025).
 */

/** A rendered sound: one or two channels of samples at a sample rate. The backend turns it into an AudioBuffer once. */
export interface RenderedSound {
  readonly sampleRate: number;
  readonly channels: readonly Float32Array<ArrayBuffer>[];
}

/** A small seeded generator (mulberry32) giving white noise from -1 to 1, the same every time for a seed. */
export function seededNoise(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (((t ^ (t >>> 14)) >>> 0) / 4294967296) * 2 - 1;
  };
}

/**
 * A state-variable filter (Zavalishin's trapezoidal form), stable at any
 * cutoff below Nyquist, giving low-pass, band-pass and high-pass outputs at
 * once. The cutoff and Q can change every sample, for sweeps.
 */
export class StateVariableFilter {
  private ic1 = 0;
  private ic2 = 0;
  low = 0;
  band = 0;
  high = 0;

  private readonly sampleRate: number;

  constructor(sampleRate: number) {
    this.sampleRate = sampleRate;
  }

  process(input: number, cutoffHz: number, q: number): this {
    const g = Math.tan((Math.PI * Math.min(cutoffHz, this.sampleRate * 0.49)) / this.sampleRate);
    const k = 1 / q;
    const a1 = 1 / (1 + g * (g + k));
    const a2 = g * a1;
    const a3 = g * a2;
    const v3 = input - this.ic2;
    const v1 = a1 * this.ic1 + a2 * v3;
    const v2 = this.ic2 + a2 * this.ic1 + a3 * v3;
    this.ic1 = 2 * v1 - this.ic1;
    this.ic2 = 2 * v2 - this.ic2;
    this.low = v2;
    this.band = v1;
    this.high = input - k * v1 - v2;
    return this;
  }
}

/**
 * A sawtooth from -1 to 1 at a phase (0 to 1) that moves `increment` a
 * sample, with its jump smoothed by a polynomial band-limited step (PolyBLEP)
 * so it doesn't alias harshly.
 */
export function blepSaw(phase: number, increment: number): number {
  let saw = 2 * phase - 1;
  if (phase < increment) {
    const t = phase / increment;
    saw -= t + t - t * t - 1;
  } else if (phase > 1 - increment) {
    const t = (phase - 1) / increment;
    saw -= t * t + t + t + 1;
  }
  return saw;
}

/** Moves between `from` and `to` evenly in octaves, `t` of the way (0 to 1). */
export function expGlide(from: number, to: number, t: number): number {
  return from * (to / from) ** Math.min(1, Math.max(0, t));
}

/** Scales the sound so its loudest sample is `peak`. Silence stays silent. */
export function normalise(channels: readonly Float32Array[], peak: number): void {
  let max = 0;
  for (const samples of channels) for (const sample of samples) max = Math.max(max, Math.abs(sample));
  if (max === 0) return;
  const scale = peak / max;
  for (const samples of channels) for (let i = 0; i < samples.length; i += 1) samples[i] = samples[i]! * scale;
}

/** Short fades at the start and end, so a sound never starts or stops with a click. */
export function fadeEdges(samples: Float32Array, sampleRate: number, inSeconds = 0.002, outSeconds = 0.01): void {
  const fadeIn = Math.min(samples.length, Math.round(inSeconds * sampleRate));
  const fadeOut = Math.min(samples.length, Math.round(outSeconds * sampleRate));
  for (let i = 0; i < fadeIn; i += 1) samples[i] = samples[i]! * (i / fadeIn);
  for (let i = 0; i < fadeOut; i += 1) samples[samples.length - 1 - i] = samples[samples.length - 1 - i]! * (i / fadeOut);
}

/** A stereo sound of `seconds` length, both channels empty. */
export function stereo(seconds: number, sampleRate: number): [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>] {
  const length = Math.max(1, Math.round(seconds * sampleRate));
  return [new Float32Array(length), new Float32Array(length)];
}
