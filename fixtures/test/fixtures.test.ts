import { readFile, stat } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { decodeFixtureFile, renderFixtureFiles } from '../src/files.ts';
import { FIXTURES_DIR, listFixtures, loadFixture } from '../src/index.ts';
import { FIXTURE_SPECS } from '../src/specs.ts';
import { decodeWav, encodeWav } from '../src/wav.ts';

/** Anything quieter than about three 16-bit steps counts as silence. */
const SILENCE = 1e-4;
const MIN_GAP_SECONDS = 0.005;

/**
 * Finds every sound in the clip: the first non-silent sample after at least
 * 5 ms of silence. Fixture sounds start at full level on their exact sample.
 */
function detectOnsets(samples: Float32Array, sampleRate: number): number[] {
  const minGap = Math.round(MIN_GAP_SECONDS * sampleRate);
  const onsets: number[] = [];
  let silentRun = minGap;
  for (let i = 0; i < samples.length; i++) {
    if (Math.abs(samples[i]!) < SILENCE) {
      silentRun++;
    } else {
      if (silentRun >= minGap) onsets.push(i / sampleRate);
      silentRun = 0;
    }
  }
  return onsets;
}

function rms(samples: Float32Array, sampleRate: number, from: number, to: number): number {
  const start = Math.round(from * sampleRate);
  const end = Math.round(to * sampleRate);
  let sum = 0;
  for (let i = start; i < end; i++) sum += samples[i]! ** 2;
  return Math.sqrt(sum / (end - start));
}

const names = FIXTURE_SPECS.map((spec) => spec.name);

describe('synthetic audio fixtures', () => {
  it('includes the required tempos and variants', async () => {
    const committed = await listFixtures();
    expect(committed).toEqual([...names].toSorted());

    const truths = await Promise.all(committed.map(async (name) => (await loadFixture(name)).truth));
    const constantBpms = truths.filter((t) => t.tempo.kind === 'constant' && t.swing === null && t.drops.length === 0).map((t) => t.bpm);
    expect(constantBpms).toEqual(expect.arrayContaining([120, 124, 128, 140, 174]));
    expect(truths.some((t) => t.tempo.kind === 'drift')).toBe(true);
    expect(truths.some((t) => t.swing !== null && t.swing > 0.5)).toBe(true);
    expect(truths.some((t) => t.drops.length > 0 && t.sections.some((s) => s.kind === 'breakdown'))).toBe(true);
  });

  describe.each(names)('%s', (name) => {
    it('has sidecar beat times that match the sounds in the audio', async () => {
      const { truth, samples, sampleRate } = await loadFixture(name);
      const tolerance = 1.5 / sampleRate;
      const onsets = detectOnsets(samples, sampleRate);
      const expected = [...truth.beatTimes, ...truth.offbeatTimes].toSorted((a, b) => a - b);

      expect(truth.beatTimes.length).toBeGreaterThan(0);
      expect(onsets).toHaveLength(expected.length);
      onsets.forEach((onset, i) => {
        expect(Math.abs(onset - expected[i]!)).toBeLessThanOrEqual(tolerance);
      });
      // Every beat itself is audible at its exact time.
      for (const beat of truth.beatTimes) {
        expect(onsets.some((onset) => Math.abs(onset - beat) <= tolerance)).toBe(true);
      }
    });

    it('has a consistent sidecar', async () => {
      const { truth, samples, sampleRate } = await loadFixture(name);
      expect(sampleRate).toBe(truth.sampleRate);
      expect(samples.length).toBe(Math.round(truth.durationSeconds * sampleRate));
      expect(truth.beatTimes[0]).toBe(truth.firstDownbeatSeconds);
      expect(truth.downbeatTimes).toEqual(truth.beatTimes.filter((_, i) => i % truth.beatsPerBar === 0));

      const intervals = truth.beatTimes.slice(1).map((time, i) => time - truth.beatTimes[i]!);
      if (truth.tempo.kind === 'constant') {
        for (const interval of intervals) expect(interval).toBeCloseTo(60 / truth.tempo.bpm, 6);
      } else {
        expect(intervals[0]).toBeCloseTo(60 / truth.tempo.startBpm, 6);
        expect(intervals.at(-1)!).toBeLessThan(intervals[0]!);
      }
    });

    it('regenerates to exactly the committed content', async () => {
      const spec = FIXTURE_SPECS.find((s) => s.name === name)!;
      for (const { file, content } of renderFixtureFiles(spec)) {
        const committed = decodeFixtureFile(file, await readFile(`${FIXTURES_DIR}${file}`));
        expect(Buffer.compare(committed, content), `${file} differs; run pnpm fixtures:generate`).toBe(0);
      }
    });

    it('is small', async () => {
      const { truth } = await loadFixture(name);
      expect((await stat(`${FIXTURES_DIR}${truth.file}`)).size).toBeLessThan(200 * 1024);
    });
  });

  it('places swung offbeats two thirds of the way through the beat', async () => {
    const { truth } = await loadFixture('swing-124');
    truth.offbeatTimes.forEach((offbeat, i) => {
      const beat = truth.beatTimes[i]!;
      const next = truth.beatTimes[i + 1]!;
      expect((offbeat - beat) / (next - beat)).toBeCloseTo(2 / 3, 6);
    });
  });

  it('has a quiet breakdown followed by a loud Drop', async () => {
    const { truth, samples, sampleRate } = await loadFixture('drop-128');
    const [main, breakdown, drop] = truth.sections;
    expect(truth.drops).toEqual([{ time: drop!.startTime, beat: drop!.fromBeat }]);

    const level = (index: number) => {
      const section = truth.sections[index]!;
      const end = truth.sections[index + 1]?.startTime ?? truth.durationSeconds;
      return rms(samples, sampleRate, section.startTime, end);
    };
    expect(main && breakdown && drop).toBeTruthy();
    expect(level(1)).toBeLessThan(level(0) / 5);
    expect(level(2)).toBeGreaterThan(level(1) * 10);
    expect(level(2)).toBeGreaterThan(level(0));
  });
});

describe('WAV codec', () => {
  it('round-trips 16-bit mono PCM', () => {
    const samples = Float32Array.from([0, 0.5, -0.5, 1, -1]);
    const decoded = decodeWav(encodeWav(samples, 8000));
    expect(decoded.sampleRate).toBe(8000);
    expect(decoded.channels).toBe(1);
    decoded.samples.forEach((value, i) => expect(value).toBeCloseTo(samples[i]!, 4));
  });
});
