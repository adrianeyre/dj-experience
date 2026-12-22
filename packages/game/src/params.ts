/**
 * Every tunable number in the simulation, as data (PRD §6.1, §6.2, §8.2,
 * §8.4). The Difficulty setting picks a set of these (`difficulty.ts`); the
 * defaults are the forgiving one.
 */
export interface GameParams {
  /** Ticks per second of the fixed-tick simulation (ADR-0014). */
  ticksPerSecond: number;

  detection: {
    /** Audible Gain at or above which a playing Deck counts as audible on the master, for Transitions. */
    audibleGain: number;
    /** Beat drift, in seconds of real time, above which a Transition is a Clash. */
    clashToleranceSeconds: number;
    /** How long a Clash may last before it becomes a Trainwreck. */
    trainwreckGraceSeconds: number;
    /** A Transition shorter than this isn't counted as a finished clean Transition. */
    minTransitionSeconds: number;
  };

  deadAir: {
    /** Audible Gain below which a playing Deck is silent on the master. */
    silentGain: number;
    /** How long the master must be silent before it's Dead Air. */
    afterSeconds: number;
  };

  energy: {
    /** Crowd Energy when the Set starts. */
    start: number;
    /** Rise per second during a Transition with no Clash. */
    cleanTransitionPerSecond: number;
    /** Rise when a clean Transition ends. */
    cleanTransitionBonus: number;
    /** Crowd Energy at or above which a landed Drop is a big one. */
    highEnergy: number;
    /** Rise when a Drop lands at or above `highEnergy`. */
    dropAtHighEnergy: number;
    /** Rise when a Drop lands below `highEnergy`. */
    drop: number;
    /** Fall when a Clash starts, then per second while it lasts. */
    clashStart: number;
    clashPerSecond: number;
    /** Fall when a Trainwreck starts, then per second while it lasts. */
    trainwreckStart: number;
    trainwreckPerSecond: number;
    /** Fall per second of Dead Air. */
    deadAirPerSecond: number;
    /** Seconds of music with no variation (a Transition, a landed Drop, a new Lead Deck or Track) before the crowd gets bored. */
    monotonyAfterSeconds: number;
    /** Fall per second once the crowd is bored. */
    monotonyPerSecond: number;
  };

  crowd: {
    /** Crowd Energy at or above which the crowd nods along, and at or above which it jumps with hands up. */
    noddingAt: number;
    jumpingAt: number;
    /** How long a boo lasts after a Trainwreck starts (it carries on while the Trainwreck does). */
    booSeconds: number;
    /** The share of the crowd that turns away when Dead Air starts, the most that will, and how fast that share grows. */
    turnAwayStart: number;
    turnAwayMax: number;
    turnAwayPerSecond: number;
    /** How fast the crowd turns back once the music returns, as a share per second. */
    turnBackPerSecond: number;
  };

  /** Requests (PRD §6.5, ADR-0021): a crowd member asks for a Genre from the Tracks loaded for the Set. */
  requests: {
    /** How long a Request stays open before it's missed (PRD §8.4). */
    windowSeconds: number;
    /**
     * Seconds of music before the first Request, and between one Request closing
     * and the next: drawn from the seed, from the shortest to the longest.
     */
    gapMinSeconds: number;
    gapMaxSeconds: number;
    /** Rise when a Request is met. */
    metEnergy: number;
    /** Fall when a Request's window runs out. */
    missedEnergy: number;
  };

  /** Venue Genre fit (PRD §6.6): a favoured Genre on the Lead Deck. */
  genreFit: {
    /** Rise per second while the Lead Deck, audible on the master, plays a Track of one of the Venue's favoured Genres. */
    favouredPerSecond: number;
  };

