import { readTags } from '@dj-experience/audio-engine';
import { taggedFixtures } from '#fixtures';
import { describe, expect, it } from 'vitest';
import { GENRES, genreFromTag, uniqueGenres, type Genre } from '../src/genre.ts';

describe('genreFromTag maps tags onto the fixed Genre list (ADR-0021)', () => {
  it('maps every Genre name to itself', () => {
    for (const genre of GENRES) expect(genreFromTag(genre)).toBe(genre);
  });

  it.each<[string, Genre]>([
    ['house', 'House'],
    ['Deep House', 'House'],
    ['Progressive House', 'House'],
    ['Euro-House', 'House'],
    ['Tech-House', 'Tech House'],
    ['Minimal Techno', 'Techno'],
    ['Euro-Techno', 'Techno'],
    ['Psytrance', 'Trance'],
    ['Goa', 'Trance'],
    ['Drum and Bass', 'Drum & Bass'],
    ['DnB', 'Drum & Bass'],
    ['Jungle', 'Drum & Bass'],
    ['Breaks', 'Breakbeat'],
    ['Big Beat', 'Breakbeat'],
    ['2-Step', 'UK Garage'],
    ['Speed Garage', 'UK Garage'],
    ['Nu-Disco', 'Disco'],
    ['Hip Hop', 'Hip-Hop'],
    ['Rap', 'Hip-Hop'],
    ['Chillout', 'Downtempo'],
    ['Trip-Hop', 'Downtempo'],
    ['Lounge', 'Downtempo'],
  ])('maps %s to %s', (tag, genre) => {
    expect(genreFromTag(tag)).toBe(genre);
  });

  it('takes the first value that maps from a tag with several', () => {
    expect(genreFromTag('Electronic; Deep House')).toBe('House');
    expect(genreFromTag('Hip-Hop/Rap')).toBe('Hip-Hop');
    expect(genreFromTag('Pop, Disco')).toBe('Disco');
  });

  it('gives no Genre for a missing tag or one that names no Genre on the list', () => {
    expect(genreFromTag(null)).toBeNull();
    expect(genreFromTag(undefined)).toBeNull();
    expect(genreFromTag('')).toBeNull();
    for (const tag of ['Rock', 'Pop', 'Electronic', 'Dance', 'Polka', 'Garage Rock', 'Punk Rock', 'Other']) expect(genreFromTag(tag)).toBeNull();
  });

  it('maps the Genre tags on the tagged fixtures', () => {
    const expected: Record<string, Genre | null> = {
      'id3v24-techno': 'Techno',
      'id3v24-multi': 'House',
      'id3v23-numbered': 'Trance',
      'id3v23-utf16': 'Drum & Bass',
      'id3v23-unsync': 'UK Garage',
      'id3v22-house': 'House',
      'id3v1-disco': 'Disco',
      'ogg-vorbis-hiphop': 'Hip-Hop',
      'ogg-opus-dnb': 'Drum & Bass',
      'flac-downtempo': 'Downtempo',
      'flac-no-genre': null,
      'wav-id3-tech-house': 'Tech House',
      'wav-id3-unmapped': null,
    };
    for (const fixture of taggedFixtures()) {
      expect([fixture.name, genreFromTag(readTags(fixture.bytes).genre)]).toEqual([fixture.name, expected[fixture.name]]);
    }
  });
});

describe('uniqueGenres', () => {
  it('keeps each Genre once, in the list order, and drops anything else', () => {
    expect(uniqueGenres(['Techno', null, 'House', 'Techno', undefined])).toEqual(['House', 'Techno']);
  });
});
