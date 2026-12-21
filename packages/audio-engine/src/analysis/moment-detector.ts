/**
 * Detecting Music Moments in the player's own Tracks (ADR-0060): heuristics
 * over the Waveform's low, mid and high bands, read bar by bar on the Beat
 * Grid, so every moment lands on a bar line. Pure, and cheap: it reads the
 * summary analysis already made, never the samples.
 *
 * - **Breakdown:** the kick drops out. The low band, which the kick and bass
 *   fill, falls to a small share of the Track's loud bars and stays there.
 * - **Drop** and **Bass Back:** the low band comes back after a Breakdown:
 *   a Drop where the Drop detector (ADR-0027) marked one, Bass Back where not.
 * - **Build:** the energy rising through the end of a Breakdown towards the
 *   kick's return. Dance music builds by the phrase, so it's the second half
 *   of the Breakdown (up to 8 bars), when the mid and high bands are louder
 *   there than in the first half; a Breakdown that doesn't rise has none.
 * - **Lead In:** a hook coming in over a groove that keeps going: the mid and
 *   high bands change their pattern within the bar (a new riff, arp or
 *   melody) and get louder, while the low band (the kick and bass) neither
 *   gets louder nor changes its pattern as much. Bass coming in under the
 *   kick changes the groove, not the hook, so it's no Lead In.
 *
 * Without a Beat Grid, or one too unsure to trust, there are no moments:
 * moments on the wrong bars would be worse than none.
 */
import { barSeconds } from './beat-grid.ts';
import type { MusicMoment, MusicMomentKind } from './moments.ts';
import type { BeatGrid, Waveform, WaveformLevel } from './types.ts';

/** A Beat Grid less confident than this gives no moments. */
export const MOMENT_MIN_CONFIDENCE = 0.6;
/** Steps a bar is read in: 16ths. */
const STEPS = 16;
/** A bar plays the kick when its low band is above this share of the Track's loud bars… */
export const KICK_SHARE = 0.35;
/** …and the loud bars are this quantile of every bar's low band. */
const LOUD_QUANTILE = 0.9;
/** The shortest stretch, in bars, with the kick in or out that counts as a section. */
export const MIN_SECTION_BARS = 2;
/** A Drop marker this many bars from where the kick comes back makes the return a Drop. */
const DROP_NEAR_BARS = 1;
/** The longest Build, in bars, and the shortest Breakdown one builds through. */
export const MAX_BUILD_BARS = 8;
export const MIN_BUILD_BREAKDOWN_BARS = 4;
/** How much louder the mid and high bands are in a Build than before it in the Breakdown, against the Track's loud level. */
export const BUILD_RISE = 0.01;
/** Bars compared either side of a possible Lead In. */
export const LEAD_WINDOW_BARS = 2;
/** A Lead In changes the mid and high bands' pattern by at least this much, against the Track's loud level… */
export const LEAD_NOVELTY = 0.12;
/** …and makes them at least this much louder… */
export const LEAD_RISE = 0.02;
/** …while the low band gets no more than this much louder (bass coming in)… */
export const LEAD_LOW_RISE = 0.02;
/** …and its pattern changes by no more than this share of theirs. */
export const LEAD_LOW_STEADY = 0.8;
/** Lead Ins are at least this many bars apart, and from any other moment. */
const LEAD_SPACING_BARS = 8;

/** One bar's bands: the level in each of 16 steps, and the mean, for the low, mid and high bands. */
interface BarBands {
  low: Float64Array;
  mid: Float64Array;
  high: Float64Array;
  lowMean: number;
  midMean: number;
  highMean: number;
}

