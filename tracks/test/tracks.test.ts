import { describe, expect, it } from 'vitest';
import { analyseTrack, analysisInput } from '../../packages/audio-engine/src/analysis/analyse.ts';
import { GENRES } from '../../packages/game/src/genre.ts';
import { MIN_BUNDLED_CONFIDENCE } from '../../apps/web/src/app/tracks/manifest.ts';
import { parseLine, arrange } from '../src/arrange.ts';
import { chordOn, createComposition, degreeNote, keyName, sidechainCurve, steps, voice } from '../src/compose.ts';
import { createBus, limit, peakOf, SAMPLE_RATE } from '../src/dsp.ts';
import { checkBundledTracks } from '../src/files.ts';
import { CEILING_DB, integratedLoudness, mixdown } from '../src/mixdown.ts';
import { renderTrack } from '../src/render.ts';
import { TRACK_SPECS } from '../src/specs.ts';

const lengthSeconds = (spec: (typeof TRACK_SPECS)[number]) => (spec.sections.reduce((bars, section) => bars + section.bars, 0) * 4 * 60) / spec.bpm;

describe('the bundled Track specs (#48)', () => {
  it('are about 12 Tracks of about 2 minutes each', () => {
    expect(TRACK_SPECS.length).toBeGreaterThanOrEqual(10);
    expect(TRACK_SPECS.length).toBeLessThanOrEqual(14);
    for (const spec of TRACK_SPECS) {
      expect(lengthSeconds(spec), spec.id).toBeGreaterThan(105);
      expect(lengthSeconds(spec), spec.id).toBeLessThan(135);
    }
  });

  it('spread across the fixed Genre list, each with a Key', () => {
    const genres = new Set(TRACK_SPECS.map((spec) => spec.genre));
    expect([...genres].every((genre) => (GENRES as readonly string[]).includes(genre))).toBe(true);
    expect(genres.size).toBe(GENRES.length);
    for (const spec of TRACK_SPECS) expect(keyName(spec.key)).toMatch(/^[A-G][♯♭]? (major|minor)$/);
  });

  it('have unique ids, titles and seeds', () => {
    for (const field of ['id', 'title', 'seed'] as const) expect(new Set(TRACK_SPECS.map((spec) => spec[field])).size).toBe(TRACK_SPECS.length);
  });

  it('keep every tempo inside the Beat Grid detector range (ADR-0034)', () => {
    for (const spec of TRACK_SPECS) {
      expect(spec.bpm).toBeGreaterThanOrEqual(90);
      expect(spec.bpm).toBeLessThan(180);
    }
  });
});

describe('the committed bundled Tracks', () => {
  it('match the manifest, the specs and the licence', async () => {
    expect(await checkBundledTracks()).toEqual([]);
  });
});

describe('composition helpers', () => {
  it('parses step patterns with accents and ghosts', () => {
    expect(steps('X..x o...')).toEqual([
      { step: 0, velocity: 1 },
      { step: 3, velocity: 0.78 },
      { step: 4, velocity: 0.42 },
    ]);
  });

  it('parses lines with holds and chord degrees', () => {
    expect(parseLine('r-.5o--.')).toEqual([
      { step: 0, length: 2, offset: 0, velocity: 0.8 },
      { step: 3, length: 1, offset: 4, velocity: 0.8 },
      { step: 4, length: 3, offset: 7, velocity: 0.8 },
    ]);
  });

  it('builds chords in the key and voices them smoothly', () => {
    const aMinor = { tonic: 'A', mode: 'minor' } as const;
    expect(degreeNote(aMinor, 0, 4)).toBe(69);
    expect(degreeNote(aMinor, 2, 4)).toBe(72);
    const am = chordOn(aMinor, 0);
    expect(am.pitchClasses).toEqual([9, 0, 4]);
    const first = voice(am, 64, null);
    const next = voice(chordOn(aMinor, 5), 64, first);
    // F major from A minor moves by at most two semitones per voice.
    for (const [index, note] of next.entries()) expect(Math.abs(note - first[index]!)).toBeLessThanOrEqual(2);
  });

  it('ducks after each kick and recovers', () => {
    const curve = sidechainCurve(SAMPLE_RATE, [0.25], 0.5, 0.1);
    expect(curve[Math.round(0.2 * SAMPLE_RATE)]).toBe(1);
    expect(curve[Math.round(0.255 * SAMPLE_RATE)]).toBeCloseTo(0.5, 1);
    expect(curve[Math.round(0.9 * SAMPLE_RATE)]).toBeGreaterThan(0.99);
  });
});

describe('mixdown', () => {
  it('measures loudness like BS.1770: a -20 dBFS 1 kHz tone in both channels is about -20 LUFS', () => {
    const bus = createBus(SAMPLE_RATE * 3);
    for (let i = 0; i < bus.l.length; i += 1) bus.l[i] = bus.r[i] = 0.1 * Math.sin((2 * Math.PI * 1000 * i) / SAMPLE_RATE);
    expect(integratedLoudness(bus)).toBeCloseTo(-20, 0);
  });

  it('limits peaks to the ceiling', () => {
    const bus = createBus(SAMPLE_RATE);
    for (let i = 0; i < bus.l.length; i += 1) bus.l[i] = bus.r[i] = (i % 4410 < 20 ? 3 : 0.2) * Math.sin(i / 7);
    limit(bus, 0.8);
    expect(peakOf(bus)).toBeLessThanOrEqual(0.8 + 1e-6);
  });

  it('renders the same samples every time', () => {
    const spec = TRACK_SPECS[0]!;
    const render = () => {
      const composition = createComposition({ bpm: spec.bpm, key: spec.key, seed: spec.seed, sections: [{ kind: 'drop', bars: 2 }] });
      arrange(composition, spec.style);
      return mixdown(composition, spec.mix);
    };
    const [a, b] = [render(), render()];
    expect(Buffer.from(a.l.buffer).equals(Buffer.from(b.l.buffer))).toBe(true);
    expect(peakOf(a)).toBeLessThanOrEqual(10 ** (CEILING_DB / 20) + 1e-6);
  });

  it('renders a whole Track whose Beat Grid the detector reads confidently (ADR-0034)', { timeout: 60_000 }, () => {
    const spec = TRACK_SPECS.find((candidate) => candidate.id === 'mirrorball-sunrise')!;
    const bus = renderTrack(spec);
    const grid = analyseTrack(analysisInput([bus.l, bus.r], SAMPLE_RATE)).beatGrid!;
    expect(grid.bpm).toBeCloseTo(spec.bpm, 1);
    expect(grid.firstDownbeatSeconds).toBeLessThan(0.01);
    expect(grid.confidence).toBeGreaterThanOrEqual(MIN_BUNDLED_CONFIDENCE);
  });
});
