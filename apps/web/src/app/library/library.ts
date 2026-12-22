/**
 * The Library (PRD §5, ADR-0018, ADR-0019, ADR-0043): the Tracks the player
 * has loaded before, kept on this device by TrackId with their analysis, so a
 * Track reloads fast and without being analysed again.
 *
 * - The list of Tracks (title, Genre, Key, BPM and where the audio is) is the
 *   `library` collection, read into memory before the app first renders.
 * - Each Track's audio is in the `files` collection, read only when it loads:
 *   a `FileSystemFileHandle` where the browser has the File System Access API
 *   (Chromium; the player re-grants permission after a reload), the file's
 *   Blob elsewhere. Bundled Tracks keep no audio: they download again.
 * - Each Track's analysis (Beat Grid, Drops, Music Moments, Waveform, with
 *   the player's corrections and edited moments) is in the `analysis` collection, which the engine reads
 *   through `analysisCache` before analysing a Track.
 *
 * Nothing leaves the device (ADR-0017).
 */
import { ANALYSIS_VERSION, checkEditedTimeline, isAuthoredMoment, isMusicMomentKind, isTrackId, type AnalysisCache, type MusicMoment, type TrackAnalysis, type TrackId } from '@dj-experience/audio-engine';
import { isGenre, type Genre } from '@dj-experience/game';
import { useSyncExternalStore } from 'react';
import type { AppRepository } from '../storage/repository.ts';

/** Where a Track's Genre or Key came from: its file's tag, the bundled manifest, the player, or nowhere. */
export type LibraryDetailSource = 'tag' | 'bundled' | 'player' | 'none';

/** Where a Library Track's audio is kept. */
export type LibrarySource = 'handle' | 'blob' | 'bundled';

export interface LibraryEntry {
  trackId: TrackId;
  source: LibrarySource;
  /** The bundled Track's id in its manifest, for a bundled Track. */
  bundledId: string | null;
  /** The Track's name on a Deck: its file name, or "Artist – Title" for a bundled Track. */
  fileName: string;
  title: string | null;
  artist: string | null;
  durationSeconds: number;
  /** The Beat Grid's BPM, once analysed. */
  bpm: number | null;
  genre: Genre | null;
  genreSource: LibraryDetailSource;
  /** The Genre tag's text as the file has it. */
  genreTag: string | null;
  key: string | null;
  keySource: LibraryDetailSource;
  /** The audio file's size in bytes (0 for a bundled Track, which keeps no audio). */
  bytes: number;
  /** When it was added, in milliseconds since 1970. */
  addedAt: number;
}

/** The parts of a `FileSystemFileHandle` the Library uses; the permission methods are Chromium's. */
export interface FileHandle {
  readonly kind: 'file';
  readonly name: string;
  getFile(): Promise<File>;
  queryPermission?(descriptor: { mode: 'read' }): Promise<PermissionState>;
  requestPermission?(descriptor: { mode: 'read' }): Promise<PermissionState>;
}

/**
 * A saved file: a handle on Chromium, the Blob elsewhere. Where the browser
 * won't store a Blob (WebKit's private browsing), the file's bytes instead.
 */
type FileRecord = { handle: FileHandle } | { blob: Blob } | { bytes: ArrayBuffer; type: string };

/** What the analysis collection holds for each Track. */
interface AnalysisRecord {
  version: number;
  analysis: TrackAnalysis;
}

/** Why a Library Track's audio couldn't be opened. */
export type LibraryFileProblem = 'permission' | 'missing' | 'unsaved';

export class LibraryFileError extends Error {
  readonly problem: LibraryFileProblem;
  constructor(problem: LibraryFileProblem, message: string) {
    super(message);
    this.name = 'LibraryFileError';
    this.problem = problem;
  }
}

/** How much the browser lets the site store, and whether it keeps it (ADR-0019). */
export interface StorageUsage {
  usedBytes: number | null;
  quotaBytes: number | null;
  /** True when the browser has agreed not to clear the site's storage when space runs low. */
  persisted: boolean | null;
}

/** The parts of `navigator.storage` the Library uses. Any of it may be missing. */
export interface StorageManagerLike {
  persist?(): Promise<boolean>;
  persisted?(): Promise<boolean>;
  estimate?(): Promise<{ usage?: number; quota?: number }>;
}

export type NewLibraryTrack = Omit<LibraryEntry, 'addedAt' | 'source' | 'bytes'>;

/** Edits the player can make to a Library Track. */
export type LibraryChanges = Partial<Pick<LibraryEntry, 'genre' | 'genreSource' | 'key' | 'keySource' | 'bpm' | 'title' | 'artist'>>;

