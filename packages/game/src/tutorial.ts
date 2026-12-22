/**
 * The Tutorial (PRD §8.5, #82): a guided "learn to beat match" Mode. Its steps
 * are data: each says what to do, and checks the engine snapshot and the game
 * snapshot before moving on, so the player really has done it. The Tutorial
 * is scripted through the command API (ADR-0010): it sets up the Booth with
 * commands, and each step can show the player how with commands of its own.
 *
 * It uses two bundled Tracks a couple of BPM apart, so matching their tempo
 * is a real step.
 */
import { DECK_IDS, tempoRangeFraction, type EngineCommand, type EngineSnapshot } from '@dj-experience/audio-engine';
import { beatDriftSeconds } from './detection.ts';
import type { GameSnapshot } from './simulation.ts';

/** One of the Tutorial's two Tracks: its name on the Deck and its title for the instructions. */
export interface TutorialTrack {
  /** The Track's name on a Deck once loaded, such as "DJ Experience – Last Train Home". */
  name: string;
  title: string;
  /** The bundled Track's id, so the app can load it. */
  id: string;
}

export interface TutorialTracks {
  first: TutorialTrack;
  second: TutorialTrack;
}

/** What each step checks: the engine and the game, read every game tick. */
export interface TutorialInput {
  engine: Pick<EngineSnapshot, 'decks' | 'mixer'>;
  game: GameSnapshot | null;
}

export const TUTORIAL_STEP_IDS = ['load-first', 'play-first', 'load-second', 'cue-second', 'match-tempo', 'nudge-phase', 'blend'] as const;
export type TutorialStepId = (typeof TUTORIAL_STEP_IDS)[number];

/** What the Tutorial remembers within a step. */
interface StepMemory {
  /** Clean Transitions in the Set when the step started. */
  cleanTransitionsAtStart: number;
  /** An EQ band was cut while both Decks were heard, during this step. */
  eqCut: boolean;
}

export interface TutorialStep {
  id: TutorialStepId;
  title: string;
  /** What to do, in a sentence or two. */
  instruction(tracks: TutorialTracks): string;
  /** A tip for when it isn't working. */
  hint: string;
  /** How long the check must hold before the step is done, so a lucky moment doesn't count. */
  holdSeconds: number;
  /** Whether the step's goal is met right now. */
  check(input: TutorialInput, tracks: TutorialTracks, memory: StepMemory): boolean;
  /** Whether `assist` can do the step for the player. */
  assisted: boolean;
  /**
   * Commands that do the step for the player ("Show me"), or null where the
   * app has to do it (loading a Track) or it can't be done in one go.
   */
  assist(input: TutorialInput): EngineCommand[] | null;
}

/** A Deck's Track on the master at or above this Audible Gain is heard by the crowd, for the Tutorial. */
const HEARD = 0.5;
/** Below this Audible Gain the crowd can't hear a Deck (the game's own Transition threshold). */
const SILENT = 0.1;
/** How close the two Decks' BPMs must be to count as matched. */
export const TEMPO_MATCH_BPM = 0.15;
/** How close the two Decks' beats must be to count as in phase: well inside the most forgiving Clash tolerance. */
export const IN_PHASE_SECONDS = 0.02;
/** An EQ band knob at or below this is a cut. */
const EQ_CUT = -0.5;

type Decks = TutorialInput['engine']['decks'];
type Channels = TutorialInput['engine']['mixer']['channels'];

const loaded = (decks: Decks, deck: 'left' | 'right', track: TutorialTrack) => decks[deck].track?.fileName === track.name && decks[deck].beatGrid !== null;
const firstPlaying = ({ engine }: TutorialInput) => engine.decks.left.playing && engine.mixer.channels.left.audibleGain >= HEARD;
const bothPlaying = (decks: Decks) => decks.left.playing && decks.right.playing;
const tempoMatched = (decks: Decks) => {
  const { left, right } = decks;
  return left.bpm !== null && right.bpm !== null && Math.abs(left.bpm - right.bpm) <= TEMPO_MATCH_BPM;
};
const bothHeard = (channels: Channels) => channels.left.audibleGain >= SILENT && channels.right.audibleGain >= SILENT;

