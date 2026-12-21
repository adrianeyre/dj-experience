/**
 * Music Moments (ADR-0060): the points in a Track where the music changes in
 * a way the crowd reacts to. Each Track has a timeline of them, part of its
 * `TrackAnalysis`: authored for the bundled Tracks, detected for the
 * player's own (`detectMoments`). Every moment sits on a bar line of the
 * Beat Grid, and the timeline's Drops are always the Track's Drop markers,
 * so the two never disagree. Pure functions over plain data, so the engine,
 * the crowd and Vitest all agree.
 */
import { barSeconds, beatPosition } from './beat-grid.ts';
import type { BeatGrid } from './types.ts';

/** The kinds of Music Moment, in the order the glossary lists them. */
export const MUSIC_MOMENT_KINDS = ['breakdown', 'build', 'drop', 'lead-in', 'bass-back'] as const;
export type MusicMomentKind = (typeof MUSIC_MOMENT_KINDS)[number];

/** One Music Moment: what happens, and where, in seconds of the Track, on a bar line. */
export interface MusicMoment {
  kind: MusicMomentKind;
  seconds: number;
}

/** A Music Moment written against the arrangement: the bar it starts on, counted from the first downbeat. The bundled Tracks ship these. */
export interface AuthoredMoment {
  kind: MusicMomentKind;
  bar: number;
}

export function isMusicMomentKind(value: unknown): value is MusicMomentKind {
  return typeof value === 'string' && (MUSIC_MOMENT_KINDS as readonly string[]).includes(value);
}

/** True for a well-formed authored moment. */
export function isAuthoredMoment(value: unknown): value is AuthoredMoment {
  if (typeof value !== 'object' || value === null) return false;
  const moment = value as Record<string, unknown>;
  return isMusicMomentKind(moment['kind']) && typeof moment['bar'] === 'number' && Number.isInteger(moment['bar']) && moment['bar'] >= 0;
}

/** The bar a position is nearest, counted from the first downbeat. */
export function nearestBar(grid: BeatGrid, seconds: number): number {
  return Math.round(beatPosition(grid, seconds) / grid.beatsPerBar);
}

/** The position of bar `bar` (0 is the first downbeat). */
export function barTime(grid: BeatGrid, bar: number): number {
  return grid.firstDownbeatSeconds + bar * barSeconds(grid);
}

/** A position moved on to the nearest bar line. */
export function snapToBar(grid: BeatGrid, seconds: number): number {
  return barTime(grid, Math.max(0, nearestBar(grid, seconds)));
}

/** The authored timeline in seconds on a Beat Grid: each bar is a bar line of the grid. */
export function authoredToSeconds(grid: BeatGrid, authored: readonly AuthoredMoment[]): MusicMoment[] {
  return authored.map((moment) => ({ kind: moment.kind, seconds: barTime(grid, moment.bar) }));
}

/**
 * A timeline in its one form: every moment snapped to a bar line, sorted,
 * one moment a bar (a Drop wins a bar, then the kinds in glossary order),
 * and its Drops replaced by the Track's Drop markers, so they agree. Without
 * a Beat Grid there's nowhere to put a moment, so there are none.
 */
export function normaliseMoments(moments: readonly MusicMoment[], grid: BeatGrid | null, drops: readonly number[] = []): MusicMoment[] {
  if (!grid) return [];
  const byBar = new Map<number, MusicMomentKind>();
  const rank = (kind: MusicMomentKind) => MUSIC_MOMENT_KINDS.indexOf(kind);
  const place = (kind: MusicMomentKind, seconds: number) => {
    if (!Number.isFinite(seconds)) return;
    const bar = Math.max(0, nearestBar(grid, seconds));
    const there = byBar.get(bar);
    if (there === undefined || rank(kind) < rank(there)) byBar.set(bar, kind);
  };
  for (const drop of drops) place('drop', drop);
  for (const moment of moments) if (moment.kind !== 'drop') place(moment.kind, moment.seconds);
  return [...byBar]
    .toSorted((a, b) => a[0] - b[0])
    .map(([bar, kind]) => ({ kind, seconds: barTime(grid, bar) }));
}

/** Where the Playhead is in a timeline: the moment it's in and the next one, with how far each is in beats. */
export interface MomentPosition {
  /** The last moment at or before the Playhead, and the beats since it started. */
  current: (MusicMoment & { beatsSince: number }) | null;
  /** The first moment after the Playhead, and the beats until it lands. */
  next: (MusicMoment & { beatsUntil: number }) | null;
}

/**
 * The current and next Music Moment at a Playhead position, using the Beat
 * Grid to count beats, so the crowd can see a moment coming and move ahead
 * of it. A moment counts as current from a hair before its downbeat, as the
 * Beat Grid's own beats do.
 */
