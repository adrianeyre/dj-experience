/**
 * The Set Summary (#78): what the player sees when a Set ends. It shows the
 * Score, the best combo, Trainwrecks, Crowd Energy over the Set, XP earned,
 * any unlocks, the change in the Venue's Reputation and any Achievements.
 * Crowd Energy is sampled about once a second while the Set runs, so an
 * hour-long Set is a few thousand numbers.
 */
import type { ChallengeSnapshot } from './challenges.ts';
import type { DailyBest } from './daily.ts';
import type { Difficulty } from './difficulty.ts';
import { DEFAULT_MODE, earnsProgress, type Mode } from './mode.ts';
import type { GameSnapshot } from './simulation.ts';

/** Crowd Energy at one moment in the Set. */
export interface EnergySample {
  seconds: number;
  energy: number;
}

/** Seconds between Crowd Energy samples for the Set Summary's graph. */
export const ENERGY_SAMPLE_SECONDS = 1;

/** Points of Score per point of XP (PRD §8.2: XP is earned from Scores). */
export const SCORE_PER_XP = 10;

/** XP earned from a Set's Score: whole points only, never negative. */
export function xpForScore(score: number): number {
  return Number.isFinite(score) && score > 0 ? Math.floor(score / SCORE_PER_XP) : 0;
}

/**
 * Adds a snapshot's Crowd Energy to the samples when a sample is due: the
 * first snapshot, then one every `interval` seconds of Set time. Returns true
 * when it added one.
 */
export function sampleCrowdEnergy(samples: EnergySample[], snapshot: Pick<GameSnapshot, 'seconds' | 'crowdEnergy'>, interval = ENERGY_SAMPLE_SECONDS): boolean {
  const last = samples.at(-1);
  if (last && snapshot.seconds - last.seconds < interval - 1e-9) return false;
  samples.push({ seconds: snapshot.seconds, energy: snapshot.crowdEnergy });
  return true;
}

/** A Venue's Reputation before and after a Set. */
export interface ReputationChange {
  venue: string;
  /** The Venue's name, for the Set Summary. */
  venueName: string;
  before: number;
  after: number;
}

export interface SetSummary {
  difficulty: Difficulty;
  /** The Mode the Set was played in. Free Play has no Score or XP (PRD §8.1). */
  mode: Mode;
  /** How long the Set lasted, in seconds of Set time. */
  seconds: number;
  /** The Score, rounded to whole points as the HUD shows it. 0 in Free Play, which has no Score. */
  score: number;
  bestCombo: number;
  trainwrecks: number;
  transitions: number;
  cleanTransitions: number;
  clashes: number;
  dropsLanded: number;
  deadAirs: number;
  requestsMet: number;
  requestsMissed: number;
  /**
   * The share of the Set's Lead Deck time, from 0 to 1, spent on a Genre the
   * Venue favours (PRD §6.6). Null when the Venue favours no Genre or nothing
   * played.
   */
  favouredGenreShare: number | null;
  /** Crowd Energy over the Set, ending with its value when the Set ended. */
  energy: readonly EnergySample[];
  /** Crowd Energy averaged over the Set's time. */
  averageEnergy: number;
  /** XP earned: none in Free Play. */
  xpEarned: number;
  /** What this Set unlocked, by name (#75). */
  unlocks: readonly string[];
  /** The Venue's Reputation before and after the Set (#76), or null when the Set didn't change it (Free Play). */
  reputation: ReputationChange | null;
  /** Achievements unlocked during or at the end of this Set, by name (#77). */
  achievements: readonly string[];
  /** Challenge Mode's challenge as the Set ended, or null (#80). */
  challenge: ChallengeSnapshot | null;
  /** A Daily Challenge Set's Score against the best for its date (#90), or null in other Modes. Filled in by the app, which keeps the best Scores. */
  daily: DailyBest | null;
}

/** How long the Lead Deck played, and played a Genre the Venue favours, over a Set so far. */
export interface GenreFitTotals {
  /** Set time of the last snapshot added. */
  lastSeconds: number;
  leadSeconds: number;
  favouredSeconds: number;
  /** Whether the Venue favours any Genre. */
  venueFavours: boolean;
}

export const emptyGenreFitTotals = (): GenreFitTotals => ({ lastSeconds: 0, leadSeconds: 0, favouredSeconds: 0, venueFavours: false });

/** Adds the time since the last snapshot to the Genre fit totals, by what the Lead Deck was playing. */
export function addGenreFit(totals: GenreFitTotals, snapshot: Pick<GameSnapshot, 'seconds' | 'leadDeck' | 'genreFit'>): void {
  const seconds = Math.max(0, snapshot.seconds - totals.lastSeconds);
  totals.lastSeconds = snapshot.seconds;
  if (snapshot.genreFit.favouredGenres.length > 0) totals.venueFavours = true;
  if (snapshot.leadDeck === null) return;
  totals.leadSeconds += seconds;
  if (snapshot.genreFit.favoured) totals.favouredSeconds += seconds;
}

/** The share of Lead Deck time on a favoured Genre, or null when the Venue favours none or nothing played. */
export function favouredGenreShare(totals: GenreFitTotals): number | null {
  return totals.venueFavours && totals.leadSeconds > 0 ? Math.min(1, totals.favouredSeconds / totals.leadSeconds) : null;
}

/** Crowd Energy averaged over time: each sample holds until the next. One sample, or none, is its own average. */
export function averageCrowdEnergy(samples: readonly EnergySample[]): number {
  if (samples.length === 0) return 0;
  const first = samples[0]!;
  const last = samples.at(-1)!;
  const span = last.seconds - first.seconds;
  if (!(span > 0)) return last.energy;
  let area = 0;
  for (let i = 0; i < samples.length - 1; i += 1) area += samples[i]!.energy * (samples[i + 1]!.seconds - samples[i]!.seconds);
  return area / span;
}

/**
 * The Set Summary from the last snapshot of a Set and the Crowd Energy samples
 * taken during it. Unlocks, Reputation and Achievements are filled in by
 * `recordSet` and the Achievement tracker, which know the player's progress.
 */
export function summariseSet(
  snapshot: GameSnapshot,
  energy: readonly EnergySample[],
  { difficulty, mode = snapshot.mode ?? DEFAULT_MODE, unlocks = [], genreFit }: { difficulty: Difficulty; mode?: Mode; unlocks?: readonly string[]; genreFit?: GenreFitTotals },
): SetSummary {
  const samples = [...energy];
  if (samples.at(-1)?.seconds !== snapshot.seconds) samples.push({ seconds: snapshot.seconds, energy: snapshot.crowdEnergy });
  const score = Math.round(snapshot.score.points);
  const { counts } = snapshot;
  return {
    difficulty,
    mode,
    seconds: snapshot.seconds,
    score,
    bestCombo: snapshot.score.bestCombo,
    trainwrecks: counts.trainwrecks,
    transitions: counts.transitions,
    cleanTransitions: counts.cleanTransitions,
    clashes: counts.clashes,
    dropsLanded: counts.dropsLanded,
    deadAirs: counts.deadAirs,
    requestsMet: counts.requestsMet,
    requestsMissed: counts.requestsMissed,
    favouredGenreShare: genreFit ? favouredGenreShare(genreFit) : null,
    energy: samples,
    averageEnergy: averageCrowdEnergy(samples),
    xpEarned: earnsProgress(mode) ? xpForScore(score) : 0,
    unlocks: [...unlocks],
    reputation: null,
    achievements: [],
    challenge: snapshot.challenge ?? null,
    daily: null,
  };
}
