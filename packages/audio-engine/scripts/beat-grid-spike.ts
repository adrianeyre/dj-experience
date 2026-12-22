/**
 * The Beat Grid accuracy spike (#30, ADR-0009). Runs the detector on every
 * synthetic fixture and on a folder of real Tracks, and prints how close it
 * gets to the truth and how long it takes.
 *
 *   pnpm spike:beat-grid [--tracks <dir>] [--plots <dir>] [--only <prefix>]
 *
 * `<dir>` holds 22.05 kHz mono 16-bit WAVs and a `truth.json`: an array of
 * `{ file, bpm, firstDownbeatSeconds?, title?, genre? }`. Real Tracks aren't
 * committed: their licences don't all allow it, and they're large. With
 * `--plots`, each Track gets a PNG of its first bars, low band in pink and
 * everything else in blue, with the detected beats (thin lines) and downbeats
 * (thick lines) drawn over it, for checking grids by eye.
 *
 * Thresholds from the issue: BPM within ±0.1 on at least 90% of constant-tempo
 * Tracks, first downbeat within ±10 ms on at least 80%, low confidence on the
 * drifting and swung fixtures, and under 3 s for a 6-minute Track.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { deflateSync } from 'node:zlib';
import { decodeWav, listFixtures, loadFixture } from '../../../fixtures/src/index.ts';
import { analyseTrack, analysisInput } from '../src/analysis/analyse.ts';
import { barSeconds, beatsBetween } from '../src/analysis/beat-grid.ts';
import { lowPass } from '../src/analysis/filters.ts';
import { LOW_CONFIDENCE, type BeatGrid } from '../src/analysis/types.ts';

const BPM_TOLERANCE = 0.1;
const DOWNBEAT_TOLERANCE = 0.01;

interface Truth {
  file: string;
  bpm: number;
  firstDownbeatSeconds?: number;
  title?: string;
  genre?: string;
}

interface Row {
  name: string;
  truthBpm: number;
  bpm: number | null;
  confidence: number;
  downbeatError: number | null;
  drops: number;
  milliseconds: number;
  octaveError: boolean;
}

const { values: args } = parseArgs({ options: { tracks: { type: 'string' }, plots: { type: 'string' }, only: { type: 'string' } } });

function circularDistance(a: number, b: number, period: number): number {
  const difference = (((a - b) % period) + period) % period;
  return Math.min(difference, period - difference);
}

function analyseTimed(samples: Float32Array, sampleRate: number) {
  const started = performance.now();
  const analysis = analyseTrack({ samples, sampleRate });
  return { analysis, milliseconds: performance.now() - started };
}

function row(name: string, truthBpm: number, truthDownbeat: number | undefined, grid: BeatGrid | null, drops: number, milliseconds: number): Row {
  const bpm = grid?.bpm ?? null;
  const octaveError = bpm !== null && [0.5, 2].some((factor) => Math.abs(bpm - truthBpm * factor) <= BPM_TOLERANCE);
  const downbeatError =
    grid && truthDownbeat !== undefined && Math.abs(grid.bpm - truthBpm) <= BPM_TOLERANCE
      ? circularDistance(grid.firstDownbeatSeconds, truthDownbeat, barSeconds(grid))
      : null;
  return { name, truthBpm, bpm, confidence: grid?.confidence ?? 0, downbeatError, drops, milliseconds, octaveError };
}

function print(rows: Row[]): void {
  console.log(`${'Track'.padEnd(34)} ${'truth'.padStart(6)} ${'found'.padStart(8)} ${'error'.padStart(7)} ${'conf'.padStart(5)} ${'db ms'.padStart(6)} ${'drops'.padStart(5)} ${'ms'.padStart(6)}`);
  for (const r of rows) {
    const error = r.bpm === null ? 'none' : (r.bpm - r.truthBpm).toFixed(3);
    const flag = r.bpm !== null && Math.abs(r.bpm - r.truthBpm) <= BPM_TOLERANCE ? ' ' : r.octaveError ? '½' : '✗';
    console.log(
      `${r.name.slice(0, 34).padEnd(34)} ${r.truthBpm.toFixed(1).padStart(6)} ${(r.bpm?.toFixed(3) ?? '—').padStart(8)} ${error.padStart(7)}${flag}${r.confidence.toFixed(2).padStart(5)} ${(r.downbeatError === null ? '' : (r.downbeatError * 1000).toFixed(1)).padStart(6)} ${String(r.drops).padStart(5)} ${r.milliseconds.toFixed(0).padStart(6)}`,
    );
  }
}

function summarise(label: string, rows: Row[]): void {
  const withinBpm = rows.filter((r) => r.bpm !== null && Math.abs(r.bpm - r.truthBpm) <= BPM_TOLERANCE).length;
  const octave = rows.filter((r) => r.octaveError).length;
  const checked = rows.filter((r) => r.downbeatError !== null || r.bpm === null);
  const downbeats = rows.filter((r) => r.downbeatError !== null && r.downbeatError <= DOWNBEAT_TOLERANCE).length;
  const confident = rows.filter((r) => r.confidence >= LOW_CONFIDENCE).length;
  console.log(
    `\n${label}: BPM within ±${BPM_TOLERANCE} on ${withinBpm}/${rows.length} (${pct(withinBpm, rows.length)}), half or double on ${octave}; ` +
      `first downbeat within ±${DOWNBEAT_TOLERANCE * 1000} ms on ${downbeats}/${checked.length} with a checked downbeat (${pct(downbeats, checked.length)}); ` +
      `confidence ≥ ${LOW_CONFIDENCE} on ${confident}/${rows.length}.`,
  );
}

const pct = (part: number, whole: number) => (whole ? `${Math.round((100 * part) / whole)}%` : 'n/a');

/** A PNG of the first `seconds` of a Track with its Beat Grid drawn over it. */
function plot(samples: Float32Array, sampleRate: number, grid: BeatGrid | null, fromSeconds: number, seconds: number): Uint8Array {
  const width = 1600;
  const height = 240;
  const pixels = new Uint8Array(width * height * 3).fill(18);
  const low = lowPass(samples, sampleRate, 200);
  const set = (x: number, y: number, [r, g, b]: [number, number, number]) => {
    if (x < 0 || x >= width || y < 0 || y >= height) return;
    const i = (y * width + x) * 3;
    pixels[i] = r;
    pixels[i + 1] = g;
    pixels[i + 2] = b;
  };
  let peak = 1e-9;
  const from = Math.floor(fromSeconds * sampleRate);
  const to = Math.min(samples.length, from + Math.floor(seconds * sampleRate));
  for (let i = from; i < to; i += 1) peak = Math.max(peak, Math.abs(samples[i]!));
  for (let x = 0; x < width; x += 1) {
    const a = from + Math.floor(((to - from) * x) / width);
    const b = from + Math.floor(((to - from) * (x + 1)) / width);
    let high = 0;
    let bass = 0;
    for (let i = a; i < b; i += 1) {
      high = Math.max(high, Math.abs(samples[i]! - low[i]!));
      bass = Math.max(bass, Math.abs(low[i]!));
    }
    const hy = Math.round((high / peak) * (height / 2 - 4));
    const by = Math.round((bass / peak) * (height / 2 - 4));
    for (let y = 0; y < hy; y += 1) set(x, height / 2 - 1 - y, [90, 170, 255]);
    for (let y = 0; y < by; y += 1) set(x, height / 2 + y, [255, 80, 140]);
  }
  if (grid) {
    for (const beat of beatsBetween(grid, fromSeconds, fromSeconds + seconds)) {
      const x = Math.round(((beat.seconds - fromSeconds) / seconds) * width);
      for (let y = 0; y < height; y += 1) {
        set(x, y, beat.downbeat ? [255, 230, 80] : [200, 200, 200]);
        if (beat.downbeat) set(x + 1, y, [255, 230, 80]);
      }
    }
  }
  return encodePng(pixels, width, height);
}

