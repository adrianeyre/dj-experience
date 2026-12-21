/**
 * The lighting scheduler (ADR-0015): it turns the Lead Deck's Beat Grid and
 * the engine clock into beat, bar, phrase and Drop cues, at the moment each is
 * heard. Lights never listen to the audio itself.
 *
 * Every frame it reads where the Lead Deck's Playhead is (the engine estimates
 * it for the snapshot's audio-clock time), looks ahead to when the frame
 * reaches the screen, and works back by the output latency to what the player
 * hears at that moment. Each cue carries the exact audio-clock
 * time it's heard at, so an effect started by a cue is timed from the beat
 * itself, not from whichever frame noticed it. Nothing accumulates between
 * frames, so cues can't drift over a Track.
 *
 * Pure functions over plain data, so Vitest checks them against fixture Beat
 * Grids (ADR-0025).
 */
import { BEATS_PER_BAR, beatPosition, beatSeconds, type BeatGrid, type DeckId } from '@dj-experience/audio-engine';

/** Bars in a phrase: lights change look every 8 bars (32 beats), as dance music changes section. */
export const PHRASE_BARS = 8;
export const BEATS_PER_PHRASE = BEATS_PER_BAR * PHRASE_BARS;

/**
 * A Playhead move bigger than this between frames, beyond what the rate
 * explains, is a jump (a seek, Hot Cue, Beat Jump or Loop): the scheduler
 * starts again from the new position instead of firing every cue in between.
 */
export const JUMP_TOLERANCE_SECONDS = 0.25;

export type CueType = 'beat' | 'bar' | 'phrase' | 'drop';

export interface Cue {
  type: CueType;
  /** The audio-clock time the cue is heard at, in seconds. */
  at: number;
  /** Beats from the first downbeat (for a Drop, the beat it lands nearest). */
  beat: number;
}

/** What the scheduler reads each frame. */
export interface CueInput {
  /** The audio-clock time the Lead Deck's position is true at. */
  contextTime: number;
  /** Seconds from the engine rendering audio to the player hearing it (base plus output latency). */
  latencySeconds: number;
  /** Seconds from this frame being drawn to it reaching the screen: the lights are drawn this far ahead. */
  displaySeconds: number;
  /** The Lead Deck, if any Deck is playing with a Beat Grid. */
  lead: {
    deck: DeckId;
    grid: BeatGrid;
    positionSeconds: number;
    /** Seconds of Track per second; negative when going backwards. */
    rate: number;
    playing: boolean;
    drops: readonly number[];
  } | null;
}

/** Where the music is, for effects that move continuously with the beat. */
export interface BeatClock {
  /** Beats since the first downbeat, with a fraction: 12.25 is a quarter of the way through beat 12. */
  position: number;
  /** One beat, in seconds of audio-clock time at the current rate. */
  beatSeconds: number;
  /** How far through the beat, bar and phrase, each from 0 to 1. */
  beatPhase: number;
  barPhase: number;
  phrasePhase: number;
  /** Which bar and phrase this is, from 0 at the first downbeat. */
  bar: number;
  phrase: number;
}

export interface CueFrame {
  /** The audio-clock time this frame reaches the screen, and so the time the music it shows is heard. */
  time: number;
  /** Where the music is, or null when nothing with a Beat Grid is playing. */
  clock: BeatClock | null;
  /**
   * Every cue for this frame, in order: those heard since the last frame and
   * any due within the next half frame, so each lands on the frame nearest
   * to it. A cue's `at` can be a little after `time`.
   */
  cues: Cue[];
}

export interface CueScheduler {
  update(input: CueInput): CueFrame;
  /** Forgets where it was, so the next update fires nothing until the music moves on. */
  reset(): void;
}

const floorMod = (value: number, divisor: number) => value - Math.floor(value / divisor) * divisor;

