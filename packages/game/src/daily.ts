/**
 * The Daily Challenge (PRD §8.1, ADR-0022, ADR-0042, #90): a challenge that's
 * the same for every player on a given date. The date seeds the choice of two
 * bundled Tracks (the only Tracks every player has) and of the challenge's
 * goal, and it's also the Set's simulation seed, so the crowd's random draws
 * are the same for everyone too. The best Score for each date is kept in this
 * browser only: there's no global ranking.
 *
 * Pure rules: the web app passes in the bundled Tracks and the date, and saves
 * the best Scores with the rest of the player's progress.
 */
import type { ChallengeDefinition } from './challenges.ts';
import { nextRandom } from './rng.ts';

/** A bundled Track the Daily Challenge can pick: its id and its tempo. */
export interface DailyTrackOption {
  id: string;
  bpm: number;
}

/** One date's Daily Challenge. */
export interface DailyChallenge {
  /** The date it's for, as YYYY-MM-DD. */
  date: string;
  /** The Set's simulation seed, from the date. */
  seed: number;
  /** The two bundled Tracks' ids: the first goes on the left Deck, the second on the right. */
  tracks: readonly [string, string];
  /** The challenge, with an id for the date (`daily-YYYY-MM-DD`). */
  challenge: ChallengeDefinition;
}

/**
 * The second Track's tempo is within this share of the first's where the
 * bundled Tracks allow it, so the pair can be beat matched with the pitch
 * fader. Otherwise the closest tempo is picked.
 */
export const DAILY_TEMPO_RANGE = 0.08;

/**
 * The goals a Daily Challenge can have. Each fits a pair of bundled Tracks
 * about two minutes long: one or two Transitions, a short stretch of high
 * Crowd Energy, or a Drop.
 */
export const DAILY_CHALLENGES: readonly ChallengeDefinition[] = [
  {
    id: 'smooth-handover',
    name: 'Smooth handover',
    description: 'Blend from one Track into the other with a clean Transition and no Trainwreck.',
    goal: { type: 'cleanTransitions', count: 1 },
    failures: [{ type: 'trainwreck' }],
  },
  {
    id: 'locked-in',
    name: 'Locked in',
    description: 'Make a clean Transition without a single Clash.',
    goal: { type: 'cleanTransitions', count: 1 },
    failures: [{ type: 'clash' }],
  },
  {
    id: 'hold-the-room',
    name: 'Hold the room',
    description: 'Keep Crowd Energy at 60 or more for a minute and a half, with no Dead Air.',
    goal: { type: 'sustainEnergy', energy: 60, seconds: 90 },
    failures: [{ type: 'deadAir' }],
  },
  {
    id: 'quick-points',
    name: 'Quick points',
    description: 'Score 500 points in 5 minutes.',
    goal: { type: 'score', points: 500 },
    failures: [{ type: 'timeLimit', seconds: 5 * 60 }],
  },
  {
    id: 'big-moment',
    name: 'Big moment',
    description: 'Land a Drop within 5 minutes, with no Dead Air.',
    goal: { type: 'dropsLanded', count: 1 },
    failures: [{ type: 'deadAir' }, { type: 'timeLimit', seconds: 5 * 60 }],
  },
];

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Whether a string is a real calendar date written as YYYY-MM-DD. */
export function isDailyDate(date: string): boolean {
  const match = DATE.exec(date);
  if (!match) return false;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return parsed.getUTCFullYear() === year && parsed.getUTCMonth() === month - 1 && parsed.getUTCDate() === day;
}

const pad = (value: number) => String(value).padStart(2, '0');