export interface LibraryStore {
  /** Every Track in the Library, most recently added first. */
  entries(): readonly LibraryEntry[];
  get(trackId: TrackId): LibraryEntry | null;
  subscribe(listener: () => void): () => void;
  /** Reads the Library's list from the repository, then saves every change to it. */
  load(repository: AppRepository): Promise<void>;
  /**
   * Adds a Track with its audio: a file handle where there is one, else the
   * file itself; nothing for a bundled Track. Asks the browser to keep the
   * site's storage (`navigator.storage.persist()`).
   */
  add(track: NewLibraryTrack, audio: { handle: FileHandle } | { file: Blob } | { bundled: true }): Promise<void>;
  /** Changes a Track's details, such as its Genre or Key. */
  update(trackId: TrackId, changes: LibraryChanges): void;
  /** Removes a Track, its audio and its analysis. */
  remove(trackId: TrackId): Promise<void>;
  /**
   * The Track's audio, to load onto a Deck. For a handle, asks the player to
   * re-grant permission if the browser needs it, so call it from a click.
   */
  openFile(trackId: TrackId): Promise<File | Blob>;
  /** Whether a handle can be read without asking: 'granted', 'prompt' or 'denied'; null for a Blob or bundled Track. */
  permission(trackId: TrackId): Promise<PermissionState | null>;
  /** The Track's cached analysis, or null if it hasn't been analysed. */
  analysis(trackId: TrackId): Promise<TrackAnalysis | null>;
  /** Saves new Drop markers for a Track that isn't on a Deck. */
  saveDrops(trackId: TrackId, drops: readonly number[]): Promise<void>;
  /**
   * Saves a Music Moment timeline the player edited for a Track that isn't on
   * a Deck (#221): its Drops become the Drop markers, and the other moments
   * snap to bar lines and are used in place of authored or detected ones.
   */
  saveMoments(trackId: TrackId, moments: readonly MusicMoment[]): Promise<void>;
  /** Forgets the player's edited Music Moments for a Track that isn't on a Deck, going back to its own. */
  resetMoments(trackId: TrackId): Promise<void>;
  /** Where the engine reads and saves analysis by TrackId (ADR-0018). */
  readonly analysisCache: AnalysisCache;
  /** How much is stored, and whether the browser keeps it. */
  usage(): Promise<StorageUsage>;
}

export interface LibraryOptions {
  /** `navigator.storage` by default. */
  storage?: StorageManagerLike | null;
  now?: () => number;
}

const SOURCES: readonly LibrarySource[] = ['handle', 'blob', 'bundled'];
const DETAIL_SOURCES: readonly LibraryDetailSource[] = ['tag', 'bundled', 'player', 'none'];
const textOrNull = (value: unknown) => (typeof value === 'string' && value.trim() !== '' ? value : null);
const finiteOrNull = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : null);

/** A saved Genre or Key source, or 'none' when there's no Genre or Key. */
const detailSource = (field: unknown, detail: unknown): LibraryDetailSource =>
  detail !== null && DETAIL_SOURCES.includes(field as LibraryDetailSource) ? (field as LibraryDetailSource) : 'none';

/** Reads one saved Library entry, or null if it isn't one. */
export function parseLibraryEntry(value: unknown): LibraryEntry | null {
  if (typeof value !== 'object' || value === null) return null;
  const raw = value as Record<string, unknown>;
  if (!isTrackId(raw['trackId']) || !SOURCES.includes(raw['source'] as LibrarySource) || typeof raw['fileName'] !== 'string') return null;
  const genre = isGenre(raw['genre']) ? raw['genre'] : null;
  const key = textOrNull(raw['key']);
  return {
    trackId: raw['trackId'],
    source: raw['source'] as LibrarySource,
    bundledId: textOrNull(raw['bundledId']),
    fileName: raw['fileName'],
    title: textOrNull(raw['title']),
    artist: textOrNull(raw['artist']),
    durationSeconds: finiteOrNull(raw['durationSeconds']) ?? 0,
    bpm: finiteOrNull(raw['bpm']),
    genre,
    genreSource: detailSource(raw['genreSource'], genre),
    genreTag: textOrNull(raw['genreTag']),
    key,
    keySource: detailSource(raw['keySource'], key),
    bytes: finiteOrNull(raw['bytes']) ?? 0,
    addedAt: finiteOrNull(raw['addedAt']) ?? 0,
  };
}

