/**
 * The playhead DSP kernel (ADR-0007, ADR-0025): one variable-rate reader per
 * Deck that every way of moving playback goes through. It is plain TypeScript
 * over sample buffers, so Vitest runs it directly; the AudioWorklet is a thin
 * wrapper around it.
 *
 * Positions are kept in source samples (fractional) and reported in seconds.
 * `rate` is seconds of Track per second of output, negative when backwards.
 */
import { interpolateFrame } from './read.ts';
import { NUDGE_TUNING, nudgeOffset, revolutionsToSeconds, SCRATCH_TUNING, scratchTargetRate, type JogMode, type ScratchTuning } from '../dsp/jog.ts';
import { KeyLockMix, keyLockEngaged, stretchWindowEnd, type TimeStretcher } from '../dsp/key-lock.ts';
import { MIN_LOOP_SECONDS, resizeLoop, wrapIntoLoop } from '../dsp/loop.ts';
import { clamp, freeRunningRate, smoothingCoefficient } from '../dsp/rate.ts';
import { advanceSlip, slipDiverted } from '../dsp/slip.ts';
import { MAX_MOTOR_RAMP_SECONDS } from '../dsp/turntable.ts';
import type { FromPlayhead, LoopState, PlayheadGrid, PlayheadReport, ToPlayhead } from './messages.ts';

/** How often the playhead reports its state (ADR-0003). */
export const REPORTS_PER_SECOND = 60;

/** Crossfade length for jumps and loop wraps, so they never click. */
export const JUMP_CROSSFADE_SECONDS = 0.002;

/** How quickly the rate follows the tempo fader. */
export const MOTOR_SMOOTHING_SECONDS = 0.008;

/** How quickly a pitch bend comes in and goes away. */
export const BEND_SMOOTHING_SECONDS = 0.08;

/** Fade applied when the playhead stops or starts moving, so a held record is silent and clickless. */
export const MOTION_FADE_SECONDS = 0.003;

/** Below this speed the playhead counts as stopped. */
const STOPPED_RATE = 1e-3;

interface LoadedTrack {
  channels: Float32Array[];
  sampleRate: number;
  length: number;
}

interface KernelLoop {
  start: number;
  end: number | null;
  active: boolean;
  /** Set once the playhead has wrapped, so audio before loop-in now means the loop's tail. */
  wrapped: boolean;
}

export interface PlayheadKernelOptions {
  /** The output (AudioContext) sample rate. */
  sampleRate: number;
  /** Overrides the scratch tuning, for the scratch-feel spike's comparisons. */
  scratchTuning?: Partial<ScratchTuning>;
}

export class PlayheadKernel {
  readonly sampleRate: number;
  readonly #scratch: Readonly<ScratchTuning>;
  readonly #reportInterval: number;
  readonly #jumpFadeFrames: number;
  readonly #motorCoefficient: number;
  readonly #releaseCoefficient: number;
  readonly #scratchCoefficient: number;
  readonly #bendCoefficient: number;
  readonly #motionStep: number;

  #track: LoadedTrack | null = null;
  #position = 0;
  #rate = 0;
  #playing = false;
  /** How far up to speed the motor is: 0 stopped, 1 at the tempo rate. It ramps on a turntable's start-up and brake. */
  #motorLevel = 0;
  /** Change in `#motorLevel` per output frame while it ramps; 0 when steady. */
  #motorRampStep = 0;
  #reverse = false;
  #slipEnabled = false;
  /** True while the silent slip playhead is running apart from the heard one. */
  #slipActive = false;
  /** The silent slip playhead, in source samples. */
  #slipPosition = 0;
  #previewingCue = false;
  #ended = false;
  #tempoRate = 1;
  #bendTarget = 0;
  #bend = 0;
  #nudgeRevolutions = 0;
  #nudgeVelocity = 0;
  #jog: JogMode | null = null;
  #hand = 0;
  #handVelocity = 0;
  #moveInterval = 0;
  #lastMoveFrame = -Infinity;
  #frameClock = 0;
  #releasing = false;
  #cue = 0;
  #loop: KernelLoop | null = null;
  #keyLockEnabled = false;
  #grid: PlayheadGrid | null = null;
  #quantize = false;
  /** Drop markers in source samples, sorted. */
  #drops: number[] = [];
  /** The first Drop marker ahead of the playhead. */
  #dropCursor = 0;
  #stretcher: TimeStretcher | null = null;
  readonly #mix: KeyLockMix;
  #fadeFrom = 0;
  #fadeRemaining = 0;
  #motionGain = 0;
  #framesSinceReport = 0;
  #dirty = true;
  readonly #outbox: FromPlayhead[] = [];
  readonly #frame = new Float64Array(2);
  readonly #fadeFrame = new Float64Array(2);

