import { ANALYSIS_VERSION, createEngine, createInProcessAnalysisRunner, type AnalysisRunner, type EngineEvent, type TrackAnalysis } from '@dj-experience/audio-engine';
import { createFakeBackend } from '@dj-experience/audio-engine/testing';
import { decodeWav, loadFixture } from '#fixtures';
import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it, vi } from 'vitest';
import { connectLibrary, loadOntoDeck } from '../src/app/library/connect.ts';
import { createLibraryStore, formatBytes, LibraryFileError, parseLibraryEntry, type FileHandle, type LibraryStore, type NewLibraryTrack } from '../src/app/library/library.ts';
import { SCHEMA_VERSION } from '../src/app/storage/records.ts';
import { openRepository } from '../src/app/storage/repository.ts';

/** Library (#87, #88): Tracks kept by TrackId with their audio and analysis. */

const ID_A = 'a'.repeat(64);
const ID_B = 'b'.repeat(64);

function track(trackId: string, changes: Partial<NewLibraryTrack> = {}): NewLibraryTrack {
  return {
    trackId,
    bundledId: null,
    fileName: 'tune.wav',
    title: 'Tune',
    artist: 'Someone',
    durationSeconds: 120,
    bpm: 124,
    genre: 'House',
    genreSource: 'tag',
    genreTag: 'Deep House',
    key: 'A minor',
    keySource: 'tag',
    ...changes,
  };
}

const waveform = { durationSeconds: 1, levels: [], overview: { pointsPerSecond: 1, peak: new Uint8Array(1), low: new Uint8Array(1), mid: new Uint8Array(1), high: new Uint8Array(1) } };
const analysis = (bpm: number, drops: number[] = []): TrackAnalysis => ({
  beatGrid: { bpm, firstDownbeatSeconds: 0.1, beatsPerBar: 4, confidence: 0.9, edited: false },
  drops,
  moments: [],
  waveform,
});

function storage(persisted = false) {
  return {
    persist: vi.fn(async () => true),
    persisted: vi.fn(async () => persisted),
    estimate: vi.fn(async () => ({ usage: 12_400_000, quota: 2_000_000_000 })),
  };
}

async function openLibrary(factory: IDBFactory | null = new IDBFactory(), options: Parameters<typeof createLibraryStore>[0] = {}) {
  const repository = await openRepository({ indexedDB: factory });
  const library = createLibraryStore({ storage: storage(), ...options });
  await library.load(repository);
  return { library, repository, factory };
}

/** A file handle, as Chromium's File System Access API gives one. */
function fakeHandle(file: File, permission: PermissionState = 'granted', answer: PermissionState = 'granted'): FileHandle & { requests: number } {
  const handle = {
    kind: 'file' as const,
    name: file.name,
    requests: 0,
    getFile: async () => file,
    queryPermission: async () => permission,
    requestPermission: async () => {
      handle.requests += 1;
      return answer;
    },
  };
  return handle;
}

