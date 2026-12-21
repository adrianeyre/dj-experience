/**
 * Runs the simulation on a fixed tick against a live engine (ADR-0014). The
 * loop runs on its own timer, never on the render loop: the 3D Booth can stop
 * rendering (the Engine Debug Panel pauses it) and the Set carries on. If the
 * timer falls behind, as in a background tab, the missed ticks are caught up
 * so simulation time keeps pace with real time.
 */
import type { EngineEvent, EngineSnapshot } from '@dj-experience/audio-engine';
import type { ChallengeDefinition } from './challenges.ts';
import type { Genre } from './genre.ts';
import type { Mode } from './mode.ts';
import { createGameSimulation, gameInput, type GameCommand, type GameGenreInput, type GameRecording, type GameSnapshot, type GameTickInput } from './simulation.ts';
import type { GameParamsOverrides } from './params.ts';

/** The engine as the loop reads it (ADR-0010). An `Engine` is one. */
export interface GameEngineSource {
  subscribe(listener: (event: EngineEvent) => void): () => void;
  getSnapshot(): Pick<EngineSnapshot, 'decks' | 'mixer'>;
}

/** A timer and a clock, swapped for a fake in tests. */
export interface GameClock {
  /** Milliseconds, from any fixed origin. */
  now(): number;
  setInterval(callback: () => void, milliseconds: number): unknown;
  clearInterval(handle: unknown): void;
}

export interface GameLoopOptions {
  engine: GameEngineSource;
  /** The Set's seed (ADR-0014). */
  seed: number;
  params?: GameParamsOverrides;
  /** The Venue's favoured Genres at Set start (PRD §6.6). */
  favouredGenres?: readonly Genre[];
  /** The Set's Mode (PRD §8.1). */
  mode?: Mode;
  /** The challenge, in Challenge Mode. */
  challenge?: ChallengeDefinition;
  /** Each Deck's Track's Genre and the Genres loaded for the Set, read every tick from the engine snapshot (ADR-0021). */
  genres?: (snapshot: Pick<EngineSnapshot, 'decks' | 'mixer'>) => GameGenreInput;
  clock?: GameClock;
  /** The most ticks run at once to catch up; any further behind is skipped. */
  maxCatchUpTicks?: number;
  /** Keep every tick's input, so the Set can be replayed (tests, debugging). */
  record?: boolean;
}

export interface GameLoop {
  getSnapshot(): GameSnapshot;
  /** Called after every tick. Returns a function that stops listening. */
  subscribe(listener: (snapshot: GameSnapshot) => void): () => void;
  /** Queues a command for the next tick. */
  send(command: GameCommand): void;
  /** The Set so far, when recording. */
  recording(): GameRecording | null;
  stop(): void;
}

const systemClock: GameClock = {
  now: () => performance.now(),
  setInterval: (callback, milliseconds) => setInterval(callback, milliseconds),
  clearInterval: (handle) => clearInterval(handle as ReturnType<typeof setInterval>),
};

export function createGameLoop({ engine, seed, params, favouredGenres, mode, challenge, genres, clock = systemClock, maxCatchUpTicks = 20, record = false }: GameLoopOptions): GameLoop {
  const setup = { ...(params ? { params } : {}), ...(favouredGenres ? { favouredGenres } : {}), ...(mode ? { mode } : {}), ...(challenge ? { challenge } : {}) };
  const simulation = createGameSimulation({ seed, ...setup });
  const period = 1000 / simulation.params.ticksPerSecond;
  const listeners = new Set<(snapshot: GameSnapshot) => void>();
  const recorded: GameTickInput[] | null = record ? [] : null;
  let events: EngineEvent[] = [];
  let commands: GameCommand[] = [];
  const startedAt = clock.now();
  let ticksRun = 0;

  const unsubscribe = engine.subscribe((event) => {
    events.push(event);
  });

  const runTick = (input: GameTickInput) => {
    recorded?.push(input);
    const snapshot = simulation.tick(input);
    for (const listener of listeners) listener(snapshot);
  };

  const onTimer = () => {
    const due = Math.floor((clock.now() - startedAt) / period) - ticksRun;
    if (due <= 0) return;
    // Too far behind (a sleeping laptop): skip the gap rather than freeze.
    const count = Math.min(due, maxCatchUpTicks);
    ticksRun += due - count;
    const engineSnapshot = engine.getSnapshot();
    const engineInput = gameInput(engineSnapshot);
    const genreInput = genres?.(engineSnapshot);
    for (let i = 0; i < count; i += 1) {
      const input: GameTickInput = i === 0 ? { engine: engineInput, events, commands } : { engine: engineInput, events: [] };
      if (genreInput) input.genres = genreInput;
      if (i === 0) {
        events = [];
        commands = [];
      }
      ticksRun += 1;
      runTick(input);
    }
  };

  const timer = clock.setInterval(onTimer, period);

  return {
    getSnapshot: () => simulation.getSnapshot(),
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    send(command) {
      commands.push(command);
    },
    recording: () => (recorded ? { seed, ...setup, ticks: [...recorded] } : null),
    stop() {
      clock.clearInterval(timer);
      unsubscribe();
      listeners.clear();
    },
  };
}
