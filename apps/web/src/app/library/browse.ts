/**
 * Searching and sorting the Track picker's lists (PRD §3.2): the Library and
 * the bundled Tracks, by title, BPM, Key or Genre. Plain functions over rows,
 * unit-tested without React.
 */
import { normaliseKey } from '@dj-experience/audio-engine';

/** One Track as the Track picker lists it. */
export interface BrowseRow {
  title: string;
  artist: string | null;
  bpm: number | null;
  key: string | null;
  genre: string | null;
}

export const SORTS = ['title', 'bpm', 'key', 'genre'] as const;
export type BrowseSort = (typeof SORTS)[number];

export const SORT_LABELS: Record<BrowseSort, string> = { title: 'Title', bpm: 'BPM', key: 'Key', genre: 'Genre' };

export function isBrowseSort(value: unknown): value is BrowseSort {
  return SORTS.some((sort) => sort === value);
}

const NOTES: Record<string, number> = { C: 0, 'C♯': 1, D: 2, 'E♭': 3, E: 4, F: 5, 'F♯': 6, G: 7, 'A♭': 8, A: 9, 'B♭': 10, B: 11 };

/**
 * A Key's place on the Camelot wheel, as DJs order Keys for harmonic mixing:
 * 1A to 12A for minor and 1B to 12B for major, as one number (1A = 1, 1B = 1.5,
 * 2A = 2 …). Null for a Key that isn't a recognised musical key.
 */
export function camelotPosition(key: string | null): number | null {
  const normal = normaliseKey(key);
  const match = normal ? /^(\S+) (major|minor)$/.exec(normal) : null;
  const semitone = match ? NOTES[match[1]!] : undefined;
  if (!match || semitone === undefined) return null;
  // Camelot 8A is A minor and 8B is C major; each step round the wheel is a fifth (7 semitones).
  const fromReference = match[2] === 'minor' ? (semitone - 9 + 12) % 12 : (semitone + 12) % 12;
  const steps = (fromReference * 7) % 12;
  const number = ((7 + steps) % 12) + 1;
  return number + (match[2] === 'major' ? 0.5 : 0);
}

/** A search written as a Key with its mode or Camelot number, such as `Am`, `F# major` or `8A`. A bare letter is not one: it's how titles start. */
const KEY_SEARCH = /^\s*(?:[a-g]\s*(?:#|♯|b|♭|sharp|flat)?\s*(?:m|min|minor|maj|major)|(?:1[0-2]|[1-9])\s*[ab])\s*$/i;

/**
 * True when a row matches the search. A search that reads as a Key (`Am`,
 * `A minor`, `8A`) finds Tracks in that Key; otherwise every word must appear
 * in the title, artist, Genre, Key or BPM.
 */
export function matchesSearch(row: BrowseRow, search: string): boolean {
  const asKey = KEY_SEARCH.test(search) ? camelotPosition(search) : null;
  if (asKey !== null) return camelotPosition(row.key) === asKey;
  const words = search.toLowerCase().split(/\s+/).filter((word) => word !== '');
  if (words.length === 0) return true;
  const text = [row.title, row.artist, row.genre, row.key, row.bpm === null ? null : String(Math.round(row.bpm))]
    .filter((part) => part !== null)
    .join(' ')
    .toLowerCase();
  return words.every((word) => text.includes(word));
}

const byTitle = (a: BrowseRow, b: BrowseRow) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base' });

/** Compares two possibly-missing values, missing last, then by title. */
function compareBy<T>(value: (row: BrowseRow) => T | null, compare: (a: T, b: T) => number) {
  return (a: BrowseRow, b: BrowseRow) => {
    const left = value(a);
    const right = value(b);
    if (left === null && right === null) return byTitle(a, b);
    if (left === null) return 1;
    if (right === null) return -1;
    return compare(left, right) || byTitle(a, b);
  };
}

const COMPARE: Record<BrowseSort, (a: BrowseRow, b: BrowseRow) => number> = {
  title: byTitle,
  bpm: compareBy((row) => row.bpm, (a, b) => a - b),
  // Keys follow the Camelot wheel; a Key that isn't one sorts after, by its text.
  key: compareBy(
    (row) => (row.key === null ? null : { position: camelotPosition(row.key), text: row.key }),
    (a, b) => (a.position ?? 99) - (b.position ?? 99) || a.text.localeCompare(b.text),
  ),
  genre: compareBy((row) => row.genre, (a, b) => a.localeCompare(b)),
};

/** The rows that match the search, sorted. Tracks without the sorted value go last. */
export function browse<Row extends BrowseRow>(rows: readonly Row[], search: string, sort: BrowseSort): Row[] {
  return rows.filter((row) => matchesSearch(row, search)).toSorted(COMPARE[sort]);
}

/** A BPM for the list: whole numbers as they are, others to one decimal place. */
export function formatBpm(bpm: number | null): string {
  if (bpm === null) return '–';
  const rounded = Math.round(bpm * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

/** Two Drop markers can't be closer than this, as in the engine. */
const MIN_DROP_SPACING_SECONDS = 0.05;

/** Checks edited Drop markers, returning them sorted, or a reason they can't be saved. */
export function checkDrops(values: readonly string[], durationSeconds: number): { drops: number[] } | { problem: string } {
  const drops: number[] = [];
  for (const [index, value] of values.entries()) {
    const seconds = Number(value);
    if (value.trim() === '' || !Number.isFinite(seconds) || seconds < 0) return { problem: `Drop ${index + 1} must be a number of seconds from the start.` };
    if (durationSeconds > 0 && seconds > durationSeconds) return { problem: `Drop ${index + 1} is after the end of the Track (${formatSeconds(durationSeconds)}).` };
    drops.push(seconds);
  }
  drops.sort((a, b) => a - b);
  for (let i = 1; i < drops.length; i += 1) {
    if (drops[i]! - drops[i - 1]! < MIN_DROP_SPACING_SECONDS) return { problem: 'Two Drops are in the same place.' };
  }
  return { drops };
}

/** A length as m:ss. */
function formatSeconds(seconds: number): string {
  const whole = Math.round(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}
