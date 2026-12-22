/**
 * Set challenges (PRD §8.1, #80): Challenge Mode's goals, defined as data. Each
 * challenge has one goal and the failure conditions that end it early. The
 * simulation evaluates the challenge every tick from its own snapshot and
 * events (ADR-0014, ADR-0041), so a recorded Set replays to the same result
 * and the progress shown during the Set is the simulation's own.
 */
import type { GameEvent, GameSnapshot } from './simulation.ts';

/** What the player has to do. */
export type ChallengeGoal =
  /** Crowd Energy at or above `energy` for `seconds` in a row. */
  | { type: 'sustainEnergy'; energy: number; seconds: number }
  /** This many clean Transitions. */
  | { type: 'cleanTransitions'; count: number }
  /** This many Requests met. */
  | { type: 'requestsMet'; count: number }
  /** This many landed Drops, only those at high Crowd Energy when `highEnergy` is set. */
  | { type: 'dropsLanded'; count: number; highEnergy?: boolean }
  /** A Combo this long. */
  | { type: 'combo'; count: number }
  /** A Score this high. */
  | { type: 'score'; points: number };

/** What ends the challenge early, as a failure. */
export type ChallengeFailure =
  /** Any Trainwreck. */
  | { type: 'trainwreck' }
  /** Any Clash. */
  | { type: 'clash' }
  /** Any Dead Air. */
  | { type: 'deadAir' }
  /** This many Requests missed. */
  | { type: 'requestsMissed'; count: number }
  /** The goal not reached after this many seconds of the Set. */
  | { type: 'timeLimit'; seconds: number }
  /** Crowd Energy below this once the music has started. */
  | { type: 'energyBelow'; energy: number };

export interface ChallengeDefinition {
  id: string;
  name: string;
  /** One sentence, for the challenge list. */
  description: string;
  goal: ChallengeGoal;
  failures: readonly ChallengeFailure[];
}

export type ChallengeStatus = 'running' | 'completed' | 'failed';

/** Where the challenge has got to, in the game snapshot. */
export interface ChallengeSnapshot {
  id: string;
  status: ChallengeStatus;
  /** Progress towards the goal, in the goal's own unit (seconds, Transitions, points…). */
  current: number;
  target: number;
  /** `current` over `target`, from 0 to 1. */
  progress: number;
  /** Seconds before the time limit runs out, or null with no time limit. */
  secondsLeft: number | null;
  /** The failure condition that ended it, once failed. */
  failedBy: ChallengeFailure['type'] | null;
  /** Set time when it was completed or failed. */
  endedAtSeconds: number | null;
}

/** The challenges at launch. */
export const CHALLENGES: readonly ChallengeDefinition[] = [
  {
    id: 'keep-it-up',
    name: 'Keep it up',
    description: 'Keep Crowd Energy at 70 or more for 20 minutes in a row, with no Dead Air.',
    goal: { type: 'sustainEnergy', energy: 70, seconds: 20 * 60 },
    failures: [{ type: 'deadAir' }],
  },
  {
    id: 'three-track-blend',
    name: 'Three-track blend',
    description: 'Mix through three Tracks: two clean Transitions with no Trainwrecks.',
    goal: { type: 'cleanTransitions', count: 2 },
    failures: [{ type: 'trainwreck' }],
  },
  {
    id: 'request-line',
    name: 'Request line',
    description: 'Meet three Requests before you miss two.',
    goal: { type: 'requestsMet', count: 3 },
    failures: [{ type: 'requestsMissed', count: 2 }],
  },
  {
    id: 'big-room',
    name: 'Big room',
    description: 'Land three Drops at high Crowd Energy within 15 minutes.',
    goal: { type: 'dropsLanded', count: 3, highEnergy: true },
    failures: [{ type: 'timeLimit', seconds: 15 * 60 }],
  },
  {
    id: 'combo-run',
    name: 'Combo run',
    description: 'Build a Combo of four clean Transitions without letting the room go quiet.',
    goal: { type: 'combo', count: 4 },
    failures: [{ type: 'deadAir' }, { type: 'energyBelow', energy: 30 }],
  },
  {
    id: 'score-rush',
    name: 'Score rush',
    description: 'Score 3,000 points in 10 minutes.',
    goal: { type: 'score', points: 3000 },
    failures: [{ type: 'timeLimit', seconds: 10 * 60 }],
  },
  {
    id: 'clean-hands',
    name: 'Clean hands',
    description: 'Make three clean Transitions without a single Clash.',
    goal: { type: 'cleanTransitions', count: 3 },
    failures: [{ type: 'clash' }],
  },
];