export const TUTORIAL_STEPS: readonly TutorialStep[] = [
  {
    id: 'load-first',
    title: 'Load a Track',
    instruction: ({ first }) => `Press LOAD on the Left Deck and pick “${first.title}”. Wait for its waveform and BPM to appear on the Deck's screen.`,
    hint: 'The LOAD button is at the top left of the Left Deck.',
    holdSeconds: 0,
    check: ({ engine }, { first }) => loaded(engine.decks, 'left', first),
    assisted: false,
    assist: () => null,
  },
  {
    id: 'play-first',
    title: 'Play it to the crowd',
    instruction: () => 'Press PLAY on the Left Deck, and keep the Left Channel fader on the Mixer up so the crowd hears it.',
    hint: 'If you can’t hear it, check the Left Channel fader is up and the crossfader isn’t over on the right.',
    holdSeconds: 1,
    check: (input) => firstPlaying(input) && (input.game?.musicStarted ?? false),
    assisted: true,
    assist: () => [
      { type: 'mixer.setFader', deck: 'left', position: 1 },
      { type: 'mixer.setCrossfader', position: 0 },
      { type: 'deck.play', deck: 'left' },
    ],
  },
  {
    id: 'load-second',
    title: 'Load the next Track',
    instruction: ({ second }) => `While the Left Deck plays, press LOAD on the Right Deck and pick “${second.title}”.`,
    hint: 'Keep the Left Deck playing: the crowd is listening to it.',
    holdSeconds: 0,
    check: (input, { second }) => firstPlaying(input) && loaded(input.engine.decks, 'right', second),
    assisted: false,
    assist: () => null,
  },
  {
    id: 'cue-second',
    title: 'Cue it in your headphones',
    instruction: () =>
      'Pull the Right Channel fader all the way down, press the Right Channel’s CUE button to hear it in your headphones, then press PLAY on the Right Deck. Only you can hear it.',
    hint: 'If the crowd can hear the Right Deck, its Channel fader is still up.',
    holdSeconds: 0.5,
    check: (input) => {
      const { decks, mixer } = input.engine;
      return firstPlaying(input) && decks.right.playing && mixer.channels.right.cue && mixer.channels.right.audibleGain < SILENT;
    },
    assisted: true,
    assist: () => [
      { type: 'mixer.setFader', deck: 'right', position: 0 },
      { type: 'mixer.setCue', deck: 'right', enabled: true },
      { type: 'deck.play', deck: 'right' },
    ],
  },
  {
    id: 'match-tempo',
    title: 'Match the tempo',
    instruction: () => 'Move the Right Deck’s tempo fader until its BPM matches the Left Deck’s. Watch the BPM on both Decks’ screens.',
    hint: `Get the two BPMs within ${TEMPO_MATCH_BPM} of each other. Small moves of the tempo fader go a long way.`,
    holdSeconds: 1,
    check: (input) => firstPlaying(input) && bothPlaying(input.engine.decks) && tempoMatched(input.engine.decks),
    assisted: true,
    assist: ({ engine }) => {
      const { left, right } = engine.decks;
      if (left.bpm === null || !right.beatGrid) return null;
      const rate = left.bpm / right.beatGrid.bpm;
      const fader = (rate - 1) / tempoRangeFraction(right.tempo.range);
      if (Math.abs(fader) > 1) return [{ type: 'deck.setTempoRange', deck: 'right', range: 'wide' }, { type: 'deck.setTempo', deck: 'right', fader: rate - 1 }];
      return [{ type: 'deck.setTempo', deck: 'right', fader }];
    },
  },
  {
    id: 'nudge-phase',
    title: 'Nudge it into phase',
    instruction: () =>
      'The tempos match, but the kicks don’t land together yet. Nudge the Right Deck’s jog wheel by its outer ring (or use pitch bend) until the two kicks hit at the same moment, then let go.',
    hint: 'Turn the outer ring clockwise to catch up, anticlockwise to drop back. Listen for one kick, not a galloping double.',
    holdSeconds: 1.5,
    check: (input) => {
      const { decks } = input.engine;
      if (!firstPlaying(input) || !bothPlaying(decks) || !tempoMatched(decks)) return false;
      const drift = beatDriftSeconds(decks.left, decks.right);
      return drift !== null && drift <= IN_PHASE_SECONDS;
    },
    assisted: true,
    // Sync matches the beat phase in one go.
    assist: () => [{ type: 'deck.sync', deck: 'right' }],
  },
  {
    id: 'blend',
    title: 'Blend it in',
    instruction: () =>
      'Turn the Right Channel’s LOW EQ down, bring its fader up, then slide the crossfader across to the right over a few bars. Swap the bass as you go: Right’s LOW back up, Left’s LOW down.',
    hint: 'Take at least four seconds over the blend, and keep the beats in phase so it’s a clean Transition. The crossfader must end up fully on the right.',
    holdSeconds: 0,
    check: ({ engine, game }, _tracks, memory) =>
      game !== null && game.counts.cleanTransitions > memory.cleanTransitionsAtStart && memory.eqCut && engine.mixer.crossfader.position >= 0.9 && game.leadDeck === 'right',
    assisted: false,
    assist: () => null,
  },
];

