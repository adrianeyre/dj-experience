/**
 * The Tracks loaded for the current Set, with each one's Genre and Key
 * (PRD §5, ADR-0021). Genre and Key come from the file's tags when it loads
 * (the bundled Tracks' manifest for a bundled Track), or from the Library
 * when the player saved them there (ADR-0019), and the player can set or
 * change either for the current Set. A new Set starts from the Tracks on the
 * Decks, with their saved Genre and Key again: changes here last for one Set.
 *
 * The game reads it every tick (`genreInput`): each Deck's Track's Genre for
 * Venue Genre fit and Requests, and every loaded Genre so Requests can always
 * be met. A Track is known by its name on the Deck, as the game knows it.
 *
 * The list itself is plain data and functions, unit-tested without an engine;
 * `connectSetTracks` wires one to the engine's events.
 */
import { DECK_IDS, normaliseKey, type DeckId, type EngineEvent, type TrackTags } from '@dj-experience/audio-engine';
import { genreFromTag, isGenre, uniqueGenres, type GameGenreInput, type Genre } from '@dj-experience/game';

/** Where a Track's Genre or Key came from: its file's tag, the bundled manifest, the player's Library, the player for this Set, or nowhere. */
export type DetailSource = 'tag' | 'bundled' | 'library' | 'player' | 'none';

/** A Track's Genre and Key as the Library has them. A `player` source there means the player saved it. */
export interface SavedDetails {
  genre: Genre | null;
  genreSource: 'tag' | 'bundled' | 'player' | 'none';
  genreTag: string | null;
  key: string | null;
  keySource: 'tag' | 'bundled' | 'player' | 'none';
}

export interface SetTrack {
  /** The Track's name on the Deck. */
  fileName: string;
  /** The Track's TrackId (ADR-0018), when the browser could work it out. */
  trackId: string | null;
  /** The Genre tag's text as the file has it, for showing what was mapped. */
  genreTag: string | null;
  genre: Genre | null;
  genreSource: DetailSource;
  key: string | null;
  keySource: DetailSource;
}

interface Original {
  genreTag: string | null;
  genre: Genre | null;
  genreSource: DetailSource;
  key: string | null;
  keySource: DetailSource;
}

export interface SetTrackList {
  /** Every Track loaded for the Set, in the order they were loaded. */
  getTracks(): readonly SetTrack[];
  get(fileName: string): SetTrack | null;
  subscribe(listener: () => void): () => void;
  /** What the bundled manifest says about a Track that's about to load. */
  hint(fileName: string, details: { genre: Genre | null; key: string | null }): void;
  /** A Track finished loading onto a Deck, with its file's tags, and what the Library has saved for it. */
  trackLoaded(fileName: string, tags: TrackTags | undefined, trackId?: string | null, saved?: SavedDetails | null): void;
  /** The player saved a Track's Genre or Key in the Library: it applies unless they chose another for this Set. */
  savedChanged(trackId: string, saved: SavedDetails): void;
  /** The player sets or clears a Track's Genre for this Set. */
  setGenre(fileName: string, genre: Genre | null): void;
  /** The player sets or clears a Track's Key for this Set. */
  setKey(fileName: string, key: string | null): void;
  /** A new Set: only the Tracks on the Decks stay, with their tags' Genre and Key again. */
  startSet(onDecks: readonly (string | null)[]): void;
  /** The game's Genre input for a tick, from the Tracks on each Deck. */
  genreInput(decks: Record<DeckId, string | null>): GameGenreInput;
}

