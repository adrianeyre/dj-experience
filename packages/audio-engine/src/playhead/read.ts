import { readHermite } from '../dsp/interpolate.ts';

/**
 * Reads one stereo frame at a fractional source position into `out`. Mono
 * Tracks play on both sides.
 */
export function interpolateFrame(channels: Float32Array[], position: number, out: Float64Array): void {
  const left = channels[0];
  if (!left) {
    out[0] = 0;
    out[1] = 0;
    return;
  }
  out[0] = readHermite(left, position);
  const right = channels[1];
  out[1] = right ? readHermite(right, position) : out[0];
}