describe('the Library’s storage (#88)', () => {
  it('keeps a Track and its file Blob in IndexedDB across a reload', async () => {
    const factory = new IDBFactory();
    const { library } = await openLibrary(factory);
    const file = new File([new Uint8Array([1, 2, 3, 4])], 'tune.wav', { type: 'audio/wav' });
    await library.add(track(ID_A), { file });
    expect(library.entries()).toMatchObject([{ trackId: ID_A, source: 'blob', bytes: 4, title: 'Tune' }]);

    const { library: reloaded } = await openLibrary(factory);
    expect(reloaded.get(ID_A)).toMatchObject({ source: 'blob', genre: 'House', key: 'A minor' });
    const blob = await reloaded.openFile(ID_A);
    expect([...new Uint8Array(await blob.arrayBuffer())]).toEqual([1, 2, 3, 4]);
    expect(await reloaded.permission(ID_A)).toBeNull();
  });

  it('keeps the file’s bytes where the browser won’t store a Blob (WebKit’s private browsing)', async () => {
    const factory = new IDBFactory();
    const { library, repository } = await openLibrary(factory);
    const real = repository.setOnDemand.bind(repository);
    vi.spyOn(repository, 'setOnDemand').mockImplementation(async (collection, key, value) => {
      if (typeof value === 'object' && value !== null && 'blob' in value) throw new DOMException('IndexedDB transaction failed', 'UnknownError');
      return real(collection, key, value);
    });
    await library.add(track(ID_A), { file: new File([new Uint8Array([5, 6, 7])], 'tune.wav', { type: 'audio/wav' }) });
    const { library: reloaded } = await openLibrary(factory);
    const blob = await reloaded.openFile(ID_A);
    expect(blob.type).toBe('audio/wav');
    expect([...new Uint8Array(await blob.arrayBuffer())]).toEqual([5, 6, 7]);
  });

  it('keeps a file handle where the browser gives one, and asks the player to re-grant permission after a reload', async () => {
    const { library } = await openLibrary(null);
    const file = new File([new Uint8Array([9])], 'tune.wav');
    const handle = fakeHandle(file, 'prompt', 'granted');
    await library.add(track(ID_A), { handle });
    expect(library.get(ID_A)).toMatchObject({ source: 'handle', bytes: 0 });
    expect(await library.permission(ID_A)).toBe('prompt');
    await expect(library.openFile(ID_A)).resolves.toBe(file);
    expect(handle.requests).toBe(1);
  });

  it('says so when the player doesn’t grant permission, or the file has gone', async () => {
    const { library } = await openLibrary(null);
    await library.add(track(ID_A), { handle: fakeHandle(new File([], 'a.wav'), 'prompt', 'denied') });
    await expect(library.openFile(ID_A)).rejects.toMatchObject({ problem: 'permission', message: expect.stringContaining('needs your permission to read “Tune” again') });

    const gone = { ...fakeHandle(new File([], 'b.wav')), getFile: () => Promise.reject(new DOMException('A requested file could not be found', 'NotFoundError')) };
    await library.add(track(ID_B, { title: 'Gone' }), { handle: gone });
    const failure = await library.openFile(ID_B).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(LibraryFileError);
    expect(failure).toMatchObject({ problem: 'missing', message: expect.stringContaining('may have been moved, renamed or deleted') });
  });

  it('asks the browser to keep the site’s storage when the player adds their own Track', async () => {
    const manager = storage();
    const { library } = await openLibrary(new IDBFactory(), { storage: manager });
    await library.add(track(ID_B, { bundledId: 'last-train-home' }), { bundled: true });
    expect(manager.persist).not.toHaveBeenCalled();
    await library.add(track(ID_A), { file: new Blob([new Uint8Array(2)]) });
    await library.add(track(ID_B), { file: new Blob([new Uint8Array(2)]) });
    expect(manager.persist).toHaveBeenCalledTimes(1);
  });

  it('reports storage usage and whether it’s kept', async () => {
    const { library } = await openLibrary(new IDBFactory(), { storage: storage(true) });
    expect(await library.usage()).toEqual({ usedBytes: 12_400_000, quotaBytes: 2_000_000_000, persisted: true });
    const { library: bare } = await openLibrary(new IDBFactory(), { storage: null });
    expect(await bare.usage()).toEqual({ usedBytes: null, quotaBytes: null, persisted: null });
    expect(formatBytes(850_000)).toBe('850 KB');
    expect(formatBytes(12_400_000)).toBe('12.4 MB');
    expect(formatBytes(2_000_000_000)).toBe('2.0 GB');
  });

  it('removes a Track with its audio and analysis', async () => {
    const factory = new IDBFactory();
    const { library, repository } = await openLibrary(factory);
    await library.add(track(ID_A), { file: new Blob([new Uint8Array(3)]) });
    await library.analysisCache.put(ID_A, analysis(124));
    await library.remove(ID_A);
    expect(library.entries()).toEqual([]);
    expect(await repository.getOnDemand('files', ID_A)).toBeUndefined();
    expect(await repository.getOnDemand('analysis', ID_A)).toBeUndefined();
    const { library: reloaded } = await openLibrary(factory);
    expect(reloaded.entries()).toEqual([]);
    await expect(reloaded.openFile(ID_A)).rejects.toMatchObject({ problem: 'unsaved' });
  });

  it('saves edits to a Track’s Genre and Key', async () => {
    const factory = new IDBFactory();
    const { library } = await openLibrary(factory);
    await library.add(track(ID_A), { file: new Blob([]) });
    const listener = vi.fn();
    library.subscribe(listener);
    library.update(ID_A, { genre: 'Techno', genreSource: 'player', key: 'C major', keySource: 'player' });
    expect(listener).toHaveBeenCalled();
    await vi.waitFor(async () => expect((await openLibrary(factory)).library.get(ID_A)).toMatchObject({ genre: 'Techno', genreSource: 'player', key: 'C major' }));
  });

  it('doesn’t keep a Track whose audio couldn’t be saved', async () => {
    const { library, repository } = await openLibrary(new IDBFactory());
    vi.spyOn(repository, 'setOnDemand').mockRejectedValue(new DOMException('The quota has been exceeded.', 'QuotaExceededError'));
    await expect(library.add(track(ID_A), { file: new Blob([new Uint8Array(1)]) })).rejects.toThrow('quota');
    expect(library.entries()).toEqual([]);
    // Settings and progress still save: a full Library doesn't stop the rest.
    expect(repository.status()).toEqual({ kind: 'saved' });
  });

  it('ignores saved entries that aren’t Library entries', () => {
    expect(parseLibraryEntry({ trackId: 'nope' })).toBeNull();
    expect(parseLibraryEntry({ ...track(ID_A), source: 'blob', genre: 'Polka', key: '', bytes: 3, addedAt: 1 })).toMatchObject({ genre: null, genreSource: 'none', key: null, keySource: 'none' });
  });
});

