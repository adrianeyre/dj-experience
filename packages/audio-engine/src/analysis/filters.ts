/** Small filters shared by the analysis kernels. Pure functions over samples. */

/** A one-pole low-pass filter at `cutoffHz`, run `passes` times (each pass adds 6 dB per octave). */
export function lowPass(samples: Float32Array, sampleRate: number, cutoffHz: number, passes = 2): Float32Array {
  const coefficient = 1 - Math.exp((-2 * Math.PI * cutoffHz) / sampleRate);
  let input = samples;
  let output = new Float32Array(samples.length);
  for (let pass = 0; pass < passes; pass += 1) {
    let state = 0;
    for (let i = 0; i < input.length; i += 1) {
      state += (input[i]! - state) * coefficient;
      output[i] = state;
    }
    if (pass < passes - 1) {
      input = output;
      output = new Float32Array(samples.length);
    }
  }
  return output;
}

/** The value below which `fraction` of the values fall (0.5 is the median). */
export function quantile(values: ArrayLike<number>, fraction: number): number {
  if (values.length === 0) return 0;
  const sorted = Float64Array.from(values).toSorted();
  const index = Math.min(sorted.length - 1, Math.max(0, Math.round(fraction * (sorted.length - 1))));
  return sorted[index]!;
}