  constructor({ sampleRate, scratchTuning }: PlayheadKernelOptions) {
    this.sampleRate = sampleRate;
    this.#scratch = { ...SCRATCH_TUNING, ...scratchTuning };
    this.#reportInterval = Math.round(sampleRate / REPORTS_PER_SECOND);
    this.#jumpFadeFrames = Math.max(1, Math.round(JUMP_CROSSFADE_SECONDS * sampleRate));
    this.#motorCoefficient = smoothingCoefficient(MOTOR_SMOOTHING_SECONDS, sampleRate);
    this.#releaseCoefficient = smoothingCoefficient(this.#scratch.releaseSeconds, sampleRate);
    this.#scratchCoefficient = smoothingCoefficient(this.#scratch.rateSmoothingSeconds, sampleRate);
    this.#bendCoefficient = smoothingCoefficient(BEND_SMOOTHING_SECONDS, sampleRate);
    this.#motionStep = 1 / Math.max(1, Math.round(MOTION_FADE_SECONDS * sampleRate));
    this.#mix = new KeyLockMix(sampleRate);
  }

  /** Gives the kernel a time stretcher for key lock, or takes it away. */
  setStretcher(stretcher: TimeStretcher | null): void {
    this.#stretcher = stretcher;
    this.#mix.reset();
    this.#notify(stretcher ? { type: 'keyLockReady' } : { type: 'keyLockFailed', message: 'Key lock is unavailable' });
  }

  get positionSeconds(): number {
    return this.#track ? this.#position / this.#track.sampleRate : 0;
  }

  get rate(): number {
    return this.#rate;
  }

