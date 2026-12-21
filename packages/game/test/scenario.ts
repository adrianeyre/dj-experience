/**
 * Scripted Sets for the simulation tests: two Decks whose Playheads advance
 * tick by tick on fixture Beat Grids, with gains, cue buttons and engine
 * events set by the test.
 */
import type { BeatGrid, DeckId, EngineEvent } from '@dj-experience/audio-engine';
import { loadFixtureTruth } from '#fixtures';
import type { GameDeckInput, GameEngineInput } from '../src/detection.ts';
import type { GameEffectsInput } from '../src/extras.ts';
import { createGameSimulation, type GameCommand, type GameRecording, type GameSimulation, type GameSnapshot, type GameTickInput } from '../src/simulation.ts';
import type { ChallengeDefinition } from '../src/challenges.ts';
import type { Genre } from '../src/genre.ts';
import type { Mode } from '../src/mode.ts';
import type { GameParamsOverrides } from '../src/params.ts';

/** A fixture's ground truth as the Beat Grid analysis would give it. */
export async function fixtureGrid(name: string): Promise<BeatGrid> {
  const truth = await loadFixtureTruth(name);
  if (truth.tempo.kind !== 'constant') throw new Error(`${name} has no constant tempo`);
  return { bpm: truth.tempo.bpm, firstDownbeatSeconds: truth.firstDownbeatSeconds, beatsPerBar: 4, confidence: 1, edited: false };
}

interface ScriptedDeck {
  grid: BeatGrid | null;
  positionSeconds: number;
  rate: number;
  playing: boolean;
  gain: number;
  cue: boolean;
  /** Each EQ band's knob, lowest first: -1 kill, 0 flat. */
  eq: number[];
  /** What the jog is doing: scratching, nudging or untouched. */
  jog: 'scratch' | 'nudge' | null;
  /** The loaded Track's name; a new name is a new Track. */
  trackName: string | null;
  /** The Track's Genre for this Set. */
  genre: Genre | null;
}

const stoppedDeck = (): ScriptedDeck => ({ grid: null, positionSeconds: 0, rate: 1, playing: false, gain: 0, cue: false, eq: [0, 0, 0], jog: null, trackName: null, genre: null });

export class Scenario {
  readonly simulation: GameSimulation;
  readonly dt: number;
  readonly decks: Record<DeckId, ScriptedDeck>;
  masterLevel = 1;
  /** The effects section, or null to leave it out of the input, as older recordings do. */
  effects: GameEffectsInput | null = null;
  readonly snapshots: GameSnapshot[] = [];
  /** Every tick's input, so the Set can be replayed. */
  readonly ticks: GameTickInput[] = [];
  private readonly seed: number;
  private readonly params: GameParamsOverrides | undefined;
  private readonly favouredGenres: readonly Genre[] | undefined;
  private readonly mode: Mode | undefined;
  private readonly challenge: ChallengeDefinition | undefined;
  private readonly randomEvents: boolean | undefined;
  /** The Genres of every Track loaded for the Set. Null leaves Genres out of the input altogether, as older recordings do. */
  loadedGenres: Genre[] | null = null;
  private pendingEvents: EngineEvent[] = [];
  private pendingCommands: GameCommand[] = [];

  constructor({
    seed = 1,
    params,
    favouredGenres,
    mode,
    challenge,
    randomEvents,
  }: { seed?: number; params?: GameParamsOverrides; favouredGenres?: readonly Genre[]; mode?: Mode; challenge?: ChallengeDefinition; randomEvents?: boolean } = {}) {
    this.simulation = createGameSimulation({
      seed,
      ...(params ? { params } : {}),
      ...(favouredGenres ? { favouredGenres } : {}),
      ...(mode ? { mode } : {}),
      ...(challenge ? { challenge } : {}),
      ...(randomEvents !== undefined ? { randomEvents } : {}),
    });
    this.seed = seed;
    this.params = params;
    this.favouredGenres = favouredGenres;
    this.mode = mode;
    this.challenge = challenge;
    this.randomEvents = randomEvents;
    this.dt = 1 / this.simulation.params.ticksPerSecond;
    this.decks = { left: stoppedDeck(), right: stoppedDeck() };
  }

