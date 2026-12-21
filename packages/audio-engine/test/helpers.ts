import { decodeWav, encodeWav, loadFixture } from '#fixtures';
import { createStretchWasm } from 'signalsmith-stretch';
import type { DecodedAudio } from '../src/backend.ts';
import { createSignalsmithStretcher } from '../src/dsp/signalsmith.ts';
import type { TimeStretcher } from '../src/dsp/key-lock.ts';
import { createEngine, type Engine } from '../src/engine.ts';
import type { EngineEvent } from '../src/protocol.ts';
import type { Repeater } from '../src/sampler/runtime.ts';
import { createFakeBackend, type FakeBackend } from '../src/testing/fake-backend.ts';

export const SAMPLE_RATE = 48_000;

/** Decodes WAV bytes the way the fake backend's "browser" would. Anything else is rejected, like decodeAudioData. */
export async function decodeWavBytes(data: ArrayBuffer): Promise<DecodedAudio> {
  const { sampleRate, samples } = decodeWav(new Uint8Array(data));
  return { sampleRate, channels: [samples] };
}

export async function fixtureFile(name: string): Promise<{ file: Blob; fileName: string; truth: Awaited<ReturnType<typeof loadFixture>>['truth'] }> {
  const fixture = await loadFixture(name);
  return { file: new Blob([fixture.wav as Uint8Array<ArrayBuffer>], { type: 'audio/wav' }), fileName: `${name}.wav`, truth: fixture.truth };
}

export function wavBlob(samples: ArrayLike<number>, sampleRate: number): Blob {
  return new Blob([encodeWav(samples, sampleRate) as Uint8Array<ArrayBuffer>], { type: 'audio/wav' });
}

let wasm: Awaited<ReturnType<typeof createStretchWasm>>[] = [];

/** A real Signalsmith stretcher, running the same WebAssembly as the worklet. */
export async function realStretcher(sampleRate = SAMPLE_RATE): Promise<TimeStretcher> {
  const module = await createStretchWasm();
  wasm.push(module);
  return createSignalsmithStretcher(module, 2, sampleRate);
}

/** Lets pending promises (file reads, decoding) settle. */
export async function settle(): Promise<void> {
  for (let i = 0; i < 10; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
}

export interface TestEngine {
  engine: Engine;
  backend: FakeBackend;
  events: EngineEvent[];
  /** Lets pending promises (file reads, decoding) settle. */
  settle(): Promise<void>;
}

export async function startTestEngine(options: { record?: boolean; stretchers?: TimeStretcher[]; repeat?: Repeater } = {}): Promise<TestEngine> {
  const stretchers = [...(options.stretchers ?? [])];
  const backend = createFakeBackend({
    sampleRate: SAMPLE_RATE,
    decode: decodeWavBytes,
    record: options.record ?? false,
    ...(options.stretchers ? { stretcher: () => stretchers.shift()! } : {}),
  });
  const engine = createEngine({ backend, ...(options.repeat ? { repeat: options.repeat } : {}) });
  const events: EngineEvent[] = [];
  engine.subscribe((event) => events.push(event));
  engine.send({ type: 'engine.start' });
  await settle();
  return { engine, backend, events, settle };
}

/** Loads a fixture onto a Deck and renders one block so the playhead takes it. */
export async function loadFixtureOnto(test: TestEngine, deck: 'left' | 'right', name: string) {
  const fixture = await fixtureFile(name);
  test.engine.send({ type: 'deck.load', deck, file: fixture.file, fileName: fixture.fileName });
  await test.settle();
  test.backend.advance(0.01);
  return fixture;
}

/** Sample indices where a clicky signal starts: the first sample above `threshold` after at least `gapSeconds` of quiet. */
export function onsets(samples: Float32Array, sampleRate: number, threshold = 0.2, gapSeconds = 0.15): number[] {
  const found: number[] = [];
  let lastLoud = -Infinity;
  for (let i = 0; i < samples.length; i += 1) {
    if (Math.abs(samples[i]!) > threshold) {
      if (i - lastLoud > gapSeconds * sampleRate) found.push(i);
      lastLoud = i;
    }
  }
  return found;
}

/** Estimates a pure tone's frequency from upward zero crossings. */
export function toneFrequency(samples: Float32Array, sampleRate: number): number {
  const crossings: number[] = [];
  for (let i = 1; i < samples.length; i += 1) {
    const a = samples[i - 1]!;
    const b = samples[i]!;
    if (a <= 0 && b > 0) crossings.push(i - 1 + a / (a - b));
  }
  if (crossings.length < 2) return 0;
  return ((crossings.length - 1) * sampleRate) / (crossings.at(-1)! - crossings[0]!);
}

/** The largest jump between neighbouring samples: clicks show up as outliers. */
export function largestStep(samples: Float32Array, from = 0, to = samples.length): number {
  let largest = 0;
  for (let i = Math.max(1, from); i < to; i += 1) largest = Math.max(largest, Math.abs(samples[i]! - samples[i - 1]!));
  return largest;
}

export function sine(frequency: number, seconds: number, sampleRate: number, amplitude = 0.5): Float32Array {
  return Float32Array.from({ length: Math.round(seconds * sampleRate) }, (_, i) => amplitude * Math.sin((2 * Math.PI * frequency * i) / sampleRate));
}
