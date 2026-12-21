import { createEngine, createWebAudioBackend, createWorkerAnalysisRunner, type Engine, type WebAudioBackend } from '@dj-experience/audio-engine';
// Vite bundles the analysis Worker as its own module (PRD §12.5); the linter can't see that module either.
// oxlint-disable-next-line import/default
import AnalysisWorker from '@dj-experience/audio-engine/analysis-worker?worker';
// Vite bundles the worklet with its dependencies and gives back its URL; the linter can't see that module.
// oxlint-disable-next-line import/default
import playheadWorkletUrl from '@dj-experience/audio-engine/worklet?worker&url';
import { applyBoothToEngine } from './gear/engine-capabilities.ts';
import { boothLoad } from './gear/load.ts';
import { connectLibrary } from './library/connect.ts';
import { library } from './library/library.ts';
import { lookUpSavedDetailsWith } from './set-tracks.ts';

declare global {
  interface Window {
    /** The app's engine, for the browser test suite and debugging in the console. */
    djEngine?: Engine;
    /** The Web Audio backend, so browser tests can listen to a Deck's output. */
    djBackend?: WebAudioBackend;
  }
}

/**
 * The app's one engine. Creating it starts no audio: the AudioContext is only
 * created and resumed by "Start the night" (PRD §4.8).
 */
export const backend = createWebAudioBackend({ workletUrl: playheadWorkletUrl });
// Track analysis and hashing run in a Web Worker, so they never hold up playback or the UI.
// Analysis is cached in the Library by TrackId, so a Track loaded before isn't analysed again (ADR-0018).
// The Mixer Model's capability flags configure the engine's Mixer (ADR-0011).
export const engine = createEngine({
  backend,
  analysis: createWorkerAnalysisRunner(() => new AnalysisWorker({ name: 'Track analysis' })),
  cache: library.analysisCache,
  mixer: { eqBands: boothLoad.ok ? boothLoad.gear.mixer.capabilities.eqBands : 3 },
});

// The starting Booth's gear is in force from the start; the 3D Booth sends any change of gear.
if (boothLoad.ok) applyBoothToEngine(engine, boothLoad.gear);

// Each Track loaded through the app's pickers joins the Library, and its saved Genre and Key come back with it.
connectLibrary(engine);
lookUpSavedDetailsWith((trackId) => library.get(trackId));

window.djEngine = engine;
window.djBackend = backend;

engine.subscribe((event) => {
  // Logged for the scratch-feel spike, which compares latency across browsers (#13).
  if (event.type === 'EngineStarted') {
    console.info(`Audio started: ${event.sampleRate} Hz, baseLatency ${(event.baseLatency * 1000).toFixed(1)} ms, outputLatency ${(event.outputLatency * 1000).toFixed(1)} ms`);
  }
});
