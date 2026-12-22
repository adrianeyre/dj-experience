/**
 * The PCM capture AudioWorklet (ADR-0026): it copies what it hears on its
 * input and posts it to the main thread in blocks, for a WAV recording. It
 * registers in the same module as the playhead, so the engine loads one
 * worklet module (`registerCaptureProcessor`). Messages go over the node's MessagePort (ADR-0003).
 */

// AudioWorkletGlobalScope globals, which TypeScript's DOM types don't describe.
declare function registerProcessor(name: string, processor: new (options?: CaptureProcessorOptions) => CaptureProcessorLike): void;
declare const AudioWorkletProcessor: new () => { readonly port: MessagePort };

interface CaptureProcessorLike {
  readonly port: MessagePort;
  process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean;
}

interface CaptureProcessorOptions {
  processorOptions?: { channelCount?: number; blockFrames?: number };
}

/** Must match `PCM_CAPTURE_PROCESSOR_NAME` in web-audio-backend.ts. */
const PROCESSOR_NAME = 'dj-pcm-capture';

/** A block of captured PCM, one array per channel. */
export interface CaptureBlock {
  type: 'pcm';
  channels: Float32Array[];
}

/** The capture has stopped, and every block before this one has been posted. */
export interface CaptureDone {
  type: 'done';
}

export type FromCapture = CaptureBlock | CaptureDone;
export type ToCapture = { type: 'stop' };

class CaptureProcessor extends AudioWorkletProcessor implements CaptureProcessorLike {
  readonly #channelCount: number;
  readonly #blockFrames: number;
  #buffers: Float32Array[];
  #filled = 0;
  #stopped = false;

  constructor(options?: CaptureProcessorOptions) {
    super();
    this.#channelCount = options?.processorOptions?.channelCount ?? 2;
    // About 93 ms at 44.1 kHz: few enough messages, small enough blocks.
    this.#blockFrames = options?.processorOptions?.blockFrames ?? 4096;
    this.#buffers = this.#fresh();
    this.port.addEventListener('message', (event: MessageEvent<ToCapture>) => {
      if (event.data.type !== 'stop' || this.#stopped) return;
      this.#stopped = true;
      this.#flush();
      this.#post({ type: 'done' });
    });
    this.port.start();
  }

  #fresh(): Float32Array[] {
    return Array.from({ length: this.#channelCount }, () => new Float32Array(this.#blockFrames));
  }

  #post(message: FromCapture, transfer: Transferable[] = []): void {
    // A MessagePort has no target origin, unlike window.postMessage.
    // oxlint-disable-next-line unicorn/require-post-message-target-origin
    this.port.postMessage(message, transfer);
  }

  #flush(): void {
    if (this.#filled === 0) return;
    const channels = this.#buffers.map((buffer) => buffer.slice(0, this.#filled));
    this.#post({ type: 'pcm', channels }, channels.map((channel) => channel.buffer));
    this.#buffers = this.#fresh();
    this.#filled = 0;
  }

  process(inputs: Float32Array[][]): boolean {
    if (this.#stopped) return false;
    const input = inputs[0] ?? [];
    // With nothing connected the input is empty: that's silence, and it still takes time.
    const frames = input[0]?.length ?? 128;
    let offset = 0;
    while (offset < frames) {
      const count = Math.min(frames - offset, this.#blockFrames - this.#filled);
      for (let channel = 0; channel < this.#channelCount; channel += 1) {
        // A mono input goes to both ears.
        const samples = input[channel] ?? input[0];
        if (samples) this.#buffers[channel]!.set(samples.subarray(offset, offset + count), this.#filled);
      }
      this.#filled += count;
      offset += count;
      if (this.#filled === this.#blockFrames) this.#flush();
    }
    return true;
  }
}

/** Registers the processor. Call it from the worklet module, once. */
export function registerCaptureProcessor(): void {
  registerProcessor(PROCESSOR_NAME, CaptureProcessor);
}
