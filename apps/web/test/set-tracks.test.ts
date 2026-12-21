import { NO_TAGS, readTags, type EngineEvent } from '@dj-experience/audio-engine';
import { taggedFixture } from '#fixtures';
import { describe, expect, it, vi } from 'vitest';
import { loadBundledTrack, BUNDLED_TRACKS, deckTrackName } from '../src/app/tracks/bundled.ts';
import { connectSetTracks, createSetTrackList } from '../src/app/set-tracks.ts';

/** The Tracks loaded for a Set, with Genre and Key from tags and the player's changes (#72). */

const tags = (genre: string | null, key: string | null) => ({ ...NO_TAGS, genre, key });

describe('the Set’s Track list', () => {
  it('maps each loaded Track’s Genre tag onto the Genre list and tidies its Key', () => {
    const list = createSetTrackList();
    list.trackLoaded('deep.mp3', tags('Deep House', 'Am'));
    list.trackLoaded('rock.mp3', tags('Rock', null));
    list.trackLoaded('bare.wav', undefined);
    expect(list.getTracks()).toEqual([
      { fileName: 'deep.mp3', trackId: null, genreTag: 'Deep House', genre: 'House', genreSource: 'tag', key: 'A minor', keySource: 'tag' },
      { fileName: 'rock.mp3', trackId: null, genreTag: 'Rock', genre: null, genreSource: 'none', key: null, keySource: 'none' },
      { fileName: 'bare.wav', trackId: null, genreTag: null, genre: null, genreSource: 'none', key: null, keySource: 'none' },
    ]);
  });

  it('reads Genre and Key from a tagged fixture end to end', () => {
    const fixture = taggedFixture('id3v23-utf16');
    const list = createSetTrackList();
    list.trackLoaded(fixture.fileName, readTags(fixture.bytes));
    expect(list.get(fixture.fileName)).toMatchObject({ genre: 'Drum & Bass', key: 'A minor' });
  });

  it('lets the player set or change a Track’s Genre and Key for the current Set', () => {
    const list = createSetTrackList();
    const listener = vi.fn();
    list.subscribe(listener);
    list.trackLoaded('a.mp3', tags('Techno', '8A'));
    list.trackLoaded('b.mp3', tags(null, null));
    list.setGenre('a.mp3', 'Trance');
    list.setKey('a.mp3', 'gbm');
    list.setGenre('b.mp3', 'Disco');
    list.setKey('b.mp3', 'C');
    expect(list.get('a.mp3')).toMatchObject({ genre: 'Trance', genreSource: 'player', key: 'F♯ minor', keySource: 'player' });
    expect(list.get('b.mp3')).toMatchObject({ genre: 'Disco', genreSource: 'player', key: 'C major' });
    list.setGenre('a.mp3', null);
    list.setKey('a.mp3', '');
    expect(list.get('a.mp3')).toMatchObject({ genre: null, genreSource: 'none', key: null, keySource: 'none' });
    expect(listener).toHaveBeenCalledTimes(8);
    // Unknown Tracks are left alone.
    list.setGenre('missing.mp3', 'House');
    expect(list.get('missing.mp3')).toBeNull();
  });

  it('starts a new Set from the Tracks on the Decks, with their tags again', () => {
    const list = createSetTrackList();
    list.trackLoaded('a.mp3', tags('Techno', 'Am'));
    list.trackLoaded('b.mp3', tags('House', null));
    list.setGenre('a.mp3', 'Disco');
    list.startSet(['a.mp3', null]);
    expect(list.getTracks()).toEqual([{ fileName: 'a.mp3', trackId: null, genreTag: 'Techno', genre: 'Techno', genreSource: 'tag', key: 'A minor', keySource: 'tag' }]);
    // A Track loaded again after leaving the list comes back with its tags.
    list.trackLoaded('b.mp3', tags('House', null));
    expect(list.get('b.mp3')?.genre).toBe('House');
  });

  it('gives the game each Deck’s Genre and every Genre loaded for the Set', () => {
    const list = createSetTrackList();
    list.trackLoaded('a.mp3', tags('Techno', null));
    list.trackLoaded('b.mp3', tags('House', null));
    list.trackLoaded('c.mp3', tags(null, null));
    const input = list.genreInput({ left: 'a.mp3', right: 'c.mp3' });
    expect(input).toEqual({ decks: { left: 'Techno', right: null }, loaded: ['House', 'Techno'] });
    // The same object until something changes, so recorded ticks share it.
    expect(list.genreInput({ left: 'a.mp3', right: 'c.mp3' })).toBe(input);
    list.setGenre('c.mp3', 'Disco');
    expect(list.genreInput({ left: 'a.mp3', right: 'c.mp3' })).toEqual({ decks: { left: 'Techno', right: 'Disco' }, loaded: ['House', 'Techno', 'Disco'] });
    // A changed Genre leaves the loaded list when no Track has it any more, so no Request can ask for it.
    list.setGenre('b.mp3', 'Techno');
    expect(list.genreInput({ left: null, right: null }).loaded).toEqual(['Techno', 'Disco']);
  });

  it('adds Tracks from the engine’s TrackLoaded events', () => {
    const list = createSetTrackList();
    const listeners: ((event: EngineEvent) => void)[] = [];
    connectSetTracks({ subscribe: (listener) => (listeners.push(listener), () => {}) }, list);
    listeners[0]!({ type: 'TrackLoaded', deck: 'left', fileName: 'x.flac', durationSeconds: 100, tags: tags('Chillout', 'Eb') });
    expect(list.get('x.flac')).toMatchObject({ genre: 'Downtempo', key: 'E♭ major' });
  });

  it('takes a bundled Track’s Genre and Key from the manifest when its file has no tags', async () => {
    const list = createSetTrackList();
    const track = BUNDLED_TRACKS[0]!;
    const sent: unknown[] = [];
    const fetchFn = (async () => new Response(new Blob([new Uint8Array(8)]))) as unknown as typeof fetch;
    await loadBundledTrack({ send: (command) => sent.push(command) }, 'left', track, { format: 'aac', base: '/', fetch: fetchFn }, list);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ type: 'deck.load', deck: 'left', fileName: deckTrackName(track) });
    list.trackLoaded(deckTrackName(track), NO_TAGS);
    expect(list.get(deckTrackName(track))).toMatchObject({ genre: track.genre, genreSource: 'bundled', keySource: 'bundled' });
  });

  it('starts a Track from the Genre and Key the player saved in the Library', () => {
    const list = createSetTrackList();
    const saved = { genre: 'Disco' as const, genreSource: 'player' as const, genreTag: 'Techno', key: 'C major', keySource: 'tag' as const };
    const listeners: ((event: EngineEvent) => void)[] = [];
    connectSetTracks({ subscribe: (listener) => (listeners.push(listener), () => {}) }, list, (trackId) => (trackId === 'a'.repeat(64) ? saved : null));
    listeners[0]!({ type: 'TrackLoaded', deck: 'left', fileName: 'renamed.mp3', durationSeconds: 100, tags: tags('Techno', 'C'), trackId: 'a'.repeat(64) });
    expect(list.get('renamed.mp3')).toMatchObject({ trackId: 'a'.repeat(64), genre: 'Disco', genreSource: 'library', key: 'C major', keySource: 'tag' });
    // A Track the Library doesn't know keeps its tags.
    listeners[0]!({ type: 'TrackLoaded', deck: 'right', fileName: 'new.mp3', durationSeconds: 100, tags: tags('House', null), trackId: 'b'.repeat(64) });
    expect(list.get('new.mp3')).toMatchObject({ genre: 'House', genreSource: 'tag' });
  });

  it('takes Library edits into the running Set, unless the player chose something else for this Set', () => {
    const list = createSetTrackList();
    list.trackLoaded('a.mp3', tags('Techno', 'Am'), 'a'.repeat(64));
    list.trackLoaded('b.mp3', tags('House', 'C'), 'b'.repeat(64));
    list.setKey('b.mp3', 'D');
    list.savedChanged('a'.repeat(64), { genre: 'Trance', genreSource: 'player', genreTag: 'Techno', key: 'A minor', keySource: 'tag' });
    list.savedChanged('b'.repeat(64), { genre: 'Disco', genreSource: 'player', genreTag: 'House', key: 'E major', keySource: 'player' });
    expect(list.get('a.mp3')).toMatchObject({ genre: 'Trance', genreSource: 'library', key: 'A minor', keySource: 'tag' });
    // The Set's own Key choice stays; the Genre takes the Library's.
    expect(list.get('b.mp3')).toMatchObject({ genre: 'Disco', genreSource: 'library', key: 'D major', keySource: 'player' });
    // A new Set goes back to what's saved, not this Set's choice.
    list.startSet(['b.mp3', null]);
    expect(list.get('b.mp3')).toMatchObject({ key: 'E major', keySource: 'library' });
  });
});
