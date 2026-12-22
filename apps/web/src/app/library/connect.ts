/**
 * Puts each Track the player loads into the Library (ADR-0019). The app's
 * pickers load through `loadOntoDeck`, which remembers where the file came
 * from (a handle, a plain file or a bundled Track); when the engine says the
 * Track has loaded, with its TrackId, the Library adds it. A Track already in
 * the Library keeps its saved Genre, Key and corrections.
 */
import { normaliseKey, type AuthoredMoment, type DeckId, type Engine, type EngineEvent } from '@dj-experience/audio-engine';
import { genreFromTag, isGenre, type Genre } from '@dj-experience/game';
import { library as appLibrary, type FileHandle, type LibraryStore } from './library.ts';

/** Where a file being loaded came from. */
export interface LoadSource {
  /** The Track's name on the Deck. */
  fileName: string;
  /** The file's handle, on browsers with the File System Access API. */
  handle?: FileHandle | null;
  /** A bundled Track: kept by id, its audio downloads again. */
  bundled?: { id: string; title: string; artist: string; genre: Genre; key: string; bpm: number } | null;
  /** A bundled Track's authored Music Moments, placed on its Beat Grid in place of detected ones (ADR-0060). */
  moments?: readonly AuthoredMoment[];
}

interface Pending extends LoadSource {
  file: Blob;
}

const pending = new Map<DeckId, Pending>();

/** Loads a file onto a Deck through the command API, remembering where it came from for the Library. */
export function loadOntoDeck(engine: Pick<Engine, 'send'>, deck: DeckId, file: Blob, source: LoadSource): void {
  pending.set(deck, { ...source, file });
  engine.send({ type: 'deck.load', deck, file, fileName: source.fileName, ...(source.moments ? { moments: source.moments } : {}) });
}

/** Adds each Track to the Library as it lands on a Deck, and keeps its BPM up to date. */
export function connectLibrary(engine: Pick<Engine, 'subscribe' | 'getSnapshot'>, library: LibraryStore = appLibrary): () => void {
  return engine.subscribe((event: EngineEvent) => {
    switch (event.type) {
      case 'TrackLoadFailed': {
        if (pending.get(event.deck)?.fileName === event.fileName) pending.delete(event.deck);
        return;
      }
      case 'TrackLoaded': {
        const source = pending.get(event.deck);
        if (source?.fileName !== event.fileName) return;
        pending.delete(event.deck);
        const trackId = event.trackId;
        // Without a TrackId (no Web Crypto) the Track can't be kept; it still plays.
        if (!trackId || library.get(trackId)) return;
        const tags = event.tags;
        const tagGenre = genreFromTag(tags?.genre);
        const tagKey = normaliseKey(tags?.key);
        const bundled = source.bundled ?? null;
        const bundledGenre = bundled && isGenre(bundled.genre) ? bundled.genre : null;
        const bundledKey = bundled ? normaliseKey(bundled.key) : null;
        const grid = engine.getSnapshot().decks[event.deck].beatGrid;
        void library
          .add(
            {
              trackId,
              bundledId: bundled?.id ?? null,
              fileName: event.fileName,
              title: tags?.title ?? bundled?.title ?? null,
              artist: tags?.artist ?? bundled?.artist ?? null,
              durationSeconds: event.durationSeconds,
              bpm: grid?.bpm ?? bundled?.bpm ?? null,
              genre: tagGenre ?? bundledGenre,
              genreSource: tagGenre ? 'tag' : bundledGenre ? 'bundled' : 'none',
              genreTag: tags?.genre ?? null,
              key: tagKey ?? bundledKey,
              keySource: tagKey ? 'tag' : bundledKey ? 'bundled' : 'none',
            },
            bundled ? { bundled: true } : source.handle ? { handle: source.handle } : { file: source.file },
          )
          .catch((error: unknown) => console.warn(`“${event.fileName}” couldn't be added to the Library:`, error));
        return;
      }
      default:
        return;
    }
  });
}
