/**
 * The app's game simulation (ADR-0014) and the Set's lifecycle. A Set starts
 * with "Start the night" (which also starts the engine, the first time) in the
 * Mode, challenge and Booth picked on the menu (`set-setup.ts`) and on the
 * Difficulty in the settings (the Tutorial is always Forgiving), and runs on
 * its own fixed tick next to the engine until the player ends it. Then the
 * Set Summary shows, and the player plays again or goes back to the menu, the
 * "Start the night" screen (#78).
 *
 * When a Set ends it counts towards the player's progress (#68): XP from the
 * Score, unlocks (with any Cosmetics its Achievements unlock, #120), the
 * Venue's Reputation and Achievements, saved at once. An
 * Achievement can also unlock mid-Set; it's saved straight away and shown as a
 * notification.
 *
 * The HUD mirrors the snapshot through `useGameSnapshot`; the 3D crowd reads
 * `game.getSnapshot()` in its frame loop instead of re-rendering.
 *
 * A Daily Challenge Set (#90) is played for today's challenge, on the Normal
 * Difficulty and seeded from the date, so it's the same for everyone; its two
 * bundled Tracks load onto the Decks as it starts, and its Score is kept as
 * the best for the date if it beats the last one, in this browser only.
 *
 * Each tick the simulation also reads the Genres of the Tracks loaded for the
 * Set (`set-tracks.ts`), and the Venue's favoured Genres, for Requests and
 * Venue Genre fit (ADR-0021).
 */
import { DECK_IDS, SAMPLER_IDS } from '@dj-experience/audio-engine';
import {
  addGenreFit,
  cosmeticsUnlockedBy,
  createAchievementTracker,
  createGameLoop,
  dailyDate,
  DEFAULT_MODE,
  difficultyParams,
  emptyGenreFitTotals,
  recordSet,
  sampleCrowdEnergy,
  summariseSet,
  recordDailyScore,
  type ChallengeDefinition,
  type DailyChallenge,
  withAchievements,
  type Achievement,
  type AchievementTracker,
  type Difficulty,
  type EnergySample,
  type GameCommand,
  type GameEvent,
  type GameLoop,
  type GameSnapshot,
  type Genre,
  type Mode,
  type SetSummary,
  type SetVenue,
} from '@dj-experience/game';
import { useSyncExternalStore } from 'react';
import { engine } from './engine.ts';
import { getProgress, progressStore } from './progress/progress.ts';
import { getSettings } from './settings/settings.ts';
import { playedDifficulty, setSetup, setupChallenge } from './set-setup.ts';
import { connectSetTracks, setTracks } from './set-tracks.ts';

/** Where the player is: on the menu before a Set, playing one, or looking at the Set Summary after it. */
export type SetPhase = 'menu' | 'playing' | 'ended';

export interface SetState {
  phase: SetPhase;
  /** The challenge the current or last Set is played for, in Challenge Mode and the Daily Challenge. */
  challenge: ChallengeDefinition | null;
  /** The Daily Challenge the current or last Set is played for, in that Mode (#90). */
  daily: DailyChallenge | null;
  /** The Difficulty the current or last Set is played on. */
  difficulty: Difficulty | null;
  /** The Mode the current or last Set is played in (#79). */
  mode: Mode;
  /** The Venue the current or last Set is played at, once it has loaded. */
  venue: SetVenue | null;
  /** The Set Summary, once a Set has ended. */
  summary: SetSummary | null;
}

export interface GameStore {
  /** The running Set's snapshot (the last one, once it has ended), or null on the menu. */
  getSnapshot(): GameSnapshot | null;
  /** Called after every tick. */
  subscribe(listener: () => void): () => void;
  /** Called for every game event as it happens. */
  onEvent(listener: (event: GameEvent) => void): () => void;
  send(command: GameCommand): void;
  /** Where the player is in the Set's lifecycle. */
  getSet(): SetState;
  subscribeSet(listener: () => void): () => void;
  /** Called for every Achievement as it unlocks, during a Set or at its end. */
  onAchievement(listener: (achievement: Achievement) => void): () => void;
  /** The Venue the next Set is played at: the Booth sets it when the Venue has loaded. */
  setVenue(venue: SetVenue | null): void;
  /** "Start the night": starts the engine the first time, then a Set with the menu's picks, or in the Mode given. */
  startNight(options?: { mode?: Mode }): void;
  /**
   * Picks a Mode and starts a Set in it straight away, ending any Set that's
   * running without a Set Summary: "Start the Tutorial", and "Start a Career
   * Set" when the Tutorial is done. The music carries on.
   */
  startMode(mode: Mode): void;
  /** Ends the Set: the music stops and the Set Summary shows. */
  endSet(): void;
  /** Starts a new Set straight from the Set Summary. */
  playAgain(): void;
  /** Leaves the Set Summary for the "Start the night" screen. */
  returnToMenu(): void;
  /**
   * Goes straight back to the "Start the night" screen from a Set, without
   * the Set Summary: a running Set ends first, so its XP and Achievements are
   * still saved, and the music stops.
   */
  leaveSet(): void;
}