describe('cached analysis in the Library (#87)', () => {
  it('saves and reads analysis by TrackId, across a reload', async () => {
    const factory = new IDBFactory();
    const { library } = await openLibrary(factory);
    await library.analysisCache.put(ID_A, analysis(128, [30]));
    const { library: reloaded } = await openLibrary(factory);
    expect(await reloaded.analysisCache.get(ID_A)).toMatchObject({ beatGrid: { bpm: 128 }, drops: [30] });
    expect(await reloaded.analysisCache.get(ID_B)).toBeNull();
  });

  it('analyses again rather than trusting analysis from an older analyser', async () => {
    const { library, repository } = await openLibrary();
    await repository.setOnDemand('analysis', ID_A, { version: ANALYSIS_VERSION - 1, analysis: analysis(128) });
    expect(await library.analysisCache.get(ID_A)).toBeNull();
  });

  it('keeps the Library’s BPM up to date with the Beat Grid', async () => {
    const { library } = await openLibrary();
    await library.add(track(ID_A, { bpm: null }), { file: new Blob([]) });
    await library.analysisCache.put(ID_A, analysis(126));
    expect(library.get(ID_A)?.bpm).toBe(126);
  });

  it('saves Drop markers edited for a Track that isn’t on a Deck', async () => {
    const { library } = await openLibrary();
    await library.analysisCache.put(ID_A, analysis(128, [10]));
    await library.saveDrops(ID_A, [64, 32]);
    expect((await library.analysis(ID_A))?.drops).toEqual([32, 64]);
    await expect(library.saveDrops(ID_B, [1])).rejects.toThrow('Load it onto a Deck first');
  });

  it('saves Music Moments edited for a Track that isn’t on a Deck, snapped to bars, and forgets them on request (#221)', async () => {
    const { library } = await openLibrary();
    // At 120 BPM from 0.1 s a bar is 2 s: bar n is at 0.1 + 2n.
    const long = { ...analysis(120, [10.1]), waveform: { ...waveform, durationSeconds: 120 } };
    await library.analysisCache.put(ID_A, long);
    await library.saveMoments(ID_A, [{ kind: 'build', seconds: 8.4 }, { kind: 'drop', seconds: 16.1 }, { kind: 'lead-in', seconds: 2 }]);
    expect(await library.analysis(ID_A)).toMatchObject({ drops: [16.1], editedMoments: [{ kind: 'lead-in', bar: 1 }, { kind: 'build', bar: 4 }] });
    await expect(library.saveMoments(ID_A, [{ kind: 'build', seconds: 8 }, { kind: 'breakdown', seconds: 8.2 }])).rejects.toThrow('only one Music Moment');
    await library.resetMoments(ID_A);
    expect(await library.analysis(ID_A)).toMatchObject({ drops: [16.1], editedMoments: null });
    await expect(library.saveMoments(ID_B, [])).rejects.toThrow('Load it onto a Deck first');
  });

  it('reads analysis saved before edited moments, and drops edited moments it can’t read', async () => {
    const { library, repository } = await openLibrary();
    await repository.setOnDemand('analysis', ID_A, { version: ANALYSIS_VERSION, analysis: analysis(128) });
    expect((await library.analysis(ID_A))?.editedMoments).toBeNull();
    await repository.setOnDemand('analysis', ID_B, { version: ANALYSIS_VERSION, analysis: { ...analysis(128), editedMoments: [{ kind: 'build', bar: 2 }, { kind: 'chorus', bar: 3 }, { kind: 'drop', bar: 4 }] } });
    expect((await library.analysis(ID_B))?.editedMoments).toEqual([{ kind: 'build', bar: 2 }]);
  });
});

