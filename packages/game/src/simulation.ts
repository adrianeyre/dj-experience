/**
 * The deterministic game simulation (ADR-0014): a fixed tick (20 a second by
 * default) that reads the engine snapshot and the engine events since the last
 * tick, and tracks Transitions, Clashes, Trainwrecks, Dead Air, Crowd Energy,
 * the Score, Requests, Venue Genre fit, the effects and extras, Random Events
 * and the crowd's reactions. Time inside the simulation is ticks, never the
 * wall clock, and every random draw comes from the seed it's given at Set
 * start, so the same seed and the same recorded stream give the same Set.
 */
import { DECK_IDS, type DeckId, type DeckSnapshot, type EngineEvent, type EngineSnapshot } from '@dj-experience/audio-engine';
import { advanceChallenge, startChallenge, type ChallengeDefinition, type ChallengeFailure, type ChallengeSnapshot } from './challenges.ts';
import { beatDriftSeconds, isAudibleOnMaster, isMasterSilent, isTransition, type GameDeckInput, type GameEngineInput } from './detection.ts';
import { isLandedDrop, leadDeck } from './drops.ts';
import { beatsIntoTrack, landsOnBoundary, type Extra, type ExtraJudgement, type GameEffectsInput } from './extras.ts';
import { clampCrowdEnergy } from './energy.ts';
import { uniqueGenres, type Genre } from './genre.ts';
import { DEFAULT_MODE, scoresSet, type Mode } from './mode.ts';
import { gameParams, type GameParams, type GameParamsOverrides } from './params.ts';
import { findRandomEvent, hasRandomEvents, pickRandomEvent, RANDOM_EVENTS, randomEventSeed, type RandomEventId, type RandomEventSnapshot } from './random-events.ts';
import { nextRandom, normaliseSeed } from './rng.ts';
import { beatMatchAccuracy, comboMultiplier, crowdEnergyMultiplier, EMPTY_SCORE, type ScoreSnapshot } from './score.ts';

/** What the simulation tells the rest of the game, the crowd and the HUD, as it happens. */
export type GameEvent =
  | { type: 'TransitionStarted' }
  /** A clean Transition had no Clash and lasted at least the minimum length; `eqBlend` says it was also a smooth EQ blend. */
  | { type: 'TransitionEnded'; seconds: number; clean: boolean; eqBlend: boolean }
  | { type: 'ClashStarted'; driftSeconds: number }
  | { type: 'ClashEnded'; seconds: number }
  | { type: 'TrainwreckStarted' }
  | { type: 'TrainwreckEnded'; seconds: number }
  | { type: 'DropLanded'; deck: DeckId; highEnergy: boolean }
  | { type: 'DeadAirStarted' }
  | { type: 'DeadAirEnded'; seconds: number }
  | { type: 'LeadDeckChanged'; deck: DeckId | null }
  /** The player started a Scratch on a Deck: its jog top went from untouched or nudging to scratching. */
  | { type: 'Scratched'; deck: DeckId }
  /** The crowd boos. `seed` varies the voices, the same way on every replay. */
  | { type: 'CrowdBooed'; seed: number }
  /** The crowd cheers a clean Transition. */
  | { type: 'CrowdCheered'; seed: number }
  /** The crowd roars as a Drop lands at high Crowd Energy. */
  | { type: 'CrowdRoared'; seed: number }
  /** A crowd member shouts a Request for a Genre. `seed` varies the voice. */
  | { type: 'RequestMade'; genre: Genre; seed: number }
  /** A Track of the Request's Genre became the Lead Deck's Track in time. */
  | { type: 'RequestMet'; genre: Genre; seconds: number }
  /** The Request's window ran out. */
  | { type: 'RequestMissed'; genre: Genre }
  /** No Track loaded for the Set has the Request's Genre any more (the player changed a Genre), so it's dropped with no penalty. */
  | { type: 'RequestWithdrawn'; genre: Genre }
  /**
   * The crowd took an effect, a sample pad or the MC's shout (ADR-0049):
   * `good` lifted Crowd Energy, `overused` lowered it. `name` is the effect,
   * pad or shout. An effect is judged when it's switched off, or when it's
   * been on too long.
   */
  | { type: 'ExtraUsed'; extra: Extra; name: string; judgement: ExtraJudgement }
  /** A Random Event happened (#118). `deck` is the Channel it hit, for one that hits a Channel. */
  | { type: 'RandomEventStarted'; id: RandomEventId; deck: DeckId | null; seed: number }
  /** The player recovered from the Random Event, `seconds` after it happened. */
  | { type: 'RandomEventRecovered'; id: RandomEventId; seconds: number }
  /** Challenge Mode: the challenge's goal was reached. */
  | { type: 'ChallengeCompleted'; id: string }
  /** Challenge Mode: one of the challenge's failure conditions happened. */
  | { type: 'ChallengeFailed'; id: string; failedBy: ChallengeFailure['type'] };
