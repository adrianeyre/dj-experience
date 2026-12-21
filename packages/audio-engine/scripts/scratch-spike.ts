/**
 * The scratch-feel spike (#13, ADR-0028). Renders a baby scratch and a forward
 * scratch through the playhead kernel, driven the way the UI drives it (jog
 * moves arriving at pointer-event rate), and compares each with a reference:
 * the same hand movement played back with no latency and no smoothing.
 *
 *   pnpm spike:scratch [--out <dir>]
 *
 * Prints how late and how far the playhead follows the hand for a few
 * tunings (errors and overshoot are in ms of audio, lag in ms of time), and
 * writes WAVs of each rendering next to its reference.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { encodeWav, loadFixture } from '../../../fixtures/src/index.ts';
import { readHermite } from '../src/dsp/interpolate.ts';
import { SCRATCH_TUNING, SECONDS_PER_REVOLUTION, type ScratchTuning } from '../src/dsp/jog.ts';
import { PlayheadKernel } from '../src/playhead/kernel.ts';

const SAMPLE_RATE = 48_000;
const BLOCK = 128;

const ease = (x: number) => 0.5 - 0.5 * Math.cos(Math.PI * x);

interface Gesture {
  name: string;
  seconds: number;
  /** Hand position in revolutions from where the hand first touched. */
  hand(t: number): number;
}

/** Four strokes of a quarter turn forward and back, each stroke 150 ms. */
const babyScratch: Gesture = {
  name: 'baby-scratch',
  seconds: 1.4,
  hand: (t) => (t < 0.1 ? 0 : t > 1.3 ? 0 : 0.125 * (1 - Math.cos((2 * Math.PI * (t - 0.1)) / 0.3))),
};

/** Four forward scratches: a quick 0.3-turn push in 100 ms, then a slower 200 ms return. */
/** One fast stroke, a third of a turn in 100 ms, then the hand stops dead and holds. */
const strokeAndStop: Gesture = {
  name: 'stroke-and-stop',
  seconds: 0.6,
  hand: (t) => (t < 0.1 ? 0 : t < 0.2 ? (0.33 * (t - 0.1)) / 0.1 : 0.33),
};

const forwardScratch: Gesture = {
  name: 'forward-scratch',
  seconds: 1.4,
  hand: (t) => {
    if (t < 0.1 || t > 1.3) return 0;
    const phase = (t - 0.1) % 0.3;
    return phase < 0.1 ? 0.3 * ease(phase / 0.1) : 0.3 * (1 - ease((phase - 0.1) / 0.2));
  },
};

interface Result {
  gesture: string;
  tuning: string;
  eventRate: number;
  rmsErrorMs: number;
  maxErrorMs: number;
  lagMs: number;
  overshootMs: number;
  output: Float32Array;
}

function render(samples: Float32Array, sourceRate: number, start: number, gesture: Gesture, tuning: Partial<ScratchTuning>, eventRate: number): { output: Float32Array; positions: Float64Array } {
  const kernel = new PlayheadKernel({ sampleRate: SAMPLE_RATE, scratchTuning: tuning });
  kernel.handle({ type: 'load', channels: [samples], sampleRate: sourceRate });
  kernel.handle({ type: 'seek', seconds: start });
  kernel.handle({ type: 'jogTouch', mode: 'scratch' });
  const blocks = Math.ceil((gesture.seconds * SAMPLE_RATE) / BLOCK);
  const output = new Float32Array(blocks * BLOCK);
  const positions = new Float64Array(blocks);
  const out = [new Float32Array(BLOCK), new Float32Array(BLOCK)];
  // Pointer events with a little deterministic jitter, as browsers deliver them.
  let nextEvent = 0;
  let eventIndex = 0;
  let sent = 0;
  for (let b = 0; b < blocks; b += 1) {
    const blockStart = (b * BLOCK) / SAMPLE_RATE;
    while (nextEvent <= blockStart) {
      const hand = gesture.hand(nextEvent);
      if (hand !== sent) kernel.handle({ type: 'jogMove', revolutions: hand - sent });
      sent = hand;
      eventIndex += 1;
      nextEvent = eventIndex / eventRate + 0.002 * Math.sin(eventIndex * 12.9898);
    }
    kernel.process(out, BLOCK, blockStart);
    output.set(out[0]!, b * BLOCK);
    positions[b] = kernel.positionSeconds;
  }
  return { output, positions };
}

