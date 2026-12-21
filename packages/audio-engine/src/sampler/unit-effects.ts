/**
 * A Sampler Model's on-board effects (#183, ADR-0057): a small set of
 * tempo-synced effects built into each unit, applied to that unit's sounds
 * before they reach the master. Pure maths over sample arrays, so Vitest
 * checks what each one does to a sound (ADR-0025).
 *
 * Every effect here is linear: an echo (a delay with feedback), a ping-pong
 * echo (the same, bouncing between the speakers) and a trans (a gate that
 * chops the sound on the beat). For a linear effect, processing each sound
 * the unit plays and adding them up is exactly the same as processing the
 * unit's output, so the runtime applies the effect to each hit as it renders
 * it. The trans changes over time, so it's told where on the unit's clock the
 * hit starts, and it cuts every hit on the same beat lines.
 */
import type { RenderedSound } from './synth.ts';

/** The effects a unit has: an echo, a ping-pong echo and a trans (a beat-synced gate). */
export const UNIT_EFFECT_TYPES = ['echo', 'pingPong', 'trans'] as const;
export type UnitEffectType = (typeof UNIT_EFFECT_TYPES)[number];
export const isUnitEffectType = (value: unknown): value is UnitEffectType => UNIT_EFFECT_TYPES.some((type) => type === value);

/** What each effect is called, for screens. */
export const UNIT_EFFECT_LABELS: Readonly<Record<UnitEffectType, string>> = { echo: 'Echo', pingPong: 'Ping Pong', trans: 'Trans' };

/** The beat lengths an effect syncs to: an echo's spacing, or how often the trans opens. */
export const UNIT_EFFECT_BEATS = [0.25, 0.5, 0.75, 1] as const;
export type UnitEffectBeats = (typeof UNIT_EFFECT_BEATS)[number];
export const isUnitEffectBeats = (value: unknown): value is UnitEffectBeats => UNIT_EFFECT_BEATS.some((beats) => beats === value);

/** One unit's effect: which one, its beat length, its depth (0 to 1) and whether it's on. */
export interface UnitEffectState {
  type: UnitEffectType;
  beats: UnitEffectBeats;
  depth: number;
  on: boolean;
}

export const DEFAULT_UNIT_EFFECT: Readonly<UnitEffectState> = { type: 'echo', beats: 0.5, depth: 0.5, on: false };

/** An echo's feedback, from this at a depth of 0 to `ECHO_FEEDBACK_MAX` at 1. Below 1, so echoes always die away. */
export const ECHO_FEEDBACK_MIN = 0.25;
export const ECHO_FEEDBACK_MAX = 0.6;
/** Echoes stop once they are this quiet (−60 dB), or after `MAX_ECHO_REPEATS`, so a hit's tail stays short. */
export const ECHO_FLOOR = 0.001;
export const MAX_ECHO_REPEATS = 16;
/** How long the trans takes to open or close, so its cuts don't click. */
export const TRANS_RAMP_SECONDS = 0.002;
/** The trans is open for this share of each beat length, and closed for the rest. */
export const TRANS_OPEN_SHARE = 0.5;
/** Depth is applied in steps this size, so the runtime can keep what it renders. */
export const DEPTH_STEP = 0.05;

export const quantiseDepth = (depth: number): number => Math.round(Math.min(1, Math.max(0, depth)) / DEPTH_STEP) * DEPTH_STEP;

/** An echo's feedback at a depth: how loud each repeat is next to the one before. */
export function echoFeedback(depth: number): number {
  return ECHO_FEEDBACK_MIN + quantiseDepth(depth) * (ECHO_FEEDBACK_MAX - ECHO_FEEDBACK_MIN);
}

/** How many repeats an echo keeps before they fall below `ECHO_FLOOR`. */
export function echoRepeats(feedback: number): number {
  return Math.min(MAX_ECHO_REPEATS, Math.ceil(Math.log(ECHO_FLOOR) / Math.log(feedback)));
}

/**
 * The trans's gain at a time on the unit's clock (seconds after a downbeat):
 * 1 while open, `1 - depth` while closed, with short ramps between.
 */
export function transGain(clockSeconds: number, periodSeconds: number, depth: number): number {
  const closed = 1 - quantiseDepth(depth);
  const phase = (((clockSeconds % periodSeconds) + periodSeconds) % periodSeconds) / periodSeconds;
  const open = TRANS_OPEN_SHARE;
  const ramp = Math.min(TRANS_RAMP_SECONDS / periodSeconds, open / 2, (1 - open) / 2);
  // Opens over the ramp at the start of each period, closes over the ramp before the open share ends.
  let level: number;
  if (phase < ramp) level = phase / ramp;
  else if (phase < open - ramp) level = 1;
  else if (phase < open) level = (open - phase) / ramp;
  else level = 0;
  return closed + (1 - closed) * level;
}

export interface UnitEffectParams {
  type: UnitEffectType;
  beats: UnitEffectBeats;
  depth: number;
}

/**
 * A sound with a unit's effect applied. `beatSeconds` is one beat at the
 * unit's tempo; `clockSeconds` is where on the unit's clock the sound starts,
 * from a downbeat, which only the trans uses. The input is never changed.
 */
export function applyUnitEffect(sound: RenderedSound, effect: UnitEffectParams, beatSeconds: number, clockSeconds = 0): RenderedSound {
  const { sampleRate } = sound;
  const length = sound.channels[0]?.length ?? 0;
  const periodSeconds = effect.beats * beatSeconds;
  if (effect.type === 'trans') {
    const channels = sound.channels.map((input) => {
      const output = new Float32Array(input.length);
      for (let i = 0; i < input.length; i += 1) output[i] = input[i]! * transGain(clockSeconds + i / sampleRate, periodSeconds, effect.depth);
      return output;
    });
    return { sampleRate, channels };
  }
  const feedback = echoFeedback(effect.depth);
  const repeats = echoRepeats(feedback);
  const delay = Math.max(1, Math.round(periodSeconds * sampleRate));
  const outLength = length + repeats * delay;
  const left = sound.channels[0] ?? new Float32Array(0);
  const right = sound.channels[1] ?? left;
  if (effect.type === 'echo') {
    const channels = sound.channels.map((input) => {
      const output = new Float32Array(outLength);
      output.set(input);
      let gain = 1;
      for (let repeat = 1; repeat <= repeats; repeat += 1) {
        gain *= feedback;
        const offset = repeat * delay;
        for (let i = 0; i < input.length; i += 1) output[offset + i]! += input[i]! * gain;
      }
      return output;
    });
    return { sampleRate, channels };
  }
  // Ping pong: the dry sound stays where it was; the repeats take turns, right first, then left, each from the mono sum.
  const outLeft = new Float32Array(outLength);
  const outRight = new Float32Array(outLength);
  outLeft.set(left);
  outRight.set(right);
  let gain = 1;
  for (let repeat = 1; repeat <= repeats; repeat += 1) {
    gain *= feedback;
    const offset = repeat * delay;
    const output = repeat % 2 === 1 ? outRight : outLeft;
    for (let i = 0; i < length; i += 1) output[offset + i]! += ((left[i]! + right[i]!) / 2) * gain;
  }
  return { sampleRate, channels: [outLeft, outRight] };
}
