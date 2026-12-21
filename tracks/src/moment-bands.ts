/**
 * The Music Moment detector's test fixture (ADR-0060): what the detector
 * reads from each bundled Track's Opus file, small enough to commit. The
 * detector reads the Waveform's low, mid and high bands in 16 steps a bar, so
 * the fixture keeps those steps, with the Beat Grid and Drops analysis found,
 * and `fixtureWaveform` builds a Waveform back from them. The test then
 * scores detection against the authored moments with no audio and no ffmpeg.
 * `pnpm tracks:moments` writes it.
 */
import { fileURLToPath } from 'node:url';
import { barSeconds } from '../../packages/audio-engine/src/analysis/beat-grid.ts';
import type { BeatGrid, TrackAnalysis, Waveform, WaveformLevel } from '../../packages/audio-engine/src/analysis/types.ts';

export const MOMENT_BANDS_PATH = fileURLToPath(new URL('../test/moment-bands.json', import.meta.url));
export const MOMENT_BANDS_COMMENT =
  'What the Music Moment detector reads from each bundled Track (opus): the Beat Grid, Drops, and the low, mid and high bands in 16 steps a bar, base64 bytes, bar by bar (low then mid then high). Written by pnpm tracks:moments.';

/** Steps a bar is kept in, as the detector reads it. */
const STEPS = 16;
const BANDS = ['low', 'mid', 'high'] as const;

export interface MomentBands {
  grid: Pick<BeatGrid, 'bpm' | 'firstDownbeatSeconds' | 'confidence'>;
  drops: number[];
  durationSeconds: number;
  pointsPerSecond: number;
  bars: number;
  /** Base64 of `bars × 3 × 16` bytes. */
  bands: string;
}

export interface MomentBandsFixture {
  $comment: string;
  tracks: ({ id: string } & MomentBands)[];
}

/** The fixture for one analysed Track. */
export function momentBands(analysis: TrackAnalysis): MomentBands {
  const grid = analysis.beatGrid;
  if (!grid) throw new Error('A bundled Track with no Beat Grid has no Music Moments to test');
  const level = analysis.waveform.levels[0]!;
  const bar = barSeconds(grid);
  const bars = Math.floor((analysis.waveform.durationSeconds - grid.firstDownbeatSeconds) / bar);
  const bytes = new Uint8Array(bars * BANDS.length * STEPS);
  for (let index = 0; index < bars; index += 1) {
    for (let step = 0; step < STEPS; step += 1) {
      const start = grid.firstDownbeatSeconds + (index + step / STEPS) * bar;
      const from = Math.min(level.peak.length, Math.floor(start * level.pointsPerSecond));
      const to = Math.min(level.peak.length, Math.max(from + 1, Math.floor((start + bar / STEPS) * level.pointsPerSecond)));
      BANDS.forEach((band, b) => {
        let sum = 0;
        for (let i = from; i < to; i += 1) sum += level[band][i]!;
        bytes[(index * BANDS.length + b) * STEPS + step] = Math.round(sum / Math.max(1, to - from));
      });
    }
  }
  return {
    grid: { bpm: grid.bpm, firstDownbeatSeconds: Number(grid.firstDownbeatSeconds.toFixed(5)), confidence: Number(grid.confidence.toFixed(3)) },
    drops: analysis.drops.map((drop) => Number(drop.toFixed(4))),
    durationSeconds: Number(analysis.waveform.durationSeconds.toFixed(3)),
    pointsPerSecond: level.pointsPerSecond,
    bars,
    bands: Buffer.from(bytes).toString('base64'),
  };
}

/** The Beat Grid a fixture was analysed with. */
export function fixtureGrid(fixture: MomentBands): BeatGrid {
  return { ...fixture.grid, beatsPerBar: 4, edited: false };
}

/** A Waveform rebuilt from a fixture: each point the level of the step it's in, so the detector reads the same steps. */
export function fixtureWaveform(fixture: MomentBands): Waveform {
  const grid = fixtureGrid(fixture);
  const bytes = new Uint8Array(Buffer.from(fixture.bands, 'base64'));
  const points = Math.ceil(fixture.durationSeconds * fixture.pointsPerSecond);
  const bar = barSeconds(grid);
  const level: WaveformLevel = { pointsPerSecond: fixture.pointsPerSecond, peak: new Uint8Array(points), low: new Uint8Array(points), mid: new Uint8Array(points), high: new Uint8Array(points) };
  for (let point = 0; point < points; point += 1) {
    const at = (point + 0.5) / fixture.pointsPerSecond;
    const index = Math.floor((at - grid.firstDownbeatSeconds) / bar);
    if (index < 0 || index >= fixture.bars) continue;
    const step = Math.min(STEPS - 1, Math.floor(((at - grid.firstDownbeatSeconds) / bar - index) * STEPS));
    BANDS.forEach((band, b) => {
      level[band][point] = bytes[(index * BANDS.length + b) * STEPS + step]!;
    });
  }
  return { durationSeconds: fixture.durationSeconds, levels: [level], overview: level };
}
