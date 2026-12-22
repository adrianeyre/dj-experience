import { describe, expect, it } from 'vitest';
import { beatPhase, beatSeconds } from '../src/analysis/beat-grid.ts';
import type { AnalysisRunner } from '../src/analysis/runner.ts';
import type { TrackAnalysis } from '../src/analysis/types.ts';
import { createEngine } from '../src/engine.ts';
import type { DeckId, EngineEvent } from '../src/protocol.ts';
import { createFakeBackend } from '../src/testing/fake-backend.ts';
import { decodeWavBytes, fixtureFile, loadFixtureOnto, onsets, SAMPLE_RATE, settle, startTestEngine, type TestEngine } from './helpers.ts';

const ofType = <T extends EngineEvent['type']>(events: EngineEvent[], type: T) =>
  events.filter((event): event is Extract<EngineEvent, { type: T }> => event.type === type);

const lastRejection = (events: EngineEvent[]) => ofType(events, 'CommandRejected').at(-1);

/** Kick onsets in a Deck's rendered output, in seconds of output time from `fromSeconds`. */
function outputOnsets(test: TestEngine, deck: DeckId, fromSeconds: number): number[] {
  const [left] = test.backend.takeOutput(deck);
  return onsets(left, SAMPLE_RATE).map((index) => fromSeconds + index / SAMPLE_RATE);
}

