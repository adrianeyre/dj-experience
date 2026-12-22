/**
 * The real backend: an AudioContext with one playhead AudioWorkletNode per
 * Deck (ADR-0007). Each Deck ends in its own output node, which feeds its
 * Channel on the Mixer; the Mixer's limited master output goes to the
 * speakers.
 */
import type { AudioBackend, AudioInfo, BackendState, DecodedAudio, DeckVoice, SamplerVoice } from './backend.ts';
import { createMixerGraph, type MixerGraph } from './mixer/graph.ts';
import type { FromPlayhead, ToPlayhead } from './playhead/messages.ts';
import { DECK_IDS, type DeckId } from './protocol.ts';
import type { FromCapture, ToCapture } from './recording/capture-processor.ts';
import { createWavWriter } from './recording/wav.ts';

/** The name the playhead worklet registers its processor under. */
export const PLAYHEAD_PROCESSOR_NAME = 'dj-playhead';
/** The name the WAV recorder's capture processor registers under, in the same worklet module (ADR-0026). */
export const PCM_CAPTURE_PROCESSOR_NAME = 'dj-pcm-capture';

/** A raw PCM capture of the master, for a WAV recording (ADR-0026). */
export interface PcmCapture {
  readonly sampleRate: number;
  /** Seconds captured so far. */
  seconds(): number;
  /** Stops capturing, and resolves with the WAV file. */
  stop(): Promise<Blob>;
}

export interface WebAudioBackendOptions {
  /** URL of the bundled playhead worklet module (`@dj-experience/audio-engine/worklet`). */
  workletUrl: string;
  /** Builds the context. Tests and the scratch spike use this to try other latency hints. */
  createContext?: () => AudioContext;
}

export interface WebAudioBackend extends AudioBackend {
  /** The playhead worklet module, for example to run it in an OfflineAudioContext. */
  readonly workletUrl: string;
  /** The context, once started. */
  readonly context: AudioContext | null;
  /** The node a Deck's audio leaves the playhead through, once started. */
  deckOutput(deck: DeckId): AudioNode;
  /** The Mixer's limited master output, once the engine has built the Mixer. */
  mixerOutput(): AudioNode;
  /** The Mixer's headphone output (master, or the Cue Mix while cueing), once the engine has built the Mixer. */
  headphonesOutput(): AudioNode;
  /**
   * Where the room's own sounds (the crowd and ambience) go, once the engine
   * has built the Mixer. They pick up the Venue's room effect and go to the
   * speakers, but never into the master or the cue (ADR-0035).
   */
  roomSoundsInput(): AudioNode;
  /**
   * The player's master volume, 0 to 1: one gain just before the speakers,
   * after everything else (the master, the cue and the room's own sounds). It
   * can be set before `start()`, and glides so it never clicks.
   */
  setOutputVolume(volume: number): void;
  /** The master volume last set. */
  outputVolume(): number;
  /**
   * The Mixer's master output as a MediaStream, once the Mixer is built, for
   * `MediaRecorder`: Set recordings and highlight clips (ADR-0026). Like the
   * master, it has no room effect, cue or crowd (ADR-0035).
   */
  masterStream(): MediaStream;
  /** Starts capturing the master as raw PCM in a worklet, for a lossless WAV recording (ADR-0026). */
  captureMasterPcm(): PcmCapture;
}

/** How quickly the master volume glides to a new value, in seconds (a time constant). */
const OUTPUT_VOLUME_SMOOTHING = 0.02;

/**
 * How long audio takes to reach the speakers, in seconds, or 0 where it isn't
 * safe to ask. Firefox on Linux asks PulseAudio the first time, and waits
 * holding a lock that a running audio callback may need, while that callback
 * holds the one PulseAudio needs. Neither lets go, and the page freezes: about
 * one start in 20 in our tests. The latency only lines the lights up with the
 * music, so there they run that little bit early instead.
 */
export function readOutputLatency(context: Pick<AudioContext, 'outputLatency'>, browser: { firefox: boolean; platform: string } = currentBrowser()): number {
  if (browser.firefox && browser.platform.startsWith('Linux')) return 0;
  return context.outputLatency ?? 0;
}

