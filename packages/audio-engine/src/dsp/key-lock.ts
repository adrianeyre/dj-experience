/**
 * Key lock (master tempo) state and mixing (ADR-0007, ADR-0008). The playhead
 * always renders the raw, resampled signal. When key lock is engaged it also
 * renders a time-stretched signal at the same position and crossfades to it,
 * so turning key lock on or off, and the bypass while the jog is touched, are
 * click-free.
 */

/** Crossfade time between the raw and stretched signals. */
export const KEY_LOCK_CROSSFADE_SECONDS = 0.02;

/** Key lock only stretches within this rate range; outside it the raw signal plays. */
export const KEY_LOCK_MIN_RATE = 0.1;
export const KEY_LOCK_MAX_RATE = 4;

export interface KeyLockInputs {
  /** The player has key lock switched on. */
  enabled: boolean;
  /** The stretcher has loaded and can run. */
  available: boolean;
  /** The jog or platter is touched. */
  touched: boolean;
  /** The playhead's current rate. */
  rate: number;
}

/**
 * Whether the stretched signal should be heard. Key lock is bypassed while the
 * jog or platter is touched, so scratches give raw vinyl-style pitch, and when
 * the playhead is stopped, reversing or too slow or fast to stretch.
 */
export function keyLockEngaged({ enabled, available, touched, rate }: KeyLockInputs): boolean {
  return enabled && available && !touched && rate >= KEY_LOCK_MIN_RATE && rate <= KEY_LOCK_MAX_RATE;
}

/**
 * A time stretcher that renders `frames` of output from a window of source
 * samples ending just ahead of the playhead. It holds pitch whatever `rate` is.
 */
export interface TimeStretcher {
  readonly channels: number;
  /** Source samples the stretcher needs ahead of the playhead, at rate 1. */
  readonly inputLatency: number;
  /** The stretcher's output delay, in samples. */
  readonly outputLatency: number;
  /** Length of the input window `inputWindow` returns. */
  readonly windowLength: number;
  /** A writable view of the input window for one channel. Fetch it again every block. */
  inputWindow(channel: number): Float32Array;
  /** Stretches the current input window at `rate` and returns one output view per channel. */
  render(rate: number, frames: number): Float32Array[];
}

/**
 * The source sample index the stretcher's input window must end at so its
 * output lines up with the raw playhead at `position` (measured in the spike,
 * ADR-0029): its input lookahead scales with rate, its output delay does not.
 */
export function stretchWindowEnd(position: number, rate: number, stretcher: Pick<TimeStretcher, 'inputLatency' | 'outputLatency'>): number {
  return Math.round(position + stretcher.inputLatency * rate + stretcher.outputLatency);
}

/** A linear ramp between the raw (0) and stretched (1) signals. */
export class KeyLockMix {
  #value = 0;
  readonly #step: number;

  constructor(sampleRate: number) {
    this.#step = 1 / Math.max(1, Math.round(KEY_LOCK_CROSSFADE_SECONDS * sampleRate));
  }

  get value(): number {
    return this.#value;
  }

  /** True while any of the stretched signal is audible, so the stretcher must run. */
  needsStretcher(engaged: boolean): boolean {
    return engaged || this.#value > 0;
  }

  /** Moves one sample towards the target and returns the new mix. */
  next(engaged: boolean): number {
    this.#value = engaged ? Math.min(1, this.#value + this.#step) : Math.max(0, this.#value - this.#step);
    return this.#value;
  }

  reset(): void {
    this.#value = 0;
  }
}
