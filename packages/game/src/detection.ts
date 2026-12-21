/**
 * Transition and Clash measurement from engine state, never from the output
 * audio (ADR-0013, PRD §6.2): each Deck's Beat Grid, effective playback rate,
 * position and Audible Gain on the master. Pure functions, so every rule is
 * unit-tested with scripted snapshots.
 */
import type { GameEffectsInput } from './extras.ts';
import { beatPhase, beatSeconds, DECK_IDS, type DeckId, type DeckSnapshot, type MixerChannelSnapshot } from '@dj-experience/audio-engine';

/**
 * A Deck's state as the game reads it: only what the rules need, so recorded
 * streams stay small. `jog` is what the jog is doing, for when a Scratch
 * starts; recordings made before it was added leave it out.
 */
export type GameDeckInput = Pick<DeckSnapshot, 'track' | 'playing' | 'positionSeconds' | 'rate' | 'beatGrid'> & { jog?: DeckSnapshot['jog'] };
/** `eq` is each EQ band's knob (-1 kill, 0 flat), for the smooth EQ blend award; recordings made before it was added leave it out. */
export type GameChannelInput = Pick<MixerChannelSnapshot, 'audibleGain' | 'cue'> & { eq?: readonly number[] };

/** The engine snapshot as the game reads it. A full `EngineSnapshot` is one. */
export interface GameEngineInput {
  decks: Record<DeckId, GameDeckInput>;
  /** `effects` is the effects section (ADR-0049); recordings made before it was read leave it out. */
  mixer: { channels: Record<DeckId, GameChannelInput>; master: { level: number }; effects?: GameEffectsInput };
}

/** A rate slower than this, either way, is a stopped Playhead (a held jog, a paused Deck). */
const MOVING_RATE = 0.01;

/** True while the Deck's Playhead is moving through a loaded Track. */
export function isMoving(deck: GameDeckInput): boolean {
  return deck.track !== null && Math.abs(deck.rate) > MOVING_RATE;
}

/**
 * True when the Deck can be heard on the master at or above `gain`. Only the
 * master counts: a Deck in the headphones (cue) with its fader down is never
 * audible here, whatever its cue button says (ADR-0013).
 */
export function isAudibleOnMaster(input: GameEngineInput, deck: DeckId, gain: number): boolean {
  return input.mixer.master.level > 0 && isMoving(input.decks[deck]) && input.mixer.channels[deck].audibleGain >= gain;
}

/** A Transition: both Decks audible on the master (GLOSSARY.md). */
export function isTransition(input: GameEngineInput, audibleGain: number): boolean {
  return DECK_IDS.every((deck) => isAudibleOnMaster(input, deck, audibleGain));
}

/** True when nothing can be heard on the master. */
export function isMasterSilent(input: GameEngineInput, silentGain: number): boolean {
  return !DECK_IDS.some((deck) => isAudibleOnMaster(input, deck, silentGain));
}

/** Where a moving Deck is in its beat, in real seconds: the beat's length now and the time since its last beat. */
function beatClock(deck: GameDeckInput): { period: number; sinceBeat: number } | null {
  if (!deck.beatGrid || !isMoving(deck)) return null;
  const period = beatSeconds(deck.beatGrid) / Math.abs(deck.rate);
  return { period, sinceBeat: beatPhase(deck.beatGrid, deck.positionSeconds) * period };
}

/**
 * How far apart the two Decks' beats are right now, in seconds of real time,
 * from 0 up to half a beat. Beats are compared on the shorter beat, so a
 * Track at half or double the other's tempo can still be in time. A tempo
 * mismatch shows up as drift that grows from tick to tick. Null when either
 * Deck has no Beat Grid or isn't moving, so it can't be measured.
 */
export function beatDriftSeconds(a: GameDeckInput, b: GameDeckInput): number | null {
  const first = beatClock(a);
  const second = beatClock(b);
  if (!first || !second) return null;
  const period = Math.min(first.period, second.period);
  const offset = mod(first.sinceBeat - second.sinceBeat, period);
  return Math.min(offset, period - offset);
}

function mod(value: number, divisor: number): number {
  return ((value % divisor) + divisor) % divisor;
}
