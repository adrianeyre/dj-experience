/**
 * Achievements (PRD §8.2, #77): named milestones, each defined as data with a
 * condition on game events. A tracker follows a Set tick by tick and says
 * which Achievements each tick unlocks, so the app can show them as they
 * happen; at the end of the Set it checks the Set and career conditions.
 *
 * Conditions on what happens during a Set (events, Crowd Energy, the Combo)
 * count in every Mode. Conditions on a finished Set and on the career count
 * only when the Set earns progress, so Free Play can't unlock "Big night".
 */
import { earnsProgress } from './mode.ts';
import { bestReputation, type Progress } from './progress.ts';
import type { GameEvent, GameEventType, GameSnapshot } from './simulation.ts';
import type { SetSummary } from './summary.ts';

/** A number's range: at least, at most, or both. */
export interface Range {
  atLeast?: number;
  atMost?: number;
}

/** Numbers from the Set Summary a condition can test. */
export const SET_STATS = [
  'seconds',
  'score',
  'bestCombo',
  'trainwrecks',
  'transitions',
  'cleanTransitions',
  'clashes',
  'dropsLanded',
  'deadAirs',
  'requestsMet',
  'requestsMissed',
  'averageEnergy',
] as const;
export type SetStat = (typeof SET_STATS)[number];

/** Numbers from the career a condition can test. */
export const CAREER_STATS = ['xp', 'setsPlayed', 'bestReputation'] as const;
export type CareerStat = (typeof CAREER_STATS)[number];

export type AchievementCondition =
  /** A game event happens `count` times in one Set (once by default), with fields matching `match` if given. */
  | { type: 'event'; event: GameEventType; match?: Readonly<Record<string, string | number | boolean>>; count?: number }
  /** Crowd Energy is in the range at some moment of a Set, once the music has started. */
  | ({ type: 'crowdEnergy' } & Range)
  /** The Combo reaches `atLeast` during a Set. */
  | { type: 'combo'; atLeast: number }
  /** A finished Set's numbers are all in range. */
  | { type: 'setEnd'; stats: Readonly<Partial<Record<SetStat, Range>>> }
  /** The career's numbers, after a Set, are all in range. */
  | { type: 'career'; stats: Readonly<Partial<Record<CareerStat, Range>>> };

export interface Achievement {
  id: string;
  name: string;
  /** How to earn it, for the player. */
  description: string;
  condition: AchievementCondition;
}

/** Every Achievement at launch. */
export const ACHIEVEMENTS: readonly Achievement[] = [
  { id: 'first-scratch', name: 'First scratch', description: 'Scratch a Track from the top of the jog in Vinyl Mode.', condition: { type: 'event', event: 'Scratched' } },
  { id: 'first-transition', name: 'Into the mix', description: 'Finish your first clean Transition.', condition: { type: 'event', event: 'TransitionEnded', match: { clean: true } } },
  {
    id: 'perfect-blend',
    name: 'Perfect blend',
    description: 'Finish a clean Transition that is also a smooth EQ blend.',
    condition: { type: 'event', event: 'TransitionEnded', match: { clean: true, eqBlend: true } },
  },
  { id: 'hands-in-the-air', name: 'Hands in the air', description: 'Land a Drop with the crowd at high Crowd Energy.', condition: { type: 'event', event: 'DropLanded', match: { highEnergy: true } } },
  { id: 'full-house', name: 'Full house', description: 'Take Crowd Energy all the way to 100.', condition: { type: 'crowdEnergy', atLeast: 100 } },
  { id: 'cleared-the-floor', name: 'Cleared the floor', description: 'Let Crowd Energy fall all the way to 0. It happens.', condition: { type: 'crowdEnergy', atMost: 0 } },
  { id: 'on-a-roll', name: 'On a roll', description: 'Build a Combo of 3 clean Transitions in a row.', condition: { type: 'combo', atLeast: 3 } },
  { id: 'maxed-out', name: 'Maxed out', description: 'Build a Combo of 6, the biggest Combo multiplier.', condition: { type: 'combo', atLeast: 6 } },
  { id: 'crowd-pleaser', name: 'Crowd pleaser', description: 'Meet 3 Requests in one Set.', condition: { type: 'event', event: 'RequestMet', count: 3 } },
  { id: 'trainspotter', name: 'Trainspotter', description: 'Survive your first Trainwreck.', condition: { type: 'event', event: 'TrainwreckStarted' } },
  { id: 'keep-calm', name: 'Keep calm', description: 'Recover from a power cut, a spilled drink or a stage invader.', condition: { type: 'event', event: 'RandomEventRecovered' } },
  {
    id: 'clean-sheet',
    name: 'Clean sheet',
    description: 'Play a Set of 10 minutes or more with 3 clean Transitions and no Trainwrecks.',
    condition: { type: 'setEnd', stats: { seconds: { atLeast: 600 }, cleanTransitions: { atLeast: 3 }, trainwrecks: { atMost: 0 } } },
  },
  { id: 'big-night', name: 'Big night', description: 'Score 10,000 or more in one Set.', condition: { type: 'setEnd', stats: { score: { atLeast: 10_000 } } } },
  { id: 'marathon', name: 'Marathon', description: 'Play a Set of an hour or more.', condition: { type: 'setEnd', stats: { seconds: { atLeast: 3600 } } } },
  { id: 'regular', name: 'Regular', description: 'Play 10 Sets.', condition: { type: 'career', stats: { setsPlayed: { atLeast: 10 } } } },
  { id: 'rising-star', name: 'Rising star', description: 'Earn 1,000 XP.', condition: { type: 'career', stats: { xp: { atLeast: 1000 } } } },
  { id: 'local-favourite', name: 'Local favourite', description: 'Reach a Reputation of 50 with any Venue.', condition: { type: 'career', stats: { bestReputation: { atLeast: 50 } } } },
];