  /** Loads a Beat Grid and starts the Deck playing at `rate` from `positionSeconds`. */
  play(deck: DeckId, grid: BeatGrid | null, { positionSeconds = 0, rate = 1, gain = 1 }: { positionSeconds?: number; rate?: number; gain?: number } = {}): this {
    Object.assign(this.decks[deck], { grid, positionSeconds, rate, playing: true, gain });
    return this;
  }

  set(deck: DeckId, changes: Partial<ScriptedDeck>): this {
    Object.assign(this.decks[deck], changes);
    return this;
  }

  event(event: EngineEvent): this {
    this.pendingEvents.push(event);
    return this;
  }

  command(command: GameCommand): this {
    this.pendingCommands.push(command);
    return this;
  }

  input(): GameEngineInput {
    const deck = (id: DeckId): GameDeckInput => {
      const scripted = this.decks[id];
      return {
        track: scripted.grid || scripted.playing || scripted.trackName ? { fileName: scripted.trackName ?? `${id}.wav`, durationSeconds: 600 } : null,
        playing: scripted.playing,
        positionSeconds: scripted.positionSeconds,
        rate: scripted.playing ? scripted.rate : 0,
        beatGrid: scripted.grid,
        jog: scripted.jog,
      };
    };
    return {
      decks: { left: deck('left'), right: deck('right') },
      mixer: {
        channels: {
          left: { audibleGain: this.decks.left.gain, cue: this.decks.left.cue, eq: [...this.decks.left.eq] },
          right: { audibleGain: this.decks.right.gain, cue: this.decks.right.cue, eq: [...this.decks.right.eq] },
        },
        master: { level: this.masterLevel },
        ...(this.effects ? { effects: { ...this.effects } } : {}),
      },
    };
  }

  /** Runs ticks for `seconds` of simulation time, advancing each playing Deck. */
  run(seconds: number): GameSnapshot {
    const ticks = Math.round(seconds / this.dt);
    for (let i = 0; i < ticks; i += 1) {
      const input: GameTickInput = { engine: this.input(), events: this.pendingEvents, commands: this.pendingCommands };
      if (this.loadedGenres) input.genres = { decks: { left: this.decks.left.genre, right: this.decks.right.genre }, loaded: [...this.loadedGenres] };
      this.ticks.push(input);
      const snapshot = this.simulation.tick(input);
      this.pendingEvents = [];
      this.pendingCommands = [];
      this.snapshots.push(snapshot);
      for (const scripted of Object.values(this.decks)) {
        if (scripted.playing) scripted.positionSeconds += scripted.rate * this.dt;
      }
    }
    return this.simulation.getSnapshot();
  }

  /** The Set so far as a recorded event stream, for `replay`. */
  recording(): GameRecording {
    return {
      seed: this.seed,
      ...(this.params ? { params: this.params } : {}),
      ...(this.favouredGenres ? { favouredGenres: this.favouredGenres } : {}),
      ...(this.mode ? { mode: this.mode } : {}),
      ...(this.challenge ? { challenge: this.challenge } : {}),
      ...(this.randomEvents !== undefined ? { randomEvents: this.randomEvents } : {}),
      ticks: [...this.ticks],
    };
  }

  /** Every game event so far, in order. */
  events(): GameSnapshot['events'][number][] {
    return this.snapshots.flatMap((snapshot) => snapshot.events);
  }

  /** Event types in order, leaving out Lead Deck changes unless asked. */
  eventTypes({ lead = false }: { lead?: boolean } = {}): string[] {
    return this.events()
      .map((event) => event.type)
      .filter((type) => lead || type !== 'LeadDeckChanged');
  }
}
