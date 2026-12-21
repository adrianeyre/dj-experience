import { taggedFixture } from '#fixtures';
import { describe, expect, expectTypeOf, it } from 'vitest';
import { createEngine, type Engine } from '../src/engine.ts';
import { ANY_DECK_MODEL, DECK_IDS, HOT_CUE_COUNT, validateCommand, type EngineCommand, type EngineEvent, type EngineSnapshot } from '../src/protocol.ts';
import { NO_TAGS } from '../src/tags.ts';
import { createFakeBackend } from '../src/testing/fake-backend.ts';
import { decodeWavBytes, fixtureFile, loadFixtureOnto, SAMPLE_RATE, startTestEngine, wavBlob } from './helpers.ts';

describe('createEngine', () => {
  it('returns typed send, subscribe and getSnapshot', () => {
    const engine = createEngine({ backend: createFakeBackend({ decode: decodeWavBytes }) });
    expectTypeOf(engine).toEqualTypeOf<Engine>();
    expectTypeOf(engine.send).parameter(0).toEqualTypeOf<EngineCommand>();
    expectTypeOf(engine.getSnapshot).returns.toEqualTypeOf<EngineSnapshot>();
    expectTypeOf(engine.subscribe).parameter(0).toEqualTypeOf<(event: EngineEvent) => void>();
  });

  it('fails typechecking for unknown commands and bad fields', () => {
    const engine = createEngine({ backend: createFakeBackend({ decode: decodeWavBytes }) });
    const typeOnly = () => {
      // @ts-expect-error: not a command
      engine.send({ type: 'deck.explode', deck: 'left' });
      // @ts-expect-error: no such Deck
      engine.send({ type: 'deck.play', deck: 'middle' });
      // @ts-expect-error: the range must be one of the fader ranges
      engine.send({ type: 'deck.setTempoRange', deck: 'left', range: 12 });
      // @ts-expect-error: a jog move needs revolutions
      engine.send({ type: 'deck.jog', deck: 'left', action: 'move' });
    };
    expect(typeOnly).toBeTypeOf('function');
  });

  it('starts suspended, with an empty snapshot of both Decks', () => {
    const engine = createEngine({ backend: createFakeBackend({ decode: decodeWavBytes }) });
    const snapshot = engine.getSnapshot();
    expect(snapshot.audio).toBe('suspended');
    expect(snapshot.contextTime).toBe(0);
    expect(Object.keys(snapshot.decks)).toEqual([...DECK_IDS]);
    expect(snapshot.decks.left).toEqual({
      track: null,
      loading: null,
      playing: false,
      positionSeconds: 0,
      rate: 0,
      tempo: { fader: 0, range: 10, rate: 1 },
      pitchBend: 0,
      platterSpeed: 33,
      motorRate: 0,
      reverse: false,
      slip: { enabled: false, positionSeconds: null },
      capabilities: ANY_DECK_MODEL,
      keyLock: { enabled: false, active: false, available: false },
      vinylMode: true,
      jog: null,
      cueSeconds: 0,
      hotCues: Array.from({ length: HOT_CUE_COUNT }, () => null),
      loop: null,
      analysis: 'none',
      beatGrid: null,
      bpm: null,
      drops: [],
      moments: [],
      momentsEdited: false,
      waveform: null,
      quantize: false,
      tapCount: 0,
    });
  });

  it('rejects Deck commands before the night has started, and nothing plays', async () => {
    const backend = createFakeBackend({ decode: decodeWavBytes });
    const engine = createEngine({ backend });
    const events: EngineEvent[] = [];
    engine.subscribe((event) => events.push(event));
    engine.send({ type: 'deck.play', deck: 'left' });
    expect(events).toEqual([{ type: 'CommandRejected', command: 'deck.play', reason: 'Start the night first' }]);
    expect(backend.started).toBe(false);
  });

  it('starts the audio on engine.start and reports running', async () => {
    const { engine, events } = await startTestEngine();
    expect(engine.getSnapshot().audio).toBe('running');
    expect(engine.getSnapshot().sampleRate).toBe(SAMPLE_RATE);
    expect(events).toContainEqual({ type: 'AudioStateChanged', state: 'running' });
    expect(events).toContainEqual({ type: 'EngineStarted', sampleRate: SAMPLE_RATE, baseLatency: 0, outputLatency: 0 });
    engine.send({ type: 'engine.start' });
    expect(events.at(-1)).toMatchObject({ type: 'CommandRejected', command: 'engine.start' });
  });

  it('follows the browser suspending audio', async () => {
    const { engine, backend } = await startTestEngine();
    backend.setState('suspended');
    expect(engine.getSnapshot().audio).toBe('suspended');
    backend.setState('running');
    expect(engine.getSnapshot().audio).toBe('running');
  });

  it('stops listening when unsubscribed', async () => {
    const engine = createEngine({ backend: createFakeBackend({ decode: decodeWavBytes }) });
    const events: EngineEvent[] = [];
    const unsubscribe = engine.subscribe((event) => events.push(event));
    unsubscribe();
    engine.send({ type: 'deck.play', deck: 'left' });
    expect(events).toEqual([]);
  });
});