declare global {
  interface Window {
    /** The game simulation, for the browser tests and debugging in the console. */
    djGame?: GameStore;
  }
}

let loop: GameLoop | null = null;
let current: GameSnapshot | null = null;
let samples: EnergySample[] = [];
/** How long the Lead Deck played a Genre the Venue favours, for the Venue's Reputation. */
let genreFit = emptyGenreFitTotals();
let tracker: AchievementTracker | null = null;
let venue: SetVenue | null = null;
let setState: SetState = { phase: 'menu', difficulty: null, mode: DEFAULT_MODE, challenge: null, daily: null, venue: null, summary: null };
/** True while a Set is about to start, so a second press doesn't start two. */
let preparing = false;
/** The favoured Genres of the Venue the player is in, once its configuration has loaded. */
let favouredGenres: readonly Genre[] = [];
const listeners = new Set<() => void>();
const eventListeners = new Set<(event: GameEvent) => void>();
const achievementListeners = new Set<(achievement: Achievement) => void>();
const setListeners = new Set<() => void>();

const notify = () => {
  for (const listener of listeners) listener();
};
const changeSet = (next: SetState) => {
  setState = next;
  for (const listener of setListeners) listener();
};

/** A fresh seed for each Set. It's kept in the snapshot, so a Set can be replayed. */
function newSeed(): number {
  return crypto.getRandomValues(new Uint32Array(1))[0]!;
}

/** Each Deck's Track's name, as the game and the Set's Track list know it. */
const trackNames = (decks: ReturnType<typeof engine.getSnapshot>['decks']) => ({ left: decks.left.track?.fileName ?? null, right: decks.right.track?.fileName ?? null });

/** Saves Achievements as they unlock, then tells the notification about each. */
function unlockAchievements(achievements: readonly Achievement[], progress = getProgress()): void {
  // The date in the player's own calendar, as YYYY-MM-DD (schema 2, ADR-0044).
  progressStore.set(withAchievements(progress, achievements, dailyDate(new Date())));
  for (const achievement of achievements) for (const listener of achievementListeners) listener(achievement);
}

/**
 * Starts a Set with the menu's picks. A Daily Challenge Set first works out
 * today's challenge, which needs the bundled Tracks' manifest, loaded only now.
 */
function beginSet(): void {
  if (preparing) return;
  const { mode } = setSetup.get();
  if (mode !== 'dailyChallenge') {
    startSet(null);
    return;
  }
  preparing = true;
  void import('./daily/daily.ts')
    .then(({ todaysDailyChallenge, loadDailyTracks }) => {
      const daily = todaysDailyChallenge();
      startSet(daily);
      // The Set has started; if a Track won't download, the player can still load it with the Deck's LOAD button.
      return loadDailyTracks(engine, daily).catch((error: unknown) => console.error("The Daily Challenge's Tracks couldn't be loaded", error));
    })
    .catch((error: unknown) => console.error("The Daily Challenge couldn't start", error))
    .finally(() => {
      preparing = false;
    });
}

function startSet(daily: DailyChallenge | null): void {
  loop?.stop();
  const setup = setSetup.get();
  const { mode } = setup;
  const challenge = daily ? daily.challenge : setupChallenge(setup);
  const difficulty = playedDifficulty(mode, getSettings().difficulty);
  // Genre and Key changes last for one Set; the Tracks already on the Decks are loaded for this one.
  const onDecks = trackNames(engine.getSnapshot().decks);
  setTracks.startSet([onDecks.left, onDecks.right]);
  loop = createGameLoop({
    engine,
    // The Daily Challenge's seed comes from the date, so the crowd is the same for everyone.
    seed: daily ? daily.seed : newSeed(),
    params: difficultyParams(difficulty),
    mode,
    ...(challenge ? { challenge } : {}),
    favouredGenres,
    genres: (snapshot) => setTracks.genreInput(trackNames(snapshot.decks)),
  });
  current = loop.getSnapshot();
  samples = [];
  sampleCrowdEnergy(samples, current);
  genreFit = emptyGenreFitTotals();
  const setTracker = createAchievementTracker({ unlocked: Object.keys(getProgress().achievements) });
  tracker = setTracker;
  loop.subscribe((snapshot) => {
    current = snapshot;
    sampleCrowdEnergy(samples, snapshot);
    addGenreFit(genreFit, snapshot);
    for (const event of snapshot.events) for (const listener of eventListeners) listener(event);
    const unlocked = setTracker.tick(snapshot);
    if (unlocked.length > 0) unlockAchievements(unlocked);
    notify();
  });
  changeSet({ phase: 'playing', difficulty, mode, challenge, daily, venue, summary: null });
  notify();
}

