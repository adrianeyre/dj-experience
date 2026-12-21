import { barSeconds } from '../src/analysis/beat-grid.ts';
import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createMemoryAnalysisCache, type AnalysisCache } from '../src/analysis/cache.ts';
import { createInProcessAnalysisRunner, createWorkerAnalysisRunner, handleAnalysisRequest, type AnalysisRequest, type AnalysisResponse, type AnalysisRunner } from '../src/analysis/runner.ts';
import { computeTrackId, isTrackId } from '../src/analysis/track-id.ts';
import type { TrackAnalysis } from '../src/analysis/types.ts';
import { createEngine } from '../src/engine.ts';
import type { DeckId, EngineEvent } from '../src/protocol.ts';
import { createFakeBackend } from '../src/testing/fake-backend.ts';
import { decodeWavBytes, fixtureFile, SAMPLE_RATE, settle, wavBlob } from './helpers.ts';

const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

afterEach(() => vi.restoreAllMocks());

describe('TrackId (ADR-0018)', () => {
  it('is the hex SHA-256 of the file bytes', async () => {
    const bytes = new TextEncoder().encode('abc');
    expect(await computeTrackId(bytes)).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(isTrackId(await computeTrackId(bytes))).toBe(true);
    expect(isTrackId('not a hash')).toBe(false);
  });

  it('gives the same bytes the same id and different bytes a different one', async () => {
    const { file } = await fixtureFile('constant-128');
    const bytes = new Uint8Array(await file.arrayBuffer());
    const copy = bytes.slice();
    expect(await computeTrackId(copy)).toBe(await computeTrackId(bytes));
    expect(await computeTrackId(bytes)).toBe(sha256(bytes));
    copy[copy.length - 1]! ^= 1;
    expect(await computeTrackId(copy)).not.toBe(await computeTrackId(bytes));
  });

  it('says why when there is no Web Crypto', async () => {
    await expect(computeTrackId(new Uint8Array(1), null)).rejects.toThrow('Web Crypto is unavailable');
  });
});

describe('the analysis Worker hashing files', () => {
  it('computes the TrackId with crypto.subtle.digest', async () => {
    const digest = vi.spyOn(globalThis.crypto.subtle, 'digest');
    const bytes = new TextEncoder().encode('a Track').buffer;
    const { response } = await handleAnalysisRequest({ id: 7, kind: 'trackId', bytes });
    expect(response).toEqual({ id: 7, ok: true, trackId: sha256(new TextEncoder().encode('a Track')) });
    expect(digest).toHaveBeenCalledWith('SHA-256', bytes);
  });

  it('transfers the bytes to the Worker and resolves with its TrackId', async () => {
    const posted: { message: AnalysisRequest; transfer: Transferable[] }[] = [];
    let reply: ((event: MessageEvent<AnalysisResponse>) => void) | null = null;
    const runner = createWorkerAnalysisRunner(() => ({
      postMessage: (message, transfer) => {
        posted.push({ message, transfer });
        // The Worker's own handler answers, as the bundled Worker does.
        void handleAnalysisRequest(message).then(({ response }) => reply!({ data: response } as MessageEvent<AnalysisResponse>));
      },
      addEventListener: (type: string, listener: (event: never) => void) => {
        if (type === 'message') reply = listener as (event: MessageEvent<AnalysisResponse>) => void;
      },
    }));
    const bytes = new TextEncoder().encode('abc').buffer;
    await expect(runner.trackId!(bytes)).resolves.toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(posted[0]!.message.kind).toBe('trackId');
    expect(posted[0]!.transfer).toEqual([bytes]);
  });
});

/** An in-process runner that counts the analyses it runs. */
function countingRunner(): AnalysisRunner & { analyses: number; hashes: number } {
  const inner = createInProcessAnalysisRunner();
  const runner = {
    analyses: 0,
    hashes: 0,
    analyse(input: Parameters<AnalysisRunner['analyse']>[0]) {
      runner.analyses += 1;
      return inner.analyse(input);
    },
    trackId(bytes: ArrayBuffer) {
      runner.hashes += 1;
      return inner.trackId!(bytes);
    },
  };
  return runner;
}

async function cachedEngine(cache: AnalysisCache = createMemoryAnalysisCache()) {
  const backend = createFakeBackend({ sampleRate: SAMPLE_RATE, decode: decodeWavBytes });
  const runner = countingRunner();
  const engine = createEngine({ backend, analysis: runner, cache });
  const events: EngineEvent[] = [];
  engine.subscribe((event) => events.push(event));
  engine.send({ type: 'engine.start' });
  await settle();
  return { engine, backend, runner, events, cache };
}

