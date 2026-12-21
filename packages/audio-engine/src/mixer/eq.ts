/**
 * The channel EQ as pure maths (ADR-0025). It is an isolator: the signal is
 * split into bands by Linkwitz-Riley crossovers, each band has its own gain,
 * and the bands are summed. A band at gain 0 is a full kill, which shelving
 * EQs cannot reach. With every band at unity the sum is flat.
 *
 * Each band's filter chain is described here once, so the Web Audio graph and
 * the frequency-response maths the tests check are built from the same data.
 */

export const EQ_BAND_COUNTS = [3, 4] as const;

/** How many EQ bands a Mixer Model has (ADR-0011 `eqBands`). */
export type EqBandCount = (typeof EQ_BAND_COUNTS)[number];

export const EQ_BAND_NAMES = ['low', 'lowMid', 'mid', 'highMid', 'high'] as const;

export type EqBand = (typeof EQ_BAND_NAMES)[number];

export const isEqBandCount = (value: unknown): value is EqBandCount => EQ_BAND_COUNTS.some((count) => count === value);
export const isEqBand = (value: unknown): value is EqBand => EQ_BAND_NAMES.some((band) => band === value);

export interface EqLayout {
  /** Band names from lowest to highest. */
  bands: readonly EqBand[];
  /** Crossover frequencies between neighbouring bands, lowest first. */
  crossoversHz: readonly number[];
}

export const EQ_LAYOUTS: Record<EqBandCount, EqLayout> = {
  3: { bands: ['low', 'mid', 'high'], crossoversHz: [300, 3000] },
  4: { bands: ['low', 'lowMid', 'highMid', 'high'], crossoversHz: [200, 1000, 5000] },
};

/** Q for a Butterworth low-pass or high-pass, in dB as Web Audio's biquad takes it. */
export const BUTTERWORTH_Q_DB = 20 * Math.log10(Math.SQRT1_2);
/** Q for the all-pass that matches a Linkwitz-Riley crossover's phase (linear, as Web Audio's all-pass takes it). */
export const CROSSOVER_ALLPASS_Q = Math.SQRT1_2;

/** One biquad stage, in the terms of a Web Audio `BiquadFilterNode`. */
export interface BiquadStage {
  type: 'lowpass' | 'highpass' | 'allpass';
  frequency: number;
  Q: number;
}

/**
 * The filter stages for every band. Band `i` is a fourth-order Linkwitz-Riley
 * low-pass at its upper crossover (two Butterworth stages) after high-passes at
 * every lower crossover. A band below a crossover also gets an all-pass at that
 * crossover, so every band reaches the sum with the same phase and the bands
 * add back up flat.
 */
/** A fourth-order Linkwitz-Riley filter: two Butterworth stages. */
function lr4(type: 'lowpass' | 'highpass', frequency: number): BiquadStage[] {
  return [
    { type, frequency, Q: BUTTERWORTH_Q_DB },
    { type, frequency, Q: BUTTERWORTH_Q_DB },
  ];
}

export function eqBandStages(layout: EqLayout): BiquadStage[][] {
  const { bands, crossoversHz } = layout;
  return bands.map((_, index) => {
    const stages: BiquadStage[] = [];
    for (let below = 0; below < index; below += 1) stages.push(...lr4('highpass', crossoversHz[below]!));
    if (index < crossoversHz.length) {
      stages.push(...lr4('lowpass', crossoversHz[index]!));
      for (let above = index + 1; above < crossoversHz.length; above += 1) {
        stages.push({ type: 'allpass', frequency: crossoversHz[above]!, Q: CROSSOVER_ALLPASS_Q });
      }
    }
    return stages;
  });
}

/** A complex number, for frequency responses. */
export interface Complex {
  re: number;
  im: number;
}

