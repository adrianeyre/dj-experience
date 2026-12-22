/**
 * The Track editor's list of Drops and Music Moments (#221), as plain data so
 * it is unit-tested. Each row is a kind and a position typed in seconds. A
 * Drop row is a Drop marker, kept where it's typed; every other kind snaps
 * to its nearest bar line when saved, as the engine places it (ADR-0060).
 */
import {
  checkEditedTimeline,
  MUSIC_MOMENT_KINDS,
  momentKindName,
  nearestBar,
  type BeatGrid,
  type MusicMoment,
  type MusicMomentKind,
} from '@dj-experience/audio-engine';
import { checkDrops } from './browse.ts';

export interface MomentRow {
  kind: MusicMomentKind;
  /** The position as typed, in seconds. */
  seconds: string;
  /** Where the moment was before editing, to the full precision the Deck has, so an untouched Drop marker doesn't move by rounding. */
  exact?: number;
}

/** A row's position: the exact one it started at if it's still as shown, else as typed. */
const rowSeconds = (row: MomentRow) => (row.exact !== undefined && row.seconds === shown(row.exact) ? row.exact : Number(row.seconds));

/** Positions are shown, and compared, to the hundredth of a second. */
const shown = (seconds: number) => String(Math.round(seconds * 100) / 100);

/** The rows for a Track's Drop markers and its other Music Moments, in Track order. */
export function momentRows(drops: readonly number[], moments: readonly MusicMoment[]): MomentRow[] {
  const all = [...drops.map((seconds) => ({ kind: 'drop' as const, seconds })), ...moments.filter((moment) => moment.kind !== 'drop')];
  return all.toSorted((a, b) => a.seconds - b.seconds).map((moment) => ({ kind: moment.kind, seconds: shown(moment.seconds), exact: moment.seconds }));
}

/** Each row's name for the player and screen readers: "Drop 2", "Music Moment 1", counted within Drops and within the rest. */
export function momentRowNames(rows: readonly MomentRow[]): string[] {
  let drops = 0;
  let others = 0;
  return rows.map((row) => (row.kind === 'drop' ? `Drop ${(drops += 1)}` : `Music Moment ${(others += 1)}`));
}

/** The kinds a row can be: every kind with a Beat Grid, only a Drop without one, as there are no bar lines to put the rest on. */
export function momentKindOptions(grid: BeatGrid | null): { value: MusicMomentKind; label: string }[] {
  return MUSIC_MOMENT_KINDS.filter((kind) => grid || kind === 'drop').map((kind) => ({ value: kind, label: momentKindName(kind) }));
}

/** Where a row's moment lands: "bar 17" for a Music Moment with a Beat Grid, null for a Drop or a position that isn't a number yet. */
export function momentRowBar(row: MomentRow, grid: BeatGrid | null): string | null {
  const seconds = Number(row.seconds);
  if (!grid || row.kind === 'drop' || row.seconds.trim() === '' || !Number.isFinite(seconds) || seconds < 0) return null;
  return `bar ${Math.max(0, nearestBar(grid, seconds)) + 1}`;
}

/** What saving the rows changes. */
export type MomentRowsChange =
  /** Nothing: the rows are as they were. */
  | { change: 'none' }
  /** Only the Drop markers moved: the other moments stay the Track's own, or the player's from before. */
  | { change: 'drops'; drops: number[] }
  /** The player edited the Music Moments: the whole timeline is saved as theirs. */
  | { change: 'moments'; moments: MusicMoment[]; drops: number[] };

/**
 * Checks the rows the player edited against the rows they started from,
 * returning what to save or a reason it can't be. Only a change to a moment
 * that isn't a Drop makes the timeline the player's: moving a Drop alone
 * leaves the Track's detected or authored moments in charge.
 */
export function checkMomentRows(
  rows: readonly MomentRow[],
  original: readonly MomentRow[],
  grid: BeatGrid | null,
  durationSeconds: number,
): MomentRowsChange | { problem: string } {
  const names = momentRowNames(rows);
  const moments: MusicMoment[] = [];
  for (const [index, row] of rows.entries()) {
    const seconds = rowSeconds(row);
    if (row.seconds.trim() === '' || !Number.isFinite(seconds) || seconds < 0) return { problem: `${names[index]} must be a number of seconds from the start.` };
    moments.push({ kind: row.kind, seconds });
  }
  const dropValues = rows.filter((row) => row.kind === 'drop').map((row) => row.seconds);
  const drops = checkDrops(dropValues, durationSeconds);
  if ('problem' in drops) return drops;
  const checked = checkEditedTimeline(moments, grid, durationSeconds);
  if ('problem' in checked) return checked;

  const others = (list: readonly MomentRow[]) =>
    list
      .filter((row) => row.kind !== 'drop')
      .map((row) => `${row.kind}@${grid ? Math.max(0, nearestBar(grid, rowSeconds(row))) : row.seconds}`)
      .toSorted();
  const sameOthers = others(rows).join() === others(original).join();
  const originalDrops = original.filter((row) => row.kind === 'drop').map(rowSeconds).toSorted((a, b) => a - b);
  const sameDrops = originalDrops.length === checked.drops.length && originalDrops.every((value, index) => Math.abs(value - checked.drops[index]!) < 1e-6);
  if (sameOthers && sameDrops) return { change: 'none' };
  if (sameOthers) return { change: 'drops', drops: checked.drops };
  return { change: 'moments', moments, drops: checked.drops };
}
