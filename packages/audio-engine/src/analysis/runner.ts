/**
 * Where Track analysis runs. In the app it's a Web Worker, so analysing and
 * hashing never block playback or the UI (PRD §12.5); in tests it runs
 * in-process. Messages cross with transferred buffers, never
 * SharedArrayBuffer (ADR-0003).
 */
import { analyseTrack, type AnalysisInput } from './analyse.ts';
import { computeTrackId, type TrackId } from './track-id.ts';
import type { Analyser, TrackAnalysis } from './types.ts';

export interface AnalysisRunner {
  /** Analyses mono samples. The samples' buffer may be transferred away. */
  analyse(input: AnalysisInput): Promise<TrackAnalysis>;
  /**
   * Works out a file's TrackId, the SHA-256 of its bytes (ADR-0018). The
   * buffer may be transferred away. Without it the engine hashes on its own thread.
   */
  trackId?(bytes: ArrayBuffer): Promise<TrackId>;
  /** Gets ready ahead of the first Track, for example by starting the Worker. */
  prepare?(): void;
}

/** Main thread to the analysis Worker. */
export type AnalysisRequest = { id: number; kind: 'analyse'; samples: Float32Array; sampleRate: number } | { id: number; kind: 'trackId'; bytes: ArrayBuffer };

/** The analysis Worker to the main thread. */
export type AnalysisResponse =
  | { id: number; ok: true; analysis: TrackAnalysis }
  | { id: number; ok: true; trackId: TrackId }
  | { id: number; ok: false; message: string };

/** The parts of a `Worker` the runner uses. */
export interface WorkerLike {
  postMessage(message: AnalysisRequest, transfer: Transferable[]): void;
  addEventListener(type: 'message', listener: (event: MessageEvent<AnalysisResponse>) => void): void;
  addEventListener(type: 'error', listener: (event: Event) => void): void;
}

/**
 * What the analysis Worker does with one request: analyse samples, or hash a
 * file's bytes with `crypto.subtle.digest`. Returns the response and the
 * buffers to transfer with it.
 */
export async function handleAnalysisRequest(request: AnalysisRequest, analyser?: Analyser): Promise<{ response: AnalysisResponse; transfer: Transferable[] }> {
  const { id } = request;
  try {
    if (request.kind === 'trackId') return { response: { id, ok: true, trackId: await computeTrackId(request.bytes) }, transfer: [] };
    const analysis = analyseTrack({ samples: request.samples, sampleRate: request.sampleRate }, analyser);
    return { response: { id, ok: true, analysis }, transfer: analysisTransferables(analysis) };
  } catch (error) {
    return { response: { id, ok: false, message: error instanceof Error ? error.message : String(error) }, transfer: [] };
  }
}

/** Runs analysis on this thread, after the current task, for tests and tools. */
export function createInProcessAnalysisRunner(analyser?: Analyser): AnalysisRunner {
  return {
    analyse: (input) =>
      new Promise((resolve, reject) => {
        setTimeout(() => {
          try {
            resolve(analyseTrack(input, analyser));
          } catch (error) {
            reject(error instanceof Error ? error : new Error(String(error)));
          }
        }, 0);
      }),
    trackId: (bytes) => computeTrackId(bytes),
  };
}

/** Runs analysis and hashing in one Web Worker, created on first use. Requests queue in order. */
export function createWorkerAnalysisRunner(createWorker: () => WorkerLike): AnalysisRunner {
  let worker: WorkerLike | null = null;
  let nextId = 1;
  const pending = new Map<number, { resolve: (response: AnalysisResponse & { ok: true }) => void; reject: (error: Error) => void }>();

  const start = (): WorkerLike => {
    const created = createWorker();
    created.addEventListener('message', (event: MessageEvent<AnalysisResponse>) => {
      const response = event.data;
      const request = pending.get(response.id);
      if (!request) return;
      pending.delete(response.id);
      if (response.ok) request.resolve(response);
      else request.reject(new Error(response.message));
    });
    created.addEventListener('error', () => {
      // The Worker failed to load or crashed: fail what's waiting and start afresh next time.
      for (const request of pending.values()) request.reject(new Error('The analysis Worker stopped'));
      pending.clear();
      worker = null;
    });
    return created;
  };

  const ask = (message: AnalysisRequest, transfer: Transferable[]) => {
    worker ??= start();
    const target = worker;
    return new Promise<AnalysisResponse & { ok: true }>((resolve, reject) => {
      pending.set(message.id, { resolve, reject });
      target.postMessage(message, transfer);
    });
  };

  return {
    prepare() {
      worker ??= start();
    },
    async analyse({ samples, sampleRate }) {
      const response = await ask({ id: nextId++, kind: 'analyse', samples, sampleRate }, [samples.buffer]);
      if (!('analysis' in response)) throw new Error('The analysis Worker answered with no analysis');
      return response.analysis;
    },
    async trackId(bytes) {
      const response = await ask({ id: nextId++, kind: 'trackId', bytes }, [bytes]);
      if (!('trackId' in response)) throw new Error('The analysis Worker answered with no TrackId');
      return response.trackId;
    },
  };
}

/** The buffers in an analysis that can be transferred rather than copied. */
export function analysisTransferables(analysis: TrackAnalysis): Transferable[] {
  const { levels, overview } = analysis.waveform;
  return [...levels, overview].flatMap((level) => [level.peak.buffer, level.low.buffer, level.mid.buffer, level.high.buffer]);
}
