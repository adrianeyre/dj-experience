/**
 * Drop detection (ADR-0027): a Drop is where low-frequency energy jumps
 * sharply after a quieter section, snapped to a phrase boundary on the Beat
 * Grid. Pure, over mono samples and a grid.
 */
import { barSeconds } from './beat-grid.ts';
import { lowPass, quantile } from './filters.ts';
import type { BeatGrid } from './types.ts';

/** Bars in a 16-beat phrase. Drops snap to these boundaries, preferring 32-beat ones. */
const PHRASE_BARS = 4;
/** Bars compared before and after a boundary. */
const WINDOW_BARS = 2;
/** The bass after a Drop is at least this many times the energy before it (6 dB). */
const MIN_JUMP = 4;
/** The section before is quieter than this share of the Track's loud bars… */
const MAX_BEFORE = 0.35;
/** …and the section after is at least this loud. */
const MIN_AFTER = 0.5;
/** Two Drops are at least this many bars apart. */
const MIN_SPACING_BARS = 8;
const LOW_BAND_HZ = 150;

/** Drop positions in seconds, sorted. */
export function detectDrops(samples: Float32Array, sampleRate: number, grid: BeatGrid): number[] {
  const bar = barSeconds(grid);
  const durationSeconds = samples.length / sampleRate;
  const bars = Math.floor((durationSeconds - grid.firstDownbeatSeconds) / bar);
  if (bars < PHRASE_BARS + WINDOW_BARS) return [];

  const low = lowPass(samples, sampleRate, LOW_BAND_HZ);
  const energy = new Float64Array(bars);
  for (let index = 0; index < bars; index += 1) {
    const from = Math.round((grid.firstDownbeatSeconds + index * bar) * sampleRate);
    const to = Math.min(low.length, Math.round((grid.firstDownbeatSeconds + (index + 1) * bar) * sampleRate));
    let sum = 0;
    for (let i = from; i < to; i += 1) sum += low[i]! * low[i]!;
    energy[index] = to > from ? sum / (to - from) : 0;
  }
  const loud = quantile(energy, 0.9);
  if (!(loud > 0)) return [];

  const mean = (from: number, to: number) => {
    let sum = 0;
    for (let i = from; i < to; i += 1) sum += energy[i]!;
    return sum / (to - from);
  };

  // A jump at a bar, after a full phrase of music, scored by how much louder it gets.
  const jumps: { bar: number; jump: number }[] = [];
  for (let index = PHRASE_BARS; index + WINDOW_BARS <= bars; index += 1) {
    const before = mean(index - WINDOW_BARS, index);
    const after = mean(index, index + WINDOW_BARS);
    if (before > MAX_BEFORE * loud || after < MIN_AFTER * loud) continue;
    const jump = after / Math.max(before, 1e-6 * loud);
    if (jump >= MIN_JUMP) jumps.push({ bar: index, jump });
  }

  // Strongest first, snapped to a phrase boundary, keeping only those far enough from a stronger one.
  jumps.sort((a, b) => b.jump - a.jump);
  const chosen: number[] = [];
  for (const { bar: at } of jumps) {
    const snapped = snapToPhrase(at);
    if (snapped < PHRASE_BARS || snapped >= bars) continue;
    if (chosen.some((other) => Math.abs(other - snapped) < MIN_SPACING_BARS)) continue;
    chosen.push(snapped);
  }
  return chosen.toSorted((a, b) => a - b).map((index) => grid.firstDownbeatSeconds + index * bar);
}

/** The nearest 16-beat boundary, or the 32-beat one when it's halfway between two. */
function snapToPhrase(bar: number): number {
  const lower = Math.floor(bar / PHRASE_BARS) * PHRASE_BARS;
  const upper = lower + PHRASE_BARS;
  const toLower = bar - lower;
  const toUpper = upper - bar;
  if (toLower !== toUpper) return toLower < toUpper ? lower : upper;
  return lower % (2 * PHRASE_BARS) === 0 ? lower : upper;
}
