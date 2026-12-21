/**
 * Effects and extras on the crowd (PRD §4.4, §6.1, ADR-0049): good use of the
 * effects section, the sample pads and the MC button lifts Crowd Energy, and
 * overusing them tires the crowd. Every threshold is a game parameter
 * (`params.ts`); these are the pure timing rules.
 */
import { beatSeconds, type EffectTarget, type EffectType } from '@dj-experience/audio-engine';
import type { GameDeckInput } from './detection.ts';

/** The extras the crowd reacts to. The Drum Machine isn't one: the PRD gives it no effect on Crowd Energy. */
export type Extra = 'effect' | 'samplePad' | 'mc';

/**
 * How the crowd took an extra: `good` lifts Crowd Energy, `overused` lowers
 * it, and `neutral` (badly timed, or too soon after the last good one) does
 * neither.
 */
export type ExtraJudgement = 'good' | 'neutral' | 'overused';

/** The effects section as the game reads it; recordings made before it was read leave it out. */
export interface GameEffectsInput {
  on: boolean;
  type: EffectType;
  target: EffectTarget;
  /** The Level/Depth knob, 0 to 1. */
  level: number;
}

/** A pad's or shout's timing rule: it lands well from `earlyBeats` before a boundary to `lateBeats` after it. */
export interface ExtraTimingRule {
  earlyBeats: number;
  lateBeats: number;
}

/** Where a Deck's playhead is in beats from its Beat Grid's first downbeat, or null without a Beat Grid or Track. */
export function beatsIntoTrack(deck: GameDeckInput): number | null {
  if (!deck.track || !deck.beatGrid) return null;
  return (deck.positionSeconds - deck.beatGrid.firstDownbeatSeconds) / beatSeconds(deck.beatGrid);
}

/**
 * Beats from the nearest boundary (every `boundaryBeats` beats from the first
 * downbeat) to where something `landsInBeats` from now lands: negative before
 * the boundary, positive after.
 */
export function beatsFromBoundary(beats: number, landsInBeats: number, boundaryBeats: number): number {
  const landing = beats + landsInBeats;
  return landing - Math.round(landing / boundaryBeats) * boundaryBeats;
}

/**
 * True when a pad or shout used now, on a Deck at `beats` into its Track,
 * lands within the rule's window around a boundary: an airhorn on the
 * downbeat of a new section, a riser that peaks on one, a shout in the run-up
 * to one.
 */
export function landsOnBoundary(beats: number | null, landsInBeats: number, boundaryBeats: number, rule: ExtraTimingRule): boolean {
  if (beats === null) return false;
  const offset = beatsFromBoundary(beats, landsInBeats, boundaryBeats);
  return offset >= -rule.earlyBeats - 1e-9 && offset <= rule.lateBeats + 1e-9;
}