export type GameEventType = GameEvent['type'];

/**
 * Commands into the simulation. They are part of the recorded input, so a
 * replay stays exact. The Engine Debug Panel uses them to show each crowd
 * reaction on demand; the Tutorial and challenges can set up a Set with them.
 */
export type GameCommand =
  | { type: 'game.setCrowdEnergy'; value: number }
  /** Starts a crowd reaction without the mixing that would cause it. */
  | { type: 'game.triggerReaction'; reaction: CrowdReaction }
  /** Makes a Request now, drawn from the loaded Genres as usual, if none is open. For the Engine Debug Panel, the Tutorial and the tests. */
  | { type: 'game.makeRequest' }
  /** The Venue's favoured Genres, for when the Venue's configuration arrives after the Set has started. */
  | { type: 'game.setFavouredGenres'; genres: readonly Genre[] }
  /** Starts a Random Event now, if none is going on and the Mode has them. For the Engine Debug Panel and the tests. */
  | { type: 'game.triggerRandomEvent'; id: RandomEventId }
  /** The player recovers from the Random Event going on: resets the breaker, wipes the Mixer or calls security. */
  | { type: 'game.recoverRandomEvent' };
export type CrowdReaction = 'boo' | 'turnAway' | 'murmur' | 'cheer' | 'roar';

/**
 * The Genres the Set knows about (ADR-0021): each Deck's Track's Genre for this
 * Set (from its tag or the player's choice) and the Genres of every Track
 * loaded for the Set. It's part of the recorded input, so a replay stays exact.
 */
export interface GameGenreInput {
  decks: Record<DeckId, Genre | null>;
  /** Requests are drawn only from these, so they can always be met. */
  loaded: readonly Genre[];
}

/** One tick's input: the engine snapshot now, and the engine events since the last tick. */
export interface GameTickInput {
  engine: GameEngineInput;
  events: readonly EngineEvent[];
  commands?: readonly GameCommand[];
  /** Left out before any Track has a Genre, and in recordings made before Genres were added. */
  genres?: GameGenreInput;
}

/** An open Request (PRD §6.5). */
export interface RequestSnapshot {
  genre: Genre;
  /** How long it has been open. */
  seconds: number;
  /** How long it stays open, from the Difficulty. */
  windowSeconds: number;
  /** Varies the voice that shouts it, the same way on every replay. */
  seed: number;
}

/** How the crowd moves at a Crowd Energy (PRD §6.3). */
export type CrowdMood = 'idle' | 'nodding' | 'jumping';

export interface CrowdSnapshot {
  mood: CrowdMood;
  /** Booing, from a Trainwreck. */
  booing: boolean;
  /** Murmuring, some heads turned, from a Clash. */
  uneasy: boolean;
  /** The share of the crowd facing away from the Booth, from 0 to 1, from Dead Air. */
  turnedAway: number;
  /** Picks which people turn away, the same way on every replay. */
  turnAwaySeed: number;
}

export interface GameSnapshot {
  seed: number;
  /** The Mode the Set is played in. Free Play keeps the Score at 0 (PRD §8.1). */
  mode: Mode;
  tick: number;
  /** Simulation time since Set start: ticks ÷ ticks per second. */
  seconds: number;
  /** True once the master has first been heard; Dead Air counts only after that. */
  musicStarted: boolean;
  /** 0 to 100. */
  crowdEnergy: number;
  leadDeck: DeckId | null;
  transition: { active: boolean; seconds: number; clean: boolean };
  /** `driftSeconds` is the last measured beat drift during a Transition, or null. */
  clash: { active: boolean; seconds: number; driftSeconds: number | null };
  trainwreck: { active: boolean; seconds: number };
  deadAir: { active: boolean; silentSeconds: number };
  /** Seconds of music since the last variation, for the boredom rule. */
  sinceVariationSeconds: number;
  counts: {
    transitions: number;
    cleanTransitions: number;
    clashes: number;
    trainwrecks: number;
    dropsLanded: number;
    deadAirs: number;
    requestsMade: number;
    requestsMet: number;
    requestsMissed: number;
    /** Good uses of the effects, sample pads and MC button. */
    goodExtras: number;
    /** Random Events that happened. */
    randomEvents: number;
  };
  /** The open Request, if any. */
  request: RequestSnapshot | null;
  /** Venue Genre fit (PRD §6.6): the Venue's favoured Genres, and the Lead Deck's Genre and whether the crowd is enjoying it. */
  genreFit: { favouredGenres: readonly Genre[]; leadGenre: Genre | null; favoured: boolean };
  /** The Score, combo and multiplier (PRD §8.2). Always 0 in a Mode without Score. */
  score: ScoreSnapshot;
  /** Challenge Mode's challenge and its progress, or null in other Modes. */
  challenge: ChallengeSnapshot | null;
  /** The Random Event going on now, if any (#118). */
  randomEvent: RandomEventSnapshot | null;
  crowd: CrowdSnapshot;
  /** What happened on this tick. */
  events: readonly GameEvent[];
}