/** An engine on the fake backend, with the Library as its cache, as the app wires it. */
async function libraryEngine(library: LibraryStore) {
  const backend = createFakeBackend({
    sampleRate: 48_000,
    decode: async (bytes) => {
      const { sampleRate, samples } = decodeWav(new Uint8Array(bytes));
      return { sampleRate, channels: [samples] };
    },
  });
  const inner = createInProcessAnalysisRunner();
  const runner: AnalysisRunner & { analyses: number } = {
    analyses: 0,
    analyse(input) {
      runner.analyses += 1;
      return inner.analyse(input);
    },
    trackId: (bytes) => inner.trackId!(bytes),
  };
  const engine = createEngine({ backend, analysis: runner, cache: library.analysisCache });
  const events: EngineEvent[] = [];
  engine.subscribe((event) => events.push(event));
  connectLibrary(engine, library);
  engine.send({ type: 'engine.start' });
  await vi.waitFor(() => expect(engine.getSnapshot().audio).toBe('running'));
  const waitForTrack = (fileName: string) =>
    vi.waitFor(
      () => {
        backend.advance(0.001);
        const deck = engine.getSnapshot().decks.left;
        expect(deck.track?.fileName).toBe(fileName);
        expect(deck.analysis).toBe('ready');
      },
      { timeout: 5000 },
    );
  return { engine, runner, events, waitForTrack };
}

describe('a Track loaded before reloads without re-analysis (#83)', () => {
  it('adds a loaded Track to the Library, then after a reload loads it from the Library with its saved analysis', async () => {
    const factory = new IDBFactory();
    const fixture = await loadFixture('constant-124');
    const file = new File([fixture.wav as Uint8Array<ArrayBuffer>], 'constant-124.wav', { type: 'audio/wav' });

    const first = await openLibrary(factory);
    const visit = await libraryEngine(first.library);
    loadOntoDeck(visit.engine, 'left', file, { fileName: file.name });
    await visit.waitForTrack(file.name);
    expect(visit.runner.analyses).toBe(1);
    await vi.waitFor(() => expect(first.library.entries()).toHaveLength(1));
    const [entry] = first.library.entries();
    expect(entry).toMatchObject({ source: 'blob', fileName: 'constant-124.wav', bytes: file.size });
    await vi.waitFor(() => expect(first.library.get(entry!.trackId)?.bpm).toBeCloseTo(124, 1));
    // A correction is saved with the analysis.
    visit.engine.send({ type: 'deck.addDrop', deck: 'left', seconds: 8 });

    // The page reloads: a new repository, Library and engine over the same IndexedDB.
    const second = await openLibrary(factory);
    expect(second.library.entries()).toHaveLength(1);
    const again = await libraryEngine(second.library);
    const saved = await second.library.openFile(entry!.trackId);
    loadOntoDeck(again.engine, 'left', saved, { fileName: entry!.fileName });
    await again.waitForTrack(entry!.fileName);
    expect(again.runner.analyses).toBe(0);
    const deck = again.engine.getSnapshot().decks.left;
    expect(deck.track?.trackId).toBe(entry!.trackId);
    expect(deck.beatGrid?.bpm).toBeCloseTo(124, 1);
    expect(deck.drops).toContain(8);
    expect(again.events).toContainEqual(expect.objectContaining({ type: 'TrackAnalysed', cached: true }));
    // Still one Library entry: the same Track isn't added twice.
    expect(second.library.entries()).toHaveLength(1);
  });

  it('adds bundled Tracks without their audio, files with a handle by handle, and nothing it can’t identify', async () => {
    const { library } = await openLibrary(null);
    const listeners: ((event: EngineEvent) => void)[] = [];
    const engine = {
      send: vi.fn(),
      subscribe: (listener: (event: EngineEvent) => void) => (listeners.push(listener), () => {}),
      getSnapshot: () => ({ decks: { left: { beatGrid: null }, right: { beatGrid: null } } }) as never,
    };
    connectLibrary(engine, library);
    const emit = (event: EngineEvent) => listeners.forEach((listener) => listener(event));

    loadOntoDeck(engine, 'left', new Blob([]), { fileName: 'DJ Experience – Last Train Home', bundled: { id: 'last-train-home', title: 'Last Train Home', artist: 'DJ Experience', genre: 'House', key: 'A minor', bpm: 124 } });
    emit({ type: 'TrackLoaded', deck: 'left', fileName: 'DJ Experience – Last Train Home', durationSeconds: 120, trackId: ID_A });
    const file = new File([new Uint8Array(5)], 'mine.mp3');
    loadOntoDeck(engine, 'right', file, { fileName: 'mine.mp3', handle: fakeHandle(file) });
    emit({ type: 'TrackLoaded', deck: 'right', fileName: 'mine.mp3', durationSeconds: 90, trackId: ID_B, tags: { title: null, artist: null, genre: 'Techno', key: '8A' } });
    await vi.waitFor(() => expect(library.entries()).toHaveLength(2));
    expect(library.get(ID_A)).toMatchObject({ source: 'bundled', bundledId: 'last-train-home', genre: 'House', genreSource: 'bundled', bpm: 124 });
    expect(library.get(ID_B)).toMatchObject({ source: 'handle', genre: 'Techno', genreSource: 'tag', key: 'A minor', title: null });

    // Without a TrackId (no Web Crypto), or loaded some other way, nothing is added.
    loadOntoDeck(engine, 'left', new Blob([]), { fileName: 'x.wav' });
    emit({ type: 'TrackLoaded', deck: 'left', fileName: 'x.wav', durationSeconds: 1 });
    emit({ type: 'TrackLoaded', deck: 'right', fileName: 'y.wav', durationSeconds: 1, trackId: 'c'.repeat(64) });
    await Promise.resolve();
    expect(library.entries()).toHaveLength(2);
  });
});