export const DEFAULT_CHALLENGE_ID = CHALLENGES[0]!.id;

export function findChallenge(id: string, challenges: readonly ChallengeDefinition[] = CHALLENGES): ChallengeDefinition | null {
  return challenges.find((challenge) => challenge.id === id) ?? null;
}

/** Durations summed tick by tick pick up rounding error. */
const EPSILON = 1e-9;

function goalTarget(goal: ChallengeGoal): number {
  switch (goal.type) {
    case 'sustainEnergy':
      return goal.seconds;
    case 'score':
      return goal.points;
    default:
      return goal.count;
  }
}

function timeLimit(definition: ChallengeDefinition): number | null {
  const limits = definition.failures.flatMap((failure) => (failure.type === 'timeLimit' ? [failure.seconds] : []));
  return limits.length > 0 ? Math.min(...limits) : null;
}

/** A challenge at the start of a Set. */
export function startChallenge(definition: ChallengeDefinition): ChallengeSnapshot {
  const limit = timeLimit(definition);
  return {
    id: definition.id,
    status: 'running',
    current: 0,
    target: goalTarget(definition.goal),
    progress: 0,
    secondsLeft: limit,
    failedBy: null,
    endedAtSeconds: null,
  };
}

const happened = (events: readonly GameEvent[], type: GameEvent['type']) => events.some((event) => event.type === type);

/** Progress towards the goal after this tick. */
function goalProgress(goal: ChallengeGoal, previous: number, snapshot: GameSnapshot, dt: number): number {
  switch (goal.type) {
    case 'sustainEnergy':
      return snapshot.crowdEnergy >= goal.energy ? previous + dt : 0;
    case 'cleanTransitions':
      return snapshot.counts.cleanTransitions;
    case 'requestsMet':
      return snapshot.counts.requestsMet;
    case 'dropsLanded':
      return previous + snapshot.events.filter((event) => event.type === 'DropLanded' && (!goal.highEnergy || event.highEnergy)).length;
    case 'combo':
      return Math.max(previous, snapshot.score.combo);
    case 'score':
      return snapshot.score.points;
  }
}

function failed(failure: ChallengeFailure, snapshot: GameSnapshot): boolean {
  switch (failure.type) {
    case 'trainwreck':
      return happened(snapshot.events, 'TrainwreckStarted');
    case 'clash':
      return happened(snapshot.events, 'ClashStarted');
    case 'deadAir':
      return happened(snapshot.events, 'DeadAirStarted');
    case 'requestsMissed':
      return snapshot.counts.requestsMissed >= failure.count;
    case 'timeLimit':
      return snapshot.seconds >= failure.seconds - EPSILON;
    case 'energyBelow':
      return snapshot.musicStarted && snapshot.crowdEnergy < failure.energy;
  }
}

/**
 * One tick of a challenge: progress from the tick's snapshot and events, then
 * the goal, then the failure conditions, so reaching the goal on the tick a
 * time limit runs out still counts. Once completed or failed it stays so.
 * Pure: the previous snapshot is never changed.
 */