  /**
   * Effects and extras (PRD §4.4, §6.1, ADR-0049): good use of the effects
   * section, sample pads and MC button lifts the crowd; overuse tires it.
   */
  extras: {
    /**
     * Pads and shouts land well around a boundary every this many beats on
     * the Lead Deck's Beat Grid: half a Phrase, where Drops and new sections
     * fall.
     */
    boundaryBeats: number;
    effect: {
      /** The Level/Depth knob must be at least this for the effect to count. */
      minLevel: number;
      /** A good use: the effect heard on the master for at least `minSeconds`, and switched off by `maxSeconds`. */
      minSeconds: number;
      maxSeconds: number;
      /** Rise for a good use, at most once in this long. */
      cooldownSeconds: number;
      energy: number;
      /** Fall per second while an effect stays on past `maxSeconds`. */
      overusePerSecond: number;
    };
    samplePad: ExtraHypeParams;
    mc: ExtraHypeParams;
  };

  /**
   * Random Events (PRD §8.3, #118): a power cut, a spilled drink, a stage
   * invader. When one happens is drawn from the Set's seed.
   */
  randomEvents: {
    /**
     * Seconds of music before the first Random Event, and between one being
     * recovered from and the next: drawn from the seed, from the shortest to
     * the longest.
     */
    gapMinSeconds: number;
    gapMaxSeconds: number;
    /** Multiplies every fall in Crowd Energy a Random Event causes; the Difficulty sets it. */
    energyScale: number;
  };

  /** Score (PRD §8.2). Every award is multiplied by the combo multiplier and the Crowd Energy multiplier. */
  score: {
    /** Points per second during a Transition with no Clash, times beat-match accuracy (1 with no drift, 0 at the Clash tolerance). */
    beatMatchPerSecond: number;
    /** Points when a clean Transition ends. */
    cleanTransition: number;
    /** Extra points when that clean Transition was a smooth EQ blend. */
    eqBlend: number;
    /** An EQ band knob at or below this (-1 is a full kill) counts as the EQ being used in a blend. */
    eqBlendCut: number;
    /** The fastest either Channel's Audible Gain may change, per second, for a blend to count as smooth. */
    eqBlendMaxGainPerSecond: number;
    /** Points when a Drop lands below `energy.highEnergy`, and at or above it. */
    drop: number;
    dropAtHighEnergy: number;
    /** How much each consecutive clean Transition adds to the combo multiplier, and the most it can reach. */
    comboStep: number;
    comboMaxMultiplier: number;
    /** The Crowd Energy multiplier is 1 at Crowd Energy 0, rising to 1 + this at 100. */
    crowdEnergyBoost: number;
    /** Points when a Request is met. */
    requestMet: number;
    /** Points for a good use of an effect, a sample pad or the MC button. */
    extra: number;
  };
}

/** The rule for a sample pad or the MC's shout. */
export interface ExtraHypeParams {
  /** Well-timed: landing from `earlyBeats` before a boundary to `lateBeats` after it. */
  earlyBeats: number;
  lateBeats: number;
  /** Rise when well-timed. */
  energy: number;
  /** Using it more than `overuseCount` times within `overuseWindowSeconds` is overuse. */
  overuseCount: number;
  overuseWindowSeconds: number;
  /** Fall for each overuse. */
  overuseEnergy: number;
}

