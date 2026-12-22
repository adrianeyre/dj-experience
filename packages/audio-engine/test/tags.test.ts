import { readFile } from 'node:fs/promises';
import { taggedFixtures } from '#fixtures';
import { describe, expect, it } from 'vitest';
import { id3Genre, normaliseKey, NO_TAGS, readTags } from '../src/tags.ts';

describe('readTags on tagged fixtures', () => {
  for (const fixture of taggedFixtures()) {
    it(`reads the Genre and Key from ${fixture.fileName} (${fixture.format})`, () => {
      const tags = readTags(fixture.bytes);
      expect(tags.genre).toBe(fixture.expected.genre);
      expect(tags.key).toBe(fixture.expected.key);
      if (fixture.tags.title) expect(tags.title).toBe(fixture.tags.title);
    });
  }

  it('reads the title and artist too', () => {
    const fixture = taggedFixtures().find((candidate) => candidate.name === 'wav-id3-tech-house')!;
    expect(readTags(fixture.bytes)).toEqual({ title: 'Tagged Click', artist: 'DJ Experience', genre: 'Tech House', key: 'A minor' });
  });

  it('reads the OpusTags ffmpeg wrote into a real bundled Track', async () => {
    const bytes = new Uint8Array(await readFile(new URL('../../../apps/web/public/tracks/last-train-home.opus', import.meta.url)));
    expect(readTags(bytes)).toEqual({ title: 'Last Train Home', artist: 'DJ Experience', genre: 'House', key: 'A minor' });
  });
});

describe('readTags on files with no usable tags', () => {
  it('gives no tags for an untagged WAV, empty bytes or junk', () => {
    expect(readTags(new Uint8Array(0))).toEqual(NO_TAGS);
    expect(readTags(new Uint8Array([1, 2, 3, 4, 5]))).toEqual(NO_TAGS);
    const riff = new Uint8Array(44);
    riff.set([0x52, 0x49, 0x46, 0x46], 0);
    riff.set([0x57, 0x41, 0x56, 0x45], 8);
    expect(readTags(riff)).toEqual(NO_TAGS);
  });

  it('never throws on a truncated tag', () => {
    for (const fixture of taggedFixtures()) {
      for (const length of [4, 11, 20, 40, Math.floor(fixture.bytes.length / 2)]) {
        expect(() => readTags(fixture.bytes.subarray(0, length))).not.toThrow();
      }
    }
  });
});

describe('id3Genre', () => {
  it('turns numbered genres into names', () => {
    expect(id3Genre('(18)')).toBe('Techno');
    expect(id3Genre('18')).toBe('Techno');
    expect(id3Genre('(35)House')).toBe('House');
    expect(id3Genre('(127)')).toBe('Drum & Bass');
    expect(id3Genre('(189)')).toBe('Dubstep');
  });

  it('keeps text, and drops remix and cover markers', () => {
    expect(id3Genre('Deep House')).toBe('Deep House');
    expect(id3Genre('(RX)')).toBe('');
    expect(id3Genre('(CR)Disco')).toBe('Disco');
    expect(id3Genre('((Bracketed)')).toBe('(Bracketed)');
    expect(id3Genre('(250)')).toBe('');
  });
});

describe('normaliseKey', () => {
  it.each([
    ['Am', 'A minor'],
    ['A minor', 'A minor'],
    ['a min', 'A minor'],
    ['F#m', 'F♯ minor'],
    ['Gbm', 'F♯ minor'],
    ['Eb', 'E♭ major'],
    ['C', 'C major'],
    ['8A', 'A minor'],
    ['8B', 'C major'],
    ['5A', 'C minor'],
    ['12B', 'E major'],
  ])('reads %s as %s', (raw, expected) => {
    expect(normaliseKey(raw)).toBe(expected);
  });

  it('gives no Key for an empty tag or ID3 off-key', () => {
    expect(normaliseKey('')).toBeNull();
    expect(normaliseKey(null)).toBeNull();
    expect(normaliseKey('o')).toBeNull();
  });

  it('shows anything else as written', () => {
    expect(normaliseKey('Dorian-ish')).toBe('Dorian-ish');
  });
});