/** A date in the player's own calendar, as YYYY-MM-DD: the Daily Challenge changes at their midnight. */
export function dailyDate(now: Date): string {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** The seed for a date: a 32-bit FNV-1a hash of the date's text, so it's the same in every browser. */
export function dailySeed(date: string): number {
  if (!isDailyDate(date)) throw new RangeError(`A Daily Challenge date must be YYYY-MM-DD, got "${date}"`);
  let hash = 0x811c9dc5;
  for (const char of `daily-challenge:${date}`) {
    hash ^= char.charCodeAt(0);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash;
}

/** Draws an index below `length` from the generator's state. */
function draw(state: number, length: number): { index: number; state: number } {
  const next = nextRandom(state);
  return { index: Math.min(length - 1, Math.floor(next.value * length)), state: next.state };
}

/** The other Tracks the second pick can come from: those near the first's tempo, or the closest ones. */
function partners(first: DailyTrackOption, others: readonly DailyTrackOption[]): DailyTrackOption[] {
  const ratio = (track: DailyTrackOption) => Math.abs(track.bpm / first.bpm - 1);
  const near = others.filter((track) => ratio(track) <= DAILY_TEMPO_RANGE + 1e-9);
  if (near.length > 0) return near;
  const closest = Math.min(...others.map(ratio));
  return others.filter((track) => ratio(track) === closest);
}

/**
 * The Daily Challenge for a date: two bundled Tracks and a challenge, all
 * drawn from the date's seed. The Tracks are sorted by id first, so the order
 * they're listed in doesn't matter. Everyone with the same bundled Tracks gets
 * the same Daily Challenge on the same date.
 */
export function dailyChallenge(date: string, tracks: readonly DailyTrackOption[], challenges: readonly ChallengeDefinition[] = DAILY_CHALLENGES): DailyChallenge {
  const seed = dailySeed(date);
  const pool = [...new Map(tracks.map((track) => [track.id, track])).values()].toSorted((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  if (pool.length < 2) throw new RangeError('The Daily Challenge needs at least two bundled Tracks');
  if (challenges.length === 0) throw new RangeError('The Daily Challenge needs at least one challenge');

  let state = seed;
  const firstDraw = draw(state, pool.length);
  state = firstDraw.state;
  const first = pool[firstDraw.index]!;
  const candidates = partners(
    first,
    pool.filter((track) => track.id !== first.id),
  );
  const secondDraw = draw(state, candidates.length);
  state = secondDraw.state;
  const second = candidates[secondDraw.index]!;
  const challengeDraw = draw(state, challenges.length);
  const base = challenges[challengeDraw.index]!;

  return { date, seed, tracks: [first.id, second.id], challenge: { ...base, id: `daily-${date}` } };
}

/** How a Daily Challenge Set's Score compares with the best one for its date. */
export interface DailyBest {
  date: string;
  /** This Set's Score. */
  score: number;
  /** The best Score for the date before this Set, or null if it's the first for the date. */
  previousBest: number | null;
  /** The best Score for the date, this Set included. */
  best: number;
  /** Whether this Set set a new best for the date. */
  newBest: boolean;
}

/** A date's best Daily Challenge Score, or null if the player hasn't played it. */
export function dailyBestScore(bests: Readonly<Record<string, number>>, date: string): number | null {
  return Object.hasOwn(bests, date) ? bests[date]! : null;
}

/**
 * Adds a Daily Challenge Set's Score to the best Scores by date, keeping the
 * higher one. Pure: the Scores passed in are never changed.
 */
export function recordDailyScore(bests: Readonly<Record<string, number>>, date: string, score: number): { bests: Readonly<Record<string, number>>; result: DailyBest } {
  if (!isDailyDate(date)) throw new RangeError(`A Daily Challenge date must be YYYY-MM-DD, got "${date}"`);
  const points = Number.isFinite(score) && score > 0 ? Math.round(score) : 0;
  const previousBest = dailyBestScore(bests, date);
  const newBest = previousBest === null || points > previousBest;
  const best = newBest ? points : previousBest;
  return { bests: newBest ? { ...bests, [date]: points } : bests, result: { date, score: points, previousBest, best, newBest } };
}

/** Reads saved best Scores by date, keeping only real dates with whole, non-negative Scores. */
export function parseDailyBests(saved: unknown): Record<string, number> {
  const bests: Record<string, number> = {};
  if (typeof saved !== 'object' || saved === null || Array.isArray(saved)) return bests;
  for (const [date, score] of Object.entries(saved)) {
    if (isDailyDate(date) && typeof score === 'number' && Number.isFinite(score) && score >= 0) bests[date] = Math.floor(score);
  }
  return bests;
}
