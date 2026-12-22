/**
 * Reputation (PRD §8.2, #76): the player's standing with one Venue's crowd,
 * from 0 to 100. Each crowd cares about different things, so each Venue's
 * configuration weights a fixed list of priorities (ADR-0036). At the end of
 * a Set, each priority is rated from 0 to 1 from the Set Summary, the ratings
 * are averaged by the Venue's weights, and Reputation moves up for a rating
 * above one half and down for one below, by up to `maxChange` for a full-length
 * Set. A short Set moves it less, so ending a Set at once neither earns nor
 * costs much. Free Play never changes it (PRD §8.1).
 *
 * Genre fit and Requests are rated only when they came up: a Set with no
 * Request, or with no Genre the Venue favours, is judged on the rest.
 */
import type { SetSummary } from './summary.ts';

/** What a Venue's crowd can care about, each rated 0 to 1 from a Set. */
export const REPUTATION_PRIORITIES = ['crowdEnergy', 'cleanTransitions', 'combo', 'drops', 'noTrainwrecks', 'noDeadAir', 'genreFit', 'requests'] as const;
export type ReputationPriority = (typeof REPUTATION_PRIORITIES)[number];

/** How much a Venue's crowd cares about each priority: a weight of 0 or more. Missing priorities count for nothing. */
export type VenuePriorities = Readonly<Partial<Record<ReputationPriority, number>>>;

/** What each priority means, for the player. */
export const REPUTATION_PRIORITY_LABELS: Record<ReputationPriority, string> = {
  crowdEnergy: 'a lively crowd',
  cleanTransitions: 'clean Transitions',
  combo: 'long Combos',
  drops: 'landed Drops',
  noTrainwrecks: 'no Trainwrecks',
  noDeadAir: 'no Dead Air',
  genreFit: 'its favourite Genres',
  requests: 'meeting Requests',
};

export const REPUTATION_MIN = 0;
export const REPUTATION_MAX = 100;
/** Every Venue's Reputation before the player has played there. */
export const REPUTATION_START = 0;

export const REPUTATION_PARAMS = {
  /** The most a full-length Set can move Reputation, either way. */
  maxChange: 10,
  /** A Set this long or longer, in seconds, moves Reputation by the whole amount; a shorter one by its share of it. */
  fullSetSeconds: 600,
  /** The best combo that rates 1 for `combo`: the combo multiplier's cap (ADR-0038). */
  comboTarget: 6,
  /** The landed Drops that rate 1 for `drops`. */
  dropsTarget: 4,
  /** The Trainwrecks that rate 0 for `noTrainwrecks`. */
  trainwreckLimit: 3,
  /** The Dead Airs that rate 0 for `noDeadAir`. */
  deadAirLimit: 2,
} as const;

export type ReputationSet = Pick<
  SetSummary,
  'seconds' | 'averageEnergy' | 'transitions' | 'cleanTransitions' | 'bestCombo' | 'dropsLanded' | 'trainwrecks' | 'deadAirs' | 'requestsMet' | 'requestsMissed' | 'favouredGenreShare'
>;

const unit = (value: number) => (Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0);

/** How a Set did on each priority, from 0 (badly) to 1 (as well as it can), or null for one that didn't come up. */
export function priorityRatings(set: ReputationSet): Record<ReputationPriority, number | null> {
  const requests = set.requestsMet + set.requestsMissed;
  const { comboTarget, dropsTarget, trainwreckLimit, deadAirLimit } = REPUTATION_PARAMS;
  return {
    crowdEnergy: unit(set.averageEnergy / 100),
    cleanTransitions: set.transitions > 0 ? unit(set.cleanTransitions / set.transitions) : 0,
    combo: unit(set.bestCombo / comboTarget),
    drops: unit(set.dropsLanded / dropsTarget),
    noTrainwrecks: unit(1 - set.trainwrecks / trainwreckLimit),
    noDeadAir: unit(1 - set.deadAirs / deadAirLimit),
    genreFit: set.favouredGenreShare === null ? null : unit(set.favouredGenreShare),
    requests: requests > 0 ? unit(set.requestsMet / requests) : null,
  };
}

/** How well a Set suited a Venue's crowd, from 0 to 1: the ratings averaged by the Venue's weights. 0.5 when none of its priorities came up. */
export function setRating(set: ReputationSet, priorities: VenuePriorities): number {
  const ratings = priorityRatings(set);
  let total = 0;
  let weights = 0;
  for (const priority of REPUTATION_PRIORITIES) {
    const weight = priorities[priority] ?? 0;
    const rating = ratings[priority];
    if (!(weight > 0) || rating === null) continue;
    total += weight * rating;
    weights += weight;
  }
  return weights > 0 ? total / weights : 0.5;
}

/** The whole-point change in a Venue's Reputation from one Set. */
export function reputationChange(set: ReputationSet, priorities: VenuePriorities): number {
  const { maxChange, fullSetSeconds } = REPUTATION_PARAMS;
  const length = unit(set.seconds / fullSetSeconds);
  const change = Math.round(maxChange * (2 * setRating(set, priorities) - 1) * length);
  // Math.round gives -0 for small falls.
  return change === 0 ? 0 : change;
}

/** Keeps Reputation in range and whole. Anything that isn't a number is the starting Reputation. */
export function clampReputation(value: number): number {
  return Number.isFinite(value) ? Math.min(REPUTATION_MAX, Math.max(REPUTATION_MIN, Math.round(value))) : REPUTATION_START;
}

/** Checks a Venue configuration's priorities: known names, weights of 0 or more. Returns a problem, or null. */
export function validateVenuePriorities(value: unknown): string | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return 'must be an object';
  const entries = Object.entries(value);
  if (entries.length === 0) return 'must name at least one priority';
  for (const [name, weight] of entries) {
    if (!REPUTATION_PRIORITIES.some((priority) => priority === name)) return `${name} is not a priority (${REPUTATION_PRIORITIES.join(', ')})`;
    if (typeof weight !== 'number' || !Number.isFinite(weight) || weight < 0) return `${name} must be a number of 0 or more`;
  }
  if (!entries.some(([, weight]) => (weight as number) > 0)) return 'must give at least one priority a weight above 0';
  return null;
}

/** The priorities a Venue's crowd cares about most, heaviest first, for the player. */
export function topPriorities(priorities: VenuePriorities, count = 2): ReputationPriority[] {
  return REPUTATION_PRIORITIES.filter((priority) => (priorities[priority] ?? 0) > 0)
    .toSorted((a, b) => (priorities[b] ?? 0) - (priorities[a] ?? 0))
    .slice(0, count);
}