export interface GameSimulationOptions {
  /** The Set's seed: every random draw comes from it. */
  seed: number;
  params?: GameParamsOverrides;
  /** The Venue's favoured Genres (PRD §6.6). */
  favouredGenres?: readonly Genre[];
  /** The Mode (PRD §8.1). Career when left out, as in recordings made before Modes. */
  mode?: Mode;
  /** The challenge to evaluate, in Challenge Mode. */
  challenge?: ChallengeDefinition;
  /** Whether Random Events happen. By default they do, except in the Tutorial (#118). */
  randomEvents?: boolean;
}

export interface GameSimulation {
  readonly params: GameParams;
  /** Runs one fixed tick and returns the new snapshot. */
  tick(input: GameTickInput): GameSnapshot;
  getSnapshot(): GameSnapshot;
}

interface CrowdState {
  booSeconds: number;
  murmurSeconds: number;
  turnedAway: number;
  turnAwaySeed: number;
}

/** How the current Transition is being blended, for the smooth EQ blend award. */
interface BlendState {
  /** Either Channel's EQ was cut during the Transition. */
  eqUsed: boolean;
  /** No Channel's Audible Gain jumped faster than the smooth limit. */
  smooth: boolean;
}

interface State {
  rng: number;
  snapshot: GameSnapshot;
  crowd: CrowdState;
  leadTrack: string | null;
  blend: BlendState;
  /** Each Channel's Audible Gain on the last tick, for how fast it's changing. */
  gains: Record<DeckId, number> | null;
  /** What each Deck's jog was doing on the last tick, for when a Scratch starts. */
  jogs: Record<DeckId, DeckSnapshot['jog']>;
  /** Seconds of music until the next Request, or null until it's drawn. */
  untilRequest: number | null;
  extras: ExtrasState;
  /** The Random Events' own stream of draws (ADR-0050), and seconds of music until the next one, or null until it's drawn. */
  randomEvents: { rng: number; until: number | null };
}

/** The effects and extras, for the crowd's judgement of them. */
interface ExtrasState {
  /** The effect switched on now: which, how long it's been heard on the master, and whether it's outstayed its welcome. */
  effect: { type: string; seconds: number; overused: boolean } | null;
  /** When the last good use of an effect was, in simulation seconds. */
  lastGoodEffect: number | null;
  /** When the pads and the MC were used lately, in simulation seconds, for overuse. */
  recent: Record<'samplePad' | 'mc', readonly number[]>;
}

/** Durations summed tick by tick pick up rounding error; this keeps "longer than 2 s" from firing a tick early. */
const EPSILON = 1e-9;

/** Murmurs from a triggered reaction last this long. */
const MURMUR_SECONDS = 3;

export function crowdMood(crowdEnergy: number, params: GameParams['crowd']): CrowdMood {
  if (crowdEnergy >= params.jumpingAt) return 'jumping';
  if (crowdEnergy >= params.noddingAt) return 'nodding';
  return 'idle';
}

export function createGameSimulation({ seed, params: overrides, favouredGenres = [], mode = DEFAULT_MODE, challenge, randomEvents }: GameSimulationOptions): GameSimulation {
  const params = gameParams(overrides);
  const rules: SetRules = { scoring: scoresSet(mode), challenge: challenge ?? null, randomEvents: (randomEvents ?? true) && hasRandomEvents(mode) };
  const dt = 1 / params.ticksPerSecond;
  const startSeed = normaliseSeed(seed);
  const crowd: CrowdState = { booSeconds: 0, murmurSeconds: 0, turnedAway: 0, turnAwaySeed: 0 };
  let state: State = {
    rng: startSeed,
    crowd,
    leadTrack: null,
    blend: { eqUsed: false, smooth: true },
    gains: null,
    jogs: { left: null, right: null },
    untilRequest: null,
    extras: { effect: null, lastGoodEffect: null, recent: { samplePad: [], mc: [] } },
    randomEvents: { rng: randomEventSeed(startSeed), until: null },
    snapshot: {
      seed: startSeed,
      mode,
      tick: 0,
      seconds: 0,
      musicStarted: false,
      crowdEnergy: clampCrowdEnergy(params.energy.start),
      leadDeck: null,
      transition: { active: false, seconds: 0, clean: true },
      clash: { active: false, seconds: 0, driftSeconds: null },
      trainwreck: { active: false, seconds: 0 },
      deadAir: { active: false, silentSeconds: 0 },
      sinceVariationSeconds: 0,
      counts: { transitions: 0, cleanTransitions: 0, clashes: 0, trainwrecks: 0, dropsLanded: 0, deadAirs: 0, requestsMade: 0, requestsMet: 0, requestsMissed: 0, goodExtras: 0, randomEvents: 0 },
      request: null,
      genreFit: { favouredGenres: uniqueGenres(favouredGenres), leadGenre: null, favoured: false },
      score: { ...EMPTY_SCORE, multiplier: rules.scoring ? comboMultiplier(0, params.score) * crowdEnergyMultiplier(params.energy.start, params.score) : 0 },
      challenge: rules.challenge ? startChallenge(rules.challenge) : null,
      randomEvent: null,
      crowd: crowdSnapshot(crowd, params.energy.start, false, false, params),
      events: [],
    },
  };

  return {
    params,
    tick(input) {
      state = step(state, input, params, dt, rules);
      return state.snapshot;
    },
    getSnapshot: () => state.snapshot,
  };
}

