/**
 * Track analysis (ADR-0009, ADR-0027, ADR-0060, PRD §12.5): the Beat Grid,
 * Drops, Music Moments and waveform summaries, worked out from mono samples. Pure, so it runs in the
 * analysis Worker in the app and in-process in Vitest.
 */
import { createBeatGrid } from './beat-grid.ts';
import { onsetAutocorrelationAnalyser } from './detector.ts';
import { detectDrops } from './drops.ts';
import { detectMoments } from './moment-detector.ts';
import { normaliseMoments } from './moments.ts';
import type { Analyser, TrackAnalysis } from './types.ts';
import { summariseWaveform } from './waveform.ts';

/** The Beat Grid detector the engine uses unless told otherwise (ADR-0009). */
export const defaultAnalyser: Analyser = onsetAutocorrelationAnalyser;

/** Analysis works on mono audio at about this rate; higher rates are averaged down to it. */
export const ANALYSIS_SAMPLE_RATE = 22_050;

export interface AnalysisInput {
  samples: Float32Array;
  sampleRate: number;
}

export function analyseTrack({ samples, sampleRate }: AnalysisInput, analyser: Analyser = defaultAnalyser): TrackAnalysis {
  const estimate = analyser.detect(samples, sampleRate);
  const beatGrid = estimate ? createBeatGrid(estimate) : null;
  const drops = beatGrid ? detectDrops(samples, sampleRate, beatGrid) : [];
  const waveform = summariseWaveform(samples, sampleRate);
  return { beatGrid, drops, moments: normaliseMoments(detectMoments(waveform, beatGrid, drops), beatGrid, drops), waveform };
}

/**
 * Mixes a decoded Track down to mono and averages it down to about
 * `ANALYSIS_SAMPLE_RATE` in one pass. That's cheap enough to do on the main
 * thread before the channels go to the playhead, and it halves or quarters
 * what's sent to the Worker.
 */
export function analysisInput(channels: readonly Float32Array[], sampleRate: number): AnalysisInput {
  const factor = Math.max(1, Math.floor(sampleRate / ANALYSIS_SAMPLE_RATE));
  const length = Math.floor((channels[0]?.length ?? 0) / factor);
  const samples = new Float32Array(length);
  const scale = 1 / (factor * Math.max(1, channels.length));
  for (const channel of channels) {
    for (let i = 0, source = 0; i < length; i += 1) {
      let sum = 0;
      for (let j = 0; j < factor; j += 1, source += 1) sum += channel[source]!;
      samples[i]! += sum * scale;
    }
  }
  return { samples, sampleRate: sampleRate / factor };
}
