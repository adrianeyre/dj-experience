import { describe, expect, it } from 'vitest';
import { browse, camelotPosition, checkDrops, formatBpm, matchesSearch, type BrowseRow } from '../src/app/library/browse.ts';

/** Library browser (#89): search and sort by BPM, Key and Genre. */

const row = (title: string, bpm: number | null, key: string | null, genre: string | null, artist: string | null = null): BrowseRow => ({ title, artist, bpm, key, genre });

const rows = [
  row('Night Bus', 128, 'C major', 'Techno', 'DJ Experience'),
  row('Last Train Home', 124, 'A minor', 'House', 'DJ Experience'),
  row('aurora', 140, 'E minor', 'Trance'),
  row('Untagged', null, null, null),
  row('Odd Key', 122, 'Atonal', 'House'),
];

describe('searching the Track picker', () => {
  it('matches every word against title, artist, Genre, Key and BPM, ignoring case', () => {
    expect(browse(rows, 'train', 'title').map((r) => r.title)).toEqual(['Last Train Home']);
    expect(browse(rows, 'HOUSE', 'title').map((r) => r.title)).toEqual(['Last Train Home', 'Odd Key']);
    expect(browse(rows, 'experience techno', 'title').map((r) => r.title)).toEqual(['Night Bus']);
    expect(browse(rows, 'a minor', 'title').map((r) => r.title)).toEqual(['Last Train Home']);
    // A Key, however it's written, finds Tracks in that Key.
    expect(browse(rows, '8A', 'title').map((r) => r.title)).toEqual(['Last Train Home']);
    expect(browse(rows, 'Em', 'title').map((r) => r.title)).toEqual(['aurora']);
    // A bare letter is the start of a title, not a Key.
    expect(browse(rows, 'd', 'title').map((r) => r.title)).toEqual(['Last Train Home', 'Night Bus', 'Odd Key', 'Untagged']);
    expect(browse(rows, '140', 'title').map((r) => r.title)).toEqual(['aurora']);
    expect(matchesSearch(rows[0]!, '   ')).toBe(true);
    expect(browse(rows, 'polka', 'title')).toEqual([]);
  });
});

describe('sorting the Track picker', () => {
  it('sorts by title, ignoring case', () => {
    expect(browse(rows, '', 'title').map((r) => r.title)).toEqual(['aurora', 'Last Train Home', 'Night Bus', 'Odd Key', 'Untagged']);
  });

  it('sorts by BPM, slowest first, with unknown BPMs last', () => {
    expect(browse(rows, '', 'bpm').map((r) => r.bpm)).toEqual([122, 124, 128, 140, null]);
  });

  it('sorts by Key round the Camelot wheel, with other text and no Key last', () => {
    expect(browse(rows, '', 'key').map((r) => r.key)).toEqual(['A minor', 'C major', 'E minor', 'Atonal', null]);
  });

  it('sorts by Genre, then title, with no Genre last', () => {
    expect(browse(rows, '', 'genre').map((r) => r.title)).toEqual(['Last Train Home', 'Odd Key', 'Night Bus', 'aurora', 'Untagged']);
  });
});

describe('the Camelot wheel', () => {
  it('places each Key on the wheel, however it is written', () => {
    expect(camelotPosition('A minor')).toBe(8);
    expect(camelotPosition('Am')).toBe(8);
    expect(camelotPosition('C major')).toBe(8.5);
    expect(camelotPosition('E minor')).toBe(9);
    expect(camelotPosition('G')).toBe(9.5);
    expect(camelotPosition('D minor')).toBe(7);
    expect(camelotPosition('F major')).toBe(7.5);
    expect(camelotPosition('A♭ minor')).toBe(1);
    expect(camelotPosition('B major')).toBe(1.5);
    expect(camelotPosition('12B')).toBe(12.5);
    expect(camelotPosition('Atonal')).toBeNull();
    expect(camelotPosition(null)).toBeNull();
  });
});

describe('editing Drop markers', () => {
  it('sorts valid Drops and refuses ones off the Track, unreadable or on top of each other', () => {
    expect(checkDrops(['64', '32.5'], 120)).toEqual({ drops: [32.5, 64] });
    expect(checkDrops([], 120)).toEqual({ drops: [] });
    expect(checkDrops(['', '3'], 120)).toEqual({ problem: 'Drop 1 must be a number of seconds from the start.' });
    expect(checkDrops(['-1'], 120)).toMatchObject({ problem: expect.stringContaining('Drop 1') });
    expect(checkDrops(['130'], 120)).toEqual({ problem: 'Drop 1 is after the end of the Track (2:00).' });
    expect(checkDrops(['10', '10.01'], 120)).toEqual({ problem: 'Two Drops are in the same place.' });
  });

  it('shows BPMs as players read them', () => {
    expect(formatBpm(124)).toBe('124');
    expect(formatBpm(123.96)).toBe('124');
    expect(formatBpm(127.84)).toBe('127.8');
    expect(formatBpm(null)).toBe('–');
  });
});
