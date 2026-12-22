/**
 * Messages between the main thread and a Deck's playhead worklet. They travel
 * over the worklet's MessagePort only (ADR-0003). Positions are in seconds of
 * the Track.
 */
import type { JogMode } from '../dsp/jog.ts';

/** Main thread to playhead. */
export type ToPlayhead =
  | { type: 'load'; channels: Float32Array[]; sampleRate: number }
  | { type: 'unload' }
  /** Starts the motor. `rampSeconds` is a turntable's start-up time from a standstill; without it, play is instant, as on a CDJ. */
  | { type: 'play'; rampSeconds?: number }
  /** Stops the motor. `rampSeconds` is a turntable's brake time from full speed; without it, the stop is instant. */
  | { type: 'pause'; rampSeconds?: number }
  | { type: 'cue'; pressed: boolean }
  | { type: 'seek'; seconds: number }
  /** Jumps to `seconds` and plays: a hot cue. */
  | { type: 'jump'; seconds: number; play: boolean }
  /** The rate the tempo fader asks for. */
  | { type: 'setTempoRate'; rate: number }
  /** The pitch bend offset, as a fraction of the rate. */
  | { type: 'setBend'; offset: number }
  | { type: 'setKeyLock'; enabled: boolean }
  /** Plays backwards through the same playhead (PRD §3.2). */
  | { type: 'setReverse'; enabled: boolean }
  /** Keeps a silent playhead running through scratches, loops and reverse, and returns to it after (PRD §3.2). */
  | { type: 'setSlip'; enabled: boolean }
  | { type: 'jogTouch'; mode: JogMode }
  | { type: 'jogMove'; revolutions: number }
  | { type: 'jogRelease' }
  | { type: 'loopIn' }
  | { type: 'loopOut' }
  | { type: 'setLoop'; startSeconds: number; endSeconds: number }
  | { type: 'loopExit' }
  | { type: 'reloop' }
  | { type: 'loopResize'; factor: number }
  /** Asks for the exact current position, answered with `captured`. */
  | { type: 'capture'; tag: string }
  /** Moves the playhead by `seconds` from wherever it is when the message arrives: sync and beat jump. */
  | { type: 'shift'; seconds: number }
  /** The Track's Beat Grid, for quantised loops, or null if it has none. */
  | { type: 'setBeatGrid'; grid: PlayheadGrid | null }
  /** Snaps loop-in and loop-out to the Beat Grid. */
  | { type: 'setQuantize'; enabled: boolean }
  /** Drop marker positions, sorted. Crossing one plays out a `dropCrossed` notice. */
  | { type: 'setDrops'; seconds: number[] };

/** The Beat Grid as the playhead needs it. */
export interface PlayheadGrid {
  /** Any beat's position, in seconds. */
  firstBeatSeconds: number;
  beatSeconds: number;
}

export interface LoopState {
  startSeconds: number;
  /** Null while loop-in is set but loop-out is not. */
  endSeconds: number | null;
  active: boolean;
}

/** The playhead's state, reported about 60 times a second and after every change (ADR-0003). */
export interface PlayheadReport {
  type: 'report';
  /** The `AudioContext` time this report is true at. */
  contextTime: number;
  positionSeconds: number;
  /** Seconds of Track per second, negative when running backwards. */
  rate: number;
  playing: boolean;
  cueSeconds: number;
  loop: LoopState | null;
  /** True while the stretched signal is heard. */
  keyLockActive: boolean;
  keyLockAvailable: boolean;
  jogMode: JogMode | null;
  /**
   * The platter motor's rate, in seconds of Track per second, negative in
   * reverse. It is what the platter turns at underneath a held record, and it
   * ramps on a turntable's start-up and brake.
   */
  motorRate: number;
  reverse: boolean;
  slip: boolean;
  /** Where the silent slip playhead is, while slip is covering a scratch, loop or reverse; otherwise null. */
  slipSeconds: number | null;
}

export type PlayheadNotice =
  | { type: 'loaded'; durationSeconds: number }
  | { type: 'cueSet'; seconds: number }
  | { type: 'cueReturned'; seconds: number }
  | { type: 'started'; seconds: number }
  | { type: 'paused'; seconds: number }
  | { type: 'ended' }
  | { type: 'captured'; tag: string; seconds: number }
  | { type: 'loopInSet'; seconds: number }
  | { type: 'loopSet'; startSeconds: number; endSeconds: number }
  | { type: 'loopExited' }
  | { type: 'loopRejected'; reason: string }
  /** The playhead played forward through Drop marker `index`. */
  | { type: 'dropCrossed'; index: number; seconds: number }
  | { type: 'keyLockReady' }
  | { type: 'keyLockFailed'; message: string };

/** Playhead to main thread. */
export type FromPlayhead = PlayheadReport | PlayheadNotice;