/** The night is over: the Decks, the Step Sequencers, any Pad Roll and the Drum Machine all stop. */
function stopTheMusic(): void {
  const { decks, sampler } = engine.getSnapshot();
  for (const deck of DECK_IDS) if (decks[deck].playing) engine.send({ type: 'deck.pause', deck });
  for (const unit of SAMPLER_IDS) {
    if (sampler.units[unit].playing) engine.send({ type: 'sampler.setPlaying', sampler: unit, playing: false });
    if (sampler.units[unit].roll) engine.send({ type: 'sampler.stopRoll', sampler: unit });
  }
  if (sampler.drumMachine.on) engine.send({ type: 'drumMachine.setOn', enabled: false });
}

function endSet(): void {
  if (setState.phase !== 'playing' || !loop || !current) return;
  loop.stop();
  loop = null;
  const { mode } = setState;
  // XP, unlocks and the Venue's Reputation, then any Achievements the Set or the career now earn, all saved at once.
  const outcome = recordSet(getProgress(), summariseSet(current, samples, { difficulty: setState.difficulty ?? getSettings().difficulty, mode, genreFit }), setState.venue);
  const atEnd = tracker?.endSet(outcome.summary, outcome.progress) ?? [];
  unlockAchievements(atEnd, outcome.progress);
  let daily: SetSummary['daily'] = null;
  if (setState.daily) {
    // The best Score for the date, kept in this browser only: there's no global ranking (ADR-0022).
    const saved = getProgress();
    const recorded = recordDailyScore(saved.dailyBests, setState.daily.date, outcome.summary.score);
    progressStore.set({ ...saved, dailyBests: recorded.bests });
    daily = recorded.result;
  }
  const achievements = tracker?.unlockedThisSet() ?? [];
  // Cosmetics the Set's Achievements unlocked join the XP unlocks on the Set Summary (#120).
  const cosmetics = cosmeticsUnlockedBy(achievements.map((achievement) => achievement.id)).map((cosmetic) => cosmetic.name);
  const summary: SetSummary = { ...outcome.summary, unlocks: [...outcome.summary.unlocks, ...cosmetics], daily, achievements: achievements.map((achievement) => achievement.name) };
  tracker = null;
  stopTheMusic();
  changeSet({ ...setState, phase: 'ended', summary });
}

const engineStarted = () => engine.getSnapshot().sampleRate !== null;

connectSetTracks(engine);

/** Called when the Venue's configuration has loaded: its favoured Genres reach the running Set too. */
export function setFavouredGenres(genres: readonly Genre[]): void {
  favouredGenres = [...genres];
  if (setState.phase === 'playing') loop?.send({ type: 'game.setFavouredGenres', genres: favouredGenres });
}

engine.subscribe((event) => {
  // The first "Start the night" starts the engine; the Set starts as soon as it's running.
  if (event.type === 'EngineStarted' && setState.phase === 'menu') beginSet();
});

export const game: GameStore = {
  getSnapshot: () => current,
  subscribe(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  onEvent(listener) {
    eventListeners.add(listener);
    return () => eventListeners.delete(listener);
  },
  send(command) {
    loop?.send(command);
  },
  onAchievement(listener) {
    achievementListeners.add(listener);
    return () => achievementListeners.delete(listener);
  },
  setVenue(next) {
    venue = next;
    // A Set already running keeps the Venue it started at.
    if (setState.phase === 'menu') changeSet({ ...setState, venue });
  },
  getSet: () => setState,
  subscribeSet(listener) {
    setListeners.add(listener);
    return () => setListeners.delete(listener);
  },
  startNight({ mode } = {}) {
    if (setState.phase === 'playing') return;
    if (mode) setSetup.update({ mode });
    if (engineStarted()) beginSet();
    else engine.send({ type: 'engine.start' });
  },
  startMode(mode) {
    setSetup.update({ mode });
    if (setState.phase === 'playing') beginSet();
    else game.startNight();
  },
  endSet,
  playAgain() {
    if (setState.phase === 'ended') beginSet();
  },
  returnToMenu() {
    if (setState.phase !== 'ended') return;
    current = null;
    samples = [];
    changeSet({ ...setState, phase: 'menu', venue, summary: null });
    notify();
  },
  leaveSet() {
    if (setState.phase === 'playing') endSet();
    game.returnToMenu();
  },
};

window.djGame = game;

/** The game snapshot in React, updated every tick (20 times a second). */
export function useGameSnapshot(): GameSnapshot | null {
  return useSyncExternalStore(game.subscribe, game.getSnapshot, game.getSnapshot);
}

/** Where the player is in the Set's lifecycle, in React. */
export function useSetState(): SetState {
  return useSyncExternalStore(game.subscribeSet, game.getSet, game.getSet);
}
