/**
 * The seam between the engine and Web Audio. The engine only talks to a
 * backend, so tests swap in a fake one that runs the playhead kernel directly
 * (ADR-0025).
 */
import type { EqBandCount } from './mixer/eq.ts';
import type { MixerLevels, MixerParams } from './mixer/state.ts';
import type { DeckId } from './protocol.ts';
import type { RenderedSound } from './sampler/synth.ts';
import type { FromPlayhead, ToPlayhead } from './playhead/messages.ts';

export interface DecodedAudio {
  sampleRate: number;
  channels: Float32Array[];
}

export interface AudioInfo {
  sampleRate: number;
  baseLatency: number;
  outputLatency: number;
}

/** A Deck's playhead worklet, seen from the main thread. */
export interface DeckVoice {
  post(message: ToPlayhead, transfer?: Transferable[]): void;
  onMessage(listener: (message: FromPlayhead) => void): void;
}

/** The Mixer's audio graph, seen from the main thread. */
export interface MixerVoice {
  /** Moves every Mixer control to these values (smoothly, so nothing clicks). */
  apply(params: MixerParams): void;
  /** The latest meter readings. */
  levels(): MixerLevels;
}

/** The sampler's way into the Mixer: the sample pads, the Drum Machine and the MC all join the master bus (ADR-0049). */
export interface SamplerVoice {
  /** Plays a sound at `when` on the audio clock (at once if that has passed), at `gain`. The same sound object is reused, so a backend can keep what it made from it. */
  play(sound: RenderedSound, when: number, gain: number): void;
}

export type BackendState = 'running' | 'suspended' | 'interrupted' | 'closed';

export interface AudioBackend {
  /**
   * Creates and resumes the audio context. Call it synchronously from a user
   * gesture, because browsers only let audio start from one (PRD §4.8).
   */
  start(): Promise<AudioInfo>;
  /** The audio clock, in seconds. */
  currentTime(): number;
  /** The browser's latest output latency estimate, in seconds. */
  outputLatency(): number;
  decode(data: ArrayBuffer): Promise<DecodedAudio>;
  voice(deck: DeckId): DeckVoice;
  /**
   * Builds the Mixer between the Decks and the speakers, once, after `start()`.
   * Until then the Decks are not connected to the output.
   */
  mixer(eqBands: EqBandCount): MixerVoice;
  /** The sampler's voice, once the Mixer is built. */
  sampler(): SamplerVoice;
  onStateChange(listener: (state: BackendState) => void): void;
}