/** Reads a cached analysis record, or null if it's from an older analysis or isn't one. */
function parseAnalysisRecord(value: unknown): TrackAnalysis | null {
  if (typeof value !== 'object' || value === null) return null;
  const record = value as Partial<AnalysisRecord>;
  if (record.version !== ANALYSIS_VERSION || typeof record.analysis !== 'object' || record.analysis === null) return null;
  const { beatGrid, drops, moments, editedMoments, waveform } = record.analysis;
  if (!Array.isArray(drops) || !Array.isArray(moments) || typeof waveform !== 'object' || waveform === null || !Array.isArray(waveform.levels)) return null;
  // Music Moments (ADR-0060) a newer app may know more kinds of are kept only if this one knows them.
  return {
    beatGrid: beatGrid ?? null,
    drops,
    moments: moments.filter((moment) => isMusicMomentKind(moment.kind) && Number.isFinite(moment.seconds)),
    // The player's own moments (#221); none saved before them, or by an app that didn't have them.
    editedMoments: Array.isArray(editedMoments) ? editedMoments.filter((moment) => isAuthoredMoment(moment) && moment.kind !== 'drop') : null,
    waveform,
  };
}

function defaultStorage(): StorageManagerLike | null {
  return typeof navigator !== 'undefined' ? (navigator.storage ?? null) : null;
}

const describe = (error: unknown) => (error instanceof Error ? error.message : String(error));