function crowdSnapshot(crowd: CrowdState, energy: number, trainwreck: boolean, clash: boolean, params: GameParams): CrowdSnapshot {
  return {
    mood: crowdMood(energy, params.crowd),
    booing: trainwreck || crowd.booSeconds > 0,
    uneasy: clash || crowd.murmurSeconds > 0,
    turnedAway: crowd.turnedAway,
    turnAwaySeed: crowd.turnAwaySeed,
  };
}

/** What the Mode switches on for the whole Set. */
interface SetRules {
  /** Free Play awards no Score. */
  scoring: boolean;
  challenge: ChallengeDefinition | null;
  /** Random Events happen: not in the Tutorial (#118). */
  randomEvents: boolean;
}

/** One tick. Pure: the old state is never changed. */
function step(previous: State, input: GameTickInput, params: GameParams, dt: number, rules: SetRules): State {
  const before = previous.snapshot;
  const events: GameEvent[] = [];
  let rng = previous.rng;
  const draw = () => {
    const result = nextRandom(rng);
    rng = result.state;
    return result.value;
  };
  const crowd = { ...previous.crowd };
  let energy = before.crowdEnergy;
  let variation = false;

  // Score: every award is multiplied by the combo and by Crowd Energy at the start of the tick.
  let points = before.score.points;
  let combo = before.score.combo;
  const award = (base: number) => {
    if (!rules.scoring) return;
    points += base * comboMultiplier(combo, params.score) * crowdEnergyMultiplier(before.crowdEnergy, params.score);
  };

  const boo = () => {
    crowd.booSeconds = params.crowd.booSeconds;
    events.push({ type: 'CrowdBooed', seed: draw() });
  };
  const turnAway = (share: number) => {
    crowd.turnAwaySeed = draw();
    crowd.turnedAway = Math.max(crowd.turnedAway, share);
  };

  let favouredGenres = before.genreFit.favouredGenres;
  let requestNow = false;
  let triggerEvent: RandomEventId | null = null;
  let recoverEvent = false;
  for (const command of input.commands ?? []) {
    if (command.type === 'game.triggerRandomEvent') triggerEvent = command.id;
    else if (command.type === 'game.recoverRandomEvent') recoverEvent = true;
    else if (command.type === 'game.setCrowdEnergy') {
      if (Number.isFinite(command.value)) energy = clampCrowdEnergy(command.value);
    } else if (command.type === 'game.makeRequest') requestNow = true;
    else if (command.type === 'game.setFavouredGenres') favouredGenres = uniqueGenres(command.genres);
    else if (command.reaction === 'boo') boo();
    else if (command.reaction === 'turnAway') turnAway(params.crowd.turnAwayMax);
    else if (command.reaction === 'cheer') events.push({ type: 'CrowdCheered', seed: draw() });
    else if (command.reaction === 'roar') events.push({ type: 'CrowdRoared', seed: draw() });
    else crowd.murmurSeconds = MURMUR_SECONDS;
  }

  const { engine } = input;

  // The Lead Deck, and a new Track or Lead Deck as variation.
  const lead = leadDeck(engine.mixer, engine.decks);
  if (lead !== before.leadDeck) {
    events.push({ type: 'LeadDeckChanged', deck: lead });
    if (lead !== null) variation = true;
  }
  const leadTrack = lead ? (engine.decks[lead].track?.fileName ?? null) : null;
  // A Track "becomes the Lead Deck's Track" when the Lead Deck changes to a Deck with a Track, or the Lead Deck gets a new Track.
  const leadTrackBecame =
    leadTrack !== null &&
    (lead !== before.leadDeck || leadTrack !== previous.leadTrack || input.events.some((event) => event.type === 'TrackLoaded' && event.deck === lead));
  if (leadTrackBecame) variation = true;

  // A Scratch starting on either Deck. Recordings made before the jog was read leave it out.
  const jogs = { left: engine.decks.left.jog ?? null, right: engine.decks.right.jog ?? null };
  for (const deck of DECK_IDS) if (jogs[deck] === 'scratch' && previous.jogs[deck] !== 'scratch') events.push({ type: 'Scratched', deck });

  // Landed Drops (ADR-0027): a Drop counts only on the Lead Deck.
  let dropsLanded = 0;
  for (const event of input.events) {
    if (event.type !== 'DropCrossed' || !isLandedDrop(event, engine)) continue;
    const highEnergy = energy >= params.energy.highEnergy;
    energy += highEnergy ? params.energy.dropAtHighEnergy : params.energy.drop;
    award(highEnergy ? params.score.dropAtHighEnergy : params.score.drop);
    events.push({ type: 'DropLanded', deck: event.deck, highEnergy });
    if (highEnergy) events.push({ type: 'CrowdRoared', seed: draw() });
    dropsLanded += 1;
    variation = true;
  }

  // Transitions, Clashes and Trainwrecks (ADR-0013).
  const transitionActive = isTransition(engine, params.detection.audibleGain);
  const transition = { ...before.transition };
  const clash = { ...before.clash };
  const trainwreck = { ...before.trainwreck };
  let transitions = before.counts.transitions;
  let cleanTransitions = before.counts.cleanTransitions;
  let clashes = before.counts.clashes;
  let trainwrecks = before.counts.trainwrecks;

  const endClash = () => {
    if (trainwreck.active) events.push({ type: 'TrainwreckEnded', seconds: trainwreck.seconds });
    if (clash.active) events.push({ type: 'ClashEnded', seconds: clash.seconds });
    clash.active = false;
    clash.seconds = 0;
    trainwreck.active = false;
    trainwreck.seconds = 0;
  };

  // How fast each Channel's Audible Gain is moving, for a smooth blend.
  const gains = { left: engine.mixer.channels.left.audibleGain, right: engine.mixer.channels.right.audibleGain };
  const blend = transitionActive && !transition.active ? { eqUsed: false, smooth: true } : { ...previous.blend };
  if (transitionActive || transition.active) {
    if (previous.gains && DECK_IDS.some((deck) => Math.abs(gains[deck] - previous.gains![deck]) / dt > params.score.eqBlendMaxGainPerSecond + EPSILON)) {
      blend.smooth = false;
    }
    if (DECK_IDS.some((deck) => engine.mixer.channels[deck].eq?.some((band) => band <= params.score.eqBlendCut))) blend.eqUsed = true;
  }

  if (transitionActive) {
    if (!transition.active) {
      transition.active = true;
      transition.seconds = 0;
      transition.clean = true;
      transitions += 1;
      variation = true;
      events.push({ type: 'TransitionStarted' });
    } else {
      transition.seconds += dt;
    }
    const drift = beatDriftSeconds(engine.decks.left, engine.decks.right);
    clash.driftSeconds = drift;
    const clashing = drift !== null && drift > params.detection.clashToleranceSeconds;
    if (clashing && !clash.active) {
      clash.active = true;
      clash.seconds = 0;
      transition.clean = false;
      clashes += 1;
      energy -= params.energy.clashStart;
      events.push({ type: 'ClashStarted', driftSeconds: drift });
    } else if (clashing) {
      clash.seconds += dt;
      if (trainwreck.active) trainwreck.seconds += dt;
      else if (clash.seconds > params.detection.trainwreckGraceSeconds + EPSILON) {
        trainwreck.active = true;
        trainwreck.seconds = 0;
        trainwrecks += 1;
        combo = 0;
        energy -= params.energy.trainwreckStart;
        events.push({ type: 'TrainwreckStarted' });
        boo();
      }
    } else if (clash.active) {
      endClash();
    }
    if (trainwreck.active) energy -= params.energy.trainwreckPerSecond * dt;
    else if (clash.active) energy -= params.energy.clashPerSecond * dt;
    else {
      energy += params.energy.cleanTransitionPerSecond * dt;
      award(params.score.beatMatchPerSecond * dt * beatMatchAccuracy(drift, params.detection.clashToleranceSeconds));
    }
  } else if (transition.active) {
    endClash();
    const clean = transition.clean && transition.seconds >= params.detection.minTransitionSeconds;
    const eqBlend = clean && blend.eqUsed && blend.smooth;
    if (clean) {
      cleanTransitions += 1;
      energy += params.energy.cleanTransitionBonus;
      award(params.score.cleanTransition);
      if (eqBlend) award(params.score.eqBlend);
      combo += 1;
    } else if (!transition.clean) {
      // A Transition with a Clash in it breaks the run of clean ones.
      combo = 0;
    }
    events.push({ type: 'TransitionEnded', seconds: transition.seconds, clean, eqBlend });
    if (clean) events.push({ type: 'CrowdCheered', seed: draw() });
    transition.active = false;
    transition.seconds = 0;
    transition.clean = true;
    clash.driftSeconds = null;
  }

  // Dead Air: the master silent for longer than `afterSeconds`, once the music has started.
  const silent = isMasterSilent(engine, params.deadAir.silentGain);
  const musicStarted = before.musicStarted || !silent;
  const deadAir = { ...before.deadAir };
  let deadAirs = before.counts.deadAirs;
  if (musicStarted && silent) {
    deadAir.silentSeconds += dt;
    if (!deadAir.active && deadAir.silentSeconds > params.deadAir.afterSeconds + EPSILON) {
      deadAir.active = true;
      deadAirs += 1;
      events.push({ type: 'DeadAirStarted' });
      turnAway(params.crowd.turnAwayStart);
    }
  } else {
    if (deadAir.active) events.push({ type: 'DeadAirEnded', seconds: deadAir.silentSeconds - params.deadAir.afterSeconds });
    deadAir.active = false;
    deadAir.silentSeconds = 0;
  }
  if (deadAir.active) {
    energy -= params.energy.deadAirPerSecond * dt;
    crowd.turnedAway = Math.min(params.crowd.turnAwayMax, Math.max(crowd.turnedAway, crowd.turnedAway + params.crowd.turnAwayPerSecond * dt));
  } else {
    crowd.turnedAway = Math.max(0, crowd.turnedAway - params.crowd.turnBackPerSecond * dt);
  }

  // Requests (PRD §6.5, ADR-0021): drawn only from the Genres loaded for the Set, so one can always be met.
  const loaded = uniqueGenres(input.genres?.loaded ?? []);
  const leadGenre = lead ? (input.genres?.decks[lead] ?? null) : null;
  let request = before.request ? { ...before.request } : null;
  let untilRequest = previous.untilRequest;
  let { requestsMade, requestsMet, requestsMissed } = before.counts;
  const drawGap = () => params.requests.gapMinSeconds + draw() * (params.requests.gapMaxSeconds - params.requests.gapMinSeconds);
  const closeRequest = () => {
    request = null;
    untilRequest = null;
  };
  if (request) {
    if (leadTrackBecame && leadGenre === request.genre) {
      energy += params.requests.metEnergy;
      award(params.score.requestMet);
      requestsMet += 1;
      events.push({ type: 'RequestMet', genre: request.genre, seconds: request.seconds });
      events.push({ type: 'CrowdCheered', seed: draw() });
      closeRequest();
    } else if (!loaded.includes(request.genre)) {
      events.push({ type: 'RequestWithdrawn', genre: request.genre });
      closeRequest();
    } else {
      request.seconds += dt;
      if (request.seconds >= request.windowSeconds - EPSILON) {
        energy -= params.requests.missedEnergy;
        requestsMissed += 1;
        events.push({ type: 'RequestMissed', genre: request.genre });
        closeRequest();
      }
    }
  } else if (loaded.length > 0 && musicStarted) {
    if (requestNow) untilRequest = 0;
    else if (!silent) {
      untilRequest ??= drawGap();
      untilRequest -= dt;
    }
    if (untilRequest !== null && untilRequest <= EPSILON) {
      // Ask for something other than what's playing when the Set has anything else.
      const others = loaded.filter((genre) => genre !== leadGenre);
      const choices = others.length > 0 ? others : loaded;
      const genre = choices[Math.min(choices.length - 1, Math.floor(draw() * choices.length))]!;
      const seed = draw();
      request = { genre, seconds: 0, windowSeconds: params.requests.windowSeconds, seed };
      requestsMade += 1;
      untilRequest = null;
      events.push({ type: 'RequestMade', genre, seed });
    }
  }

  // Venue Genre fit (PRD §6.6): a favoured Genre on the Lead Deck, heard on the master, lifts the crowd. No Genre is no bonus and no penalty.
  const favoured = lead !== null && leadGenre !== null && favouredGenres.includes(leadGenre) && isAudibleOnMaster(engine, lead, params.detection.audibleGain);
  if (favoured) energy += params.genreFit.favouredPerSecond * dt;

  // Effects and extras (PRD §4.4, §6.1, ADR-0049).
  const extras: ExtrasState = { ...previous.extras, effect: previous.extras.effect && { ...previous.extras.effect }, recent: { ...previous.extras.recent } };
  let goodExtras = before.counts.goodExtras;
  const now = before.seconds;
  const judge = (extra: Extra, name: string, judgement: ExtraJudgement) => {
    if (judgement === 'good') {
      goodExtras += 1;
      award(params.score.extra);
      variation = true;
    }
    events.push({ type: 'ExtraUsed', extra, name, judgement });
  };

  // An effect is a good use when it's heard for a while and switched off before it wears thin.
  const effectRules = params.extras.effect;
  const fx = engine.mixer.effects;
  const running = extras.effect;
  if (running && !(fx?.on && fx.type === running.type)) {
    if (!running.overused && running.seconds >= effectRules.minSeconds - EPSILON) {
      const tooSoon = extras.lastGoodEffect !== null && now - extras.lastGoodEffect < effectRules.cooldownSeconds;
      if (!tooSoon) {
        energy += effectRules.energy;
        extras.lastGoodEffect = now;
        judge('effect', running.type, 'good');
      }
    }
    extras.effect = null;
  }
  if (fx?.on) {
    const effect = (extras.effect ??= { type: fx.type, seconds: 0, overused: false });
    const heard = fx.level >= effectRules.minLevel && (fx.target === 'master' ? !silent : isAudibleOnMaster(engine, fx.target, params.detection.audibleGain));
    if (heard) effect.seconds += dt;
    if (effect.seconds > effectRules.maxSeconds + EPSILON) {
      if (!effect.overused) {
        effect.overused = true;
        judge('effect', effect.type, 'overused');
      }
      energy -= effectRules.overusePerSecond * dt;
    }
  }

  // A sample pad or a shout lands well on a boundary of the Lead Deck's Beat Grid, heard on the master; too many too close together is overuse.
  const leadBeats = lead !== null && isAudibleOnMaster(engine, lead, params.detection.audibleGain) ? beatsIntoTrack(engine.decks[lead]) : null;
  const hype = (extra: 'samplePad' | 'mc', name: string, landsInBeats: number) => {
    const rule = params.extras[extra];
    const recent = [...extras.recent[extra].filter((at) => now - at < rule.overuseWindowSeconds), now];
    extras.recent[extra] = recent;
    if (recent.length > rule.overuseCount) {
      energy -= rule.overuseEnergy;
      crowd.murmurSeconds = MURMUR_SECONDS;
      judge(extra, name, 'overused');
    } else if (landsOnBoundary(leadBeats, landsInBeats, params.extras.boundaryBeats, rule)) {
      energy += rule.energy;
      judge(extra, name, 'good');
      if (extra === 'mc') events.push({ type: 'CrowdCheered', seed: draw() });
    } else {
      judge(extra, name, 'neutral');
    }
  };
  for (const event of input.events) {
    if (event.type === 'SamplePadTriggered') hype('samplePad', event.pad, event.landsInBeats);
    else if (event.type === 'McShouted') hype('mc', event.shout, 0);
  }

  // Random Events (PRD §8.3, #118), drawn from their own stream so they never move another draw (ADR-0050).
  let eventsRng = previous.randomEvents.rng;
  const drawEvent = () => {
    const result = nextRandom(eventsRng);
    eventsRng = result.state;
    return result.value;
  };
  let randomEvent = before.randomEvent ? { ...before.randomEvent } : null;
  let untilEvent = previous.randomEvents.until;
  let randomEventCount = before.counts.randomEvents;
  const eventRules = params.randomEvents;
  if (randomEvent) {
    const definition = findRandomEvent(randomEvent.id);
    if (recoverEvent) {
      if (definition) energy += definition.recoveredEnergy;
      events.push({ type: 'RandomEventRecovered', id: randomEvent.id, seconds: randomEvent.seconds });
      events.push({ type: 'CrowdCheered', seed: drawEvent() });
      randomEvent = null;
      untilEvent = null;
    } else {
      randomEvent.seconds += dt;
      if (definition) energy -= definition.energyPerSecond * eventRules.energyScale * dt;
    }
  }
  // A new one can start on the tick the last one was recovered from, if it was asked for.
  if (!randomEvent && rules.randomEvents) {
    let due: RandomEventId | null = triggerEvent;
    if (due === null && musicStarted && !silent) {
      untilEvent ??= eventRules.gapMinSeconds + drawEvent() * (eventRules.gapMaxSeconds - eventRules.gapMinSeconds);
      untilEvent -= dt;
      if (untilEvent <= EPSILON) due = pickRandomEvent(RANDOM_EVENTS, drawEvent())?.id ?? null;
    }
    const definition = due === null ? null : findRandomEvent(due);
    if (definition) {
      const deck: DeckId | null = definition.hitsChannel ? (drawEvent() < 0.5 ? 'left' : 'right') : null;
      const seed = drawEvent();
      randomEvent = { id: definition.id, seconds: 0, deck, seed };
      randomEventCount += 1;
      untilEvent = null;
      energy -= definition.startEnergy * eventRules.energyScale;
      crowd.murmurSeconds = MURMUR_SECONDS;
      events.push({ type: 'RandomEventStarted', id: definition.id, deck, seed });
    }
  }

  // Boredom: long stretches of music with no variation.
  let sinceVariationSeconds = before.sinceVariationSeconds;
  if (variation) sinceVariationSeconds = 0;
  else if (musicStarted && !silent) sinceVariationSeconds += dt;
  if (sinceVariationSeconds > params.energy.monotonyAfterSeconds + EPSILON) energy -= params.energy.monotonyPerSecond * dt;

  crowd.booSeconds = Math.max(0, crowd.booSeconds - dt);
  crowd.murmurSeconds = Math.max(0, crowd.murmurSeconds - dt);
  const crowdEnergy = clampCrowdEnergy(energy);
  const tick = before.tick + 1;

  // The combo counts clean Transitions only where there's a Score for it to multiply.
  if (!rules.scoring) combo = 0;
  const score: ScoreSnapshot = {
    points,
    combo,
    bestCombo: Math.max(before.score.bestCombo, combo),
    multiplier: rules.scoring ? comboMultiplier(combo, params.score) * crowdEnergyMultiplier(crowdEnergy, params.score) : 0,
  };

  const snapshot: GameSnapshot = {
    seed: before.seed,
    mode: before.mode,
    tick,
    seconds: tick * dt,
    musicStarted,
    crowdEnergy,
    leadDeck: lead,
    transition,
    clash,
    trainwreck,
    deadAir,
    sinceVariationSeconds,
    counts: {
      transitions,
      cleanTransitions,
      clashes,
      trainwrecks,
      dropsLanded: before.counts.dropsLanded + dropsLanded,
      deadAirs,
      requestsMade,
      requestsMet,
      requestsMissed,
      goodExtras,
      randomEvents: randomEventCount,
    },
    request,
    genreFit: { favouredGenres, leadGenre, favoured },
    score,
    challenge: before.challenge,
    randomEvent,
    crowd: crowdSnapshot(crowd, crowdEnergy, trainwreck.active, clash.active, params),
    events,
  };

  // Challenge Mode (#80): the challenge reads this tick's snapshot and events.
  if (rules.challenge && before.challenge) {
    const challenge = advanceChallenge(rules.challenge, before.challenge, snapshot, dt);
    if (challenge.status !== before.challenge.status) {
      if (challenge.status === 'completed') events.push({ type: 'ChallengeCompleted', id: challenge.id });
      else if (challenge.status === 'failed') events.push({ type: 'ChallengeFailed', id: challenge.id, failedBy: challenge.failedBy! });
    }
    snapshot.challenge = challenge;
  }

  return {
    rng,
    crowd,
    leadTrack,
    blend,
    gains,
    jogs,
    untilRequest,
    extras,
    randomEvents: { rng: eventsRng, until: untilEvent },
    snapshot,
  };
}