export function momentAt(moments: readonly MusicMoment[], grid: BeatGrid | null, seconds: number): MomentPosition {
  if (!grid || moments.length === 0) return { current: null, next: null };
  const position = beatPosition(grid, seconds);
  let low = 0;
  let high = moments.length;
  // The first moment after the Playhead.
  while (low < high) {
    const middle = (low + high) >> 1;
    if (beatPosition(grid, moments[middle]!.seconds) <= position + 1e-6) low = middle + 1;
    else high = middle;
  }
  const before = moments[low - 1];
  const after = moments[low];
  return {
    current: before ? { ...before, beatsSince: Math.max(0, position - beatPosition(grid, before.seconds)) } : null,
    next: after ? { ...after, beatsUntil: beatPosition(grid, after.seconds) - position } : null,
  };
}

/** Where a Deck's Music Moments come from, best first: the player's edits, a bundled Track's authored moments, then detection. */
export interface MomentSources {
  /** The player's moments, by bar, without Drops (#221). */
  edited?: readonly AuthoredMoment[] | null;
  /** A bundled Track's authored moments, by bar. */
  authored?: readonly AuthoredMoment[] | null;
  /** Detected moments, in seconds. */
  analysed?: readonly MusicMoment[];
}

/**
 * A Track's timeline from its sources (ADR-0060, #221): the player's edited
 * moments if there are any, else the authored ones, else the detected ones,
 * placed on the Beat Grid with the Drop markers as its Drops.
 */
export function placeTimeline(grid: BeatGrid | null, drops: readonly number[], { edited = null, authored = null, analysed = [] }: MomentSources): MusicMoment[] {
  const source = grid && edited ? authoredToSeconds(grid, edited) : grid && authored ? authoredToSeconds(grid, authored) : analysed;
  return normaliseMoments(source, grid, drops);
}

/** Two Drop markers can't be closer than this. */
export const MIN_DROP_SPACING_SECONDS = 0.05;

/** A timeline the player edited, split into what it becomes: Drop markers, and the other moments by bar. */
export interface EditedTimeline {
  /** Drop markers in seconds, sorted. */
  drops: number[];
  /** Every other moment, by bar, sorted. */
  edited: AuthoredMoment[];
}

const kindName: Record<MusicMomentKind, string> = { breakdown: 'Breakdown', build: 'Build', drop: 'Drop', 'lead-in': 'Lead In', 'bass-back': 'Bass Back' };

/** A Music Moment's kind as the player reads it: "Breakdown", "Lead In". */
export function momentKindName(kind: MusicMomentKind): string {
  return kindName[kind];
}

/**
 * Checks a timeline the player edited (#221). A Drop stays a Drop marker, at
 * the position given; every other moment snaps to its nearest bar line.
 * There's one moment a bar, and none past the end of the Track. Without a
 * Beat Grid there are no bar lines, so only Drops can be placed.
 */
export function checkEditedTimeline(
  moments: readonly MusicMoment[],
  grid: BeatGrid | null,
  durationSeconds: number,
): EditedTimeline | { problem: string } {
  const drops: number[] = [];
  const edited: AuthoredMoment[] = [];
  const bars = new Map<number, MusicMomentKind>();
  const ending = durationSeconds > 0 ? durationSeconds : Infinity;
  for (const moment of moments) {
    const name = momentKindName(moment.kind);
    if (!Number.isFinite(moment.seconds) || moment.seconds < 0) return { problem: `Each ${name} must be a number of seconds from the start.` };
    if (moment.seconds > ending) return { problem: `A ${name} is after the end of the Track.` };
    if (moment.kind !== 'drop' && !grid) return { problem: 'Music Moments sit on bar lines, so the Track needs a Beat Grid first. Tap the tempo to make one.' };
    if (grid) {
      const bar = Math.max(0, nearestBar(grid, moment.seconds));
      if (moment.kind !== 'drop' && barTime(grid, bar) > ending) return { problem: `A ${name} is after the end of the Track.` };
      const there = bars.get(bar);
      if (there) return { problem: `Bar ${bar + 1} has a ${momentKindName(there)} and a ${name}. A bar can have only one Music Moment.` };
      bars.set(bar, moment.kind);
      if (moment.kind !== 'drop') edited.push({ kind: moment.kind, bar });
    }
    if (moment.kind === 'drop') drops.push(moment.seconds);
  }
  drops.sort((a, b) => a - b);
  for (let i = 1; i < drops.length; i += 1) if (drops[i]! - drops[i - 1]! < MIN_DROP_SPACING_SECONDS) return { problem: 'Two Drops are in the same place.' };
  return { drops, edited: edited.toSorted((a, b) => a.bar - b.bar) };
}
