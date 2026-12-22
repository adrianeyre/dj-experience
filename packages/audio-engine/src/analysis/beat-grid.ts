/**
 * Beat Grid maths (ADR-0009, ADR-0013): placing beats, and the corrections the
 * player makes when detection is wrong. Pure functions over plain data, so the
 * engine, the game, lighting and Vitest all agree.
 */
import { BEATS_PER_BAR, type BeatGrid, type BeatGridEstimate } from './types.ts';

/** The beat lengths a beat jump can move by. */
export const BEAT_JUMP_SIZES = [1, 2, 4, 8, 16, 32] as const;

/** The lengths, in beats, a beat loop can have. */
export const BEAT_LOOP_SIZES = [0.125, 0.25, 0.5, 1, 2, 4, 8, 16, 32] as const;

/** Taps needed before tap tempo sets the BPM. */
export const MIN_TAPS = 4;

/** A gap longer than this between taps starts a new count. */
export const TAP_RESET_SECONDS = 2;

/** The BPMs a Beat Grid may have. */
export const MIN_BPM = 40;
export const MAX_BPM = 300;

/** One step of the grid shift buttons, in seconds. */
export const BEAT_GRID_SHIFT_STEP = 0.005;

/** One beat in seconds of the Track. */
export function beatSeconds(grid: Pick<BeatGrid, 'bpm'>): number {
  return 60 / grid.bpm;
}

/** One bar in seconds of the Track. */
export function barSeconds(grid: Pick<BeatGrid, 'bpm' | 'beatsPerBar'>): number {
  return beatSeconds(grid) * grid.beatsPerBar;
}

/** Builds a grid, keeping the first downbeat within the first bar. */
export function createBeatGrid(estimate: BeatGridEstimate, edited = false): BeatGrid {
  return normalise({
    bpm: estimate.bpm,
    firstDownbeatSeconds: estimate.firstDownbeatSeconds,
    beatsPerBar: BEATS_PER_BAR,
    confidence: clamp01(estimate.confidence),
    edited,
  });
}

/**
 * Where `seconds` falls on the grid, in beats from the first downbeat. Whole
 * numbers are beats; negative values come before the first downbeat.
 */
export function beatPosition(grid: BeatGrid, seconds: number): number {
  return (seconds - grid.firstDownbeatSeconds) / beatSeconds(grid);
}

/** The Track position of beat `index` (0 is the first downbeat). */
export function beatTime(grid: BeatGrid, index: number): number {
  return grid.firstDownbeatSeconds + index * beatSeconds(grid);
}

/** How far through its beat `seconds` is, from 0 (on the beat) up to 1. */
export function beatPhase(grid: BeatGrid, seconds: number): number {
  const position = beatPosition(grid, seconds);
  return position - Math.floor(position);
}

/** The beat closest to `seconds`. */
export function nearestBeat(grid: BeatGrid, seconds: number): number {
  return beatTime(grid, Math.round(beatPosition(grid, seconds)));
}

/** The beat at or before `seconds` (a position a hair before a beat counts as on it). */
export function beatAtOrBefore(grid: BeatGrid, seconds: number): number {
  return beatTime(grid, Math.floor(beatPosition(grid, seconds) + 1e-6));
}

export interface GridBeat {
  /** Position in seconds of the Track. */
  seconds: number;
  /** Beats from the first downbeat; negative before it. */
  index: number;
  /** True on the first beat of a bar. */
  downbeat: boolean;
}

/**
 * Every beat from `fromSeconds` to `toSeconds` inclusive, for drawing the Beat
 * Grid over a waveform (PRD §4.7) or timing lights (ADR-0015).
 */
export function beatsBetween(grid: BeatGrid, fromSeconds: number, toSeconds: number): GridBeat[] {
  const beats: GridBeat[] = [];
  if (!(toSeconds >= fromSeconds)) return beats;
  // `+ 0` turns -0 into 0.
  const first = Math.ceil(beatPosition(grid, fromSeconds) - 1e-9) + 0;
  const last = Math.floor(beatPosition(grid, toSeconds) + 1e-9);
  for (let index = first; index <= last; index += 1) {
    beats.push({ seconds: beatTime(grid, index), index, downbeat: mod(index, grid.beatsPerBar) === 0 });
  }
  return beats;
}

/**
 * The shortest move, in beats from -0.5 to 0.5, that brings a position with
 * phase `from` onto phase `to`.
 */
export function phaseDifference(from: number, to: number): number {
  const difference = mod(to - from, 1);
  return difference >= 0.5 ? difference - 1 : difference;
}

/** Moves every beat by `seconds`: negative moves the grid earlier. */
export function shiftBeatGrid(grid: BeatGrid, seconds: number): BeatGrid {
  return normalise({ ...grid, firstDownbeatSeconds: grid.firstDownbeatSeconds + seconds, edited: true });
}

/** Puts a downbeat at `seconds`, keeping the BPM. */
export function setDownbeat(grid: BeatGrid, seconds: number): BeatGrid {
  return normalise({ ...grid, firstDownbeatSeconds: seconds, edited: true });
}

/**
 * Changes the BPM, keeping the beat nearest `anchorSeconds` where it is so the
 * grid stays lined up where the player is listening.
 */
export function retempoBeatGrid(grid: BeatGrid, bpm: number, anchorSeconds: number): BeatGrid {
  const index = Math.round(beatPosition(grid, anchorSeconds));
  const anchor = beatTime(grid, index);
  return normalise({ ...grid, bpm, firstDownbeatSeconds: anchor - (index * 60) / bpm, edited: true });
}

/**
 * Halves or doubles the BPM. The first downbeat stays put, so doubling adds a
 * beat between each pair and halving keeps every other one.
 */
export function scaleBpm(grid: BeatGrid, factor: 0.5 | 2): BeatGrid | null {
  const bpm = grid.bpm * factor;
  if (bpm < MIN_BPM || bpm > MAX_BPM) return null;
  return normalise({ ...grid, bpm, edited: true });
}

/**
 * The BPM from a run of taps: the slope of a straight line through the tap
 * times, so one early or late tap barely moves it. `rate` is the playback rate
 * the player heard while tapping, to turn the tapped tempo into the Track's
 * own. Returns null with fewer than `MIN_TAPS` taps.
 */
export function tapTempoBpm(tapSeconds: readonly number[], rate = 1): number | null {
  const count = tapSeconds.length;
  if (count < MIN_TAPS || !(rate > 0)) return null;
  const meanIndex = (count - 1) / 2;
  const meanTime = tapSeconds.reduce((sum, time) => sum + time, 0) / count;
  let numerator = 0;
  let denominator = 0;
  tapSeconds.forEach((time, index) => {
    numerator += (index - meanIndex) * (time - meanTime);
    denominator += (index - meanIndex) ** 2;
  });
  const interval = numerator / denominator;
  if (!(interval > 0)) return null;
  const bpm = 60 / (interval * rate);
  return bpm >= MIN_BPM && bpm <= MAX_BPM ? Math.round(bpm * 100) / 100 : null;
}

/** Keeps the first downbeat within the first bar, so every grid has one form. */
function normalise(grid: BeatGrid): BeatGrid {
  const bar = barSeconds(grid);
  let first = mod(grid.firstDownbeatSeconds, bar);
  // Floating-point error can leave a value a hair under a whole bar.
  if (bar - first < 1e-9) first = 0;
  return { ...grid, firstDownbeatSeconds: first };
}

function mod(value: number, divisor: number): number {
  return ((value % divisor) + divisor) % divisor;
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}