describe('command validation', () => {
  it.each<[unknown, string]>([
    [null, 'A command must be an object with a type'],
    [{ type: 'deck.explode', deck: 'left' }, 'Unknown command "deck.explode"'],
    [{ type: 'deck.play', deck: 'middle' }, 'deck must be "left" or "right"'],
    [{ type: 'deck.setTempo', deck: 'left', fader: 2 }, 'fader must be between -1 and 1'],
    [{ type: 'deck.setTempo', deck: 'left', fader: Number.NaN }, 'fader must be between -1 and 1'],
    [{ type: 'deck.setTempoRange', deck: 'left', range: 12 }, 'range must be 6, 8, 10, 16, 50 or "wide"'],
    [{ type: 'deck.pitchBend', deck: 'left', amount: -1.5 }, 'amount must be between -1 and 1'],
    [{ type: 'deck.jog', deck: 'left', action: 'spin' }, 'action must be "touch", "move" or "release"'],
    [{ type: 'deck.jog', deck: 'left', action: 'touch', zone: 'side' }, 'zone must be "top" or "edge"'],
    [{ type: 'deck.jog', deck: 'left', action: 'move', revolutions: Infinity }, 'revolutions must be a number'],
    [{ type: 'deck.setHotCue', deck: 'left', index: 8 }, 'index must be a whole number from 0 to 7'],
    [{ type: 'deck.triggerHotCue', deck: 'left', index: 1.5 }, 'index must be a whole number from 0 to 7'],
    [{ type: 'deck.seek', deck: 'left', seconds: -1 }, 'seconds must be a number of seconds from the start'],
    [{ type: 'deck.setLoop', deck: 'left', startSeconds: 2, endSeconds: 1 }, 'startSeconds and endSeconds must be positions with the end after the start'],
    [{ type: 'deck.load', deck: 'left', file: 'song.mp3', fileName: 'song.mp3' }, 'file must be a Blob or File'],
    [{ type: 'deck.cue', deck: 'left' }, 'pressed must be true or false'],
  ])('rejects %j', (command, reason) => {
    expect(validateCommand(command)).toEqual({ ok: false, reason });
  });

  it.each<EngineCommand>([
    { type: 'engine.start' },
    { type: 'deck.play', deck: 'right' },
    { type: 'deck.setTempo', deck: 'left', fader: -1 },
    { type: 'deck.setTempoRange', deck: 'left', range: 'wide' },
    { type: 'deck.jog', deck: 'left', action: 'move', revolutions: -0.25 },
    { type: 'deck.setHotCue', deck: 'left', index: 7 },
    { type: 'deck.load', deck: 'left', file: new Blob([]), fileName: 'empty.wav' },
  ])('accepts %j', (command) => {
    expect(validateCommand(command)).toEqual({ ok: true, command });
  });

  it('turns invalid commands from untyped sources into CommandRejected events', async () => {
    const { engine, events } = await startTestEngine();
    engine.send({ type: 'deck.setTempo', deck: 'left', fader: 5 } as EngineCommand);
    expect(events.at(-1)).toEqual({ type: 'CommandRejected', command: 'deck.setTempo', reason: 'fader must be between -1 and 1' });
  });
});