describe('Track analysis in the engine', () => {
  it('analyses a loaded Track and puts its BPM and Beat Grid in the snapshot', async () => {
    const test = await startTestEngine();
    const { truth } = await loadFixtureOnto(test, 'left', 'constant-128');
    const deck = test.engine.getSnapshot().decks.left;
    expect(deck.analysis).toBe('ready');
    expect(deck.beatGrid).toMatchObject({ bpm: expect.closeTo(128, 1), beatsPerBar: 4, edited: false });
    expect(deck.beatGrid!.firstDownbeatSeconds).toBeCloseTo(truth.firstDownbeatSeconds, 2);
    expect(deck.beatGrid!.confidence).toBeGreaterThan(0.8);
    expect(deck.bpm).toBeCloseTo(128, 1);
    expect(deck.waveform?.levels[0]?.pointsPerSecond).toBe(120);
    const types = test.events.map((event) => event.type);
    expect(types.indexOf('TrackAnalysing')).toBeLessThan(types.indexOf('TrackAnalysed'));
    expect(ofType(test.events, 'TrackAnalysed')[0]).toMatchObject({ deck: 'left', beatGrid: deck.beatGrid, drops: [] });
  });

  it('shows the playing BPM at the tempo fader rate', async () => {
    const test = await startTestEngine();
    await loadFixtureOnto(test, 'left', 'constant-120');
    test.engine.send({ type: 'deck.setTempo', deck: 'left', fader: 0.5 });
    expect(test.engine.getSnapshot().decks.left.bpm).toBeCloseTo(126, 6);
  });

  it('keeps playing while the Track is analysed, and shows it analysing', async () => {
    let finish: ((analysis: TrackAnalysis) => void) | null = null;
    const slowRunner: AnalysisRunner = { analyse: () => new Promise((resolve) => (finish = resolve)) };
    const backend = createFakeBackend({ sampleRate: SAMPLE_RATE, decode: decodeWavBytes });
    const engine = createEngine({ backend, analysis: slowRunner });
    engine.send({ type: 'engine.start' });
    await settle();
    const fixture = await fixtureFile('constant-128');
    engine.send({ type: 'deck.load', deck: 'left', file: fixture.file, fileName: fixture.fileName });
    await settle();
    backend.advance(0.01);
    engine.send({ type: 'deck.play', deck: 'left' });
    backend.advance(1);
    const deck = engine.getSnapshot().decks.left;
    expect(deck.analysis).toBe('analysing');
    expect(deck.playing).toBe(true);
    expect(deck.positionSeconds).toBeGreaterThan(0.9);
    expect(deck.beatGrid).toBeNull();
    finish!({ beatGrid: { bpm: 128, firstDownbeatSeconds: 0.1, beatsPerBar: 4, confidence: 1, edited: false }, drops: [], moments: [], waveform: deck.waveform! });
    await settle();
    expect(engine.getSnapshot().decks.left.beatGrid?.bpm).toBe(128);
  });

  it('gets analysis ready when the night starts, before any Track loads', async () => {
    let prepared = 0;
    const backend = createFakeBackend({ sampleRate: SAMPLE_RATE, decode: decodeWavBytes });
    const engine = createEngine({ backend, analysis: { analyse: () => new Promise(() => {}), prepare: () => (prepared += 1) } });
    expect(prepared).toBe(0);
    engine.send({ type: 'engine.start' });
    expect(prepared).toBe(1);
  });

  it('reports a failed analysis without unloading the Track', async () => {
    const backend = createFakeBackend({ sampleRate: SAMPLE_RATE, decode: decodeWavBytes });
    const engine = createEngine({ backend, analysis: { analyse: () => Promise.reject(new Error('Worker crashed')) } });
    const events: EngineEvent[] = [];
    engine.subscribe((event) => events.push(event));
    engine.send({ type: 'engine.start' });
    await settle();
    const fixture = await fixtureFile('constant-128');
    engine.send({ type: 'deck.load', deck: 'left', file: fixture.file, fileName: fixture.fileName });
    await settle();
    backend.advance(0.01);
    expect(engine.getSnapshot().decks.left).toMatchObject({ analysis: 'failed', beatGrid: null, track: { fileName: 'constant-128.wav' } });
    expect(events).toContainEqual({ type: 'TrackAnalysisFailed', deck: 'left', message: 'Worker crashed' });
  });

  it('ignores the analysis of a Track that has since been replaced', async () => {
    const test = await startTestEngine();
    const first = await fixtureFile('constant-120');
    const second = await fixtureFile('constant-140');
    test.engine.send({ type: 'deck.load', deck: 'left', file: first.file, fileName: first.fileName });
    test.engine.send({ type: 'deck.load', deck: 'left', file: second.file, fileName: second.fileName });
    await test.settle();
    test.backend.advance(0.01);
    expect(test.engine.getSnapshot().decks.left.beatGrid?.bpm).toBeCloseTo(140, 1);
    expect(ofType(test.events, 'TrackAnalysed')).toHaveLength(1);
  });

  it('rejects grid commands until there is a Beat Grid', async () => {
    const test = await startTestEngine();
    test.engine.send({ type: 'deck.beatJump', deck: 'left', beats: 4 });
    expect(lastRejection(test.events)?.reason).toBe('No Track is loaded on the left Deck');
  });
});