/** Loads a file and lets the playhead take it, waiting for analysis (cached or not). */
async function loadAndWait(test: Awaited<ReturnType<typeof cachedEngine>>, deck: DeckId, file: Blob, fileName: string) {
  test.engine.send({ type: 'deck.load', deck, file, fileName });
  await vi.waitFor(async () => {
    test.backend.advance(0.001);
    await settle();
    const snapshot = test.engine.getSnapshot().decks[deck];
    expect(snapshot.track?.fileName).toBe(fileName);
    expect(snapshot.analysis).toBe('ready');
  });
}

describe('cached analysis by TrackId', () => {
  it('puts the TrackId on the loaded Track, hashed by the analysis runner', async () => {
    const test = await cachedEngine();
    const { file, fileName } = await fixtureFile('constant-128');
    await loadAndWait(test, 'left', file, fileName);
    const trackId = sha256(new Uint8Array(await file.arrayBuffer()));
    expect(test.engine.getSnapshot().decks.left.track?.trackId).toBe(trackId);
    expect(test.events).toContainEqual(expect.objectContaining({ type: 'TrackLoaded', deck: 'left', trackId }));
    expect(test.runner.hashes).toBe(1);
  });

  it('saves the analysis and skips analysis for a renamed copy of the same file', async () => {
    const test = await cachedEngine();
    const { file, fileName } = await fixtureFile('constant-128');
    await loadAndWait(test, 'left', file, fileName);
    expect(test.runner.analyses).toBe(1);
    const first = test.engine.getSnapshot().decks.left;
    await expect(test.cache.get(first.track!.trackId!)).resolves.toMatchObject({ beatGrid: first.beatGrid, drops: [...first.drops] });

    // The same bytes under another name: the same Track, so the cache answers.
    const renamed = new Blob([await file.arrayBuffer()], { type: 'audio/wav' });
    await loadAndWait(test, 'right', renamed, 'my favourite tune.wav');
    expect(test.runner.analyses).toBe(1);
    const second = test.engine.getSnapshot().decks.right;
    expect(second.track?.trackId).toBe(first.track?.trackId);
    expect(second.beatGrid).toEqual(first.beatGrid);
    expect(second.waveform?.overview.peak).toEqual(first.waveform?.overview.peak);
    const analysed = test.events.filter((event): event is Extract<EngineEvent, { type: 'TrackAnalysed' }> => event.type === 'TrackAnalysed');
    expect(analysed.map((event) => [event.deck, event.cached])).toEqual([
      ['left', false],
      ['right', true],
    ]);
    // TrackLoaded comes first, as it does for a Track that's analysed.
    const types = test.events.filter((event) => 'deck' in event && event.deck === 'right').map((event) => event.type);
    expect(types.indexOf('TrackLoaded')).toBeLessThan(types.indexOf('TrackAnalysed'));
  });

  it('analyses a re-encoded file afresh: different bytes are a different Track', async () => {
    const test = await cachedEngine();
    const { file, fileName } = await fixtureFile('constant-128');
    await loadAndWait(test, 'left', file, fileName);
    const samples = (await decodeWavBytes(await file.arrayBuffer())).channels[0]!;
    // The same music re-encoded at a slightly different level: other bytes, so another TrackId.
    const reencoded = wavBlob(samples.map((sample) => sample * 0.99), SAMPLE_RATE);
    await loadAndWait(test, 'right', reencoded, fileName);
    expect(test.runner.analyses).toBe(2);
    const { left, right } = test.engine.getSnapshot().decks;
    expect(right.track?.trackId).not.toBe(left.track?.trackId);
  });

  it('saves the player’s Beat Grid and Drop corrections, and brings them back on the next load', async () => {
    const cache = createMemoryAnalysisCache();
    const test = await cachedEngine(cache);
    const { file, fileName } = await fixtureFile('constant-128');
    await loadAndWait(test, 'left', file, fileName);
    const original = test.engine.getSnapshot().decks.left.beatGrid!;
    test.engine.send({ type: 'deck.shiftBeatGrid', deck: 'left', seconds: 0.01 });
    test.engine.send({ type: 'deck.addDrop', deck: 'left', seconds: 4 });
    test.engine.send({ type: 'deck.addDrop', deck: 'left', seconds: 2 });
    await settle();
    const trackId = test.engine.getSnapshot().decks.left.track!.trackId!;
    expect(await cache.get(trackId)).toMatchObject({ beatGrid: { edited: true, firstDownbeatSeconds: expect.closeTo(original.firstDownbeatSeconds + 0.01, 6) }, drops: [2, 4] });

    // A new engine (a reload) with the same cache: no analysis, and the corrections are back.
    const reloaded = await cachedEngine(cache);
    await loadAndWait(reloaded, 'right', file, 'renamed.wav');
    expect(reloaded.runner.analyses).toBe(0);
    const deck = reloaded.engine.getSnapshot().decks.right;
    expect(deck.beatGrid).toMatchObject({ edited: true, firstDownbeatSeconds: expect.closeTo(original.firstDownbeatSeconds + 0.01, 6) });
    expect(deck.drops).toEqual([2, 4]);
  });

  it('saves the player’s edited Music Moments, and uses them in place of detected ones on the next load (#221)', async () => {
    const test = await cachedEngine();
    const { file, fileName } = await fixtureFile('drop-128');
    await loadAndWait(test, 'left', file, fileName);
    const deck = test.engine.getSnapshot().decks.left;
    const g = deck.beatGrid!;
    const bar = (n: number) => g.firstDownbeatSeconds + n * barSeconds(g);
    test.engine.send({ type: 'deck.setMoments', deck: 'left', moments: [{ kind: 'lead-in', seconds: bar(1) }, { kind: 'drop', seconds: bar(3) }] });
    await settle();
    await expect(test.cache.get(deck.track!.trackId!)).resolves.toMatchObject({ drops: [bar(3)], editedMoments: [{ kind: 'lead-in', bar: 1 }] });

    // Loaded again, even with authored moments, the player's win.
    test.engine.send({ type: 'deck.load', deck: 'right', file, fileName, moments: [{ kind: 'breakdown', bar: 2 }] });
    await vi.waitFor(async () => {
      test.backend.advance(0.001);
      await settle();
      expect(test.engine.getSnapshot().decks.right.analysis).toBe('ready');
    });
    const again = test.engine.getSnapshot().decks.right;
    expect(again.momentsEdited).toBe(true);
    expect(again.moments).toEqual([
      { kind: 'lead-in', seconds: bar(1) },
      { kind: 'drop', seconds: bar(3) },
    ]);
  });

  it('analyses as usual when the cache fails', async () => {
    const broken: AnalysisCache = { get: () => Promise.reject(new Error('IndexedDB is gone')), put: () => Promise.reject(new Error('IndexedDB is gone')) };
    const test = await cachedEngine(broken);
    const { file, fileName } = await fixtureFile('constant-128');
    await loadAndWait(test, 'left', file, fileName);
    expect(test.runner.analyses).toBe(1);
    expect(test.engine.getSnapshot().decks.left.beatGrid?.bpm).toBeCloseTo(128, 1);
  });

  it('loads without a TrackId, and without caching, when the file can’t be hashed', async () => {
    const cache = createMemoryAnalysisCache();
    const backend = createFakeBackend({ sampleRate: SAMPLE_RATE, decode: decodeWavBytes });
    const inner = createInProcessAnalysisRunner();
    const engine = createEngine({ backend, cache, analysis: { analyse: (input) => inner.analyse(input), trackId: () => Promise.reject(new Error('no crypto')) } });
    engine.send({ type: 'engine.start' });
    await settle();
    const { file, fileName } = await fixtureFile('constant-128');
    engine.send({ type: 'deck.load', deck: 'left', file, fileName });
    await vi.waitFor(async () => {
      backend.advance(0.001);
      await settle();
      expect(engine.getSnapshot().decks.left.analysis).toBe('ready');
    });
    expect(engine.getSnapshot().decks.left.track?.trackId).toBeUndefined();
    expect(cache.entries.size).toBe(0);
  });

  it('keeps no stale analysis when a cached Track is replaced before it lands', async () => {
    let release: (() => void) | null = null;
    const slow: AnalysisCache = {
      get: () => new Promise<TrackAnalysis | null>((resolve) => (release = () => resolve(null))),
      put: () => {},
    };
    const test = await cachedEngine(slow);
    const first = await fixtureFile('constant-128');
    const second = await fixtureFile('constant-120');
    test.engine.send({ type: 'deck.load', deck: 'left', file: first.file, fileName: first.fileName });
    await vi.waitFor(() => expect(release).not.toBeNull());
    const releaseFirst = release!;
    release = null;
    test.engine.send({ type: 'deck.load', deck: 'left', file: second.file, fileName: second.fileName });
    await vi.waitFor(() => expect(release).not.toBeNull());
    releaseFirst();
    release!();
    await vi.waitFor(async () => {
      test.backend.advance(0.001);
      await settle();
      expect(test.engine.getSnapshot().decks.left.track?.fileName).toBe(second.fileName);
      expect(test.engine.getSnapshot().decks.left.analysis).toBe('ready');
    });
    expect(test.engine.getSnapshot().decks.left.beatGrid?.bpm).toBeCloseTo(120, 1);
  });
});
