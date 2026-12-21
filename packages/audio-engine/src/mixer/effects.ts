/**
 * The Mixer's effects section (PRD §3.4, §4.4): a beat-synced effect on one
 * Channel or the master, as on a club mixer. Pure maths over the controls'
 * positions and the tempo, so Vitest checks it and the audio graph only
 * applies the numbers (ADR-0025).
 *
 * The echo, reverb and flanger add a wet signal on top of the untouched dry
 * one, so turning one on never takes anything away, and turning it off lets
 * the tail (the echoes, the reverb) die away naturally instead of cutting it.
 * The sweep filter is the exception: a filter has to replace what it filters,
 * so it takes the Level/Depth knob's share of the target's dry signal away
 * and puts the swept signal in its place (ADR-0049).
 */

/** The effects a Mixer Model's effects section offers. */
export const EFFECT_TYPES = ['echo', 'reverb', 'flanger', 'sweep'] as const;
export type EffectType = (typeof EFFECT_TYPES)[number];

/** Where the effect goes: one Channel, or the whole master. */
export const EFFECT_TARGETS = ['left', 'right', 'master'] as const;
export type EffectTarget = (typeof EFFECT_TARGETS)[number];

/** The beat lengths the effect can sync to: an echo's spacing, a reverb's decay, or a flanger's or sweep filter's sweep. */
export const EFFECT_BEATS = [0.25, 0.5, 0.75, 1, 2, 4, 8, 16] as const;
export type EffectBeats = (typeof EFFECT_BEATS)[number];

/** The effect types as a sentence, for messages: "echo", "reverb", "flanger" or "sweep". */
export const EFFECT_TYPES_TEXT = `${EFFECT_TYPES.slice(0, -1)
  .map((type) => `"${type}"`)
  .join(', ')} or "${EFFECT_TYPES.at(-1)}"`;

export const isEffectType = (value: unknown): value is EffectType => EFFECT_TYPES.some((type) => type === value);
export const isEffectTarget = (value: unknown): value is EffectTarget => EFFECT_TARGETS.some((target) => target === value);
export const isEffectBeats = (value: unknown): value is EffectBeats => EFFECT_BEATS.some((beats) => beats === value);

export interface EffectsState {
  type: EffectType;
  beats: EffectBeats;
  target: EffectTarget;
  /** The Level/Depth knob, from 0 (dry) to 1 (most wet and longest tail). */
  level: number;
  on: boolean;
}

export const DEFAULT_EFFECTS: Readonly<EffectsState> = { type: 'echo', beats: 0.75, target: 'master', level: 0.5, on: false };

/** The tempo effects sync to when no Deck has a Beat Grid. */
export const FALLBACK_EFFECT_BPM = 120;

/** The longest echo the graph's delay line holds. */
export const MAX_ECHO_SECONDS = 8;

/** An echo's feedback ranges from this at a Level of 0 to `ECHO_FEEDBACK_MAX` at 1. Below 1, so echoes always die away. */
export const ECHO_FEEDBACK_MIN = 0.3;
export const ECHO_FEEDBACK_MAX = 0.75;

/** A flanger's delay sweeps between these, in seconds. */
export const FLANGER_MIN_DELAY_SECONDS = 0.0005;
export const FLANGER_MAX_DELAY_SECONDS = 0.006;
export const FLANGER_FEEDBACK_MAX = 0.7;

/**
 * A reverb's decay (RT60) is the beat length, kept within these. It moves in
 * steps of an eighth of an octave, so dragging a tempo fader with the reverb
 * on doesn't rebuild its impulse response on every move.
 */
export const REVERB_DECAY_RANGE = [0.2, 8] as const;
const REVERB_STEPS_PER_OCTAVE = 8;

/** The sweep filter is a resonant low-pass whose cutoff sweeps between these, evenly in octaves. */
export const SWEEP_LOW_HZ = 200;
export const SWEEP_HIGH_HZ = 8000;
export const SWEEP_Q = 8;