const add = (a: Complex, b: Complex): Complex => ({ re: a.re + b.re, im: a.im + b.im });
const multiply = (a: Complex, b: Complex): Complex => ({ re: a.re * b.re - a.im * b.im, im: a.re * b.im + a.im * b.re });
const divide = (a: Complex, b: Complex): Complex => {
  const denominator = b.re * b.re + b.im * b.im;
  return { re: (a.re * b.re + a.im * b.im) / denominator, im: (a.im * b.re - a.re * b.im) / denominator };
};
const scale = (a: Complex, factor: number): Complex => ({ re: a.re * factor, im: a.im * factor });

export const magnitude = (value: Complex): number => Math.hypot(value.re, value.im);

/**
 * A biquad's normalised coefficients, following the Web Audio specification's
 * formulas (including its pass-through cases at 0 Hz and Nyquist).
 */
export function biquadCoefficients(stage: BiquadStage, sampleRate: number): { b: [number, number, number]; a: [number, number] } {
  const normalised = Math.min(1, Math.max(0, stage.frequency / (sampleRate / 2)));
  const pass = { b: [1, 0, 0] as [number, number, number], a: [0, 0] as [number, number] };
  const silent = { b: [0, 0, 0] as [number, number, number], a: [0, 0] as [number, number] };
  if (stage.type === 'lowpass' && normalised === 1) return pass;
  if (stage.type === 'lowpass' && normalised === 0) return silent;
  if (stage.type === 'highpass' && normalised === 0) return pass;
  if (stage.type === 'highpass' && normalised === 1) return silent;
  if (stage.type === 'allpass' && (normalised === 0 || normalised === 1)) return pass;

  const w0 = Math.PI * normalised;
  const cos = Math.cos(w0);
  const alpha = stage.type === 'allpass' ? Math.sin(w0) / (2 * stage.Q) : Math.sin(w0) / (2 * 10 ** (stage.Q / 20));
  const a0 = 1 + alpha;
  let b: [number, number, number];
  switch (stage.type) {
    case 'lowpass':
      b = [(1 - cos) / 2, 1 - cos, (1 - cos) / 2];
      break;
    case 'highpass':
      b = [(1 + cos) / 2, -(1 + cos), (1 + cos) / 2];
      break;
    default:
      b = [1 - alpha, -2 * cos, 1 + alpha];
  }
  return { b: [b[0] / a0, b[1] / a0, b[2] / a0], a: [(-2 * cos) / a0, (1 - alpha) / a0] };
}

/** A biquad's complex response at one frequency. */
export function biquadResponse(stage: BiquadStage, sampleRate: number, frequency: number): Complex {
  const { b, a } = biquadCoefficients(stage, sampleRate);
  const w = (2 * Math.PI * frequency) / sampleRate;
  const z1: Complex = { re: Math.cos(w), im: -Math.sin(w) };
  const z2 = multiply(z1, z1);
  const numerator = add(add({ re: b[0], im: 0 }, scale(z1, b[1])), scale(z2, b[2]));
  const denominator = add(add({ re: 1, im: 0 }, scale(z1, a[0])), scale(z2, a[1]));
  return divide(numerator, denominator);
}

/** The response of stages in series. */
export function chainResponse(stages: readonly BiquadStage[], sampleRate: number, frequency: number): Complex {
  return stages.reduce<Complex>((total, stage) => multiply(total, biquadResponse(stage, sampleRate, frequency)), { re: 1, im: 0 });
}

/** The whole EQ's complex response at one frequency, for the given band gains. */
export function eqResponse(layout: EqLayout, bandGains: readonly number[], sampleRate: number, frequency: number): Complex {
  return eqBandStages(layout).reduce<Complex>(
    (total, stages, index) => add(total, scale(chainResponse(stages, sampleRate, frequency), bandGains[index] ?? 1)),
    { re: 0, im: 0 },
  );
}

/**
 * One number for how loud the EQ leaves a Track: the power average of the band
 * gains, treating each band as an equal share of the music. Every band killed
 * gives 0 and every band flat gives 1.
 */
export function eqLoudness(bandGains: readonly number[]): number {
  if (bandGains.length === 0) return 1;
  return Math.sqrt(bandGains.reduce((sum, gain) => sum + gain * gain, 0) / bandGains.length);
}
