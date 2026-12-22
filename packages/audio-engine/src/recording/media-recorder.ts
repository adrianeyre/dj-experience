/**
 * A thin wrapper round `MediaRecorder`: start it on a stream, and stop it to
 * get the whole file as one Blob. Used for compressed Set recordings and for
 * highlight clips (ADR-0026).
 */

export interface StreamRecording {
  /** The type the browser is actually writing. */
  readonly mimeType: string;
  /** Stops recording, and resolves with everything recorded. */
  stop(): Promise<Blob>;
}

export interface RecordStreamOptions {
  mimeType: string;
  audioBitsPerSecond?: number;
  videoBitsPerSecond?: number;
  /** How often the recorder hands over what it has, in milliseconds, so a long recording isn't held in one piece until the end. */
  timeslice?: number;
}

export function recordStream(stream: MediaStream, { mimeType, audioBitsPerSecond, videoBitsPerSecond, timeslice = 1000 }: RecordStreamOptions): StreamRecording {
  const recorder = new MediaRecorder(stream, {
    mimeType,
    ...(audioBitsPerSecond ? { audioBitsPerSecond } : {}),
    ...(videoBitsPerSecond ? { videoBitsPerSecond } : {}),
  });
  const chunks: Blob[] = [];
  recorder.addEventListener('dataavailable', (event) => {
    if (event.data.size > 0) chunks.push(event.data);
  });
  const stopped = new Promise<Blob>((resolve, reject) => {
    recorder.addEventListener('stop', () => resolve(new Blob(chunks, { type: recorder.mimeType || mimeType })));
    recorder.addEventListener('error', (event) => reject((event as Event & { error?: unknown }).error ?? new Error('The recording failed')));
  });
  recorder.start(timeslice);
  return {
    get mimeType() {
      return recorder.mimeType || mimeType;
    },
    stop() {
      if (recorder.state !== 'inactive') recorder.stop();
      return stopped;
    },
  };
}
