/**
 * The playhead AudioWorklet (ADR-0007): a thin wrapper that feeds MessagePort
 * messages to the pure `PlayheadKernel` and posts its reports back (ADR-0003,
 * ADR-0025). Signalsmith Stretch's WebAssembly runs in here for key lock
 * (ADR-0008, ADR-0029), with no SharedArrayBuffer.
 *
 * Bundle it as its own module, for example with Vite's `?worker&url`.
 */
import { createStretchWasm } from 'signalsmith-stretch';
import { createSignalsmithStretcher } from '../dsp/signalsmith.ts';
import { PlayheadKernel } from './kernel.ts';
import type { ToPlayhead } from './messages.ts';
// The WAV recorder's capture processor shares this module, so the engine loads one worklet module (ADR-0026).
import { registerCaptureProcessor } from '../recording/capture-processor.ts';

// AudioWorkletGlobalScope globals, which TypeScript's DOM types don't describe.
declare const sampleRate: number;
declare const currentTime: number;
declare function registerProcessor(name: string, processor: new (options?: PlayheadProcessorOptions) => AudioWorkletProcessorLike): void;

export interface PlayheadProcessorOptions {
  processorOptions?: {
    /** Messages handled as the processor starts, before any arrive on the port. */
    messages?: ToPlayhead[];
  };
}
declare const AudioWorkletProcessor: new () => { readonly port: MessagePort };

interface AudioWorkletProcessorLike {
  readonly port: MessagePort;
  process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean;
}

/** Must match `PLAYHEAD_PROCESSOR_NAME` in web-audio-backend.ts. */
const PROCESSOR_NAME = 'dj-playhead';

class PlayheadProcessor extends AudioWorkletProcessor implements AudioWorkletProcessorLike {
  readonly #kernel = new PlayheadKernel({ sampleRate });

  constructor(options?: PlayheadProcessorOptions) {
    super();
    for (const message of options?.processorOptions?.messages ?? []) this.#kernel.handle(message);
    this.port.addEventListener('message', (event: MessageEvent<ToPlayhead>) => this.#kernel.handle(event.data));
    this.port.start();
    createStretchWasm().then(
      (module) => this.#kernel.setStretcher(createSignalsmithStretcher(module, 2, sampleRate)),
      () => this.#kernel.setStretcher(null),
    );
  }

  process(_inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    const output = outputs[0];
    if (!output || output.length === 0) return true;
    const messages = this.#kernel.process(output, output[0]!.length, currentTime);
    // A MessagePort has no target origin, unlike window.postMessage.
    // oxlint-disable-next-line unicorn/require-post-message-target-origin
    for (const message of messages) this.port.postMessage(message);
    return true;
  }
}

registerProcessor(PROCESSOR_NAME, PlayheadProcessor);
registerCaptureProcessor();