/** Copies the parts of an engine snapshot the game reads, for recording a Set. */
export function gameInput(snapshot: Pick<EngineSnapshot, 'mixer'> & { decks: Record<DeckId, GameDeckInput> }): GameEngineInput {
  const decks = Object.fromEntries(
    DECK_IDS.map((deck) => {
      const { track, playing, positionSeconds, rate, beatGrid, jog } = snapshot.decks[deck];
      // Older recordings and test doubles have no jog.
      const input: GameDeckInput = { track: track && { ...track }, playing, positionSeconds, rate, beatGrid: beatGrid && { ...beatGrid } };
      if (jog !== undefined) input.jog = jog;
      return [deck, input];
    }),
  ) as GameEngineInput['decks'];
  const channel = (deck: DeckId): GameEngineInput['mixer']['channels'][DeckId] => {
    const { audibleGain, cue, eq } = snapshot.mixer.channels[deck];
    // Older recordings and test doubles have no EQ.
    return Array.isArray(eq) ? { audibleGain, cue, eq: [...eq] } : { audibleGain, cue };
  };
  const channels = { left: channel('left'), right: channel('right') };
  const input: GameEngineInput = { decks, mixer: { channels, master: { level: snapshot.mixer.master.level } } };
  // Older recordings and test doubles have no effects section.
  const effects = snapshot.mixer.effects as GameEffectsInput | undefined;
  if (effects) input.mixer.effects = { on: effects.on, type: effects.type, target: effects.target, level: effects.level };
  return input;
}

/** A recorded Set: its seed and every tick's input. */
export interface GameRecording {
  seed: number;
  params?: GameParamsOverrides;
  favouredGenres?: readonly Genre[];
  mode?: Mode;
  challenge?: ChallengeDefinition;
  /** Left out in recordings made before Random Events, which play back with them on unless the Mode has none. */
  randomEvents?: boolean;
  ticks: readonly GameTickInput[];
}

/** Plays a recording through a fresh simulation and returns the snapshot after every tick. */
export function replay(recording: GameRecording): GameSnapshot[] {
  const simulation = createGameSimulation({
    seed: recording.seed,
    ...(recording.params ? { params: recording.params } : {}),
    ...(recording.favouredGenres ? { favouredGenres: recording.favouredGenres } : {}),
    ...(recording.mode ? { mode: recording.mode } : {}),
    ...(recording.challenge ? { challenge: recording.challenge } : {}),
    ...(recording.randomEvents !== undefined ? { randomEvents: recording.randomEvents } : {}),
  });
  return recording.ticks.map((input) => simulation.tick(input));
}