function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  out.set(new TextEncoder().encode(type), 4);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

function encodePng(rgb: Uint8Array, width: number, height: number): Uint8Array {
  const raw = new Uint8Array((width * 3 + 1) * height);
  for (let y = 0; y < height; y += 1) raw.set(rgb.subarray(y * width * 3, (y + 1) * width * 3), y * (width * 3 + 1) + 1);
  const header = new Uint8Array(13);
  const view = new DataView(header.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  header.set([8, 2, 0, 0, 0], 8);
  const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), pngChunk('IHDR', header), pngChunk('IDAT', deflateSync(raw)), pngChunk('IEND', new Uint8Array())];
  const png = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    png.set(part, offset);
    offset += part.length;
  }
  return png;
}

function crc32(bytes: Uint8Array): number {
  let crc = -1;
  for (const byte of bytes) {
    crc ^= byte;
    for (let k = 0; k < 8; k += 1) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return (crc ^ -1) >>> 0;
}

// Fixtures.
const fixtureRows: Row[] = [];
for (const name of await listFixtures()) {
  const { samples, sampleRate, truth } = await loadFixture(name);
  const { analysis, milliseconds } = analyseTimed(samples, sampleRate);
  fixtureRows.push(row(name, truth.bpm, truth.firstDownbeatSeconds, analysis.beatGrid, analysis.drops.length, milliseconds));
}
console.log('Synthetic fixtures\n');
print(fixtureRows);
const constantFixtures = fixtureRows.filter((r) => !r.name.startsWith('drift') && !r.name.startsWith('swing'));
summarise('Constant-tempo fixtures', constantFixtures);
for (const fixture of fixtureRows.filter((r) => r.name.startsWith('drift') || r.name.startsWith('swing'))) {
  console.log(`${fixture.name}: confidence ${fixture.confidence.toFixed(2)} (${fixture.confidence < LOW_CONFIDENCE ? 'low, as it should be' : 'NOT low'})`);
}

// Real Tracks.
if (args.tracks) {
  const truths = (JSON.parse(await readFile(join(args.tracks, 'truth.json'), 'utf8')) as Truth[]).filter((t) => !args.only || t.file.startsWith(args.only));
  const rows: Row[] = [];
  if (args.plots) await mkdir(args.plots, { recursive: true });
  let longest: { samples: Float32Array; sampleRate: number } | null = null;
  for (const truth of truths) {
    const { samples, sampleRate } = decodeWav(new Uint8Array(await readFile(join(args.tracks, truth.file))));
    const { analysis, milliseconds } = analyseTimed(samples, sampleRate);
    rows.push(row(truth.file.replace(/\.wav$/, ''), truth.bpm, truth.firstDownbeatSeconds, analysis.beatGrid, analysis.drops.length, milliseconds));
    if (!longest || samples.length > longest.samples.length) longest = { samples, sampleRate };
    if (args.plots) {
      const start = analysis.beatGrid ? analysis.beatGrid.firstDownbeatSeconds : 0;
      await writeFile(join(args.plots, truth.file.replace(/\.wav$/, '-start.png')), plot(samples, sampleRate, analysis.beatGrid, Math.max(0, start - 0.5), 12));
      const middle = samples.length / sampleRate / 2;
      await writeFile(join(args.plots, truth.file.replace(/\.wav$/, '-middle.png')), plot(samples, sampleRate, analysis.beatGrid, middle, 4));
    }
  }
  console.log('\nReal Tracks\n');
  print(rows);
  summarise('Real Tracks', rows);

  // Runtime for a 6-minute Track: the longest Track, repeated to 6 minutes at 48 kHz stereo, through the whole analysis path.
  if (longest) {
    const length = 6 * 60 * 48_000;
    const channel = new Float32Array(length);
    for (let i = 0; i < length; i += 1) channel[i] = longest.samples[Math.floor((i * longest.sampleRate) / 48_000) % longest.samples.length]!;
    const started = performance.now();
    const input = analysisInput([channel, channel], 48_000);
    const mixdown = performance.now() - started;
    const { milliseconds } = analyseTimed(input.samples, input.sampleRate);
    console.log(`\nA 6-minute 48 kHz stereo Track: mixdown ${mixdown.toFixed(0)} ms on the main thread, analysis ${milliseconds.toFixed(0)} ms in the Worker.`);
  }
}