export const DEFAULT_GAME_PARAMS: GameParams = {
  ticksPerSecond: 20,
  detection: {
    audibleGain: 0.1,
    clashToleranceSeconds: 0.035,
    trainwreckGraceSeconds: 3,
    minTransitionSeconds: 4,
  },
  deadAir: {
    silentGain: 0.01,
    afterSeconds: 2,
  },
  energy: {
    start: 50,
    cleanTransitionPerSecond: 0.8,
    cleanTransitionBonus: 4,
    highEnergy: 60,
    dropAtHighEnergy: 10,
    drop: 3,
    clashStart: 2,
    clashPerSecond: 1,
    trainwreckStart: 15,
    trainwreckPerSecond: 3,
    deadAirPerSecond: 4,
    monotonyAfterSeconds: 180,
    monotonyPerSecond: 0.5,
  },
  crowd: {
    noddingAt: 30,
    jumpingAt: 70,
    booSeconds: 4,
    turnAwayStart: 0.15,
    turnAwayMax: 0.6,
    turnAwayPerSecond: 0.05,
    turnBackPerSecond: 0.1,
  },
  requests: {
    windowSeconds: 120,
    gapMinSeconds: 45,
    gapMaxSeconds: 90,
    metEnergy: 8,
    missedEnergy: 6,
  },
  genreFit: {
    favouredPerSecond: 0.2,
  },
  extras: {
    boundaryBeats: 16,
    effect: { minLevel: 0.2, minSeconds: 2, maxSeconds: 32, cooldownSeconds: 15, energy: 3, overusePerSecond: 0.4 },
    // A pad or a riser's peak right on the boundary, give or take a beat. A riser then an impact is fine; a third pad in 8 s is too much.
    samplePad: { earlyBeats: 1, lateBeats: 1, energy: 2, overuseCount: 2, overuseWindowSeconds: 8, overuseEnergy: 2 },
    // A shout in the four beats before the boundary (the run-up), or just on it; one shout in 20 s.
    mc: { earlyBeats: 4, lateBeats: 1, energy: 4, overuseCount: 1, overuseWindowSeconds: 20, overuseEnergy: 3 },
  },
  randomEvents: {
    gapMinSeconds: 300,
    gapMaxSeconds: 720,
    energyScale: 1,
  },
  score: {
    beatMatchPerSecond: 10,
    cleanTransition: 100,
    eqBlend: 50,
    eqBlendCut: -0.5,
    eqBlendMaxGainPerSecond: 2,
    drop: 20,
    dropAtHighEnergy: 100,
    comboStep: 0.5,
    comboMaxMultiplier: 4,
    crowdEnergyBoost: 1,
    requestMet: 150,
    extra: 40,
  },
};

type DeepPartial<T> = { [K in keyof T]?: T[K] extends object ? DeepPartial<T[K]> : T[K] };
export type GameParamsOverrides = DeepPartial<GameParams>;

/** The defaults with some values replaced, for difficulty settings and tests. */
export function gameParams(overrides: GameParamsOverrides = {}): GameParams {
  const { detection, deadAir, energy, crowd, requests, genreFit, extras, randomEvents, score, ...top } = overrides;
  const params: GameParams = {
    ...DEFAULT_GAME_PARAMS,
    ...top,
    detection: { ...DEFAULT_GAME_PARAMS.detection, ...detection },
    deadAir: { ...DEFAULT_GAME_PARAMS.deadAir, ...deadAir },
    energy: { ...DEFAULT_GAME_PARAMS.energy, ...energy },
    crowd: { ...DEFAULT_GAME_PARAMS.crowd, ...crowd },
    requests: { ...DEFAULT_GAME_PARAMS.requests, ...requests },
    genreFit: { ...DEFAULT_GAME_PARAMS.genreFit, ...genreFit },
    extras: {
      boundaryBeats: extras?.boundaryBeats ?? DEFAULT_GAME_PARAMS.extras.boundaryBeats,
      effect: { ...DEFAULT_GAME_PARAMS.extras.effect, ...extras?.effect },
      samplePad: { ...DEFAULT_GAME_PARAMS.extras.samplePad, ...extras?.samplePad },
      mc: { ...DEFAULT_GAME_PARAMS.extras.mc, ...extras?.mc },
    },
    randomEvents: { ...DEFAULT_GAME_PARAMS.randomEvents, ...randomEvents },
    score: { ...DEFAULT_GAME_PARAMS.score, ...score },
  };
  if (!(params.ticksPerSecond > 0)) throw new RangeError('ticksPerSecond must be positive');
  if (!(params.requests.gapMinSeconds >= 0 && params.requests.gapMaxSeconds >= params.requests.gapMinSeconds)) {
    throw new RangeError('requests.gapMaxSeconds must be at least gapMinSeconds, and both not negative');
  }
  if (!(params.randomEvents.gapMinSeconds >= 0 && params.randomEvents.gapMaxSeconds >= params.randomEvents.gapMinSeconds)) {
    throw new RangeError('randomEvents.gapMaxSeconds must be at least gapMinSeconds, and both not negative');
  }
  return params;
}