export function advanceChallenge(definition: ChallengeDefinition, previous: ChallengeSnapshot, snapshot: GameSnapshot, dt: number): ChallengeSnapshot {
  if (previous.status !== 'running') return previous;
  const current = goalProgress(definition.goal, previous.current, snapshot, dt);
  const limit = timeLimit(definition);
  const next: ChallengeSnapshot = {
    ...previous,
    current,
    progress: Math.min(1, Math.max(0, current / previous.target)),
    secondsLeft: limit === null ? null : Math.max(0, limit - snapshot.seconds),
  };
  if (current >= previous.target - EPSILON) return { ...next, status: 'completed', progress: 1, endedAtSeconds: snapshot.seconds };
  const failure = definition.failures.find((condition) => failed(condition, snapshot));
  if (failure) return { ...next, status: 'failed', failedBy: failure.type, endedAtSeconds: snapshot.seconds };
  return next;
}

/** Evaluates a challenge over a recorded Set's snapshots (one per tick), returning its state after each. */
export function evaluateChallenge(definition: ChallengeDefinition, snapshots: readonly GameSnapshot[], ticksPerSecond = 20): ChallengeSnapshot[] {
  const dt = 1 / ticksPerSecond;
  let state = startChallenge(definition);
  return snapshots.map((snapshot) => (state = advanceChallenge(definition, state, snapshot, dt)));
}

const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
const minutes = (seconds: number) => {
  const whole = Math.max(0, Math.floor(seconds + 1e-6));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
};

/** The goal in words, for the challenge list and the HUD. */
export function describeGoal(goal: ChallengeGoal): string {
  switch (goal.type) {
    case 'sustainEnergy':
      return `Crowd Energy at ${goal.energy} or more for ${minutes(goal.seconds)} in a row`;
    case 'cleanTransitions':
      return plural(goal.count, 'clean Transition');
    case 'requestsMet':
      return `${plural(goal.count, 'Request')} met`;
    case 'dropsLanded':
      return `${plural(goal.count, 'Drop')} landed${goal.highEnergy ? ' at high Crowd Energy' : ''}`;
    case 'combo':
      return `A Combo of ${goal.count}`;
    case 'score':
      return `A Score of ${new Intl.NumberFormat('en-GB').format(goal.points)}`;
  }
}

/** A failure condition in words. */
export function describeFailure(failure: ChallengeFailure): string {
  switch (failure.type) {
    case 'trainwreck':
      return 'Any Trainwreck';
    case 'clash':
      return 'Any Clash';
    case 'deadAir':
      return 'Any Dead Air';
    case 'requestsMissed':
      return `${plural(failure.count, 'Request')} missed`;
    case 'timeLimit':
      return `Not done in ${minutes(failure.seconds)}`;
    case 'energyBelow':
      return `Crowd Energy below ${failure.energy}`;
  }
}

/** Progress towards the goal in words, such as "1 of 2 clean Transitions" or "3:10 of 20:00". */
export function describeProgress(definition: ChallengeDefinition, challenge: ChallengeSnapshot): string {
  const { goal } = definition;
  const current = Math.min(challenge.current, challenge.target);
  switch (goal.type) {
    case 'sustainEnergy':
      return `${minutes(current)} of ${minutes(goal.seconds)} at ${goal.energy}+ Crowd Energy`;
    case 'score': {
      const format = new Intl.NumberFormat('en-GB');
      return `${format.format(Math.floor(current))} of ${format.format(goal.points)} points`;
    }
    case 'cleanTransitions':
      return `${current} of ${plural(goal.count, 'clean Transition')}`;
    case 'requestsMet':
      return `${current} of ${plural(goal.count, 'Request')} met`;
    case 'dropsLanded':
      return `${current} of ${plural(goal.count, 'Drop')} landed`;
    case 'combo':
      return `Best Combo ${current} of ${goal.count}`;
  }
}

/** Seconds as m:ss, for time left. */
export const formatChallengeTime = minutes;
