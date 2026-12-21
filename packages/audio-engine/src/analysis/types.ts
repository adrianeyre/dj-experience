/**
 * What Track analysis produces (ADR-0009, ADR-0027, PRD §4.7 and §12.5). Every
 * Beat Grid is constant-tempo: a BPM and the position of the first downbeat,
 * from which every beat is placed at a constant interval.
 */
import type { AuthoredMoment, MusicMoment } from './moments.ts';

/** Beats in a bar. Every Beat Grid in v1 is in 4/4. */
export const BEATS_PER_BAR = 4;

export interface BeatGrid {
  /** Beats per minute of the Track at its original speed. */
  bpm: number;
  /** The first downbeat, in seconds of the Track, always within the first bar (0 ≤ it < one bar). */
  firstDownbeatSeconds: number;
  beatsPerBar: typeof BEATS_PER_BAR;
  /**
   * How well a constant-tempo grid explains the Track, from 0 to 1. Below
   * `LOW_CONFIDENCE` the grid is likely wrong (drifting tempo, swing, live
   * drums) and the player should check it.
   */
  confidence: number;
  /** True once the player has corrected the grid by hand. */
  edited: boolean;
}

/** Confidence below this means the Beat Grid should be checked by the player. */
export const LOW_CONFIDENCE = 0.5;

/** A Beat Grid detector's answer, before it becomes a `BeatGrid`. */
export interface BeatGridEstimate {
  bpm: number;
  firstDownbeatSeconds: number;
  confidence: number;
}

/**
 * Detects a constant-tempo Beat Grid. Implementations are pure functions over
 * mono samples, so they run the same in the analysis Worker and in Vitest, and
 * the detector can be swapped (ADR-0009). Returns null when there are no beats
 * to find, such as in silence.
 */
export interface Analyser {
  readonly name: string;
  detect(samples: Float32Array, sampleRate: number): BeatGridEstimate | null;
}

/**
 * One resolution of a waveform summary. Every array holds one value from 0 to
 * 255 per point, all the same length.
 */
export interface WaveformLevel {
  pointsPerSecond: number;
  /** The loudest sample in each point. */
  peak: Uint8Array;
  /** Loudness below about 200 Hz (kick and bass). */
  low: Uint8Array;
  /** Loudness from about 200 Hz to 2 kHz. */
  mid: Uint8Array;
  /** Loudness above about 2 kHz (hats and cymbals). */
  high: Uint8Array;
}

/**
 * Waveform summaries for the Deck screens (PRD §4.7): several resolutions for
 * the scrolling view, finest first, and a fixed-size overview of the whole
 * Track. One byte per value keeps it small enough to cache per Track.
 */
export interface Waveform {
  durationSeconds: number;
  levels: WaveformLevel[];
  overview: WaveformLevel;
}

/** Everything the analysis Worker works out about a Track. */
export interface TrackAnalysis {
  beatGrid: BeatGrid | null;
  /** Drop marker positions in seconds, sorted. */
  drops: number[];
  /**
   * The Track's Music Moments (ADR-0060), sorted, each on a bar line. Its
   * Drops are the Drop markers above. None without a confident Beat Grid.
   */
  moments: MusicMoment[];
  /**
   * The player's own Music Moments (#221), by bar like authored ones, without
   * Drops (those are the Drop markers). Once set they're used in place of
   * detected or authored moments; an empty list means the player removed
   * them all. Missing or null until the player edits them.
   */
  editedMoments?: AuthoredMoment[] | null;
  waveform: Waveform;
}

/** Where a Deck's analysis has got to. */
export type AnalysisStatus = 'none' | 'analysing' | 'ready' | 'failed';
