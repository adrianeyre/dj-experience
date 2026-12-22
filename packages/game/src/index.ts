/**
 * The DJ Experience game simulation (ADR-0014): Transitions, Clashes,
 * Trainwrecks, Crowd Energy, the Score, Requests, Venue Genre fit, challenges
 * and the crowd's reactions, on a fixed tick with seeded randomness, and the
 * rules around it: Modes, XP, unlocks, Reputation, Achievements, the Career's
 * Venue ladder, the Daily Challenge, the Tutorial's steps, Random Events,
 * Seasonal Venues and Cosmetics. No React and no render loop (ADR-0004).
 */
import { DECK_IDS, type DeckId } from '@dj-experience/audio-engine';

export {
  advanceChallenge,
  CHALLENGES,
  DEFAULT_CHALLENGE_ID,
  describeFailure,
  describeGoal,
  describeProgress,
  evaluateChallenge,
  findChallenge,
  formatChallengeTime,
  startChallenge,
  type ChallengeDefinition,
  type ChallengeFailure,
  type ChallengeGoal,
  type ChallengeSnapshot,
  type ChallengeStatus,
} from './challenges.ts';
export {
  DAILY_CHALLENGES,
  DAILY_TEMPO_RANGE,
  dailyBestScore,
  dailyChallenge,
  dailyDate,
  dailySeed,
  isDailyDate,
  parseDailyBests,
  recordDailyScore,
  type DailyBest,
  type DailyChallenge,
  type DailyTrackOption,
} from './daily.ts';
export { availability, unlockRequirement, VENUE_LADDER, type Availability, type VenueRung } from './progression.ts';
export {
  advanceTutorial,
  IN_PHASE_SECONDS,
  startTutorial,
  TEMPO_MATCH_BPM,
  TUTORIAL_STEP_IDS,
  TUTORIAL_STEPS,
  tutorialSetup,
  type TutorialInput,
  type TutorialSnapshot,
  type TutorialStep,
  type TutorialStepId,
  type TutorialTrack,
  type TutorialTracks,
} from './tutorial.ts';
export {
  findRandomEvent,
  hasRandomEvents,
  isRandomEventId,
  pickRandomEvent,
  RANDOM_EVENT_IDS,
  RANDOM_EVENTS,
  randomEventSeed,
  type RandomEventDefinition,
  type RandomEventId,
  type RandomEventSnapshot,
} from './random-events.ts';
export {
  describeSeason,
  formatMonthDay,
  inSeason,
  isMonthDay,
  monthDay,
  SEASONAL_VENUES,
  seasonalVenue,
  venueInSeason,
  type MonthDay,
  type Season,
  type SeasonalVenue,
} from './seasonal.ts';
export {
  COSMETIC_SLOT_LABELS,
  COSMETIC_SLOTS,
  COSMETICS,
  cosmeticRequirement,
  cosmeticsInMenuOrder,
  cosmeticsUnlockedBy,
  cosmeticXpUnlocks,
  findCosmetic,
  isCosmeticUnlocked,
  unlockedCosmetics,
  wearCosmetic,
  wornCosmetics,
  type Cosmetic,
  type CosmeticLook,
  type CosmeticPlace,
  type CosmeticSlot,
  type CosmeticUnlock,
} from './cosmetics.ts';
export { clampCrowdEnergy, CROWD_ENERGY_MAX, CROWD_ENERGY_MIN } from './energy.ts';
export {
  beatDriftSeconds,
  isAudibleOnMaster,
  isMasterSilent,
  isMoving,
  isTransition,
  type GameChannelInput,
  type GameDeckInput,
  type GameEngineInput,
} from './detection.ts';
export {
  DEFAULT_DIFFICULTY,
  DIFFICULTIES,
  DIFFICULTY_LABELS,
  DIFFICULTY_LEVELS,
  difficultyParams,
  isDifficulty,
  type Difficulty,
} from './difficulty.ts';
export { isLandedDrop, leadDeck } from './drops.ts';
export { beatsFromBoundary, beatsIntoTrack, landsOnBoundary, type Extra, type ExtraJudgement, type ExtraTimingRule, type GameEffectsInput } from './extras.ts';
export { GENRES, genreFromTag, isGenre, uniqueGenres, type Genre } from './genre.ts';
export { createGameLoop, type GameClock, type GameLoop, type GameLoopOptions } from './loop.ts';
export { DEFAULT_GAME_PARAMS, gameParams, type GameParams, type GameParamsOverrides } from './params.ts';
export { createRng, nextRandom, normaliseSeed } from './rng.ts';
export { beatMatchAccuracy, comboMultiplier, crowdEnergyMultiplier, EMPTY_SCORE, type ScoreSnapshot } from './score.ts';
export {
  addGenreFit,
  averageCrowdEnergy,
  emptyGenreFitTotals,
  ENERGY_SAMPLE_SECONDS,
  favouredGenreShare,
  sampleCrowdEnergy,
  SCORE_PER_XP,
  summariseSet,
  xpForScore,
  type EnergySample,
  type GenreFitTotals,
  type ReputationChange,
  type SetSummary,
} from './summary.ts';
export { DEFAULT_MODE, earnsProgress, isMode, MODE_LABELS, MODES, PICKABLE_MODES, scoresSet, unlocksEverything, type Mode } from './mode.ts';
export {
  bestReputation,
  EMPTY_PROGRESS,
  isUnlocked,
  nextUnlock,
  parseProgress,
  PROGRESS_KEYS,
  recordSet,
  UNLOCK_KIND_LABELS,
  UNLOCK_KINDS,
  UNLOCKS,
  unlocksAt,
  venueReputation,
  type Progress,
  type SetOutcome,
  type SetVenue,
  type Unlock,
  type UnlockKind,
} from './progress.ts';
export {
  clampReputation,
  priorityRatings,
  REPUTATION_MAX,
  REPUTATION_MIN,
  REPUTATION_PARAMS,
  REPUTATION_PRIORITIES,
  REPUTATION_PRIORITY_LABELS,
  REPUTATION_START,
  reputationChange,
  setRating,
  topPriorities,
  validateVenuePriorities,
  type ReputationPriority,
  type ReputationSet,
  type VenuePriorities,
} from './reputation.ts';
export {
  ACHIEVEMENTS,
  achievementsAtSetEnd,
  CAREER_STATS,
  careerStats,
  createAchievementTracker,
  eventMatches,
  inRange,
  SET_STATS,
  withAchievements,
  type Achievement,
  type AchievementCondition,
  type AchievementTracker,
  type CareerStat,
  type Range,
  type SetStat,
} from './achievements.ts';
export {
  createGameSimulation,
  crowdMood,
  gameInput,
  replay,
  type CrowdMood,
  type CrowdReaction,
  type CrowdSnapshot,
  type GameCommand,
  type GameEvent,
  type GameEventType,
  type GameGenreInput,
  type GameRecording,
  type GameSimulation,
  type GameSimulationOptions,
  type GameSnapshot,
  type GameTickInput,
  type RequestSnapshot,
} from './simulation.ts';

/** Every Deck the game tracks for Clash and Lead Deck rules. */
export function trackedDecks(): readonly DeckId[] {
  return DECK_IDS;
}
