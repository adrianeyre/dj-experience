/** Types for the parts of `signalsmith-stretch` we use, including our patched export (ADR-0029). */
declare module 'signalsmith-stretch' {
  import type { StretchWasmModule } from '../dsp/signalsmith.ts';

  /** Instantiates the Stretch WebAssembly module. Added by patches/signalsmith-stretch@1.3.2.patch. */
  export function createStretchWasm(): Promise<StretchWasmModule>;
}