/** Told by a property only Firefox has, not the user agent, which people and tests change. */
const currentBrowser = () => ({ firefox: 'mozInnerScreenX' in globalThis, platform: globalThis.navigator?.platform ?? '' });

export function createWebAudioBackend({ workletUrl, createContext }: WebAudioBackendOptions): WebAudioBackend {
  let context: AudioContext | null = null;
  const voices = new Map<DeckId, DeckVoice>();
  const outputs = new Map<DeckId, GainNode>();
  let mixerGraph: MixerGraph | null = null;
  let volume = 1;
  let speakers: GainNode | null = null;
  let streamDestination: MediaStreamAudioDestinationNode | null = null;
  const stateListeners = new Set<(state: BackendState) => void>();
  // The main thread's `currentTime` only moves once per audio callback, which can be
  // 10 ms or more, so it's interpolated with the performance clock in between.
  let lastContextTime = -1;
  let lastSeenAt = 0;

  const ensureContext = () => {
    if (!context) throw new Error('The audio context has not started');
    return context;
  };

  return {
    workletUrl,
    get context() {
      return context;
    },
    start(): Promise<AudioInfo> {
      // Created and resumed before any await, so it happens inside the user gesture.
      const ctx = createContext ? createContext() : new AudioContext({ latencyHint: 'interactive' });
      context = ctx;
      const resumed = ctx.resume();
      ctx.addEventListener('statechange', () => {
        const state = ctx.state as string;
        const mapped: BackendState = state === 'running' ? 'running' : state === 'closed' ? 'closed' : state === 'interrupted' ? 'interrupted' : 'suspended';
        for (const listener of stateListeners) listener(mapped);
      });
      return (async () => {
        await ctx.audioWorklet.addModule(workletUrl);
        for (const deck of DECK_IDS) {
          const node = new AudioWorkletNode(ctx, PLAYHEAD_PROCESSOR_NAME, {
            numberOfInputs: 0,
            numberOfOutputs: 1,
            outputChannelCount: [2],
            processorOptions: { deck },
          });
          const output = ctx.createGain();
          // The Mixer connects each Deck onwards to the speakers (see `mixer()`).
          node.connect(output);
          outputs.set(deck, output);
          voices.set(deck, portVoice(node.port));
        }
        await resumed;
        return { sampleRate: ctx.sampleRate, baseLatency: ctx.baseLatency ?? 0, outputLatency: readOutputLatency(ctx) };
      })();
    },
    currentTime() {
      const ctx = ensureContext();
      const now = performance.now();
      if (ctx.currentTime !== lastContextTime) {
        lastContextTime = ctx.currentTime;
        lastSeenAt = now;
        return lastContextTime;
      }
      if (ctx.state !== 'running') return lastContextTime;
      // Never run more than one long callback (50 ms) past the clock.
      return lastContextTime + Math.min(0.05, (now - lastSeenAt) / 1000);
    },
    outputLatency() {
      return context ? readOutputLatency(context) : 0;
    },
    async decode(data: ArrayBuffer): Promise<DecodedAudio> {
      const buffer = await ensureContext().decodeAudioData(data);
      return {
        sampleRate: buffer.sampleRate,
        channels: Array.from({ length: Math.min(2, buffer.numberOfChannels) }, (_, channel) => buffer.getChannelData(channel).slice()),
      };
    },
    voice(deck) {
      const voice = voices.get(deck);
      if (!voice) throw new Error('The audio context has not started');
      return voice;
    },
    mixer(eqBands) {
      const ctx = ensureContext();
      if (mixerGraph) throw new Error('The Mixer has already been built');
      const graph = createMixerGraph(ctx, eqBands);
      for (const [deck, output] of outputs) output.connect(graph.input(deck));
      // One output device (ADR-0012): the player hears the headphone mix, which is the master unless a Channel is cued.
      // Both it and the room's own sounds reach the speakers through the master volume.
      speakers = ctx.createGain();
      speakers.gain.value = volume;
      speakers.connect(ctx.destination);
      graph.headphones.connect(speakers);
      graph.roomSoundsOutput.connect(speakers);
      mixerGraph = graph;
      return graph;
    },
    sampler(): SamplerVoice {
      const ctx = ensureContext();
      if (!mixerGraph) throw new Error('The Mixer has not been built');
      const input = mixerGraph.sampler;
      const buffers = new WeakMap<object, AudioBuffer>();
      return {
        play(sound, when, gain) {
          let buffer = buffers.get(sound);
          if (!buffer) {
            buffer = ctx.createBuffer(sound.channels.length, sound.channels[0]!.length, sound.sampleRate);
            sound.channels.forEach((samples, channel) => buffer!.copyToChannel(samples, channel));
            buffers.set(sound, buffer);
          }
          const source = ctx.createBufferSource();
          source.buffer = buffer;
          const level = ctx.createGain();
          level.gain.value = gain;
          source.connect(level).connect(input);
          source.addEventListener('ended', () => level.disconnect());
          source.start(Math.max(when, ctx.currentTime));
        },
      };
    },
    mixerOutput() {
      if (!mixerGraph) throw new Error('The Mixer has not been built');
      return mixerGraph.output;
    },
    headphonesOutput() {
      if (!mixerGraph) throw new Error('The Mixer has not been built');
      return mixerGraph.headphones;
    },
    roomSoundsInput() {
      if (!mixerGraph) throw new Error('The Mixer has not been built');
      return mixerGraph.roomSounds;
    },
    masterStream() {
      const ctx = ensureContext();
      if (!mixerGraph) throw new Error('The Mixer has not been built');
      if (!streamDestination) {
        streamDestination = ctx.createMediaStreamDestination();
        streamDestination.channelCount = 2;
        mixerGraph.output.connect(streamDestination);
      }
      return streamDestination.stream;
    },
    captureMasterPcm() {
      const ctx = ensureContext();
      if (!mixerGraph) throw new Error('The Mixer has not been built');
      const source = mixerGraph.output;
      const node = new AudioWorkletNode(ctx, PCM_CAPTURE_PROCESSOR_NAME, {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        outputChannelCount: [1],
        channelCount: 2,
        channelCountMode: 'explicit',
        channelInterpretation: 'speakers',
        processorOptions: { channelCount: 2 },
      });
      // Its output is silent, but connecting it to the destination keeps every browser running it.
      const silent = ctx.createGain();
      silent.gain.value = 0;
      source.connect(node);
      node.connect(silent).connect(ctx.destination);
      const writer = createWavWriter(ctx.sampleRate, 2);
      let finish: (() => void) | null = null;
      const done = new Promise<void>((resolve) => {
        finish = resolve;
      });
      node.port.addEventListener('message', (event: MessageEvent<FromCapture>) => {
        if (event.data.type === 'pcm') writer.append(event.data.channels);
        else finish?.();
      });
      node.port.start();
      let stopping: Promise<Blob> | null = null;
      return {
        sampleRate: ctx.sampleRate,
        seconds: () => writer.frames / ctx.sampleRate,
        stop() {
          stopping ??= (async () => {
            // A MessagePort has no target origin, unlike window.postMessage.
            // oxlint-disable-next-line unicorn/require-post-message-target-origin
            node.port.postMessage({ type: 'stop' } satisfies ToCapture);
            // A suspended context never answers, so don't wait for ever.
            await Promise.race([done, new Promise((resolve) => setTimeout(resolve, 2000))]);
            source.disconnect(node);
            node.disconnect();
            silent.disconnect();
            node.port.close();
            return writer.blob();
          })();
          return stopping;
        },
      };
    },
    deckOutput(deck) {
      const output = outputs.get(deck);
      if (!output) throw new Error('The audio context has not started');
      return output;
    },
    setOutputVolume(next) {
      volume = Number.isFinite(next) ? Math.min(1, Math.max(0, next)) : volume;
      if (speakers && context) speakers.gain.setTargetAtTime(volume, context.currentTime, OUTPUT_VOLUME_SMOOTHING);
    },
    outputVolume() {
      return volume;
    },
    onStateChange(listener) {
      stateListeners.add(listener);
    },
  };
}

function portVoice(port: MessagePort): DeckVoice {
  return {
    post(message: ToPlayhead, transfer: Transferable[] = []) {
      port.postMessage(message, transfer);
    },
    onMessage(listener) {
      port.addEventListener('message', (event: MessageEvent<FromPlayhead>) => listener(event.data));
      port.start();
    },
  };
}