/** Each whole bar's bands, from the finest Waveform level. */
function readBars(level: WaveformLevel, grid: BeatGrid, durationSeconds: number): BarBands[] {
  const bar = barSeconds(grid);
  const count = Math.floor((durationSeconds - grid.firstDownbeatSeconds) / bar);
  const points = level.peak.length;
  const bars: BarBands[] = [];
  for (let index = 0; index < count; index += 1) {
    const bands = { low: new Float64Array(STEPS), mid: new Float64Array(STEPS), high: new Float64Array(STEPS) };
    for (let step = 0; step < STEPS; step += 1) {
      const start = grid.firstDownbeatSeconds + (index + step / STEPS) * bar;
      const from = Math.min(points, Math.floor(start * level.pointsPerSecond));
      const to = Math.min(points, Math.max(from + 1, Math.floor((start + bar / STEPS) * level.pointsPerSecond)));
      let low = 0;
      let mid = 0;
      let high = 0;
      for (let i = from; i < to; i += 1) {
        low += level.low[i]!;
        mid += level.mid[i]!;
        high += level.high[i]!;
      }
      const n = Math.max(1, to - from);
      bands.low[step] = low / n;
      bands.mid[step] = mid / n;
      bands.high[step] = high / n;
    }
    const average = (values: Float64Array) => values.reduce((sum, value) => sum + value, 0) / STEPS;
    bars.push({ ...bands, lowMean: average(bands.low), midMean: average(bands.mid), highMean: average(bands.high) });
  }
  return bars;
}

function quantile(values: readonly number[], q: number): number {
  if (values.length === 0) return 0;
  const sorted = values.toSorted((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(q * (sorted.length - 1)))]!;
}

/** Whether each bar plays the kick, with stretches shorter than a section folded into the bars around them. */
function kickRuns(bars: readonly BarBands[], loud: number): boolean[] {
  const kick = bars.map((bar) => bar.lowMean > KICK_SHARE * loud);
  // Fold short runs (a fill, a one-bar gap) into their neighbours.
  for (let pass = 0; pass < 2; pass += 1) {
    let start = 0;
    while (start < kick.length) {
      let end = start;
      while (end < kick.length && kick[end] === kick[start]) end += 1;
      if (end - start < MIN_SECTION_BARS && start > 0 && end < kick.length) for (let i = start; i < end; i += 1) kick[i] = !kick[i];
      start = end;
    }
  }
  return kick;
}

/** The mean of the mid and high bands' pattern over bars [from, to): 32 values. */
function pattern(bars: readonly BarBands[], from: number, to: number, band: 'low' | 'upper'): Float64Array {
  const out = new Float64Array(band === 'low' ? STEPS : 2 * STEPS);
  for (let index = from; index < to; index += 1) {
    const bar = bars[index]!;
    for (let step = 0; step < STEPS; step += 1) {
      if (band === 'low') out[step]! += bar.low[step]!;
      else {
        out[step]! += bar.mid[step]!;
        out[STEPS + step]! += bar.high[step]!;
      }
    }
  }
  for (let i = 0; i < out.length; i += 1) out[i]! /= Math.max(1, to - from);
  return out;
}

/** The mean of the mid and high bands over bars [from, to). */
function mean(bars: readonly BarBands[], from: number, to: number): number {
  let sum = 0;
  for (let index = from; index < to; index += 1) sum += (bars[index]!.midMean + bars[index]!.highMean) / 2;
  return sum / Math.max(1, to - from);
}

/** The mean of the low band over bars [from, to). */
function lowMean(bars: readonly BarBands[], from: number, to: number): number {
  let sum = 0;
  for (let index = from; index < to; index += 1) sum += bars[index]!.lowMean;
  return sum / Math.max(1, to - from);
}

/** How different two patterns are, as a share of the Track's loud level. */
function difference(a: Float64Array, b: Float64Array, scale: number): number {
  let sum = 0;
  for (let i = 0; i < a.length; i += 1) sum += Math.abs(a[i]! - b[i]!);
  return sum / a.length / Math.max(scale, 1e-9);
}

/**
 * The Music Moments in a Track other than its Drops' own detection: the
 * Breakdowns, Builds, Bass Back and Lead Ins, with the kick's returns that
 * the Drop markers say are Drops. Sorted, each on a bar line.
 */
