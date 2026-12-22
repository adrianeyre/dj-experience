import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { detectMoments } from '../../packages/audio-engine/src/analysis/moment-detector.ts';
import { authoredToSeconds, normaliseMoments, type AuthoredMoment, type MusicMomentKind } from '../../packages/audio-engine/src/analysis/moments.ts';
import { parseManifest } from '../../apps/web/src/app/tracks/manifest.ts';
import { fixtureGrid, fixtureWaveform, MOMENT_BANDS_PATH, type MomentBandsFixture } from '../src/moment-bands.ts';
import { authoredMoments } from '../src/moments.ts';
import { TRACK_SPECS, type TrackSpec } from '../src/specs.ts';

const manifest = parseManifest(JSON.parse(readFileSync(new URL('../../apps/web/src/app/tracks/bundled-tracks.json', import.meta.url), 'utf8')));
const fixture = JSON.parse(readFileSync(MOMENT_BANDS_PATH, 'utf8')) as MomentBandsFixture;
const spec = (id: string) => TRACK_SPECS.find((candidate) => candidate.id === id)!;
const dropMillis = (moments: readonly { kind: MusicMomentKind; seconds: number }[]) => moments.filter((moment) => moment.kind === 'drop').map((moment) => Math.round(moment.seconds * 1000));

describe("the bundled Tracks' authored Music Moments (#207)", () => {
  it('come from each arrangement: a Lead In as a hook comes in, the Breakdown, the Build as the riser starts, and the Drop', () => {
    // Last Train Home: 8 bars intro, 8 groove, 16 main (the Rhodes comes in), 8 breakdown (a 4-bar riser), 16 drop, 8 outro.
    expect(authoredMoments(spec('last-train-home'))).toEqual([
      { kind: 'lead-in', bar: 16 },
      { kind: 'breakdown', bar: 32 },
      { kind: 'build', bar: 36 },
      { kind: 'drop', bar: 40 },
    ]);
    // Glasswing's 16-bar breakdown builds for 8.
    expect(authoredMoments(spec('glasswing')).find((moment) => moment.kind === 'build')).toEqual({ kind: 'build', bar: 40 });
  });

  it("doesn't count a held pad as a hook, nor a `drop` section over a kick that kept playing as a Drop", () => {
    // Dusty Crates is hip-hop: its `drop` sections bring in a flute over the same groove, with no jump in energy.
    expect(authoredMoments(spec('dusty-crates'))).toEqual([
      { kind: 'lead-in', bar: 20 },
      { kind: 'lead-in', bar: 36 },
    ]);
  });

  it('calls the kick and bass coming back after a Breakdown without a Drop Bass Back', () => {
    const style = { ...spec('last-train-home').style };
    const sections: TrackSpec['sections'] = [
      { kind: 'intro', bars: 8 },
      { kind: 'breakdown', bars: 8 },
      { kind: 'main', bars: 8 },
    ];
    expect(authoredMoments({ sections, style })).toEqual([
      { kind: 'breakdown', bar: 8 },
      { kind: 'bass-back', bar: 16 },
    ]);
  });

  it('ship in the manifest, sorted and one a bar, for every Track', () => {
    for (const track of manifest.tracks) {
      expect(track.moments, track.id).toEqual(authoredMoments(spec(track.id)));
      const bars = track.moments.map((moment) => moment.bar);
      expect(bars, track.id).toEqual([...new Set(bars)].toSorted((a, b) => a - b));
    }
  });

  it("agree with the Drop markers the Drop detector finds in each Track's audio", () => {
    for (const track of fixture.tracks) {
      const grid = fixtureGrid(track);
      const authored = authoredToSeconds(grid, manifest.tracks.find((candidate) => candidate.id === track.id)!.moments);
      const timeline = normaliseMoments(authored, grid, track.drops);
      expect(dropMillis(timeline), track.id).toEqual(dropMillis(authored));
    }
  });
});

/** Matches detected moments to authored ones of the same kind within a bar, each used once. */
function score() {
  const kinds: Record<string, { found: number; missed: number; extra: number }> = {};
  const tally = (kind: string) => (kinds[kind] ??= { found: 0, missed: 0, extra: 0 });
  let milliseconds = 0;
  for (const track of fixture.tracks) {
    const grid = fixtureGrid(track);
    const waveform = fixtureWaveform(track);
    const started = performance.now();
    const detected = normaliseMoments(detectMoments(waveform, grid, track.drops), grid, track.drops);
    milliseconds = Math.max(milliseconds, performance.now() - started);
    const bar = (seconds: number) => Math.round(((seconds - grid.firstDownbeatSeconds) * grid.bpm) / 240);
    const truth: AuthoredMoment[] = manifest.tracks.find((candidate) => candidate.id === track.id)!.moments;
    const used = new Set<number>();
    for (const moment of truth) {
      const match = detected.findIndex((found, index) => !used.has(index) && found.kind === moment.kind && Math.abs(bar(found.seconds) - moment.bar) <= 1);
      if (match >= 0) {
        used.add(match);
        tally(moment.kind).found += 1;
      } else tally(moment.kind).missed += 1;
    }
    detected.forEach((found, index) => {
      if (!used.has(index)) tally(found.kind).extra += 1;
    });
  }
  const sum = (field: 'found' | 'missed' | 'extra') => Object.values(kinds).reduce((total, kind) => total + kind[field], 0);
  const found = sum('found');
  return { kinds, recall: found / (found + sum('missed')), precision: found / (found + sum('extra')), milliseconds };
}

describe('detecting Music Moments in Tracks without authored ones (#209)', () => {
  it('finds at least 80% of the bundled Tracks’ authored moments within a bar, with few false ones', () => {
    const { kinds, recall, precision } = score();
    console.info(`Music Moment detection on the bundled Tracks: recall ${(recall * 100).toFixed(1)}%, precision ${(precision * 100).toFixed(1)}%`, kinds);
    expect(recall).toBeGreaterThanOrEqual(0.8);
    expect(precision).toBeGreaterThanOrEqual(0.9);
    // Breakdowns and Drops, the moments the crowd's biggest reactions hang on, are all found.
    expect(kinds['breakdown']).toMatchObject({ missed: 0, extra: 0 });
    expect(kinds['drop']).toMatchObject({ missed: 0, extra: 0 });
  });

  it('adds next to nothing to analysis: it reads the Waveform already made, never the samples', () => {
    // Analysing a bundled Track takes about 80–120 ms; detection reads its summary in about a millisecond.
    expect(score().milliseconds).toBeLessThan(20);
  });
});