export function createSetTrackList(): SetTrackList {
  const originals = new Map<string, Original>();
  const hints = new Map<string, { genre: Genre | null; key: string | null }>();
  let tracks: SetTrack[] = [];
  const listeners = new Set<() => void>();
  let genreCache: { tracks: SetTrack[]; decks: string; input: GameGenreInput } | null = null;

  const change = (next: SetTrack[]) => {
    tracks = next;
    for (const listener of listeners) listener();
  };
  const update = (fileName: string, changes: Partial<SetTrack>) => {
    change(tracks.map((track) => (track.fileName === fileName ? { ...track, ...changes } : track)));
  };

  return {
    getTracks: () => tracks,
    get: (fileName) => tracks.find((track) => track.fileName === fileName) ?? null,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    hint(fileName, details) {
      hints.set(fileName, { genre: isGenre(details.genre) ? details.genre : null, key: normaliseKey(details.key) });
    },
    trackLoaded(fileName, tags, trackId = null, saved = null) {
      if (tracks.some((track) => track.fileName === fileName)) return;
      const hint = hints.get(fileName);
      const tagGenre = genreFromTag(tags?.genre);
      const tagKey = normaliseKey(tags?.key);
      const fromTags: Original = {
        genreTag: tags?.genre ?? null,
        genre: tagGenre ?? hint?.genre ?? null,
        genreSource: tagGenre ? 'tag' : hint?.genre ? 'bundled' : 'none',
        key: tagKey ?? hint?.key ?? null,
        keySource: tagKey ? 'tag' : hint?.key ? 'bundled' : 'none',
      };
      const original = saved ? withSaved(fromTags, saved) : fromTags;
      originals.set(fileName, original);
      change([...tracks, { fileName, trackId, ...original }]);
    },
    savedChanged(trackId, saved) {
      const matching = tracks.filter((track) => track.trackId === trackId);
      if (matching.length === 0) return;
      for (const track of matching) originals.set(track.fileName, withSaved(originals.get(track.fileName)!, saved));
      change(
        tracks.map((track) => {
          if (track.trackId !== trackId) return track;
          const original = originals.get(track.fileName)!;
          // A choice made for this Set wins over the Library until the Set ends.
          return {
            ...track,
            ...(track.genreSource === 'player' ? {} : { genre: original.genre, genreSource: original.genreSource, genreTag: original.genreTag }),
            ...(track.keySource === 'player' ? {} : { key: original.key, keySource: original.keySource }),
          };
        }),
      );
    },
    setGenre(fileName, genre) {
      if (!tracks.some((track) => track.fileName === fileName)) return;
      update(fileName, { genre: isGenre(genre) ? genre : null, genreSource: isGenre(genre) ? 'player' : 'none' });
    },
    setKey(fileName, key) {
      if (!tracks.some((track) => track.fileName === fileName)) return;
      const tidy = normaliseKey(key);
      update(fileName, { key: tidy, keySource: tidy ? 'player' : 'none' });
    },
    startSet(onDecks) {
      const keep = new Set(onDecks.filter((name): name is string => name !== null));
      change(tracks.filter((track) => keep.has(track.fileName)).map((track) => ({ fileName: track.fileName, trackId: track.trackId, ...originals.get(track.fileName)! })));
    },
    genreInput(decks) {
      const deckKey = `${decks.left ?? ''}\u0000${decks.right ?? ''}`;
      if (genreCache && genreCache.tracks === tracks && genreCache.decks === deckKey) return genreCache.input;
      const genreOf = (fileName: string | null) => (fileName ? (tracks.find((track) => track.fileName === fileName)?.genre ?? null) : null);
      const input: GameGenreInput = {
        decks: Object.fromEntries(DECK_IDS.map((deck) => [deck, genreOf(decks[deck])])) as Record<DeckId, Genre | null>,
        loaded: uniqueGenres(tracks.map((track) => track.genre)),
      };
      genreCache = { tracks, decks: deckKey, input };
      return input;
    },
  };
}

/** A Track's details with what the Library has saved over them. */
function withSaved(original: Original, saved: SavedDetails): Original {
  const source = (from: SavedDetails['genreSource']): DetailSource => (from === 'player' ? 'library' : from);
  return { genreTag: saved.genreTag ?? original.genreTag, genre: saved.genre, genreSource: source(saved.genreSource), key: saved.key, keySource: source(saved.keySource) };
}

/** The app's list for the running Set. */
export const setTracks: SetTrackList = createSetTrackList();

/** Where the list finds what the Library has saved for a Track. The Library sets it when the app starts. */
let savedLookup: (trackId: string) => SavedDetails | null = () => null;

export function lookUpSavedDetailsWith(lookup: (trackId: string) => SavedDetails | null): void {
  savedLookup = lookup;
}

/** Adds each Track to the list as it finishes loading onto a Deck. */
export function connectSetTracks(
  engine: { subscribe(listener: (event: EngineEvent) => void): () => void },
  list: SetTrackList = setTracks,
  saved: (trackId: string) => SavedDetails | null = (trackId) => savedLookup(trackId),
): () => void {
  return engine.subscribe((event) => {
    if (event.type === 'TrackLoaded') list.trackLoaded(event.fileName, event.tags, event.trackId ?? null, event.trackId ? saved(event.trackId) : null);
  });
}

/** What the HUD says about where a Genre or Key came from. */
export const SOURCE_LABELS: Record<DetailSource, string> = {
  tag: 'from the file’s tag',
  bundled: 'from the bundled Track',
  library: 'saved in your Library',
  player: 'your choice for this Set',
  none: 'not set',
};
