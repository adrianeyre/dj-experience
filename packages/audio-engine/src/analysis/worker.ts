/**
 * The analysis Web Worker (PRD §12.5, ADR-0009, ADR-0018): a thin wrapper that
 * analyses Tracks and hashes their files into TrackIds with
 * `crypto.subtle.digest`, posting each result back and transferring the
 * waveform buffers (ADR-0003, ADR-0025).
 *
 * Bundle it as its own module, for example with Vite's `?worker`.
 */
import { handleAnalysisRequest, type AnalysisRequest, type AnalysisResponse } from './runner.ts';

// The Worker's global scope, which TypeScript's DOM types don't describe.
declare const self: {
  addEventListener(type: 'message', listener: (event: MessageEvent<AnalysisRequest>) => void): void;
  postMessage(message: AnalysisResponse, transfer?: Transferable[]): void;
};

self.addEventListener('message', (event) => {
  void handleAnalysisRequest(event.data).then(({ response, transfer }) => {
    // A Worker's postMessage has no target origin, unlike window.postMessage.
    // oxlint-disable-next-line unicorn/require-post-message-target-origin
    self.postMessage(response, transfer);
  });
});