describe('loading a Track', () => {
  it('decodes locally and emits TrackLoaded with the duration and file name', async () => {
    const test = await startTestEngine();
    await loadFixtureOnto(test, 'left', 'constant-120');
    expect(test.events).toContainEqual({ type: 'TrackLoading', deck: 'left', fileName: 'constant-120.wav' });
    const trackId = expect.stringMatching(/^[0-9a-f]{64}$/);
    expect(test.events).toContainEqual({ type: 'TrackLoaded', deck: 'left', fileName: 'constant-120.wav', durationSeconds: 16.5, tags: NO_TAGS, trackId });
    expect(test.engine.getSnapshot().decks.left.track).toEqual({ fileName: 'constant-120.wav', durationSeconds: 16.5, tags: NO_TAGS, trackId });
    expect(test.engine.getSnapshot().decks.right.track).toBeNull();
  });

  it('reads the file’s Genre and Key tags as it loads (ADR-0021)', async () => {
    const test = await startTestEngine();
    const fixture = taggedFixture('wav-id3-tech-house');
    test.engine.send({ type: 'deck.load', deck: 'left', file: new Blob([fixture.bytes], { type: fixture.mimeType }), fileName: fixture.fileName });
    await test.settle();
    test.backend.advance(0.01);
    const tags = { title: 'Tagged Click', artist: 'DJ Experience', genre: 'Tech House', key: 'A minor' };
    const trackId = expect.stringMatching(/^[0-9a-f]{64}$/);
    expect(test.engine.getSnapshot().decks.left.track).toEqual({ fileName: fixture.fileName, durationSeconds: 16, tags, trackId });
    expect(test.events).toContainEqual({ type: 'TrackLoaded', deck: 'left', fileName: fixture.fileName, durationSeconds: 16, tags, trackId });
  });

  it('loads a different Track onto each Deck', async () => {
    const test = await startTestEngine();
    await loadFixtureOnto(test, 'left', 'constant-120');
    await loadFixtureOnto(test, 'right', 'constant-128');
    const { decks } = test.engine.getSnapshot();
    expect(decks.left.track?.fileName).toBe('constant-120.wav');
    expect(decks.right.track?.fileName).toBe('constant-128.wav');
  });

  it.each([
    ['notes.txt', new Blob(['hello, not audio'], { type: 'text/plain' }), 'unsupported', '“notes.txt” isn\'t an audio format this browser can play. Try an MP3, WAV, AAC or FLAC file.'],
    ['broken.wav', new Blob([new Uint8Array([82, 73, 70, 70, 1, 2, 3])], { type: 'audio/wav' }), 'corrupt', '“broken.wav” couldn\'t be decoded. The file may be damaged or in a format this browser can\'t play.'],
    ['nothing.mp3', new Blob([]), 'empty', '“nothing.mp3” is empty, so there\'s nothing to play.'],
  ] as const)('explains why %s cannot load and keeps the previous Track', async (fileName, file, error, message) => {
    const test = await startTestEngine();
    await loadFixtureOnto(test, 'left', 'constant-120');
    test.engine.send({ type: 'deck.play', deck: 'left' });
    test.backend.advance(0.5);
    test.engine.send({ type: 'deck.load', deck: 'left', file, fileName });
    await test.settle();
    test.backend.advance(0.1);
    expect(test.events.at(-1)).toEqual({ type: 'TrackLoadFailed', deck: 'left', fileName, error, message });
    const deck = test.engine.getSnapshot().decks.left;
    expect(deck.track?.fileName).toBe('constant-120.wav');
    expect(deck.playing).toBe(true);
    expect(deck.loading).toBeNull();
  });

  it('uses the newest file when loads overlap', async () => {
    const test = await startTestEngine();
    const first = await fixtureFile('constant-120');
    const second = await fixtureFile('constant-140');
    test.engine.send({ type: 'deck.load', deck: 'left', ...first });
    test.engine.send({ type: 'deck.load', deck: 'left', ...second });
    await test.settle();
    test.backend.advance(0.01);
    expect(test.engine.getSnapshot().decks.left.track?.fileName).toBe('constant-140.wav');
  });

  it('rejects transport commands with no Track loaded', async () => {
    const test = await startTestEngine();
    test.engine.send({ type: 'deck.play', deck: 'right' });
    expect(test.events.at(-1)).toEqual({ type: 'CommandRejected', command: 'deck.play', reason: 'No Track is loaded on the right Deck' });
  });
});

