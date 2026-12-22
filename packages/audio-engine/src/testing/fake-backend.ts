/**
 * A backend for tests that runs the real playhead kernel in-process with a
 * manual clock (ADR-0025). `advance()` renders audio block by block and
 * delivers the playhead's messages, as the worklet would.
 */
import type { AudioBackend, AudioInfo, BackendState, DecodedAudio, DeckVoice, MixerVoice, SamplerVoice } from '../backend.ts';
import type { RenderedSound } from '../sampler/synth.ts';
import type { EqBandCount } from '../mixer/eq.ts';
import { SILENT_LEVELS, type MixerLevels, type MixerParams } from '../mixer/state.ts';
import type { TimeStretcher } from '../dsp/key-lock.ts';
import { PlayheadKernel } from '../playhead/kernel.ts';
import type { FromPlayhead } from '../playhead/messages.ts';
import { DECK_IDS, type DeckId } from '../protocol.ts';

export const RENDER_QUANTUM = 128;

export interface FakeBackendOptions {
  sampleRate?: number;
  decode: (data: ArrayBuffer) => Promise<DecodedAudio>;
  /** Gives each Deck a time stretcher for key lock. */
  stretcher?: () => TimeStretcher;
  /** Keep rendered audio so tests can inspect it with `takeOutput`. */
  record?: boolean;
}

export interface FakeBackend extends AudioBackend {
  readonly started: boolean;
  /** Renders `seconds` of audio (rounded up to whole blocks) on both Decks. */
  advance(seconds: number): void;
  /** The audio a Deck rendered since the last call. */
  takeOutput(deck: DeckId): [Float32Array, Float32Array];
  kernel(deck: DeckId): PlayheadKernel;
  /** Simulates the browser suspending or resuming audio. */
  setState(state: BackendState): void;
  /** The EQ band count the Mixer was built with, once the engine has built it. */
  readonly mixerEqBands: EqBandCount | null;
  /** The parameters the engine last gave the Mixer, or null before it was built. */
  readonly mixerParams: MixerParams | null;
  /** Every sound the sampler has played, in order. */
  readonly samplerPlays: readonly SamplerPlay[];
  /** Sets what the Mixer's meters read. */
  setLevels(levels: MixerLevels): void;
}

/** A sound the sampler played: what, when on the audio clock, and how loud. */
export interface SamplerPlay {
  sound: RenderedSound;
  when: number;
  gain: number;
}

export function createFakeBackend({ sampleRate = 48_000, decode, stretcher, record = false }: FakeBackendOptions): FakeBackend {
  let started = false;
  let mixerEqBands: EqBandCount | null = null;
  let lastMixerParams: MixerParams | null = null;
  let levels: MixerLevels = SILENT_LEVELS;
  const samplerPlays: SamplerPlay[] = [];
  let frame = 0;
  const kernels = new Map<DeckId, PlayheadKernel>();
  const listeners = new Map<DeckId, (message: FromPlayhead) => void>();
  const recorded = new Map<DeckId, [number[], number[]]>();
  const stateListeners = new Set<(state: BackendState) => void>();
  const block = [new Float32Array(RENDER_QUANTUM), new Float32Array(RENDER_QUANTUM)];

  const kernelFor = (deck: DeckId) => {
    const kernel = kernels.get(deck);
    if (!kernel) throw new Error('The fake backend has not started');
    return kernel;
  };

  return {
    get started() {
      return started;
    },
    get mixerEqBands() {
      return mixerEqBands;
    },
    get mixerParams() {
      return lastMixerParams;
    },
    samplerPlays,
    sampler(): SamplerVoice {
      if (mixerEqBands === null) throw new Error('The Mixer has not been built');
      return { play: (sound, when, gain) => samplerPlays.push({ sound, when, gain }) };
    },
    setLevels(next) {
      levels = next;
    },
    mixer(eqBands): MixerVoice {
      if (!started) throw new Error('The fake backend has not started');
      mixerEqBands = eqBands;
      return {
        apply: (params) => {
          lastMixerParams = params;
        },
        levels: () => levels,
      };
    },
    start(): Promise<AudioInfo> {
      started = true;
      for (const deck of DECK_IDS) {
        const kernel = new PlayheadKernel({ sampleRate });
        if (stretcher) kernel.setStretcher(stretcher());
        kernels.set(deck, kernel);
        recorded.set(deck, [[], []]);
      }
      return Promise.resolve({ sampleRate, baseLatency: 0, outputLatency: 0 });
    },
    currentTime: () => frame / sampleRate,
    outputLatency: () => 0,
    decode,
    voice(deck): DeckVoice {
      const kernel = kernelFor(deck);
      return {
        post: (message) => kernel.handle(message),
        onMessage: (listener) => listeners.set(deck, listener),
      };
    },
    onStateChange(listener) {
      stateListeners.add(listener);
    },
    setState(state) {
      for (const listener of stateListeners) listener(state);
    },
    advance(seconds) {
      const blocks = Math.ceil((seconds * sampleRate) / RENDER_QUANTUM - 1e-9);
      for (let b = 0; b < blocks; b += 1) {
        const time = frame / sampleRate;
        for (const deck of DECK_IDS) {
          const messages = kernelFor(deck).process(block, RENDER_QUANTUM, time);
          if (record) {
            const [left, right] = recorded.get(deck)!;
            for (let i = 0; i < RENDER_QUANTUM; i += 1) {
              left.push(block[0]![i]!);
              right.push(block[1]![i]!);
            }
          }
          const listener = listeners.get(deck);
          if (listener) for (const message of messages) listener(message);
        }
        frame += RENDER_QUANTUM;
      }
    },
    takeOutput(deck) {
      const [left, right] = recorded.get(deck) ?? [[], []];
      recorded.set(deck, [[], []]);
      return [Float32Array.from(left), Float32Array.from(right)];
    },
    kernel: kernelFor,
  };
}