describe('sync', () => {
  it('matches tempo and beat phase so the kicks land within 5 ms of each other', async () => {
    const test = await startTestEngine({ record: true });
    await loadFixtureOnto(test, 'left', 'constant-128');
    await loadFixtureOnto(test, 'right', 'constant-124');
    test.engine.send({ type: 'deck.play', deck: 'left' });
    test.backend.advance(1.3);
    test.engine.send({ type: 'deck.play', deck: 'right' });
    test.backend.advance(0.77);
    test.engine.send({ type: 'deck.sync', deck: 'right' });
    expect(ofType(test.events, 'DeckSynced').at(-1)).toMatchObject({ deck: 'right', to: 'left', bpm: expect.closeTo(128, 1) });
    const right = test.engine.getSnapshot().decks.right;
    expect(right.bpm).toBeCloseTo(128, 6);
    expect(right.tempo.rate).toBeCloseTo(128 / 124, 9);

    // Let the rate settle, then compare the kicks the two Decks actually play.
    test.backend.advance(0.25);
    test.backend.takeOutput('left');
    test.backend.takeOutput('right');
    test.backend.advance(5);
    const left = outputOnsets(test, 'left', 0);
    const rightKicks = outputOnsets(test, 'right', 0);
    expect(rightKicks.length).toBeGreaterThan(8);
    for (const kick of rightKicks) {
      const nearest = Math.min(...left.map((other) => Math.abs(other - kick)));
      expect(nearest).toBeLessThan(0.005);
    }
  });

  it('syncs to the other Deck at its tempo fader rate, widening the range if it must', async () => {
    const test = await startTestEngine();
    await loadFixtureOnto(test, 'left', 'constant-174');
    await loadFixtureOnto(test, 'right', 'constant-140');
    test.engine.send({ type: 'deck.setTempo', deck: 'right', fader: 0.5 });
    test.engine.send({ type: 'deck.sync', deck: 'left' });
    const left = test.engine.getSnapshot().decks.left;
    // 140 at +5% is 147 BPM: 174 has to come down 15.5%, which needs the 16% range.
    expect(left.tempo.range).toBe(16);
    expect(left.bpm).toBeCloseTo(147, 6);
  });

  it('keeps the phase difference under 5 ms on a paused Deck too', async () => {
    const test = await startTestEngine();
    await loadFixtureOnto(test, 'left', 'constant-120');
    await loadFixtureOnto(test, 'right', 'constant-140');
    test.engine.send({ type: 'deck.seek', deck: 'left', seconds: 3.1 });
    test.engine.send({ type: 'deck.seek', deck: 'right', seconds: 7.77 });
    test.backend.advance(0.01);
    test.engine.send({ type: 'deck.sync', deck: 'right' });
    test.backend.advance(0.01);
    const { left, right } = test.engine.getSnapshot().decks;
    const phaseGap = Math.abs(beatPhase(left.beatGrid!, left.positionSeconds) - beatPhase(right.beatGrid!, right.positionSeconds));
    expect(Math.min(phaseGap, 1 - phaseGap) * beatSeconds(right.beatGrid!) / right.tempo.rate).toBeLessThan(0.005);
  });

  it('is rejected without a Beat Grid on the other Deck', async () => {
    const test = await startTestEngine();
    await loadFixtureOnto(test, 'left', 'constant-128');
    test.engine.send({ type: 'deck.sync', deck: 'left' });
    expect(lastRejection(test.events)).toEqual({ type: 'CommandRejected', command: 'deck.sync', reason: "There's no Beat Grid on the right Deck to sync to" });
  });

  it('is rejected when the other tempo is out of reach', async () => {
    const test = await startTestEngine();
    await loadFixtureOnto(test, 'left', 'constant-120');
    await loadFixtureOnto(test, 'right', 'constant-120');
    test.engine.send({ type: 'deck.halveBpm', deck: 'left' });
    test.engine.send({ type: 'deck.doubleBpm', deck: 'right' });
    test.engine.send({ type: 'deck.sync', deck: 'left' });
    // 60 BPM would have to play 4× as fast, beyond even the wide range.
    expect(lastRejection(test.events)?.reason).toBe("240.0 BPM is out of this Deck's tempo range");
  });
});