export interface EffectParams {
  /** How much of each place goes into the effect: 1 for the target while the effect is on, else 0. */
  sends: Record<EffectTarget, number>;
  /** How much of each place's own signal goes on to the master: 1, except the target under the sweep filter. */
  dry: Record<EffectTarget, number>;
  echo: { delaySeconds: number; feedback: number; wet: number };
  reverb: { decaySeconds: number; wet: number };
  flanger: { delaySeconds: number; depthSeconds: number; lfoHz: number; feedback: number; wet: number };
  /** The cutoff sweeps `depthCents` either side of `centreHz`, once every `1 / lfoHz` seconds. */
  sweep: { centreHz: number; depthCents: number; lfoHz: number; q: number; wet: number };
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** Seconds per beat at `bpm`, falling back to 120 BPM for a missing or nonsense tempo. */
export function effectBeatSeconds(bpm: number | null): number {
  return 60 / (bpm !== null && Number.isFinite(bpm) && bpm > 0 ? bpm : FALLBACK_EFFECT_BPM);
}

/**
 * What the graph sets for the effects section. `available` is false on a
 * Mixer Model without an effects section, which keeps every send at 0.
 */
export function effectParams(state: EffectsState, bpm: number | null, available = true): EffectParams {
  const level = clamp(state.level, 0, 1);
  const active = available && state.on;
  const beat = effectBeatSeconds(bpm);
  const sends: Record<EffectTarget, number> = { left: 0, right: 0, master: 0 };
  const dry: Record<EffectTarget, number> = { left: 1, right: 1, master: 1 };
  if (active) sends[state.target] = 1;
  if (active && state.type === 'sweep') dry[state.target] = 1 - level;
  const span = state.beats * beat;
  return {
    sends,
    dry,
    echo: {
      delaySeconds: clamp(span, 0.01, MAX_ECHO_SECONDS),
      feedback: ECHO_FEEDBACK_MIN + (ECHO_FEEDBACK_MAX - ECHO_FEEDBACK_MIN) * level,
      wet: state.type === 'echo' ? level : 0,
    },
    reverb: {
      decaySeconds: reverbDecaySeconds(span),
      wet: state.type === 'reverb' ? level : 0,
    },
    flanger: {
      delaySeconds: (FLANGER_MIN_DELAY_SECONDS + FLANGER_MAX_DELAY_SECONDS) / 2,
      depthSeconds: (FLANGER_MAX_DELAY_SECONDS - FLANGER_MIN_DELAY_SECONDS) / 2,
      // One sweep, down and back up, every `beats` beats.
      lfoHz: 1 / Math.max(span, 0.01),
      feedback: FLANGER_FEEDBACK_MAX * level,
      wet: state.type === 'flanger' ? level : 0,
    },
    sweep: {
      centreHz: Math.sqrt(SWEEP_LOW_HZ * SWEEP_HIGH_HZ),
      depthCents: 600 * Math.log2(SWEEP_HIGH_HZ / SWEEP_LOW_HZ),
      // Down and back up once every `beats` beats, like the flanger.
      lfoHz: 1 / Math.max(span, 0.01),
      q: SWEEP_Q,
      wet: state.type === 'sweep' ? level : 0,
    },
  };
}

/** A reverb's decay for a beat length in seconds: within range, in eighth-of-an-octave steps. */
export function reverbDecaySeconds(spanSeconds: number): number {
  const [min, max] = REVERB_DECAY_RANGE;
  const stepped = 2 ** (Math.round(Math.log2(Math.max(spanSeconds, 1e-6)) * REVERB_STEPS_PER_OCTAVE) / REVERB_STEPS_PER_OCTAVE);
  return clamp(stepped, min, max);
}

/** Where the sweep filter's cutoff is, `phase` of the way (0 to 1) through one sweep: the centre at 0, highest a quarter of the way, lowest three quarters. */
export function sweepCutoffHz(params: EffectParams['sweep'], phase: number): number {
  // The LFO is a sine on the filter's detune, so the cutoff moves evenly in octaves.
  const cents = params.depthCents * Math.sin(2 * Math.PI * phase);
  return params.centreHz * 2 ** (cents / 1200);
}

/**
 * The echo's repeats, each one `feedback` times the last: how loud the
 * `n`th repeat (from 1) of a signal is, relative to the signal.
 */
export function echoRepeatGain(params: EffectParams['echo'], n: number): number {
  return params.wet * params.feedback ** (n - 1);
}