export function inRange(value: number, { atLeast, atMost }: Range): boolean {
  return (atLeast === undefined || value >= atLeast) && (atMost === undefined || value <= atMost);
}

/** Whether a game event matches an event condition's type and fields. */
export function eventMatches(event: GameEvent, condition: Extract<AchievementCondition, { type: 'event' }>): boolean {
  if (event.type !== condition.event) return false;
  const fields = event as unknown as Record<string, unknown>;
  return Object.entries(condition.match ?? {}).every(([field, value]) => fields[field] === value);
}

export function careerStats(progress: Progress): Record<CareerStat, number> {
  return { xp: progress.xp, setsPlayed: progress.setsPlayed, bestReputation: bestReputation(progress) };
}

const allInRange = <K extends string>(values: Record<K, number>, stats: Readonly<Partial<Record<K, Range>>>) =>
  (Object.entries(stats) as [K, Range][]).every(([stat, range]) => inRange(values[stat], range));

/** Achievements a finished Set and the career after it unlock, leaving out those already unlocked. */
export function achievementsAtSetEnd(summary: SetSummary, progress: Progress, unlocked: ReadonlySet<string>, definitions: readonly Achievement[] = ACHIEVEMENTS): Achievement[] {
  if (!earnsProgress(summary.mode)) return [];
  const career = careerStats(progress);
  return definitions.filter(({ id, condition }) => {
    if (unlocked.has(id)) return false;
    if (condition.type === 'setEnd') return allInRange(summary, condition.stats);
    if (condition.type === 'career') return allInRange(career, condition.stats);
    return false;
  });
}

export interface AchievementTracker {
  /** Follows one tick of the Set. Returns the Achievements it unlocked. */
  tick(snapshot: Pick<GameSnapshot, 'events' | 'crowdEnergy' | 'musicStarted' | 'score'>): Achievement[];
  /** At the end of the Set, with progress already updated for it. Returns what the Set and the career now unlock. */
  endSet(summary: SetSummary, progress: Progress): Achievement[];
  /** Everything this tracker has unlocked, in order. */
  unlockedThisSet(): readonly Achievement[];
}

/** Follows one Set, starting from the Achievements the player already has. */
export function createAchievementTracker({ unlocked = [], definitions = ACHIEVEMENTS }: { unlocked?: Iterable<string>; definitions?: readonly Achievement[] } = {}): AchievementTracker {
  const have = new Set(unlocked);
  const counts = new Map<string, number>();
  const unlockedThisSet: Achievement[] = [];
  const unlock = (achievement: Achievement) => {
    have.add(achievement.id);
    unlockedThisSet.push(achievement);
    return achievement;
  };

  return {
    tick({ events, crowdEnergy, musicStarted, score }) {
      const now: Achievement[] = [];
      for (const achievement of definitions) {
        if (have.has(achievement.id)) continue;
        const { condition } = achievement;
        let met = false;
        if (condition.type === 'event') {
          const matching = events.filter((event) => eventMatches(event, condition)).length;
          if (matching > 0) {
            const count = (counts.get(achievement.id) ?? 0) + matching;
            counts.set(achievement.id, count);
            met = count >= (condition.count ?? 1);
          }
        } else if (condition.type === 'crowdEnergy') {
          met = musicStarted && inRange(crowdEnergy, condition);
        } else if (condition.type === 'combo') {
          met = score.combo >= condition.atLeast;
        }
        if (met) now.push(unlock(achievement));
      }
      return now;
    },
    endSet(summary, progress) {
      return achievementsAtSetEnd(summary, progress, have, definitions).map(unlock);
    },
    unlockedThisSet: () => unlockedThisSet,
  };
}

/** Adds newly unlocked Achievements to progress, each stamped with when it unlocked. */
export function withAchievements(progress: Progress, achievements: readonly Achievement[], at: string): Progress {
  const fresh = achievements.filter((achievement) => !(achievement.id in progress.achievements));
  if (fresh.length === 0) return progress;
  return { ...progress, achievements: { ...progress.achievements, ...Object.fromEntries(fresh.map((achievement) => [achievement.id, at])) } };
}