describe('beat jump', () => {
  it.each([1, 2, 4, 8, 16, 32, -1, -2, -4, -8, -16, -32])('jumps %i beats, keeping the beat phase', async (beats) => {
    const test = await startTestEngine();
    await loadFixtureOnto(test, 'left', 'drop-128');
    test.engine.send({ type: 'deck.seek', deck: 'left', seconds: 15.1 });
    test.engine.send({ type: 'deck.play', deck: 'left' });
    test.backend.advance(0.3);
    const before = test.engine.getSnapshot();
    test.engine.send({ type: 'deck.beatJump', deck: 'left', beats });
    // The snapshot shows the jump at the playhead's next report.
    test.backend.advance(0.01);
    const after = test.engine.getSnapshot();
    const grid = before.decks.left.beatGrid!;
    const played = after.contextTime - before.contextTime;
    expect(after.decks.left.positionSeconds - before.decks.left.positionSeconds - played).toBeCloseTo(beats * beatSeconds(grid), 6);
    expect(beatPhase(grid, after.decks.left.positionSeconds - played)).toBeCloseTo(beatPhase(grid, before.decks.left.positionSeconds), 6);
    expect(after.decks.left.playing).toBe(true);
    expect(test.events).toContainEqual({ type: 'BeatJumped', deck: 'left', beats });
  });

  it('is rejected if it would leave the Track', async () => {
    const test = await startTestEngine();
    await loadFixtureOnto(test, 'left', 'constant-128');
    test.engine.send({ type: 'deck.beatJump', deck: 'left', beats: -4 });
    expect(lastRejection(test.events)?.reason).toBe('Jumping back 4 beats would leave the Track');
    expect(test.engine.getSnapshot().decks.left.positionSeconds).toBe(0);
  });

  it('only takes the supported sizes', async () => {
    const test = await startTestEngine();
    await loadFixtureOnto(test, 'left', 'constant-128');
    test.engine.send({ type: 'deck.beatJump', deck: 'left', beats: 3 });
    expect(lastRejection(test.events)?.reason).toBe('beats must be ±1, ±2, ±4, ±8, ±16, ±32');
  });
});

describe('quantised loops', () => {
  it('snaps loop-in and loop-out to the Beat Grid when quantise is on', async () => {
    const test = await startTestEngine();
    await loadFixtureOnto(test, 'left', 'constant-120');
    const grid = test.engine.getSnapshot().decks.left.beatGrid!;
    test.engine.send({ type: 'deck.setQuantize', deck: 'left', enabled: true });
    test.engine.send({ type: 'deck.play', deck: 'left' });
    test.backend.advance(1.1);
    test.engine.send({ type: 'deck.loopIn', deck: 'left' });
    test.backend.advance(2);
    test.engine.send({ type: 'deck.loopOut', deck: 'left' });
    test.backend.advance(0.01);
    const loop = test.engine.getSnapshot().decks.left.loop!;
    // Loop-in at ~1.1 s snaps to the beat at 1.25 s; loop-out at ~3.1 s is nearest 4 beats on.
    expect(loop.startSeconds).toBeCloseTo(grid.firstDownbeatSeconds + 2 * 0.5, 4);
    expect(loop.endSeconds! - loop.startSeconds).toBeCloseTo(4 * beatSeconds(grid), 4);
    expect(test.engine.getSnapshot().decks.left.quantize).toBe(true);
  });

  it('leaves loops where they are set when quantise is off', async () => {
    const test = await startTestEngine();
    await loadFixtureOnto(test, 'left', 'constant-120');
    test.engine.send({ type: 'deck.play', deck: 'left' });
    test.backend.advance(1.1);
    test.engine.send({ type: 'deck.loopIn', deck: 'left' });
    test.backend.advance(0.01);
    expect(test.engine.getSnapshot().decks.left.loop!.startSeconds).toBeCloseTo(1.1, 1);
    expect(test.engine.getSnapshot().decks.left.loop!.startSeconds).not.toBeCloseTo(1.25, 2);
  });

  it('sets a beat loop from the beat at or before the playhead', async () => {
    const test = await startTestEngine();
    await loadFixtureOnto(test, 'left', 'constant-128');
    const grid = test.engine.getSnapshot().decks.left.beatGrid!;
    test.engine.send({ type: 'deck.seek', deck: 'left', seconds: 2.5 });
    test.backend.advance(0.01);
    test.engine.send({ type: 'deck.beatLoop', deck: 'left', beats: 2 });
    test.backend.advance(0.01);
    const loop = test.engine.getSnapshot().decks.left.loop!;
    expect(beatPhase(grid, loop.startSeconds)).toBeCloseTo(0, 6);
    expect(loop.startSeconds).toBeLessThanOrEqual(2.5);
    expect(loop.endSeconds! - loop.startSeconds).toBeCloseTo(2 * beatSeconds(grid), 6);
    expect(loop.active).toBe(true);
  });
});