  handle(message: ToPlayhead): void {
    this.#dirty = true;
    switch (message.type) {
      case 'load':
        this.#load(message.channels, message.sampleRate);
        return;
      case 'unload':
        this.#track = null;
        this.#resetTransport();
        return;
      case 'setTempoRate':
        this.#tempoRate = Math.max(0, message.rate);
        return;
      case 'setBend':
        this.#bendTarget = message.offset;
        return;
      case 'setKeyLock':
        this.#keyLockEnabled = message.enabled;
        return;
      case 'setReverse':
        this.#reverse = message.enabled;
        return;
      case 'setSlip':
        this.#slipEnabled = message.enabled;
        // Turning slip off mid-scratch leaves the heard playhead where it is.
        if (!message.enabled) this.#slipActive = false;
        return;
      case 'setBeatGrid':
        this.#grid = message.grid;
        return;
      case 'setQuantize':
        this.#quantize = message.enabled;
        return;
      default:
        break;
    }
    const track = this.#track;
    if (!track) return;
    switch (message.type) {
      case 'play':
        if (this.#position >= track.length && !this.#reverse) return;
        this.#startMotor(message.rampSeconds);
        this.#previewingCue = false;
        this.#notify({ type: 'started', seconds: this.positionSeconds });
        return;
      case 'pause':
        this.#stopMotor(message.rampSeconds);
        this.#previewingCue = false;
        this.#notify({ type: 'paused', seconds: this.positionSeconds });
        return;
      case 'cue':
        this.#cueButton(message.pressed);
        return;
      case 'seek':
        this.#jumpTo(message.seconds * track.sampleRate);
        return;
      case 'shift':
        this.#jumpTo(this.#position + message.seconds * track.sampleRate);
        return;
      case 'setDrops':
        this.#drops = message.seconds.map((seconds) => seconds * track.sampleRate).toSorted((a, b) => a - b);
        this.#seekDropCursor();
        return;
      case 'jump':
        this.#jumpTo(message.seconds * track.sampleRate);
        if (message.play && this.#position < track.length) {
          this.#startMotor();
          this.#previewingCue = false;
        }
        return;
      case 'jogTouch':
        this.#jog = message.mode;
        if (message.mode === 'scratch') {
          this.#hand = this.positionSeconds;
          this.#handVelocity = 0;
          this.#lastMoveFrame = -Infinity;
          this.#releasing = false;
        }
        return;
      case 'jogMove':
        if (this.#jog === 'scratch') {
          this.#moveHand(revolutionsToSeconds(message.revolutions), track);
        } else {
          this.#nudgeRevolutions += message.revolutions;
        }
        return;
      case 'jogRelease':
        if (this.#jog === 'scratch') this.#releasing = true;
        this.#jog = null;
        // With slip on, the release lands where the Track would have been, at full speed.
        this.#returnFromSlip(track);
        return;
      case 'loopIn': {
        const start = clamp(this.#snapToBeat(this.#position, track), 0, track.length);
        this.#loop = { start, end: null, active: false, wrapped: false };
        this.#notify({ type: 'loopInSet', seconds: start / track.sampleRate });
        return;
      }
      case 'loopOut':
        this.#loopOut(track);
        return;
      case 'setLoop':
        this.#setLoop(track, message.startSeconds * track.sampleRate, message.endSeconds * track.sampleRate);
        return;
      case 'loopExit':
        if (this.#loop?.active) {
          this.#loop.active = false;
          this.#notify({ type: 'loopExited' });
          this.#returnFromSlip(track);
        }
        return;
      case 'reloop':
        if (this.#loop && this.#loop.end !== null) {
          this.#loop.active = true;
          this.#loop.wrapped = false;
          this.#jumpTo(this.#loop.start, false);
          this.#notifyLoopSet(track, this.#loop);
        }
        return;
      case 'loopResize':
        this.#resizeLoop(track, message.factor);
        return;
      case 'capture':
        this.#notify({ type: 'captured', tag: message.tag, seconds: this.positionSeconds });
        return;
      default:
        return;
    }
  }

  /**
   * Renders one block into `outputs` (one or two channels) and returns the
   * messages for the main thread. `contextTime` is the AudioContext time of
   * the block's first frame.
   */
  process(outputs: Float32Array[], frames: number, contextTime: number): FromPlayhead[] {
    const left = outputs[0]!;
    const right = outputs[1];
    const track = this.#track;

    if (!track) {
      left.fill(0, 0, frames);
      right?.fill(0, 0, frames);
    } else {
      this.#render(track, left, right, frames);
    }

    // The remainder carries over, so reports average exactly 60 a second whatever the block size.
    this.#framesSinceReport += frames;
    const due = this.#framesSinceReport >= this.#reportInterval;
    if (due) this.#framesSinceReport -= this.#reportInterval;
    if (due || this.#dirty) {
      this.#outbox.push(this.#report(contextTime + frames / this.sampleRate));
      this.#dirty = false;
    }
    return this.#outbox.splice(0);
  }

  #render(track: LoadedTrack, left: Float32Array, right: Float32Array | undefined, frames: number): void {
    const ratio = track.sampleRate / this.sampleRate;
    const blockSeconds = frames / this.sampleRate;
    // Markers behind the playhead re-arm once it's moved back before them (scratching, loops, jumps).
    if (this.#drops.length > 0) this.#seekDropCursor();

    // Nudges arrive in bursts, so they're turned into a velocity once a block and smoothed.
    const velocity = this.#nudgeRevolutions / blockSeconds;
    this.#nudgeRevolutions = 0;
    this.#nudgeVelocity += (velocity - this.#nudgeVelocity) * smoothingCoefficient(NUDGE_TUNING.smoothingSeconds, 1 / blockSeconds);
    const nudge = nudgeOffset(this.#nudgeVelocity);

    const engaged = keyLockEngaged({
      enabled: this.#keyLockEnabled,
      available: this.#stretcher !== null,
      touched: this.#jog !== null,
      rate: this.#rate,
    });
    const stretched = this.#stretcher && this.#mix.needsStretcher(engaged) ? this.#renderStretched(track, this.#stretcher, this.#rate * ratio, frames) : null;

    const frame = this.#frame;
    const fadeFrame = this.#fadeFrame;
    const direction = this.#reverse ? -1 : 1;

    for (let i = 0; i < frames; i += 1) {
      this.#bend += (this.#bendTarget - this.#bend) * this.#bendCoefficient;
      if (this.#motorRampStep !== 0) this.#rampMotor();
      const motor = this.#tempoRate * this.#motorLevel;
      this.#advanceRate(track, direction * freeRunningRate(motor, this.#bend, direction * nudge));
      if (this.#slipEnabled) this.#trackSlip(track, freeRunningRate(motor, this.#bend, 0) * ratio);

      const moving = Math.abs(this.#rate) > STOPPED_RATE;
      this.#motionGain = moving ? Math.min(1, this.#motionGain + this.#motionStep) : Math.max(0, this.#motionGain - this.#motionStep);

      interpolateFrame(track.channels, this.#position, frame);
      if (this.#fadeRemaining > 0) {
        const fadeIn = 0.5 - 0.5 * Math.cos((Math.PI * (this.#jumpFadeFrames - this.#fadeRemaining)) / this.#jumpFadeFrames);
        interpolateFrame(track.channels, this.#fadeFrom, fadeFrame);
        frame[0] = frame[0]! * fadeIn + fadeFrame[0]! * (1 - fadeIn);
        frame[1] = frame[1]! * fadeIn + fadeFrame[1]! * (1 - fadeIn);
        this.#fadeRemaining -= 1;
      }

      let outLeft = frame[0]!;
      let outRight = frame[1]!;
      if (stretched) {
        const mix = this.#mix.next(engaged);
        outLeft = outLeft * (1 - mix) + stretched[0]![i]! * mix;
        outRight = outRight * (1 - mix) + stretched[1 % stretched.length]![i]! * mix;
      }
      left[i] = outLeft * this.#motionGain;
      if (right) right[i] = outRight * this.#motionGain;

      const step = this.#rate * ratio;
      const previous = this.#position;
      this.#frameClock += 1;
      this.#position += step;
      if (this.#fadeRemaining > 0) this.#fadeFrom += step;
      this.#keepInBounds(track, step);
      if (this.#dropCursor < this.#drops.length && this.#position >= this.#drops[this.#dropCursor]!) this.#passDrops(track, previous, step);
    }
  }

  /** Moves the motor one frame along its start-up or brake ramp. */
  #rampMotor(): void {
    this.#motorLevel = clamp(this.#motorLevel + this.#motorRampStep, 0, 1);
    if (this.#motorLevel === 0 || this.#motorLevel === 1) this.#motorRampStep = 0;
  }

  /**
   * Runs the silent slip playhead for one frame. It starts from the heard
   * playhead when a scratch, loop or reverse pulls the heard one away, runs on
   * at the motor's speed while that lasts, and the heard playhead returns to
   * it when it ends (see `#returnFromSlip`).
   */
  #trackSlip(track: LoadedTrack, motorStep: number): void {
    const diverted = slipDiverted({
      scratching: this.#jog === 'scratch',
      looping: this.#loop !== null && this.#loop.active && this.#loop.end !== null,
      reversing: this.#reverse,
    });
    if (!diverted) {
      // A diversion that ended inside a block (a loop played out by a jump, say) still returns.
      if (this.#slipActive) this.#returnFromSlip(track);
      return;
    }
    if (!this.#slipActive) {
      this.#slipActive = true;
      this.#slipPosition = this.#position;
    }
    this.#slipPosition = advanceSlip(this.#slipPosition, motorStep, track.length);
  }

  /** With slip on, ends a diversion that has finished: the heard playhead jumps to the silent one. */
  #returnFromSlip(_track: LoadedTrack): void {
    if (!this.#slipEnabled || !this.#slipActive) return;
    const stillDiverted = slipDiverted({
      scratching: this.#jog === 'scratch',
      looping: this.#loop !== null && this.#loop.active && this.#loop.end !== null,
      reversing: this.#reverse,
    });
    if (stillDiverted) return;
    const target = this.#slipPosition;
    this.#slipActive = false;
    this.#jumpTo(target, false);
    // Back to the motor's speed straight away, as if the record had never been held.
    this.#releasing = false;
    this.#rate = freeRunningRate(this.#tempoRate * this.#motorLevel, this.#bend, 0);
  }

  /**
   * Called when the playhead reaches the next Drop marker. Playing forward
   * through it (not scratching) is a crossing; the marker counts again only
   * once the playhead is back before it.
   */
  #passDrops(track: LoadedTrack, previous: number, step: number): void {
    const drops = this.#drops;
    while (this.#dropCursor < drops.length && this.#position >= drops[this.#dropCursor]!) {
      const at = drops[this.#dropCursor]!;
      if (step > 0 && this.#jog !== 'scratch' && previous < at) {
        this.#notify({ type: 'dropCrossed', index: this.#dropCursor, seconds: at / track.sampleRate });
      }
      this.#dropCursor += 1;
    }
  }

  /** Points the Drop cursor at the first marker ahead of the playhead. */
  #seekDropCursor(): void {
    let cursor = 0;
    while (cursor < this.#drops.length && this.#drops[cursor]! <= this.#position) cursor += 1;
    this.#dropCursor = cursor;
  }

  /** The beat nearest `position` (in source samples) when quantise is on, else `position`. */
  #snapToBeat(position: number, track: LoadedTrack): number {
    const grid = this.#grid;
    if (!this.#quantize || !grid) return position;
    const first = grid.firstBeatSeconds * track.sampleRate;
    const beat = grid.beatSeconds * track.sampleRate;
    return first + Math.round((position - first) / beat) * beat;
  }

  /** Records a hand movement and estimates the hand's speed from the time since the last one. */
  #moveHand(seconds: number, track: LoadedTrack): void {
    const elapsed = (this.#frameClock - this.#lastMoveFrame) / this.sampleRate;
    const predict = this.#scratch.predictSeconds;
    // A move after a pause starts from rest; otherwise speed is distance over time.
    const continuing = predict > 0 && elapsed <= predict;
    this.#moveInterval = continuing ? Math.max(elapsed, 1 / 250) : 0;
    this.#handVelocity = continuing ? seconds / this.#moveInterval : 0;
    this.#lastMoveFrame = this.#frameClock;
    this.#hand = clamp(this.#hand + seconds, 0, track.length / track.sampleRate);
  }

  #advanceRate(track: LoadedTrack, freeRate: number): void {
    if (this.#jog === 'scratch') {
      // Predict the hand until the next move is due, fading its speed out over that time so a
      // hand that stops dead overshoots by at most half an event's movement.
      const since = (this.#frameClock - this.#lastMoveFrame) / this.sampleRate;
      const horizon = this.#moveInterval;
      const moving = horizon > 0 && since < horizon;
      const velocity = moving ? this.#handVelocity * (1 - since / horizon) : 0;
      const predicted = moving ? this.#handVelocity * (since - (since * since) / (2 * horizon)) : 0;
      const hand = clamp(this.#hand + predicted, 0, track.length / track.sampleRate);
      const target = clamp(velocity + scratchTargetRate(hand, this.#position / track.sampleRate, this.#scratch), -this.#scratch.maxRate, this.#scratch.maxRate);
      this.#rate += (target - this.#rate) * this.#scratchCoefficient;
      return;
    }
    const coefficient = this.#releasing ? this.#releaseCoefficient : this.#motorCoefficient;
    this.#rate += (freeRate - this.#rate) * coefficient;
    if (this.#releasing && Math.abs(freeRate - this.#rate) < 1e-3) this.#releasing = false;
  }

  #keepInBounds(track: LoadedTrack, step: number): void {
    const loop = this.#loop;
    if (loop?.active && loop.end !== null && step < 0 && this.#position < loop.start && this.#position - step >= loop.start) {
      // Reverse inside a loop wraps from loop-in back to loop-out.
      const continuation = this.#position;
      this.#position = loop.end - (loop.start - this.#position);
      loop.wrapped = true;
      this.#startFade(continuation);
      this.#seekDropCursor();
      return;
    }
    if (loop?.active && loop.end !== null && step > 0 && this.#position >= loop.end) {
      // Sample-accurate wrap: keep the overshoot, and fade out the audio past loop-out.
      const continuation = this.#position;
      this.#position = wrapIntoLoop(this.#position, { start: loop.start, end: loop.end });
      loop.wrapped = true;
      this.#startFade(continuation);
      this.#seekDropCursor();
      return;
    }
    if (this.#position >= track.length) {
      this.#position = track.length;
      if (!this.#ended && step > 0 && this.#jog === null) {
        this.#ended = true;
        this.#playing = false;
        this.#motorLevel = 0;
        this.#motorRampStep = 0;
        this.#previewingCue = false;
        this.#rate = 0;
        this.#notify({ type: 'ended' });
      }
    } else if (this.#position < 0) {
      this.#position = 0;
      if (this.#jog === null) {
        if (this.#reverse && this.#playing) {
          // Reverse that reaches the start of the Track stops there.
          this.#playing = false;
          this.#motorLevel = 0;
          this.#motorRampStep = 0;
          this.#notify({ type: 'paused', seconds: 0 });
        }
        this.#rate = Math.max(0, this.#rate);
      }
    } else {
      this.#ended = false;
    }
  }

  /** Feeds the stretcher a window of source audio aligned with the playhead and returns its output. */
  #renderStretched(track: LoadedTrack, stretcher: TimeStretcher, step: number, frames: number): Float32Array[] {
    const rate = Math.max(step, 1e-3);
    const end = stretchWindowEnd(this.#position, rate, stretcher);
    const start = end - stretcher.windowLength;
    for (let channel = 0; channel < stretcher.channels; channel += 1) {
      const source = track.channels[channel % track.channels.length]!;
      fillWindow(stretcher.inputWindow(channel), source, start, this.#loop);
    }
    return stretcher.render(rate, frames);
  }

  #cueButton(pressed: boolean): void {
    if (pressed) {
      if (this.#playing && !this.#previewingCue) {
        this.#returnToCue();
        return;
      }
      // Paused: the cue point moves here, and holding the button previews from it.
      this.#cue = this.#position;
      this.#notify({ type: 'cueSet', seconds: this.positionSeconds });
      this.#startMotor();
      this.#previewingCue = true;
      return;
    }
    if (this.#previewingCue) this.#returnToCue();
  }

  #returnToCue(): void {
    this.#jumpTo(this.#cue);
    this.#stopMotor();
    this.#previewingCue = false;
    this.#notify({ type: 'cueReturned', seconds: this.positionSeconds });
  }

  /**
   * Play starts at full speed straight away, as on a CDJ; the motion fade
   * stops it clicking. A turntable's start button passes its start-up time
   * instead, and the motor ramps up to speed.
   */
  #startMotor(rampSeconds = 0): void {
    this.#playing = true;
    const ramp = clamp(rampSeconds, 0, MAX_MOTOR_RAMP_SECONDS);
    if (ramp > 0) {
      this.#motorRampStep = 1 / (ramp * this.sampleRate);
      return;
    }
    this.#motorLevel = 1;
    this.#motorRampStep = 0;
    if (this.#jog === null) {
      this.#rate = (this.#reverse ? -1 : 1) * freeRunningRate(this.#tempoRate, this.#bend, 0);
      this.#releasing = false;
    }
  }

  /** Stops dead, or, with a turntable's brake time, slows to a standstill. */
  #stopMotor(rampSeconds = 0): void {
    this.#playing = false;
    const ramp = clamp(rampSeconds, 0, MAX_MOTOR_RAMP_SECONDS);
    if (ramp > 0) {
      this.#motorRampStep = -1 / (ramp * this.sampleRate);
      return;
    }
    this.#motorLevel = 0;
    this.#motorRampStep = 0;
    if (this.#jog === null) this.#rate = 0;
  }

  #jumpTo(position: number, exitLoopOutside = true): void {
    const track = this.#track!;
    const target = clamp(position, 0, track.length);
    const loop = this.#loop;
    // A jump from outside (seek, hot cue, beat jump) moves the Track itself, so slip starts again from there.
    if (exitLoopOutside) this.#slipActive = false;
    if (exitLoopOutside && loop?.active && loop.end !== null && (target < loop.start || target >= loop.end)) {
      loop.active = false;
      this.#notify({ type: 'loopExited' });
    }
    this.#startFade(this.#position);
    this.#position = target;
    this.#ended = false;
    // A jump is not a crossing, whichever way it goes.
    this.#seekDropCursor();
    if (this.#jog === 'scratch') this.#hand = target / track.sampleRate;
  }

  #startFade(from: number): void {
    if (this.#motionGain === 0) return;
    this.#fadeFrom = from;
    this.#fadeRemaining = this.#jumpFadeFrames;
  }

  #loopOut(track: LoadedTrack): void {
    const loop = this.#loop;
    if (!loop) {
      this.#notify({ type: 'loopRejected', reason: 'Set loop-in before loop-out' });
      return;
    }
    const grid = this.#grid;
    if (this.#quantize && grid) {
      // A whole number of beats, at least one, from loop-in.
      const beat = grid.beatSeconds * track.sampleRate;
      const end = loop.start + Math.max(1, Math.round((this.#position - loop.start) / beat)) * beat;
      if (end > track.length) {
        this.#notify({ type: 'loopRejected', reason: 'The loop would run past the end of the Track' });
        return;
      }
      loop.end = end;
      loop.active = true;
      loop.wrapped = false;
      if (this.#position >= end || this.#position < loop.start) this.#jumpTo(wrapIntoLoop(Math.max(this.#position, loop.start), { start: loop.start, end }), false);
      this.#notifyLoopSet(track, loop);
      return;
    }
    if (this.#position - loop.start < MIN_LOOP_SECONDS * track.sampleRate) {
      this.#notify({ type: 'loopRejected', reason: 'Loop-out must come after loop-in' });
      return;
    }
    loop.end = this.#position;
    loop.active = true;
    loop.wrapped = false;
    this.#notifyLoopSet(track, loop);
  }

  #setLoop(track: LoadedTrack, start: number, end: number): void {
    if (!(start >= 0 && end <= track.length && end - start >= MIN_LOOP_SECONDS * track.sampleRate)) {
      this.#notify({ type: 'loopRejected', reason: 'The loop must lie within the Track' });
      return;
    }
    const loop: KernelLoop = { start, end, active: true, wrapped: false };
    this.#loop = loop;
    if (this.#position >= end) this.#jumpTo(start, false);
    this.#notifyLoopSet(track, loop);
  }

  #resizeLoop(track: LoadedTrack, factor: number): void {
    const loop = this.#loop;
    if (!loop || loop.end === null) {
      this.#notify({ type: 'loopRejected', reason: 'There is no loop to resize' });
      return;
    }
    const resized = resizeLoop({ start: loop.start, end: loop.end }, factor, MIN_LOOP_SECONDS * track.sampleRate, track.length);
    if (!resized) {
      this.#notify({ type: 'loopRejected', reason: factor < 1 ? 'The loop is as short as it can go' : 'The loop would run past the end of the Track' });
      return;
    }
    loop.end = resized.end;
    if (loop.active && this.#position >= loop.end) {
      this.#jumpTo(wrapIntoLoop(this.#position, resized), false);
    }
    this.#notifyLoopSet(track, loop);
  }

  #notifyLoopSet(track: LoadedTrack, loop: KernelLoop): void {
    this.#notify({ type: 'loopSet', startSeconds: loop.start / track.sampleRate, endSeconds: loop.end! / track.sampleRate });
  }

  #load(channels: Float32Array[], sampleRate: number): void {
    const length = channels[0]?.length ?? 0;
    this.#track = { channels, sampleRate, length };
    // A new Track has no Beat Grid or Drops until its analysis arrives.
    this.#grid = null;
    this.#drops = [];
    this.#resetTransport();
    this.#notify({ type: 'loaded', durationSeconds: length / sampleRate });
  }

  #resetTransport(): void {
    this.#position = 0;
    this.#rate = 0;
    this.#playing = false;
    this.#motorLevel = 0;
    this.#motorRampStep = 0;
    this.#slipActive = false;
    this.#previewingCue = false;
    this.#ended = false;
    this.#cue = 0;
    this.#loop = null;
    this.#dropCursor = 0;
    this.#hand = 0;
    this.#releasing = false;
    this.#fadeRemaining = 0;
    this.#motionGain = 0;
    this.#mix.reset();
  }

  #notify(notice: FromPlayhead): void {
    this.#outbox.push(notice);
    this.#dirty = true;
  }

  #report(contextTime: number): PlayheadReport {
    const track = this.#track;
    const sampleRate = track?.sampleRate ?? this.sampleRate;
    const loop = this.#loop;
    const loopState: LoopState | null = loop
      ? { startSeconds: loop.start / sampleRate, endSeconds: loop.end === null ? null : loop.end / sampleRate, active: loop.active }
      : null;
    return {
      type: 'report',
      contextTime,
      positionSeconds: this.#position / sampleRate,
      rate: this.#rate,
      playing: this.#playing,
      cueSeconds: this.#cue / sampleRate,
      loop: loopState,
      keyLockActive: this.#mix.value > 0.5,
      keyLockAvailable: this.#stretcher !== null,
      jogMode: this.#jog,
      motorRate: (this.#reverse ? -1 : 1) * this.#tempoRate * this.#motorLevel,
      reverse: this.#reverse,
      slip: this.#slipEnabled,
      slipSeconds: this.#slipActive ? this.#slipPosition / sampleRate : null,
    };
  }
}

/**
 * Copies source samples `[start, start + dest.length)` into `dest`, reading
 * silence outside the Track and following the active loop.
 */
function fillWindow(dest: Float32Array, source: Float32Array, start: number, loop: KernelLoop | null): void {
  const length = dest.length;
  if (loop?.active && loop.end !== null) {
    const loopLength = loop.end - loop.start;
    for (let i = 0; i < length; i += 1) {
      let index = start + i;
      if (index >= loop.end) index = loop.start + ((index - loop.start) % loopLength);
      else if (loop.wrapped && index < loop.start) index = loop.end - ((loop.start - index) % loopLength);
      const whole = Math.floor(index);
      dest[i] = whole >= 0 && whole < source.length ? source[whole]! : 0;
    }
    return;
  }
  const from = Math.max(0, start);
  const to = Math.min(source.length, start + length);
  dest.fill(0);
  if (to > from) dest.set(source.subarray(from, to), from - start);
}