describe('snapshots', () => {
  it('estimates the position between reports to within 5 ms', async () => {
    const test = await startTestEngine();
    await loadFixtureOnto(test, 'left', 'constant-120');
    test.engine.send({ type: 'deck.setTempo', deck: 'left', fader: 0.6 });
    test.engine.send({ type: 'deck.play', deck: 'left' });
    test.backend.advance(1);
    const kernel = test.backend.kernel('left');
    // Render a block at a time; the kernel's own position is the truth.
    for (let i = 0; i < 200; i += 1) {
      test.backend.advance(128 / SAMPLE_RATE);
      const estimated = test.engine.getSnapshot().decks.left.positionSeconds;
      expect(Math.abs(estimated - kernel.positionSeconds)).toBeLessThan(0.005);
    }
  });

  it('exposes the effective playback rate, including bend', async () => {
    const test = await startTestEngine();
    await loadFixtureOnto(test, 'left', 'constant-120');
    test.engine.send({ type: 'deck.setTempoRange', deck: 'left', range: 16 });
    test.engine.send({ type: 'deck.setTempo', deck: 'left', fader: 0.5 });
    test.engine.send({ type: 'deck.play', deck: 'left' });
    test.backend.advance(0.2);
    let deck = test.engine.getSnapshot().decks.left;
    expect(deck.tempo).toEqual({ fader: 0.5, range: 16, rate: 1.08 });
    expect(deck.rate).toBeCloseTo(1.08, 4);
    test.engine.send({ type: 'deck.pitchBend', deck: 'left', amount: 1 });
    test.backend.advance(0.6);
    deck = test.engine.getSnapshot().decks.left;
    expect(deck.pitchBend).toBe(1);
    expect(deck.rate).toBeCloseTo(1.08 * 1.04, 3);
    test.engine.send({ type: 'deck.pitchBend', deck: 'left', amount: 0 });
    test.backend.advance(0.6);
    expect(test.engine.getSnapshot().decks.left.rate).toBeCloseTo(1.08, 3);
  });

  it('keeps the tempo range per Deck', async () => {
    const test = await startTestEngine();
    test.engine.send({ type: 'deck.setTempoRange', deck: 'left', range: 6 });
    test.engine.send({ type: 'deck.setTempoRange', deck: 'right', range: 'wide' });
    test.engine.send({ type: 'deck.setTempo', deck: 'left', fader: 1 });
    test.engine.send({ type: 'deck.setTempo', deck: 'right', fader: 1 });
    const { decks } = test.engine.getSnapshot();
    expect(decks.left.tempo.rate).toBeCloseTo(1.06, 12);
    expect(decks.right.tempo.rate).toBe(2);
  });

  it('returns the same snapshot object while nothing changes', async () => {
    const test = await startTestEngine();
    expect(test.engine.getSnapshot()).toBe(test.engine.getSnapshot());
  });
});

