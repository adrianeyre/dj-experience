/** The fixed-tick simulation (#43, ADR-0014): determinism, seeded randomness, the Lead Deck and the tick loop. */
import { createEngine, type EngineEvent, type EngineSnapshot } from '@dj-experience/audio-engine';
import { createFakeBackend } from '@dj-experience/audio-engine/testing';
import { decodeWav, loadFixture } from '#fixtures';
import { describe, expect, it } from 'vitest';
import { createGameLoop, createRng, nextRandom, normaliseSeed, replay, type GameClock, type GameRecording } from '../src/index.ts';
import { fixtureGrid, Scenario } from './scenario.ts';

const noop = () => {};

async function settle(): Promise<void> {
  for (let i = 0; i < 10; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
}

/** A clock the test moves by hand, firing the loop's timer as time passes. */
function fakeClock(): GameClock & { advance(milliseconds: number): void; intervals: number[] } {
  let now = 0;
  const timers = new Map<number, { callback: () => void; every: number; next: number }>();
  let id = 0;
  return {
    intervals: [],
    now: () => now,
    setInterval(callback, every) {
      id += 1;
      timers.set(id, { callback, every, next: every });
      this.intervals.push(every);
      return id;
    },
    clearInterval: (handle) => timers.delete(handle as number),
    advance(milliseconds) {
      const end = now + milliseconds;
      for (;;) {
        const due = [...timers.values()].filter((timer) => timer.next <= end).toSorted((a, b) => a.next - b.next)[0];
        if (!due) break;
        now = due.next;
        due.next += due.every;
        due.callback();
      }
      now = end;
    },
  };
}

/**
 * A short Set on the real engine with a fake audio backend: two fixture
 * Tracks played into a drifting Transition, recorded by the game loop.
 */
async function recordSet(seed: number): Promise<{ recording: GameRecording; live: unknown[] }> {
  const backend = createFakeBackend({
    sampleRate: 48_000,
    decode: async (data) => {
      const { sampleRate, samples } = decodeWav(new Uint8Array(data));
      return { sampleRate, channels: [samples] };
    },
  });
  const engine = createEngine({ backend });
  engine.send({ type: 'engine.start' });
  await settle();
  for (const [deck, name] of [
    ['left', 'constant-124'],
    ['right', 'constant-128'],
  ] as const) {
    const fixture = await loadFixture(name);
    engine.send({ type: 'deck.load', deck, file: new Blob([fixture.wav as Uint8Array<ArrayBuffer>]), fileName: `${name}.wav` });
  }
  await settle();
  await expect
    .poll(() => {
      backend.advance(0.01);
      const { left, right } = engine.getSnapshot().decks;
      return Boolean(left.track && right.track && left.beatGrid && right.beatGrid);
    })
    .toBe(true);

  const clock = fakeClock();
  const loop = createGameLoop({ engine, seed, clock, record: true });
  const live: unknown[] = [];
  loop.subscribe((snapshot) => live.push(snapshot));
  const run = (seconds: number) => {
    for (let ms = 0; ms < seconds * 1000; ms += 10) {
      backend.advance(0.01);
      clock.advance(10);
    }
  };
  engine.send({ type: 'mixer.setCrossfader', position: -1 });
  engine.send({ type: 'deck.play', deck: 'left' });
  run(2);
  engine.send({ type: 'deck.play', deck: 'right' });
  engine.send({ type: 'mixer.setCrossfader', position: 0 });
  run(6);
  engine.send({ type: 'mixer.setCrossfader', position: 1 });
  run(1);
  loop.stop();
  return { recording: loop.recording()!, live };
}

/** One tick of a Set that boos and turns away, drawing random numbers. */
const boo = (seed: number) =>
  new Scenario({ seed })
    .command({ type: 'game.triggerReaction', reaction: 'boo' })
    .command({ type: 'game.triggerReaction', reaction: 'turnAway' })
    .run(0.05);

describe('deterministic simulation', () => {
  it('replays a recorded engine stream to the same state, twice', async () => {
    const { recording, live } = await recordSet(1234);
    expect(recording.ticks).toHaveLength(9 * 20);
    // The Set did something worth replaying: a Transition that drifted into a Trainwreck.
    const types = live.flatMap((snapshot) => (snapshot as { events: { type: string }[] }).events.map((event) => event.type));
    expect(types).toEqual(expect.arrayContaining(['TransitionStarted', 'ClashStarted', 'TrainwreckStarted', 'CrowdBooed', 'TransitionEnded']));

    // Through a JSON round trip, as a saved recording would be.
    const saved: GameRecording = JSON.parse(JSON.stringify(recording));
    const first = replay(saved);
    const second = replay(saved);
    expect(second).toEqual(first);
    expect(first).toEqual(live);
  });

  it('draws every random number from the seed', async () => {
    expect(boo(7)).toEqual(boo(7));
    expect(boo(7).events).not.toEqual(boo(8).events);
    expect(boo(7).crowd.turnAwaySeed).not.toBe(boo(8).crowd.turnAwaySeed);
    expect(boo(7).seed).toBe(7);
  });

  it('derives the Lead Deck: the Deck loudest on the master', async () => {
    const grid = await fixtureGrid('constant-128');
    const scenario = new Scenario().play('left', grid, { gain: 0.9 }).play('right', grid, { gain: 0.4 });
    expect(scenario.run(0.05).leadDeck).toBe('left');
    scenario.set('right', { gain: 1 });
    expect(scenario.run(0.05).leadDeck).toBe('right');
    expect(scenario.eventTypes({ lead: true })).toContain('LeadDeckChanged');
  });
});

describe('seeded random numbers', () => {
  it('repeat for a seed and differ between seeds', () => {
    const a = createRng(42);
    const b = createRng(42);
    const c = createRng(43);
    const draws = Array.from({ length: 5 }, () => a());
    expect(Array.from({ length: 5 }, () => b())).toEqual(draws);
    expect(Array.from({ length: 5 }, () => c())).not.toEqual(draws);
    for (const value of draws) expect(value).toBeGreaterThanOrEqual(0);
    for (const value of draws) expect(value).toBeLessThan(1);
  });

  it('take any finite number as a seed', () => {
    expect(normaliseSeed(0.5)).toBe(2 ** 31);
    expect(normaliseSeed(-1)).toBe(2 ** 32 - 1);
    expect(() => normaliseSeed(Number.NaN)).toThrow(RangeError);
    expect(nextRandom(1).state).not.toBe(1);
  });
});

/** An engine that stays silent unless the test emits an event. */
const quietEngine = () => {
  const listeners = new Set<(event: EngineEvent) => void>();
  const snapshot = new Scenario().input() as unknown as EngineSnapshot;
  return {
    emit: (event: EngineEvent) => listeners.forEach((listener) => listener(event)),
    subscribe(listener: (event: EngineEvent) => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot: () => snapshot,
    listeners,
  };
};

describe('game loop', () => {
  it('ticks about 20 times a second on its own timer', () => {
    const clock = fakeClock();
    const loop = createGameLoop({ engine: quietEngine(), seed: 1, clock });
    expect(clock.intervals).toEqual([50]);
    clock.advance(1000);
    expect(loop.getSnapshot().tick).toBe(20);
    expect(loop.getSnapshot().seconds).toBe(1);
  });

  it('hands each tick the engine events since the last one', () => {
    const clock = fakeClock();
    const engine = quietEngine();
    const loop = createGameLoop({ engine, seed: 1, clock, record: true });
    engine.emit({ type: 'TrackEnded', deck: 'left' });
    engine.emit({ type: 'TrackEnded', deck: 'right' });
    clock.advance(100);
    const ticks = loop.recording()!.ticks;
    expect(ticks.map((tick) => tick.events.length)).toEqual([2, 0]);
  });

  it('catches up ticks a throttled timer missed, up to a limit', () => {
    let now = 0;
    let fire: () => void = noop;
    const clock: GameClock = {
      now: () => now,
      setInterval: (callback) => {
        fire = callback;
        return 1;
      },
      clearInterval: () => {},
    };
    const loop = createGameLoop({ engine: quietEngine(), seed: 1, clock, maxCatchUpTicks: 10 });
    now = 400;
    fire();
    expect(loop.getSnapshot().tick).toBe(8);
    // Five seconds asleep: only 10 ticks are caught up and the rest skipped.
    now = 5000;
    fire();
    expect(loop.getSnapshot().tick).toBe(18);
    now = 5050;
    fire();
    expect(loop.getSnapshot().tick).toBe(19);
  });

  it('runs commands on the next tick and stops cleanly', () => {
    const clock = fakeClock();
    const engine = quietEngine();
    const loop = createGameLoop({ engine, seed: 1, clock });
    const seen: number[] = [];
    loop.subscribe((snapshot) => seen.push(snapshot.crowdEnergy));
    loop.send({ type: 'game.setCrowdEnergy', value: 77 });
    clock.advance(50);
    expect(seen).toEqual([77]);
    loop.stop();
    clock.advance(1000);
    expect(loop.getSnapshot().tick).toBe(1);
    expect(engine.listeners.size).toBe(0);
  });
});
