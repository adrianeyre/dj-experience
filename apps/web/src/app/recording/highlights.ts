/**
 * Highlight Clips (PRD §8.6): when a Drop lands at high Crowd Energy, the
 * last few seconds of video and audio are kept as a clip.
 *
 * A `MediaRecorder` file can't be cut from the middle of a recording (only
 * its start has the headers a player needs), so the reel keeps two recorders
 * running on the same stream, started half a segment apart, and restarts each
 * one when it's a segment old. At any moment one of them has been running for
 * between half a segment and a whole one. When a big Drop lands, the reel
 * waits a moment so the clip shows the Drop itself, then stops the older
 * recorder (its file is the clip) and starts a fresh one in its place
 * (ADR-0050).
 *
 * The recorders and the clock are passed in, so the timing is unit-tested
 * without a browser.
 */

/** A recorder already running on the clip stream. */
export interface ClipRecorder {
  readonly mimeType: string;
  stop(): Promise<Blob>;
}

export interface HighlightClip {
  id: number;
  /** What the clip shows, such as "Drop at 3:12". */
  label: string;
  /** Seconds into the Set when the Drop landed. */
  at: number;
  /** About how long the clip is, in seconds. */
  seconds: number;
  blob: Blob;
  mimeType: string;
}

export interface HighlightReelOptions {
  /** Starts a new recorder on the clip stream. */
  record(): ClipRecorder;
  /** A clock, in seconds. */
  now(): number;
  /** How long each recorder runs before it restarts; a clip is between half this and all of it, plus the tail. */
  segmentSeconds?: number;
  /** How long after the Drop lands the clip carries on. */
  tailSeconds?: number;
  /** The most clips kept for one Set; the oldest go first. */
  maxClips?: number;
  /** Called when a clip is kept, or the list changes. */
  onChange?(clips: readonly HighlightClip[]): void;
  /** Called when a recorder fails, so the reel can be reported and switched off. */
  onError?(error: unknown): void;
}

export interface HighlightReel {
  /** Keeps a clip of the moment, `tail` seconds from now. A second Drop before then shares the same clip. */
  bigDrop(moment: { label: string; at: number }): void;
  /** Moves the reel on: call it a few times a second. */
  tick(): void;
  /** Stops recording. A clip still waiting for its tail is kept now, shorter. */
  stop(): Promise<void>;
  clips(): readonly HighlightClip[];
}

export const HIGHLIGHT_SEGMENT_SECONDS = 12;
export const HIGHLIGHT_TAIL_SECONDS = 2;
export const HIGHLIGHT_MAX_CLIPS = 10;

interface Running {
  recorder: ClipRecorder;
  startedAt: number;
}

export function createHighlightReel({
  record,
  now,
  segmentSeconds = HIGHLIGHT_SEGMENT_SECONDS,
  tailSeconds = HIGHLIGHT_TAIL_SECONDS,
  maxClips = HIGHLIGHT_MAX_CLIPS,
  onChange,
  onError,
}: HighlightReelOptions): HighlightReel {
  const running: Running[] = [];
  let clips: HighlightClip[] = [];
  let pending: { label: string; at: number; keepAt: number } | null = null;
  let nextId = 1;
  let stopped = false;
  const finishing = new Set<Promise<unknown>>();

  const start = (): Running | null => {
    try {
      return { recorder: record(), startedAt: now() };
    } catch (error) {
      onError?.(error);
      return null;
    }
  };
  const track = <T>(promise: Promise<T>) => {
    finishing.add(promise);
    void promise.finally(() => finishing.delete(promise)).catch(() => {});
    return promise;
  };
  const discard = (entry: Running) => {
    track(entry.recorder.stop()).catch(() => {});
  };

  const keep = (moment: { label: string; at: number }) => {
    const oldest = running.toSorted((a, b) => a.startedAt - b.startedAt)[0];
    if (!oldest) return;
    running.splice(running.indexOf(oldest), 1);
    const seconds = now() - oldest.startedAt;
    const { mimeType } = oldest.recorder;
    if (!stopped) {
      const fresh = start();
      if (fresh) running.push(fresh);
    }
    const id = nextId;
    nextId += 1;
    track(oldest.recorder.stop()).then(
      (blob) => {
        if (blob.size === 0) return;
        clips = [...clips, { id, label: moment.label, at: moment.at, seconds, blob, mimeType: blob.type || mimeType }].slice(-maxClips);
        onChange?.(clips);
      },
      (error: unknown) => onError?.(error),
    );
  };

  const first = start();
  if (first) running.push(first);

  return {
    bigDrop(moment) {
      if (stopped || pending) return;
      pending = { ...moment, keepAt: now() + tailSeconds };
    },
    tick() {
      if (stopped) return;
      const time = now();
      if (pending && time >= pending.keepAt) {
        const moment = pending;
        pending = null;
        keep(moment);
      }
      // The second recorder starts half a segment after the first.
      if (running.length === 1 && time - running[0]!.startedAt >= segmentSeconds / 2) {
        const second = start();
        if (second) running.push(second);
      }
      if (running.length === 0) {
        const fresh = start();
        if (fresh) running.push(fresh);
      }
      // A recorder a segment old starts again, unless a clip is about to be cut from it.
      if (!pending) {
        const old = running.filter((entry) => time - entry.startedAt >= segmentSeconds);
        for (const entry of old) {
          running.splice(running.indexOf(entry), 1);
          discard(entry);
          const fresh = start();
          if (fresh) running.push(fresh);
        }
      }
    },
    async stop() {
      if (stopped) return;
      stopped = true;
      if (pending) {
        const moment = pending;
        pending = null;
        keep(moment);
      }
      for (const entry of running.splice(0)) discard(entry);
      await Promise.allSettled(finishing);
    },
    clips: () => clips,
  };
}