function reference(samples: Float32Array, sourceRate: number, start: number, gesture: Gesture): { output: Float32Array; positions: Float64Array } {
  const blocks = Math.ceil((gesture.seconds * SAMPLE_RATE) / BLOCK);
  const output = new Float32Array(blocks * BLOCK);
  const positions = new Float64Array(blocks);
  for (let i = 0; i < output.length; i += 1) {
    const seconds = start + gesture.hand(i / SAMPLE_RATE) * SECONDS_PER_REVOLUTION;
    output[i] = readHermite(samples, seconds * sourceRate);
  }
  for (let b = 0; b < blocks; b += 1) positions[b] = start + gesture.hand(((b + 1) * BLOCK) / SAMPLE_RATE) * SECONDS_PER_REVOLUTION;
  return { output, positions };
}

/** Error between position traces, in ms of audio, and the delay that best lines them up. */
function compare(actual: Float64Array, expected: Float64Array): { rmsErrorMs: number; maxErrorMs: number; lagMs: number; overshootMs: number } {
  // How far the playhead ever runs past the furthest the hand went, either way.
  const handMax = Math.max(...expected);
  const handMin = Math.min(...expected);
  const overshootMs = Math.max(0, Math.max(...actual) - handMax, handMin - Math.min(...actual)) * 1000;
  let sum = 0;
  let max = 0;
  for (let i = 0; i < actual.length; i += 1) {
    const error = Math.abs(actual[i]! - expected[i]!) * 1000;
    sum += error * error;
    max = Math.max(max, error);
  }
  let bestLag = 0;
  let bestError = Infinity;
  for (let lag = 0; lag < 40; lag += 1) {
    let total = 0;
    for (let i = lag; i < actual.length; i += 1) total += (actual[i]! - expected[i - lag]!) ** 2;
    if (total < bestError) {
      bestError = total;
      bestLag = lag;
    }
  }
  return { rmsErrorMs: Math.sqrt(sum / actual.length), maxErrorMs: max, lagMs: (bestLag * BLOCK * 1000) / SAMPLE_RATE, overshootMs };
}

const { values } = parseArgs({ options: { out: { type: 'string', default: join(process.env['TMPDIR'] ?? '/tmp', 'scratch-spike') } } });
const outDir = values.out!;
await mkdir(outDir, { recursive: true });

// The loud section of the Drop fixture: dense enough to hear every movement.
const fixture = await loadFixture('drop-128');
const start = fixture.truth.drops[0]!.time + 1;

const tunings: Record<string, Partial<ScratchTuning>> = {
  'chase 6 ms': { followSeconds: 0.006, rateSmoothingSeconds: 0.0015, predictSeconds: 0 },
  'chase 12 ms': { followSeconds: 0.012, rateSmoothingSeconds: 0.003, predictSeconds: 0 },
  'chase 24 ms': { followSeconds: 0.024, rateSmoothingSeconds: 0.006, predictSeconds: 0 },
  'chase 12 ms + prediction (chosen)': { ...SCRATCH_TUNING },
  'chase 24 ms + prediction': { followSeconds: 0.024, rateSmoothingSeconds: 0.006, predictSeconds: SCRATCH_TUNING.predictSeconds },
};

const results: Result[] = [];
for (const gesture of [babyScratch, forwardScratch, strokeAndStop]) {
  const ref = reference(fixture.samples, fixture.sampleRate, start, gesture);
  await writeFile(join(outDir, `${gesture.name}-reference.wav`), encodeWav(ref.output, SAMPLE_RATE));
  for (const [name, tuning] of Object.entries(tunings)) {
    for (const eventRate of [60, 120]) {
      const { output, positions } = render(fixture.samples, fixture.sampleRate, start, gesture, tuning, eventRate);
      results.push({ gesture: gesture.name, tuning: name, eventRate, output, ...compare(positions, ref.positions) });
      await writeFile(join(outDir, `${gesture.name}-${name.replaceAll(/[^a-z0-9]+/g, '-')}-${eventRate}hz.wav`), encodeWav(output, SAMPLE_RATE));
    }
  }
}

console.log('| Gesture | Tuning | Input rate | Lag | RMS error | Max error | Overshoot |');
console.log('| --- | --- | --- | --- | --- | --- | --- |');
for (const r of results) {
  console.log(`| ${r.gesture} | ${r.tuning} | ${r.eventRate} Hz | ${r.lagMs.toFixed(1)} ms | ${r.rmsErrorMs.toFixed(1)} ms | ${r.maxErrorMs.toFixed(1)} ms | ${r.overshootMs.toFixed(1)} ms |`);
}
console.log(`\nWAVs written to ${outDir}`);