describe('tap tempo and Beat Grid correction', () => {
  it('sets the BPM from four taps, not fewer', async () => {
    const test = await startTestEngine();
    await loadFixtureOnto(test, 'left', 'constant-128');
    const tap = () => test.engine.send({ type: 'deck.tapTempo', deck: 'left' });
    for (let i = 0; i < 3; i += 1) {
      tap();
      test.backend.advance(0.5);
    }
    expect(test.engine.getSnapshot().decks.left.tapCount).toBe(3);
    expect(test.engine.getSnapshot().decks.left.beatGrid!.bpm).toBeCloseTo(128, 1);
    tap();
    const deck = test.engine.getSnapshot().decks.left;
    expect(deck.beatGrid).toMatchObject({ bpm: expect.closeTo(120, 0), edited: true, confidence: 1 });
    expect(ofType(test.events, 'BeatGridChanged').at(-1)?.beatGrid).toEqual(deck.beatGrid);
  });

  it('starts a new tap count after a long gap', async () => {
    const test = await startTestEngine();
    await loadFixtureOnto(test, 'left', 'constant-128');
    test.engine.send({ type: 'deck.tapTempo', deck: 'left' });
    test.backend.advance(3);
    expect(test.engine.getSnapshot().decks.left.tapCount).toBe(0);
    test.engine.send({ type: 'deck.tapTempo', deck: 'left' });
    expect(test.engine.getSnapshot().decks.left.tapCount).toBe(1);
  });

  it('makes a Beat Grid from taps when analysis found none', async () => {
    const backend = createFakeBackend({ sampleRate: SAMPLE_RATE, decode: decodeWavBytes });
    const engine = createEngine({ backend, analysis: { analyse: () => Promise.reject(new Error('no')) } });
    engine.send({ type: 'engine.start' });
    await settle();
    const fixture = await fixtureFile('constant-128');
    engine.send({ type: 'deck.load', deck: 'left', file: fixture.file, fileName: fixture.fileName });
    await settle();
    backend.advance(0.01);
    for (let i = 0; i < 4; i += 1) {
      engine.send({ type: 'deck.tapTempo', deck: 'left' });
      backend.advance(60 / 128);
    }
    expect(engine.getSnapshot().decks.left.beatGrid?.bpm).toBeCloseTo(128, 0);
  });

  it('shifts the grid earlier and later and updates the snapshot immediately', async () => {
    const test = await startTestEngine();
    await loadFixtureOnto(test, 'left', 'constant-128');
    const before = test.engine.getSnapshot().decks.left.beatGrid!;
    test.engine.send({ type: 'deck.shiftBeatGrid', deck: 'left', seconds: 0.005 });
    expect(test.engine.getSnapshot().decks.left.beatGrid!.firstDownbeatSeconds).toBeCloseTo(before.firstDownbeatSeconds + 0.005, 9);
    test.engine.send({ type: 'deck.shiftBeatGrid', deck: 'left', seconds: -0.01 });
    expect(test.engine.getSnapshot().decks.left.beatGrid!.firstDownbeatSeconds).toBeCloseTo(before.firstDownbeatSeconds - 0.005, 9);
  });

  it('sets the downbeat at the playhead', async () => {
    const test = await startTestEngine();
    await loadFixtureOnto(test, 'left', 'constant-128');
    test.engine.send({ type: 'deck.seek', deck: 'left', seconds: 3.3 });
    test.backend.advance(0.01);
    const position = test.engine.getSnapshot().decks.left.positionSeconds;
    test.engine.send({ type: 'deck.setDownbeat', deck: 'left' });
    const grid = test.engine.getSnapshot().decks.left.beatGrid!;
    const bar = 4 * beatSeconds(grid);
    expect((((position - grid.firstDownbeatSeconds) % bar) + bar) % bar).toBeCloseTo(0, 6);
  });

  it('halves and doubles the BPM', async () => {
    const test = await startTestEngine();
    await loadFixtureOnto(test, 'left', 'constant-128');
    test.engine.send({ type: 'deck.halveBpm', deck: 'left' });
    expect(test.engine.getSnapshot().decks.left.beatGrid!.bpm).toBeCloseTo(64, 1);
    test.engine.send({ type: 'deck.doubleBpm', deck: 'left' });
    test.engine.send({ type: 'deck.doubleBpm', deck: 'left' });
    expect(test.engine.getSnapshot().decks.left.beatGrid!.bpm).toBeCloseTo(256, 1);
    test.engine.send({ type: 'deck.doubleBpm', deck: 'left' });
    expect(lastRejection(test.events)?.reason).toBe('The BPM is as high as it can go');
  });

  it('uses the corrected grid for quantised loops', async () => {
    const test = await startTestEngine();
    await loadFixtureOnto(test, 'left', 'constant-120');
    test.engine.send({ type: 'deck.setQuantize', deck: 'left', enabled: true });
    test.engine.send({ type: 'deck.shiftBeatGrid', deck: 'left', seconds: 0.1 });
    test.engine.send({ type: 'deck.seek', deck: 'left', seconds: 1.3 });
    test.backend.advance(0.01);
    test.engine.send({ type: 'deck.loopIn', deck: 'left' });
    test.backend.advance(0.01);
    expect(test.engine.getSnapshot().decks.left.loop!.startSeconds).toBeCloseTo(1.35, 2);
  });
});

