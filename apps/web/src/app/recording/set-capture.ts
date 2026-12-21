/**
 * Recording a Set and keeping Highlight Clips (PRD §8.6, §11, ADR-0026,
 * ADR-0050).
 *
 * A Set Recording captures the master: with `MediaRecorder` in the browser's
 * own compressed format by default, or as lossless WAV from a worklet. It
 * stops when the player stops it or the Set ends, and comes with a Tracklist
 * of the Tracks that led the master while it ran.
 *
 * Highlight Clips run on their own through a Set, while the setting is on: a
 * Drop landing at high Crowd Energy keeps the last few seconds of the 3D view
 * and the master as a clip.
 *
 * Everything stays in memory in this tab until the player downloads it, from
 * the HUD or the Set Summary. Nothing is uploaded. A new Set starts with an
 * empty list.
 */
import { AUDIO_MIME_TYPES, browserTypeCheck, fileExtension, pickMimeType, recordStream, VIDEO_MIME_TYPES, type RecordingFormat } from '@dj-experience/audio-engine';
import { useSyncExternalStore } from 'react';
import { backend, engine } from '../engine.ts';
import { game } from '../game.ts';
import { getSettings, subscribeSettings } from '../settings/settings.ts';
import { createHighlightReel, type HighlightClip, type HighlightReel } from './highlights.ts';
import { createTracklist, formatTimestamp, formatTracklist, recordingBaseName, type Tracklist } from './tracklist.ts';

export type { HighlightClip } from './highlights.ts';

export interface SetRecording {
  id: number;
  format: RecordingFormat;
  blob: Blob;
  mimeType: string;
  fileName: string;
  /** How long it is, in seconds. */
  seconds: number;
  /** The Tracklist, as the text file downloaded with it. */
  tracklist: string;
  tracklistFileName: string;
}

/** Whether Highlight Clips are being kept: off in the settings, waiting for a Set and the 3D view, on, or not possible in this browser. */
export type HighlightStatus = 'off' | 'waiting' | 'on' | 'unsupported' | 'failed';

export interface CaptureState {
  /** The recording running now, if any. */
  recording: { format: RecordingFormat; startedAt: number } | null;
  /** True while a stopped recording is being put together. */
  finishing: boolean;
  /** Recordings made in this Set, newest last. */
  recordings: readonly SetRecording[];
  /** Highlight Clips kept in this Set, oldest first. */
  clips: readonly HighlightClip[];
  highlights: HighlightStatus;
  /** The last thing that went wrong, for the HUD. */
  error: string | null;
}

/** How often the Tracklist checks which Track leads, and the reel moves on, in milliseconds. */
const POLL_MS = 250;
/** Frames per second in a Highlight Clip. */
const CLIP_FPS = 30;
const CLIP_VIDEO_BITS = 4_000_000;
const CLIP_AUDIO_BITS = 160_000;
const RECORDING_AUDIO_BITS = 256_000;

let state: CaptureState = { recording: null, finishing: false, recordings: [], clips: [], highlights: getSettings().highlightClips ? 'waiting' : 'off', error: null };
const listeners = new Set<() => void>();
const change = (next: Partial<CaptureState>) => {
  state = { ...state, ...next };
  for (const listener of listeners) listener();
};

let nextRecordingId = 1;
let active: { stop: () => Promise<Blob>; mimeType: string; tracklist: Tracklist; clockStart: number; date: Date; timer: ReturnType<typeof setInterval> } | null = null;
let canvas: HTMLCanvasElement | null = null;
let reel: { reel: HighlightReel; timer: ReturnType<typeof setInterval>; stream: MediaStream } | null = null;
/** When the running Set started, on the page clock, for clip labels. */
let setStartedAt = performance.now();
/** When the running Set started, for file names. */
let setDate = new Date();

const audioClock = () => backend.context?.currentTime ?? performance.now() / 1000;
const venueName = () => game.getSet().venue?.name ?? null;

/** The compressed type this browser records audio in, or null if it can't. */
export function compressedMimeType(): string | null {
  return pickMimeType(AUDIO_MIME_TYPES, browserTypeCheck());
}