/** The Beat Grid clock at a Track position. */
export function beatClock(grid: BeatGrid, positionSeconds: number, rate: number): BeatClock {
  const position = beatPosition(grid, positionSeconds);
  const beat = Math.floor(position);
  const bar = Math.floor(position / BEATS_PER_BAR);
  const phrase = Math.floor(position / BEATS_PER_PHRASE);
  return {
    position,
    beatSeconds: beatSeconds(grid) / Math.max(1e-6, Math.abs(rate)),
    beatPhase: position - beat,
    barPhase: floorMod(position, BEATS_PER_BAR) / BEATS_PER_BAR,
    phrasePhase: floorMod(position, BEATS_PER_PHRASE) / BEATS_PER_PHRASE,
    bar,
    phrase,
  };
}

interface Heard {
  deck: DeckId;
  grid: BeatGrid;
  seconds: number;
  time: number;
  /** The Track position cues have been fired up to (it runs half a frame ahead). */
  firedTo: number;
}

/** A corrected Beat Grid (a shift, a new downbeat or BPM) moves every beat, so the scheduler starts again. */
const sameGrid = (a: BeatGrid, b: BeatGrid) => a.bpm === b.bpm && a.firstDownbeatSeconds === b.firstDownbeatSeconds;

/**
 * Creates a lighting scheduler. Call `update` once per frame with the engine
 * snapshot's Lead Deck.
 */
export function createCueScheduler(): CueScheduler {
  let last: Heard | null = null;

  return {
    reset() {
      last = null;
    },
    update({ contextTime, latencySeconds, displaySeconds, lead }) {
      // When this frame reaches the screen, on the audio clock.
      const time = contextTime + displaySeconds;
      if (!lead || !lead.playing || !(lead.grid.bpm > 0)) {
        last = null;
        return { time, clock: null, cues: [] };
      }
      // The Track position heard then: what was rendered `latencySeconds` before it.
      const seconds = lead.positionSeconds + lead.rate * (displaySeconds - latencySeconds);
      const clock = beatClock(lead.grid, seconds, lead.rate);
      // A cue lands on the frame nearest to it, not the first one after it: so fire up to half a frame ahead.
      const ahead = seconds + Math.max(0, lead.rate) * (displaySeconds / 2);
      const previous = last;
      last = { deck: lead.deck, grid: lead.grid, seconds, time, firedTo: ahead };
      if (!previous || previous.deck !== lead.deck || !sameGrid(previous.grid, lead.grid) || lead.rate <= 0) return { time, clock, cues: [] };
      const elapsed = time - previous.time;
      const expected = previous.seconds + lead.rate * elapsed;
      if (Math.abs(seconds - expected) > JUMP_TOLERANCE_SECONDS) return { time, clock, cues: [] };
      // The position estimate wobbles by a millisecond or two: never fire a cue twice, or skip one, for that.
      last.firedTo = Math.max(ahead, previous.firedTo);
      if (!(ahead > previous.firedTo)) return { time, clock, cues: [] };
      return { time, clock, cues: cuesBetween(lead.grid, previous.firedTo, ahead, time + (ahead - seconds) / lead.rate, lead.rate, lead.drops) };
    },
  };
}

/**
 * Every cue on the grid after Track position `from` up to and including `to`,
 * with the audio-clock time each is heard at, given that `to` is heard at
 * `time` and playback runs at `rate`.
 */
export function cuesBetween(grid: BeatGrid, from: number, to: number, time: number, rate: number, drops: readonly number[] = []): Cue[] {
  const cues: Cue[] = [];
  const at = (seconds: number) => time - (to - seconds) / rate;
  const first = Math.floor(beatPosition(grid, from) + 1e-9) + 1;
  const last = Math.floor(beatPosition(grid, to) + 1e-9);
  for (let beat = first; beat <= last; beat += 1) {
    const seconds = grid.firstDownbeatSeconds + beat * beatSeconds(grid);
    const when = at(seconds);
    cues.push({ type: 'beat', at: when, beat });
    if (floorMod(beat, BEATS_PER_BAR) === 0) cues.push({ type: 'bar', at: when, beat });
    if (floorMod(beat, BEATS_PER_PHRASE) === 0) cues.push({ type: 'phrase', at: when, beat });
  }
  for (const drop of drops) {
    if (drop > from && drop <= to) cues.push({ type: 'drop', at: at(drop), beat: Math.round(beatPosition(grid, drop)) });
  }
  return cues.toSorted((a, b) => a.at - b.at);
}