describe('Drop markers', () => {
  it('marks the Drop found by analysis', async () => {
    const test = await startTestEngine();
    const { truth } = await loadFixtureOnto(test, 'left', 'drop-128');
    const drops = test.engine.getSnapshot().decks.left.drops;
    expect(drops).toHaveLength(1);
    expect(drops[0]).toBeCloseTo(truth.drops[0]!.time, 2);
  });

  it('can be added, moved and deleted, and stay sorted', async () => {
    const test = await startTestEngine();
    await loadFixtureOnto(test, 'left', 'drop-128');
    const found = test.engine.getSnapshot().decks.left.drops[0]!;
    test.engine.send({ type: 'deck.addDrop', deck: 'left', seconds: 4 });
    expect(test.engine.getSnapshot().decks.left.drops).toEqual([4, found]);
    test.engine.send({ type: 'deck.moveDrop', deck: 'left', index: 0, seconds: 25 });
    expect(test.engine.getSnapshot().decks.left.drops).toEqual([found, 25]);
    test.engine.send({ type: 'deck.deleteDrop', deck: 'left', index: 0 });
    expect(test.engine.getSnapshot().decks.left.drops).toEqual([25]);
    expect(ofType(test.events, 'DropsChanged').map((event) => event.drops)).toEqual([[4, found], [found, 25], [25]]);
  });

  it('rejects markers outside the Track, on top of another, or that do not exist', async () => {
    const test = await startTestEngine();
    await loadFixtureOnto(test, 'left', 'drop-128');
    const found = test.engine.getSnapshot().decks.left.drops[0]!;
    test.engine.send({ type: 'deck.addDrop', deck: 'left', seconds: 999 });
    expect(lastRejection(test.events)?.reason).toBe('The Drop marker must lie within the Track');
    test.engine.send({ type: 'deck.addDrop', deck: 'left', seconds: found + 0.01 });
    expect(lastRejection(test.events)?.reason).toBe("There's already a Drop marker there");
    test.engine.send({ type: 'deck.deleteDrop', deck: 'left', index: 3 });
    expect(lastRejection(test.events)?.reason).toBe("There's no Drop marker 4");
  });

  it('emits DropCrossed once when the playhead plays through a marker', async () => {
    const test = await startTestEngine();
    await loadFixtureOnto(test, 'left', 'drop-128');
    const drop = test.engine.getSnapshot().decks.left.drops[0]!;
    test.engine.send({ type: 'deck.seek', deck: 'left', seconds: drop - 0.5 });
    test.engine.send({ type: 'deck.play', deck: 'left' });
    test.backend.advance(0.49);
    expect(ofType(test.events, 'DropCrossed')).toEqual([]);
    test.backend.advance(2);
    expect(ofType(test.events, 'DropCrossed')).toEqual([{ type: 'DropCrossed', deck: 'left', index: 0, seconds: drop }]);
    // The other Deck plays nothing, so it emits nothing.
    expect(ofType(test.events, 'DropCrossed').filter((event) => event.deck === 'right')).toEqual([]);
  });

  it('counts again only after the playhead goes back before the marker', async () => {
    const test = await startTestEngine();
    await loadFixtureOnto(test, 'left', 'drop-128');
    const drop = test.engine.getSnapshot().decks.left.drops[0]!;
    test.engine.send({ type: 'deck.seek', deck: 'left', seconds: drop - 0.2 });
    test.engine.send({ type: 'deck.play', deck: 'left' });
    test.backend.advance(0.5);
    // Jumping past it is not crossing it.
    test.engine.send({ type: 'deck.seek', deck: 'left', seconds: drop + 2 });
    test.backend.advance(0.5);
    expect(ofType(test.events, 'DropCrossed')).toHaveLength(1);
    test.engine.send({ type: 'deck.seek', deck: 'left', seconds: drop - 0.2 });
    test.backend.advance(0.5);
    expect(ofType(test.events, 'DropCrossed')).toHaveLength(2);
  });

  it('does not count a jump onto or past a marker, or scratching through it', async () => {
    const test = await startTestEngine();
    await loadFixtureOnto(test, 'left', 'drop-128');
    const drop = test.engine.getSnapshot().decks.left.drops[0]!;
    test.engine.send({ type: 'deck.seek', deck: 'left', seconds: drop });
    test.engine.send({ type: 'deck.play', deck: 'left' });
    test.backend.advance(0.3);
    test.engine.send({ type: 'deck.pause', deck: 'left' });
    test.engine.send({ type: 'deck.seek', deck: 'left', seconds: drop - 0.1 });
    test.backend.advance(0.01);
    test.engine.send({ type: 'deck.jog', deck: 'left', action: 'touch', zone: 'top' });
    for (let i = 0; i < 20; i += 1) {
      test.engine.send({ type: 'deck.jog', deck: 'left', action: 'move', revolutions: 0.01 });
      test.backend.advance(0.01);
    }
    test.engine.send({ type: 'deck.jog', deck: 'left', action: 'release' });
    test.backend.advance(0.1);
    expect(test.engine.getSnapshot().decks.left.positionSeconds).toBeGreaterThan(drop);
    expect(ofType(test.events, 'DropCrossed')).toEqual([]);
  });

  it('crosses a marker on every pass of a loop around it', async () => {
    const test = await startTestEngine();
    await loadFixtureOnto(test, 'left', 'drop-128');
    const drop = test.engine.getSnapshot().decks.left.drops[0]!;
    test.engine.send({ type: 'deck.setLoop', deck: 'left', startSeconds: drop - 0.25, endSeconds: drop + 0.25 });
    test.engine.send({ type: 'deck.seek', deck: 'left', seconds: drop - 0.25 });
    test.engine.send({ type: 'deck.play', deck: 'left' });
    test.backend.advance(1.4);
    expect(ofType(test.events, 'DropCrossed')).toHaveLength(3);
  });
});