/** The type this browser records Highlight Clips in, or null if it can't. */
function clipMimeType(): string | null {
  if (!canvas || typeof canvas.captureStream !== 'function') return null;
  return pickMimeType(VIDEO_MIME_TYPES, browserTypeCheck());
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** Starts recording the master, in the browser's compressed format or as WAV. */
export function startRecording(format: RecordingFormat): void {
  if (active || state.finishing || game.getSet().phase !== 'playing' || !backend.context) return;
  try {
    let stop: () => Promise<Blob>;
    let mimeType: string;
    if (format === 'wav') {
      const capture = backend.captureMasterPcm();
      stop = () => capture.stop();
      mimeType = 'audio/wav';
    } else {
      const type = compressedMimeType();
      if (!type) throw new Error('This browser can’t record compressed audio. Try WAV.');
      const recording = recordStream(backend.masterStream(), { mimeType: type, audioBitsPerSecond: RECORDING_AUDIO_BITS });
      stop = () => recording.stop();
      mimeType = recording.mimeType;
    }
    const tracklist = createTracklist();
    const clockStart = audioClock();
    const note = () => tracklist.note(audioClock() - clockStart, engine.getSnapshot());
    note();
    active = { stop, mimeType, tracklist, clockStart, date: new Date(), timer: setInterval(note, POLL_MS) };
    change({ recording: { format, startedAt: Date.now() }, error: null });
  } catch (error) {
    change({ error: `The recording couldn’t start: ${message(error)}` });
  }
}

/** Stops the recording, and adds it to this Set's recordings with its Tracklist. */
export async function stopRecording(): Promise<void> {
  const running = active;
  if (!running) return;
  active = null;
  clearInterval(running.timer);
  const seconds = audioClock() - running.clockStart;
  running.tracklist.note(seconds, engine.getSnapshot());
  const format = state.recording?.format ?? 'compressed';
  change({ recording: null, finishing: true });
  try {
    const blob = await running.stop();
    const mimeType = blob.type || running.mimeType;
    const base = recordingBaseName(running.date, venueName());
    const recording: SetRecording = {
      id: nextRecordingId,
      format,
      blob,
      mimeType,
      fileName: `${base}.${fileExtension(mimeType)}`,
      seconds,
      tracklist: formatTracklist(running.tracklist.entries, { venue: venueName(), date: running.date, seconds }),
      tracklistFileName: `${base}-tracklist.txt`,
    };
    nextRecordingId += 1;
    change({ finishing: false, recordings: [...state.recordings, recording] });
  } catch (error) {
    change({ finishing: false, error: `The recording couldn’t be saved: ${message(error)}` });
  }
}

/** The 3D Booth's canvas, which Highlight Clips film, or null when it's gone. */
export function setCaptureCanvas(next: HTMLCanvasElement | null): void {
  if (canvas === next) return;
  canvas = next;
  void stopReel().then(updateReel);
}

async function stopReel(): Promise<void> {
  const running = reel;
  if (!running) return;
  reel = null;
  clearInterval(running.timer);
  await running.reel.stop();
  // The canvas's video track is this reel's own; the master's audio track is shared, so it stays.
  for (const track of running.stream.getVideoTracks()) track.stop();
}

/** Starts or stops the reel to match the Set, the setting and the canvas. */
function updateReel(): void {
  const wanted = getSettings().highlightClips;
  const playing = game.getSet().phase === 'playing';
  if (!wanted) {
    void stopReel();
    if (state.highlights !== 'off') change({ highlights: 'off' });
    return;
  }
  if (reel) return;
  if (!playing || !canvas || !backend.context) {
    if (state.highlights !== 'waiting' && state.highlights !== 'failed') change({ highlights: 'waiting' });
    return;
  }
  if (state.highlights === 'failed') return;
  const mimeType = clipMimeType();
  if (!mimeType) {
    if (state.highlights !== 'unsupported') change({ highlights: 'unsupported' });
    return;
  }
  try {
    const video = canvas.captureStream(CLIP_FPS);
    const stream = new MediaStream([...video.getVideoTracks(), ...backend.masterStream().getAudioTracks()]);
    const created = createHighlightReel({
      record: () => recordStream(stream, { mimeType, videoBitsPerSecond: CLIP_VIDEO_BITS, audioBitsPerSecond: CLIP_AUDIO_BITS }),
      now: () => performance.now() / 1000,
      onChange: (clips) => change({ clips }),
      onError: (error) => {
        console.error('Highlight Clips stopped', error);
        change({ highlights: 'failed', error: `Highlight Clips stopped: ${message(error)}` });
        void stopReel();
      },
    });
    reel = { reel: created, stream, timer: setInterval(() => created.tick(), POLL_MS) };
    change({ highlights: 'on' });
  } catch (error) {
    change({ highlights: 'failed', error: `Highlight Clips couldn’t start: ${message(error)}` });
  }
}

/** The file name a clip downloads under. */
export function clipFileName(clip: HighlightClip): string {
  const at = formatTimestamp(clip.at).replace(/:/g, '-');
  return `${recordingBaseName(setDate, venueName())}-highlight-${clip.id}-drop-at-${at}.${fileExtension(clip.mimeType)}`;
}

// A big Drop: kept as a clip. The label says when in the Set, and which Track.
game.onEvent((event) => {
  if (event.type !== 'DropLanded' || !event.highEnergy || !reel) return;
  const at = (performance.now() - setStartedAt) / 1000;
  const track = engine.getSnapshot().decks[event.deck].track?.fileName;
  reel.reel.bigDrop({ label: `Drop at ${formatTimestamp(at)}${track ? ` · ${track}` : ''}`, at });
});

let lastPhase = game.getSet().phase;
game.subscribeSet(() => {
  const { phase } = game.getSet();
  if (phase === lastPhase) return;
  const previous = lastPhase;
  lastPhase = phase;
  if (phase === 'playing') {
    // A new Set starts with nothing recorded: the last Set's files were for its Set Summary.
    if (previous !== 'playing') {
      setStartedAt = performance.now();
      setDate = new Date();
      change({ recordings: [], clips: [], error: null, highlights: state.highlights === 'failed' ? 'waiting' : state.highlights });
    }
    updateReel();
    return;
  }
  // The Set is over: the recording stops with it, and the clips are kept for the Set Summary.
  void stopRecording();
  void stopReel().then(updateReel);
});

subscribeSettings(updateReel);

export const capture = {
  getState: (): CaptureState => state,
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  startRecording,
  stopRecording,
};

declare global {
  interface Window {
    /** Set recordings and Highlight Clips, for the browser tests. */
    djCapture?: typeof capture;
  }
}

window.djCapture = capture;

export function useCapture(): CaptureState {
  return useSyncExternalStore(capture.subscribe, capture.getState, capture.getState);
}