describe('transport through the command API', () => {
  it('plays, pauses and cues CDJ-style with events', async () => {
    const test = await startTestEngine();
    await loadFixtureOnto(test, 'left', 'constant-120');
    test.engine.send({ type: 'deck.seek', deck: 'left', seconds: 3 });
    test.engine.send({ type: 'deck.cue', deck: 'left', pressed: true });
    test.engine.send({ type: 'deck.cue', deck: 'left', pressed: false });
    test.backend.advance(0.05);
    expect(test.events).toContainEqual({ type: 'CueSet', deck: 'left', positionSeconds: 3 });
    test.engine.send({ type: 'deck.play', deck: 'left' });
    test.backend.advance(1);
    expect(test.engine.getSnapshot().decks.left.playing).toBe(true);
    test.engine.send({ type: 'deck.cue', deck: 'left', pressed: true });
    test.backend.advance(0.05);
    const deck = test.engine.getSnapshot().decks.left;
    expect(deck.playing).toBe(false);
    expect(deck.positionSeconds).toBe(3);
    expect(deck.cueSeconds).toBe(3);
    expect(test.events).toContainEqual({ type: 'CueReturned', deck: 'left', positionSeconds: 3 });
  });

  it('sets, triggers and clears 8 hot cues per Deck', async () => {
    const test = await startTestEngine();
    await loadFixtureOnto(test, 'right', 'constant-120');
    for (let index = 0; index < HOT_CUE_COUNT; index += 1) {
      test.engine.send({ type: 'deck.seek', deck: 'right', seconds: index + 0.5 });
      test.engine.send({ type: 'deck.setHotCue', deck: 'right', index });
      test.backend.advance(0.01);
    }
    expect(test.engine.getSnapshot().decks.right.hotCues).toEqual([0.5, 1.5, 2.5, 3.5, 4.5, 5.5, 6.5, 7.5]);
    test.engine.send({ type: 'deck.triggerHotCue', deck: 'right', index: 2 });
    test.backend.advance(0.05);
    let deck = test.engine.getSnapshot().decks.right;
    expect(deck.playing).toBe(true);
    expect(deck.positionSeconds).toBeGreaterThan(2.5);
    expect(deck.positionSeconds).toBeLessThan(2.6);
    expect(test.events).toContainEqual({ type: 'HotCueTriggered', deck: 'right', index: 2, positionSeconds: 2.5 });
    test.engine.send({ type: 'deck.clearHotCue', deck: 'right', index: 2 });
    expect(test.events.at(-1)).toEqual({ type: 'HotCueCleared', deck: 'right', index: 2 });
    deck = test.engine.getSnapshot().decks.right;
    expect(deck.hotCues[2]).toBeNull();
    test.engine.send({ type: 'deck.triggerHotCue', deck: 'right', index: 2 });
    expect(test.events.at(-1)).toEqual({ type: 'CommandRejected', command: 'deck.triggerHotCue', reason: 'Hot cue 3 is empty' });
  });

  it('clears hot cues when a new Track loads', async () => {
    const test = await startTestEngine();
    await loadFixtureOnto(test, 'left', 'constant-120');
    test.engine.send({ type: 'deck.setHotCue', deck: 'left', index: 0 });
    test.backend.advance(0.01);
    await loadFixtureOnto(test, 'left', 'constant-124');
    expect(test.engine.getSnapshot().decks.left.hotCues[0]).toBeNull();
  });

  it('sets, halves, doubles and exits loops with events', async () => {
    const test = await startTestEngine();
    await loadFixtureOnto(test, 'left', 'constant-120');
    test.engine.send({ type: 'deck.setLoop', deck: 'left', startSeconds: 1, endSeconds: 3 });
    test.engine.send({ type: 'deck.loopHalve', deck: 'left' });
    test.engine.send({ type: 'deck.loopDouble', deck: 'left' });
    test.engine.send({ type: 'deck.loopDouble', deck: 'left' });
    test.backend.advance(0.05);
    expect(test.engine.getSnapshot().decks.left.loop).toEqual({ startSeconds: 1, endSeconds: 5, active: true });
    test.engine.send({ type: 'deck.loopExit', deck: 'left' });
    test.backend.advance(0.05);
    expect(test.events.at(-1)).toEqual({ type: 'LoopExited', deck: 'left' });
    expect(test.engine.getSnapshot().decks.left.loop?.active).toBe(false);
    test.engine.send({ type: 'deck.reloop', deck: 'left' });
    test.backend.advance(0.05);
    expect(test.engine.getSnapshot().decks.left.loop?.active).toBe(true);
  });

  it('reports a rejected loop command', async () => {
    const test = await startTestEngine();
    await loadFixtureOnto(test, 'left', 'constant-120');
    test.engine.send({ type: 'deck.loopHalve', deck: 'left' });
    test.backend.advance(0.01);
    expect(test.events.at(-1)).toEqual({ type: 'CommandRejected', command: 'deck.loopHalve', reason: 'There is no loop to resize' });
  });

  it('scratches from the top of the jog in vinyl mode and nudges otherwise', async () => {
    const test = await startTestEngine();
    await loadFixtureOnto(test, 'left', 'constant-120');
    test.engine.send({ type: 'deck.play', deck: 'left' });
    test.engine.send({ type: 'deck.jog', deck: 'left', action: 'touch', zone: 'top' });
    test.backend.advance(0.3);
    expect(test.engine.getSnapshot().decks.left.jog).toBe('scratch');
    expect(Math.abs(test.engine.getSnapshot().decks.left.rate)).toBeLessThan(0.01);
    test.engine.send({ type: 'deck.jog', deck: 'left', action: 'release' });
    test.backend.advance(0.6);
    expect(test.engine.getSnapshot().decks.left.rate).toBeCloseTo(1, 2);

    test.engine.send({ type: 'deck.jog', deck: 'left', action: 'touch', zone: 'edge' });
    test.backend.advance(0.05);
    expect(test.engine.getSnapshot().decks.left.jog).toBe('nudge');
    test.engine.send({ type: 'deck.jog', deck: 'left', action: 'release' });

    test.engine.send({ type: 'deck.setVinylMode', deck: 'left', enabled: false });
    test.engine.send({ type: 'deck.jog', deck: 'left', action: 'touch', zone: 'top' });
    test.backend.advance(0.05);
    expect(test.engine.getSnapshot().decks.left.jog).toBe('nudge');
    expect(test.engine.getSnapshot().decks.left.rate).toBeCloseTo(1, 2);
  });

  it('plays a Track recorded at another sample rate at the right speed', async () => {
    const test = await startTestEngine();
    const tone = Float32Array.from({ length: 44_100 }, (_, i) => Math.sin(i / 10));
    test.engine.send({ type: 'deck.load', deck: 'left', file: wavBlob(tone, 44_100), fileName: 'tone.wav' });
    await test.settle();
    test.backend.advance(0.01);
    expect(test.engine.getSnapshot().decks.left.track?.durationSeconds).toBeCloseTo(1, 9);
    test.engine.send({ type: 'deck.play', deck: 'left' });
    test.backend.advance(0.5);
    expect(test.engine.getSnapshot().decks.left.positionSeconds).toBeCloseTo(0.5, 2);
  });
});
