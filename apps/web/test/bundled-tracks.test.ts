import { describe, expect, it, vi } from 'vitest';
import { GENRES } from '@dj-experience/game';
import { BUNDLED_TRACKS, deckTrackName, fetchBundledTrack, formatLength, loadBundledTrack, preferredFormat } from '../src/app/tracks/bundled.ts';
import manifestJson from '../src/app/tracks/bundled-tracks.json';
import { FORMAT_MIME, manifestProblems, MAX_FILE_BYTES, type BundledManifest } from '../src/app/tracks/manifest.ts';

const manifest = () => structuredClone(manifestJson) as unknown as BundledManifest;
const track = BUNDLED_TRACKS[0]!;

describe('the bundled Tracks manifest (#48)', () => {
  it('is valid', () => {
    expect(manifestProblems(manifestJson)).toEqual([]);
  });

  it('lists about 12 Tracks, each with a title, artist, BPM, Genre, Key, licence and attribution', () => {
    expect(BUNDLED_TRACKS.length).toBeGreaterThanOrEqual(10);
    for (const bundled of BUNDLED_TRACKS) {
      expect(bundled.title).not.toBe('');
      expect(bundled.artist).not.toBe('');
      expect(bundled.bpm).toBeGreaterThan(0);
      expect(GENRES).toContain(bundled.genre);
      expect(bundled.key).not.toBe('');
      expect(bundled.licence.spdx).toBe('MIT');
      expect(bundled.attribution).toContain(bundled.title);
    }
  });

  it('keeps each file about 2 MB and each format about 25 MB in total', () => {
    for (const format of ['opus', 'aac'] as const) {
      const total = BUNDLED_TRACKS.reduce((sum, bundled) => sum + bundled.files[format].bytes, 0);
      expect(total / 1024 / 1024).toBeGreaterThan(18);
      expect(total / 1024 / 1024).toBeLessThan(28);
      for (const bundled of BUNDLED_TRACKS) expect(bundled.files[format].bytes).toBeLessThanOrEqual(MAX_FILE_BYTES);
    }
  });

  it('rejects a Track with no licence, an unknown Genre, a file that is too big or low detector confidence', () => {
    const broken = manifest();
    const first = broken.tracks[0]! as unknown as Record<string, unknown> & BundledManifest['tracks'][number];
    delete (first as Partial<typeof first>).licence;
    broken.tracks[1]!.genre = 'Polka' as never;
    broken.tracks[2]!.files.opus.bytes = MAX_FILE_BYTES + 1;
    broken.tracks[3]!.analysis.aac.confidence = 0.2;
    const problems = manifestProblems(broken);
    expect(problems.some((problem) => problem.includes('licence'))).toBe(true);
    expect(problems.some((problem) => problem.includes('genre must be one of'))).toBe(true);
    expect(problems.some((problem) => problem.includes('MB, over'))).toBe(true);
    expect(problems.some((problem) => problem.includes('confidence'))).toBe(true);
  });
});

describe('loading a bundled Track (#49)', () => {
  it('prefers Opus where the browser is sure it can play it, else AAC', () => {
    expect(preferredFormat((mime) => (mime === FORMAT_MIME.opus ? 'probably' : 'maybe'))).toBe('opus');
    expect(preferredFormat((mime) => (mime === FORMAT_MIME.aac ? 'probably' : 'maybe'))).toBe('aac');
    expect(preferredFormat((mime) => (mime === FORMAT_MIME.aac ? 'maybe' : ''))).toBe('aac');
    expect(preferredFormat(() => '')).toBe('opus');
  });

  it('downloads the chosen format from the site and labels it with its type', async () => {
    const fetchMock = vi.fn(async () => new Response(new Uint8Array([1, 2, 3]), { status: 200, headers: { 'content-type': 'application/octet-stream' } }));
    const blob = await fetchBundledTrack(track, { format: 'aac', base: '/', fetch: fetchMock });
    expect(fetchMock).toHaveBeenCalledWith(`/${track.files.aac.path}`, {});
    expect(blob.type).toBe(FORMAT_MIME.aac);
    expect(blob.size).toBe(3);
  });

  it('says clearly when the download fails', async () => {
    const fetchMock = vi.fn(async () => new Response('missing', { status: 404 }));
    await expect(fetchBundledTrack(track, { format: 'opus', base: '/', fetch: fetchMock })).rejects.toThrow(`“${track.title}” couldn't be downloaded (HTTP 404)`);
  });

  it('loads it onto the chosen Deck through the command API, named by artist and title', async () => {
    const send = vi.fn();
    const fetchMock = vi.fn(async () => new Response(new Uint8Array([1]), { status: 200 }));
    await loadBundledTrack({ send }, 'right', track, { format: 'opus', base: '/', fetch: fetchMock });
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ type: 'deck.load', deck: 'right', fileName: deckTrackName(track), moments: track.moments }));
    // Its authored Music Moments go with it (ADR-0060).
    expect(track.moments.length).toBeGreaterThan(0);
    expect(deckTrackName(track)).toBe(`${track.artist} – ${track.title}`);
  });

  it('formats lengths as minutes and seconds', () => {
    expect(formatLength(124.9)).toBe('2:05');
    expect(formatLength(59.4)).toBe('0:59');
  });
});
