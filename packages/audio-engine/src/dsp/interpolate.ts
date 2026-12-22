/**
 * Reads a sample at a fractional index with 4-point, 3rd-order Hermite
 * interpolation. Indices outside the buffer read as silence.
 */
export function readHermite(samples: Float32Array, index: number): number {
  const i = Math.floor(index);
  const t = index - i;
  const xm1 = sampleAt(samples, i - 1);
  const x0 = sampleAt(samples, i);
  const x1 = sampleAt(samples, i + 1);
  const x2 = sampleAt(samples, i + 2);
  const c1 = 0.5 * (x1 - xm1);
  const c2 = xm1 - 2.5 * x0 + 2 * x1 - 0.5 * x2;
  const c3 = 0.5 * (x2 - xm1) + 1.5 * (x0 - x1);
  return ((c3 * t + c2) * t + c1) * t + x0;
}

function sampleAt(samples: Float32Array, index: number): number {
  return index >= 0 && index < samples.length ? samples[index]! : 0;
}