export function detectMoments(waveform: Waveform, grid: BeatGrid | null, drops: readonly number[] = []): MusicMoment[] {
  if (!grid || grid.confidence < MOMENT_MIN_CONFIDENCE) return [];
  const level = waveform.levels[0];
  if (!level) return [];
  const bars = readBars(level, grid, waveform.durationSeconds);
  if (bars.length < 2 * MIN_SECTION_BARS + 1) return [];
  const bar = barSeconds(grid);
  const at = (index: number) => grid.firstDownbeatSeconds + index * bar;
  const loud = quantile(
    bars.map((b) => b.lowMean),
    LOUD_QUANTILE,
  );
  const loudUpper = quantile(
    bars.map((b) => (b.midMean + b.highMean) / 2),
    LOUD_QUANTILE,
  );
  if (!(loud > 0)) return [];
  const dropBars = drops.map((seconds) => Math.round((seconds - grid.firstDownbeatSeconds) / bar));
  const moments: { kind: MusicMomentKind; bar: number }[] = [];

  // Breakdowns, and the kick's returns after them.
  const kick = kickRuns(bars, loud);
  let breakdownAt = -1;
  for (let index = 1; index < bars.length; index += 1) {
    if (kick[index - 1] && !kick[index]) {
      moments.push({ kind: 'breakdown', bar: index });
      breakdownAt = index;
    } else if (!kick[index - 1] && kick[index] && breakdownAt >= 0) {
      const drop = dropBars.find((dropBar) => Math.abs(dropBar - index) <= DROP_NEAR_BARS);
      moments.push({ kind: drop === undefined ? 'bass-back' : 'drop', bar: drop ?? index });
      const build = buildStart(bars, breakdownAt, index, loudUpper);
      if (build !== null) moments.push({ kind: 'build', bar: build });
      breakdownAt = -1;
    }
  }

  // Lead Ins: a new hook over a groove that keeps going.
  const taken = (index: number, spacing: number) => moments.some((moment) => Math.abs(moment.bar - index) < spacing);
  const candidates: { bar: number; score: number }[] = [];
  for (let index = LEAD_WINDOW_BARS; index + LEAD_WINDOW_BARS <= bars.length; index += 1) {
    let steady = true;
    for (let i = index - LEAD_WINDOW_BARS; i < index + LEAD_WINDOW_BARS; i += 1) steady &&= kick[i]!;
    if (!steady) continue;
    const before = [index - LEAD_WINDOW_BARS, index] as const;
    const after = [index, index + LEAD_WINDOW_BARS] as const;
    const upper = difference(pattern(bars, ...before, 'upper'), pattern(bars, ...after, 'upper'), loudUpper);
    const low = difference(pattern(bars, ...before, 'low'), pattern(bars, ...after, 'low'), loud);
    const rise = (mean(bars, ...after) - mean(bars, ...before)) / Math.max(loudUpper, 1e-9);
    const lowRise = (lowMean(bars, ...after) - lowMean(bars, ...before)) / loud;
    if (upper >= LEAD_NOVELTY && rise >= LEAD_RISE && lowRise <= LEAD_LOW_RISE && low <= LEAD_LOW_STEADY * upper) candidates.push({ bar: index, score: upper - low });
  }
  candidates.sort((a, b) => b.score - a.score);
  for (const candidate of candidates) {
    if (taken(candidate.bar, LEAD_SPACING_BARS)) continue;
    moments.push({ kind: 'lead-in', bar: candidate.bar });
  }

  return moments.toSorted((a, b) => a.bar - b.bar).map((moment) => ({ kind: moment.kind, seconds: at(moment.bar) }));
}

/**
 * Where a Build starts in a Breakdown from bar `from` to the kick's return
 * at `to`: halfway through it (at most 8 bars before the return), if the
 * mid and high bands are louder from there than before. Null for a
 * Breakdown too short to build through, or one that doesn't rise.
 */
function buildStart(bars: readonly BarBands[], from: number, to: number, loudUpper: number): number | null {
  const length = to - from;
  if (length < MIN_BUILD_BREAKDOWN_BARS) return null;
  const start = to - Math.min(MAX_BUILD_BARS, Math.floor(length / 2));
  const rise = (mean(bars, start, to) - mean(bars, from, start)) / Math.max(loudUpper, 1e-9);
  return rise >= BUILD_RISE ? start : null;
}