describe('the repository’s on-demand collections', () => {
  it('adds the Library’s stores to a database from before them, keeping its settings', async () => {
    const factory = new IDBFactory();
    const old = await new Promise<IDBDatabase>((resolve) => {
      const req = factory.open('dj-experience', 2);
      req.addEventListener('upgradeneeded', () => {
        req.result.createObjectStore('settings', { keyPath: 'key' }).put({ key: 'masterVolume', schemaVersion: 1, value: 0.3 });
        req.result.createObjectStore('progress', { keyPath: 'key' });
      });
      req.addEventListener('success', () => resolve(req.result));
    });
    old.close();
    const repository = await openRepository({ indexedDB: factory });
    expect(await repository.get('settings', 'masterVolume')).toBe(0.3);
    await repository.setOnDemand('analysis', ID_A, { x: 1 });
    expect(await repository.getOnDemand('analysis', ID_A)).toEqual({ x: 1 });
    await repository.deleteOnDemand('analysis', ID_A);
    expect(await repository.getOnDemand('analysis', ID_A)).toBeUndefined();
  });

  it('migrates an on-demand record when it is read, and leaves a newer one alone', async () => {
    const factory = new IDBFactory();
    // Versions relative to today's schema, so the test holds as real migrations are added.
    const migrations = { [SCHEMA_VERSION]: (record: { key: string; schemaVersion: number; value: unknown }) => ({ ...record, value: { migrated: record.value } }) };
    const today = await openRepository({ indexedDB: factory });
    await today.setOnDemand('files', 'a', 'old');
    const next = await openRepository({ indexedDB: factory, migrations, schemaVersion: SCHEMA_VERSION + 1 });
    expect(await next.getOnDemand('files', 'a')).toEqual({ migrated: 'old' });
    await next.setOnDemand('files', 'b', 'new');
    const back = await openRepository({ indexedDB: factory });
    expect(await back.getOnDemand('files', 'b')).toBeUndefined();
  });

  it('keeps on-demand records in memory when there is no IndexedDB', async () => {
    const repository = await openRepository({ indexedDB: null });
    await repository.setOnDemand('files', 'a', 1);
    expect(await repository.getOnDemand('files', 'a')).toBe(1);
    await repository.set('library', 'a', { x: 1 });
    await repository.delete('library', 'a');
    expect(await repository.list('library')).toEqual([]);
  });
});