export function createLibraryStore({ storage = defaultStorage(), now = Date.now }: LibraryOptions = {}): LibraryStore {
  let entries: LibraryEntry[] = [];
  let repository: AppRepository | null = null;
  // Reads and writes wait until the repository has been opened and the list read.
  const { promise: ready, resolve: markReady } = Promise.withResolvers<void>();
  let persistAsked = false;
  const listeners = new Set<() => void>();

  const change = (next: LibraryEntry[]) => {
    entries = next.toSorted((a, b) => b.addedAt - a.addedAt);
    for (const listener of listeners) listener();
  };
  const save = (entry: LibraryEntry) => void repository?.set('library', entry.trackId, { ...entry });
  const fileRecord = async (trackId: TrackId): Promise<FileRecord | null> => {
    await ready;
    const record = (await repository?.getOnDemand('files', trackId)) as FileRecord | undefined;
    return record && ('handle' in record || 'blob' in record || 'bytes' in record) ? record : null;
  };
  /** Stores the file's Blob; if the browser won't take a Blob, stores its bytes. */
  const saveFile = async (trackId: TrackId, file: Blob) => {
    try {
      await repository?.setOnDemand('files', trackId, { blob: file } satisfies FileRecord);
    } catch {
      await repository?.setOnDemand('files', trackId, { bytes: await file.arrayBuffer(), type: file.type } satisfies FileRecord);
    }
  };
  const requestPersistence = () => {
    if (persistAsked || !storage?.persist) return;
    persistAsked = true;
    // The browser may say no; the Library still works, it just might be cleared when space runs low.
    void storage.persist().catch(() => false);
  };

  const analysisCache: AnalysisCache = {
    async get(trackId) {
      await ready;
      try {
        return parseAnalysisRecord(await repository?.getOnDemand('analysis', trackId));
      } catch {
        return null;
      }
    },
    async put(trackId, analysis) {
      await ready;
      const record: AnalysisRecord = { version: ANALYSIS_VERSION, analysis: { beatGrid: analysis.beatGrid, drops: [...analysis.drops], moments: analysis.moments.map((moment) => ({ ...moment })), editedMoments: analysis.editedMoments ? analysis.editedMoments.map((moment) => ({ ...moment })) : null, waveform: analysis.waveform } };
      await repository?.setOnDemand('analysis', trackId, record);
      const entry = entries.find((candidate) => candidate.trackId === trackId);
      const bpm = analysis.beatGrid?.bpm ?? null;
      if (entry && entry.bpm !== bpm) store.update(trackId, { bpm });
    },
  };

  const store: LibraryStore = {
    entries: () => entries,
    get: (trackId) => entries.find((entry) => entry.trackId === trackId) ?? null,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    async load(from) {
      const loaded: LibraryEntry[] = [];
      for (const { value } of await from.list('library')) {
        const entry = parseLibraryEntry(value);
        if (entry) loaded.push(entry);
      }
      repository = from;
      change(loaded);
      markReady();
    },
    async add(track, audio) {
      await ready;
      const source: LibrarySource = 'handle' in audio ? 'handle' : 'file' in audio ? 'blob' : 'bundled';
      const entry: LibraryEntry = { ...track, source, bytes: 'file' in audio ? audio.file.size : 0, addedAt: now() };
      if (source !== 'bundled') requestPersistence();
      // The entry is listed at once, so analysis finishing meanwhile can fill in its BPM.
      change([...entries.filter((existing) => existing.trackId !== track.trackId), entry]);
      try {
        if ('handle' in audio) await repository?.setOnDemand('files', track.trackId, { handle: audio.handle } satisfies FileRecord);
        else if ('file' in audio) await saveFile(track.trackId, audio.file);
      } catch (error) {
        // Without its audio (a full disk, say) the Track can't come back, so it isn't kept.
        change(entries.filter((existing) => existing.trackId !== track.trackId));
        throw error;
      }
      save(store.get(track.trackId) ?? entry);
    },
    update(trackId, changes) {
      const entry = entries.find((candidate) => candidate.trackId === trackId);
      if (!entry) return;
      const next = { ...entry, ...changes };
      change(entries.map((candidate) => (candidate.trackId === trackId ? next : candidate)));
      save(next);
    },
    async remove(trackId) {
      await ready;
      change(entries.filter((entry) => entry.trackId !== trackId));
      await repository?.delete('library', trackId);
      await repository?.deleteOnDemand('files', trackId).catch(() => {});
      await repository?.deleteOnDemand('analysis', trackId).catch(() => {});
    },
    async openFile(trackId) {
      const entry = store.get(trackId);
      const name = entry?.title ?? entry?.fileName ?? 'This Track';
      const record = await fileRecord(trackId).catch(() => null);
      if (!record) throw new LibraryFileError('unsaved', `“${name}” isn't saved in this browser any more. Choose the file again to add it back.`);
      if ('blob' in record) return record.blob;
      if ('bytes' in record) return new Blob([record.bytes], { type: record.type });
      const { handle } = record;
      if (handle.queryPermission && (await handle.queryPermission({ mode: 'read' })) !== 'granted') {
        // The browser forgets the permission when the page reloads: ask the player to grant it again.
        const answer = handle.requestPermission ? await handle.requestPermission({ mode: 'read' }).catch(() => 'denied' as const) : 'denied';
        if (answer !== 'granted') throw new LibraryFileError('permission', `DJ Experience needs your permission to read “${name}” again. Press Load and allow it.`);
      }
      try {
        return await handle.getFile();
      } catch (error) {
        throw new LibraryFileError('missing', `“${name}” couldn't be read. It may have been moved, renamed or deleted (${describe(error)}). Remove it from the Library or choose the file again.`);
      }
    },
    async permission(trackId) {
      const record = await fileRecord(trackId).catch(() => null);
      if (!record || !('handle' in record)) return null;
      try {
        return (await record.handle.queryPermission?.({ mode: 'read' })) ?? 'granted';
      } catch {
        return 'prompt';
      }
    },
    analysis: (trackId) => analysisCache.get(trackId),
    async saveDrops(trackId, drops) {
      const analysis = await analysisCache.get(trackId);
      if (!analysis) throw new Error('This Track has no saved analysis yet. Load it onto a Deck first.');
      await analysisCache.put(trackId, { ...analysis, drops: [...drops].toSorted((a, b) => a - b) });
    },
    async saveMoments(trackId, moments) {
      const analysis = await analysisCache.get(trackId);
      if (!analysis) throw new Error('This Track has no saved analysis yet. Load it onto a Deck first.');
      const checked = checkEditedTimeline(moments, analysis.beatGrid, analysis.waveform.durationSeconds);
      if ('problem' in checked) throw new Error(checked.problem);
      await analysisCache.put(trackId, { ...analysis, drops: checked.drops, editedMoments: checked.edited });
    },
    async resetMoments(trackId) {
      const analysis = await analysisCache.get(trackId);
      if (analysis?.editedMoments) await analysisCache.put(trackId, { ...analysis, editedMoments: null });
    },
    analysisCache,
    async usage() {
      const [estimate, persisted] = await Promise.all([storage?.estimate?.().catch(() => null) ?? null, storage?.persisted?.().catch(() => null) ?? null]);
      return { usedBytes: estimate?.usage ?? null, quotaBytes: estimate?.quota ?? null, persisted };
    },
  };
  return store;
}

/** The app's Library. */
export const library: LibraryStore = createLibraryStore();

declare global {
  interface Window {
    /** The Library, for the browser tests and debugging in the console. */
    djLibrary?: LibraryStore;
  }
}

// Not in the unit tests, which run without a window.
if (typeof window !== 'undefined') window.djLibrary = library;

export function useLibrary(store: LibraryStore = library): readonly LibraryEntry[] {
  return useSyncExternalStore(store.subscribe, store.entries, store.entries);
}

/** A size in bytes for people: "850 KB", "12.4 MB", "1.2 GB". */
export function formatBytes(bytes: number): string {
  if (bytes < 1000 * 1000) return `${Math.max(1, Math.round(bytes / 1000))} KB`;
  if (bytes < 1000 * 1000 * 1000) return `${(bytes / 1000 / 1000).toFixed(1)} MB`;
  return `${(bytes / 1000 / 1000 / 1000).toFixed(1)} GB`;
}
