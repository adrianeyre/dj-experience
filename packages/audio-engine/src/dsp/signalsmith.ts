/**
 * Adapts Signalsmith Stretch's WebAssembly module to the `TimeStretcher`
 * interface (ADR-0008, ADR-0029). The module is the one the npm package builds,
 * exposed by our patch, and runs inside our own playhead worklet. It needs no
 * SharedArrayBuffer.
 */
// oxlint-disable no-underscore-dangle -- Emscripten names its exports with a leading underscore.
import type { TimeStretcher } from './key-lock.ts';

/** The parts of the Emscripten module we call. */
export interface StretchWasmModule {
  HEAP8: Int8Array;
  _main(): void;
  _presetDefault(channels: number, sampleRate: number): void;
  _inputLatency(): number;
  _outputLatency(): number;
  _setBuffers(channels: number, length: number): number;
  _setTransposeSemitones(semitones: number, tonalityLimit: number): void;
  _seek(inputSamples: number, playbackRate: number): void;
  _process(inputSamples: number, outputSamples: number): void;
}

export function createSignalsmithStretcher(module: StretchWasmModule, channels: number, sampleRate: number): TimeStretcher {
  module._main();
  module._presetDefault(channels, sampleRate);
  module._setTransposeSemitones(0, 8000 / sampleRate);
  const inputLatency = module._inputLatency();
  const outputLatency = module._outputLatency();
  // One window covers both latencies, so the stretcher can seek smoothly every block.
  const windowLength = inputLatency + outputLatency;
  const pointer = module._setBuffers(channels, windowLength);
  const bytes = windowLength * Float32Array.BYTES_PER_ELEMENT;
  const inputOffset = (channel: number) => pointer + bytes * channel;
  const outputOffset = (channel: number) => pointer + bytes * (channel + channels);
  // Views are rebuilt on every call because the WASM memory may be replaced if it grows.
  const view = (offset: number, length: number) => new Float32Array(module.HEAP8.buffer, offset, length);

  return {
    channels,
    inputLatency,
    outputLatency,
    windowLength,
    inputWindow: (channel) => view(inputOffset(channel), windowLength),
    render(rate, frames) {
      module._seek(windowLength, rate);
      module._process(0, frames);
      return Array.from({ length: channels }, (_, channel) => view(outputOffset(channel), frames));
    },
  };
}
