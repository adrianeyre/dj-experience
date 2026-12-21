/**
 * Waveform summaries for the Deck screens (PRD §4.7): peak and three-band
 * loudness at several resolutions for the scrolling view, and an overview of
 * the whole Track. One byte per value, so a 6-minute Track's summary is about
 * 330 kB and can be cached with its analysis (Phase 5).
 */
import { lowPass } from './filters.ts';
import type { Waveform, WaveformLevel } from './types.ts';

/** The finest resolution, for the scrolling view zoomed in. */
export const WAVEFORM_POINTS_PER_SECOND = 120;
/** Resolutions, each half the one before: 120, 60, 30 and 15 points a second. */
export const WAVEFORM_LEVELS = 4;
/** Points in the overview, whatever the Track's length. */
export const OVERVIEW_POINTS = 1024;

const LOW_HZ = 200;
const HIGH_HZ = 2000;

export function summariseWaveform(samples: Float32Array, sampleRate: number): Waveform {
  const durationSeconds = samples.length / sampleRate;
  const belowLow = lowPass(samples, sampleRate, LOW_HZ);
  const belowHigh = lowPass(samples, sampleRate, HIGH_HZ);
  const points = Math.max(1, Math.ceil(durationSeconds * WAVEFORM_POINTS_PER_SECOND));
  const peak = new Float32Array(points);
  const bands = [new Float32Array(points), new Float32Array(points), new Float32Array(points)] as const;

  for (let point = 0; point < points; point += 1) {
    const from = Math.floor((point * sampleRate) / WAVEFORM_POINTS_PER_SECOND);
    const to = Math.min(samples.length, Math.floor(((point + 1) * sampleRate) / WAVEFORM_POINTS_PER_SECOND));
    let loudest = 0;
    let low = 0;
    let mid = 0;
    let high = 0;
    for (let i = from; i < to; i += 1) {
      const sample = samples[i]!;
      const l = belowLow[i]!;
      const m = belowHigh[i]! - l;
      const h = sample - belowHigh[i]!;
      loudest = Math.max(loudest, Math.abs(sample));
      low += l * l;
      mid += m * m;
      high += h * h;
    }
    const count = Math.max(1, to - from);
    peak[point] = loudest;
    bands[0][point] = Math.sqrt(low / count);
    bands[1][point] = Math.sqrt(mid / count);
    bands[2][point] = Math.sqrt(high / count);
  }

  // Peaks scale to the loudest sample; the bands share one scale so their balance shows.
  const peakScale = scaleFor([peak]);
  const bandScale = scaleFor(bands);
  const finest: WaveformLevel = {
    pointsPerSecond: WAVEFORM_POINTS_PER_SECOND,
    peak: quantise(peak, peakScale),
    low: quantise(bands[0], bandScale),
    mid: quantise(bands[1], bandScale),
    high: quantise(bands[2], bandScale),
  };
  const levels = [finest];
  for (let level = 1; level < WAVEFORM_LEVELS; level += 1) levels.push(halve(levels[level - 1]!));
  return { durationSeconds, levels, overview: resample(finest, OVERVIEW_POINTS, OVERVIEW_POINTS / Math.max(durationSeconds, 1e-9)) };
}

/** The bytes a waveform takes, for checking it stays small enough to cache. */
export function waveformBytes(waveform: Waveform): number {
  return [...waveform.levels, waveform.overview].reduce((sum, level) => sum + 4 * level.peak.length, 0);
}

function scaleFor(arrays: readonly Float32Array[]): number {
  let largest = 0;
  for (const array of arrays) for (const value of array) largest = Math.max(largest, value);
  return largest > 0 ? 255 / largest : 0;
}

function quantise(values: Float32Array, scale: number): Uint8Array {
  return Uint8Array.from(values, (value) => Math.min(255, Math.round(value * scale)));
}

/** Half the resolution, keeping the louder of each pair so short hits stay visible. */
function halve(level: WaveformLevel): WaveformLevel {
  return resample(level, Math.ceil(level.peak.length / 2), level.pointsPerSecond / 2);
}

/** `points` points, each the loudest of the source points it covers. */
function resample(level: WaveformLevel, points: number, pointsPerSecond: number): WaveformLevel {
  const source = level.peak.length;
  const pick = (array: Uint8Array) => {
    const out = new Uint8Array(points);
    for (let point = 0; point < points; point += 1) {
      const from = Math.floor((point * source) / points);
      const to = Math.max(from + 1, Math.floor(((point + 1) * source) / points));
      let largest = 0;
      for (let i = from; i < to && i < source; i += 1) largest = Math.max(largest, array[i]!);
      out[point] = largest;
    }
    return out;
  };
  return { pointsPerSecond, peak: pick(level.peak), low: pick(level.low), mid: pick(level.mid), high: pick(level.high) };
}