export interface TutorialSnapshot {
  /** The index of the step the player is on; `TUTORIAL_STEPS.length` once finished. */
  step: number;
  stepId: TutorialStepId | null;
  /** How long the current step's check has held. */
  heldSeconds: number;
  /** True once every step is done. */
  finished: boolean;
  memory: StepMemory;
}

function memoryFor(game: GameSnapshot | null): StepMemory {
  return { cleanTransitionsAtStart: game?.counts.cleanTransitions ?? 0, eqCut: false };
}

export function startTutorial(game: GameSnapshot | null = null): TutorialSnapshot {
  return { step: 0, stepId: TUTORIAL_STEPS[0]!.id, heldSeconds: 0, finished: false, memory: memoryFor(game) };
}

/**
 * One check of the current step, `dt` seconds after the last. A step whose
 * check holds for its `holdSeconds` is done, and the next starts. Pure.
 */
export function advanceTutorial(tutorial: TutorialSnapshot, input: TutorialInput, tracks: TutorialTracks, dt: number, steps: readonly TutorialStep[] = TUTORIAL_STEPS): TutorialSnapshot {
  if (tutorial.finished) return tutorial;
  const step = steps[tutorial.step];
  if (!step) return { ...tutorial, finished: true, stepId: null };
  const { channels } = input.engine.mixer;
  const eqCut = tutorial.memory.eqCut || (bothHeard(channels) && DECK_IDS.some((deck) => channels[deck].eq.some((band) => band <= EQ_CUT)));
  const memory = { ...tutorial.memory, eqCut };
  if (!step.check(input, tracks, memory)) return { ...tutorial, heldSeconds: 0, memory };
  const heldSeconds = tutorial.heldSeconds + dt;
  if (heldSeconds < step.holdSeconds - 1e-9) return { ...tutorial, heldSeconds, memory };
  const next = tutorial.step + 1;
  const finished = next >= steps.length;
  return { step: next, stepId: finished ? null : steps[next]!.id, heldSeconds: 0, finished, memory: memoryFor(input.game) };
}

/**
 * The commands that set the Booth up for the Tutorial: both Decks stopped,
 * the Left Channel up and the Right down, the crossfader in the middle, EQs
 * flat, nothing cued and tempo faders at the centre.
 */
export function tutorialSetup(engine: Pick<EngineSnapshot, 'decks' | 'mixer'>): EngineCommand[] {
  const commands: EngineCommand[] = [];
  for (const deck of DECK_IDS) {
    if (engine.decks[deck].playing) commands.push({ type: 'deck.pause', deck });
    commands.push({ type: 'deck.setTempo', deck, fader: 0 });
    commands.push({ type: 'mixer.setCue', deck, enabled: false });
    commands.push({ type: 'mixer.setTrim', deck, value: 0 });
    commands.push({ type: 'mixer.setFilter', deck, value: 0 });
    for (const band of engine.mixer.eqBands) commands.push({ type: 'mixer.setEq', deck, band, value: 0 });
  }
  commands.push({ type: 'mixer.setFader', deck: 'left', position: 1 });
  commands.push({ type: 'mixer.setFader', deck: 'right', position: 0 });
  commands.push({ type: 'mixer.setCrossfader', position: 0 });
  return commands;
}
