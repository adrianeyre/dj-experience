import { listFixtures, loadFixture } from '#fixtures';
import { describe, expect, it } from 'vitest';
import { analyseTrack, analysisInput, defaultAnalyser } from '../src/analysis/analyse.ts';
import {
  beatAtOrBefore,
  beatPhase,
  beatsBetween,
  createBeatGrid,
  nearestBeat,
  phaseDifference,
  retempoBeatGrid,
  scaleBpm,
  setDownbeat,
  shiftBeatGrid,
  tapTempoBpm,
} from '../src/analysis/beat-grid.ts';
import { detectDrops } from '../src/analysis/drops.ts';
import { createInProcessAnalysisRunner, createWorkerAnalysisRunner, type AnalysisRequest, type AnalysisResponse } from '../src/analysis/runner.ts';
import { LOW_CONFIDENCE, type BeatGrid } from '../src/analysis/types.ts';
import { OVERVIEW_POINTS, summariseWaveform, WAVEFORM_POINTS_PER_SECOND, waveformBytes } from '../src/analysis/waveform.ts';

/** The accuracy thresholds from the Beat Grid accuracy spike (#30). */
const BPM_TOLERANCE = 0.1;
const DOWNBEAT_TOLERANCE_SECONDS = 0.01;

const CONSTANT = ['constant-120', 'constant-124', 'constant-128', 'constant-140', 'constant-174', 'drop-128'];
const LOW_CONFIDENCE_FIXTURES = ['drift-120-to-126', 'swing-124'];

const pointAt = (seconds: number) => Math.floor(seconds * WAVEFORM_POINTS_PER_SECOND);

/** Distance between two positions on a circle of length `period`. */
const circularDistance = (a: number, b: number, period: number) => {
  const difference = (((a - b) % period) + period) % period;
  return Math.min(difference, period - difference);
};

describe('the Beat Grid detector', () => {
  it('covers every fixture in these tests', async () => {
    expect((await listFixtures()).toSorted()).toEqual([...CONSTANT, ...LOW_CONFIDENCE_FIXTURES].toSorted());
  });

  it.each(CONSTANT)('finds the BPM and first downbeat of %s, with high confidence', async (name) => {
    const { samples, sampleRate, truth } = await loadFixture(name);
    const estimate = defaultAnalyser.detect(samples, sampleRate)!;
    expect(Math.abs(estimate.bpm - truth.bpm)).toBeLessThanOrEqual(BPM_TOLERANCE);
    const grid = createBeatGrid(estimate);
    const bar = (60 / truth.bpm) * truth.beatsPerBar;
    expect(circularDistance(grid.firstDownbeatSeconds, truth.firstDownbeatSeconds, bar)).toBeLessThanOrEqual(DOWNBEAT_TOLERANCE_SECONDS);
    expect(estimate.confidence).toBeGreaterThanOrEqual(0.8);
  });

  it.each(CONSTANT)('puts every beat of %s within 10 ms of the truth', async (name) => {
    const { samples, sampleRate, truth } = await loadFixture(name);
    const grid = createBeatGrid(defaultAnalyser.detect(samples, sampleRate)!);
    for (const time of truth.beatTimes) expect(Math.abs(nearestBeat(grid, time) - time)).toBeLessThanOrEqual(DOWNBEAT_TOLERANCE_SECONDS);
    const downbeats = beatsBetween(grid, 0, truth.durationSeconds).filter((beat) => beat.downbeat);
    for (const time of truth.downbeatTimes) expect(downbeats.some((beat) => Math.abs(beat.seconds - time) <= DOWNBEAT_TOLERANCE_SECONDS)).toBe(true);
  });

  it.each(LOW_CONFIDENCE_FIXTURES)('has low confidence for %s', async (name) => {
    const { samples, sampleRate } = await loadFixture(name);
    const estimate = defaultAnalyser.detect(samples, sampleRate)!;
    expect(estimate.confidence).toBeLessThan(LOW_CONFIDENCE);
  });

  it('is a pure function over samples', async () => {
    const { samples, sampleRate } = await loadFixture('constant-128');
    const copy = samples.slice();
    const first = defaultAnalyser.detect(samples, sampleRate);
    expect(defaultAnalyser.detect(samples, sampleRate)).toEqual(first);
    expect(samples).toEqual(copy);
  });

  it('finds the same grid at any sample rate', async () => {
    const { samples, sampleRate, truth } = await loadFixture('constant-140');
    // Upsample 2× by repeating samples, then let analysisInput average it back down.
    const doubled = new Float32Array(samples.length * 2);
    for (let i = 0; i < samples.length; i += 1) doubled[2 * i] = doubled[2 * i + 1] = samples[i]!;
    const input = analysisInput([doubled, doubled], sampleRate * 2);
    expect(input.sampleRate).toBe(sampleRate);
    const estimate = defaultAnalyser.detect(input.samples, input.sampleRate)!;
    expect(Math.abs(estimate.bpm - truth.bpm)).toBeLessThanOrEqual(BPM_TOLERANCE);
  });

  it('finds nothing in silence or a clip too short to have beats', () => {
    expect(defaultAnalyser.detect(new Float32Array(22_050 * 10), 22_050)).toBeNull();
    expect(defaultAnalyser.detect(new Float32Array(1000).fill(0.5), 22_050)).toBeNull();
  });
});

describe('analysisInput', () => {
  it('mixes channels to mono and averages down to about 22 kHz', () => {
    const left = Float32Array.from({ length: 8 }, (_, i) => i);
    const right = Float32Array.from({ length: 8 }, () => 1);
    const { samples, sampleRate } = analysisInput([left, right], 48_000);
    expect(sampleRate).toBe(24_000);
    // Left pairs average to 0.5, 2.5, 4.5 and 6.5; the right channel is 1 throughout.
    expect(Array.from(samples)).toEqual([0.75, 1.75, 2.75, 3.75]);
  });

  it('leaves 22.05 kHz mono alone', () => {
    const samples = Float32Array.from([0.1, 0.2, 0.3]);
    expect(analysisInput([samples], 22_050)).toEqual({ samples, sampleRate: 22_050 });
  });
});

describe('Drop detection', () => {
  it('marks the Drop in drop-128 on its phrase boundary', async () => {
    const { samples, sampleRate, truth } = await loadFixture('drop-128');
    const { beatGrid, drops } = analyseTrack({ samples, sampleRate });
    expect(drops).toHaveLength(truth.drops.length);
    expect(Math.abs(drops[0]! - truth.drops[0]!.time)).toBeLessThanOrEqual(DOWNBEAT_TOLERANCE_SECONDS);
    // On a 16-beat phrase boundary of the detected grid.
    const beat = Math.round((drops[0]! - beatGrid!.firstDownbeatSeconds) / (60 / beatGrid!.bpm));
    expect(beat % 16).toBe(0);
  });

  it.each(['constant-120', 'constant-128', 'constant-174', 'drift-120-to-126', 'swing-124'])('marks no Drops in %s', async (name) => {
    const { samples, sampleRate } = await loadFixture(name);
    expect(analyseTrack({ samples, sampleRate }).drops).toEqual([]);
  });

  it('snaps a jump that lands off a phrase boundary to the nearest one', () => {
    const sampleRate = 4000;
    const grid = createBeatGrid({ bpm: 120, firstDownbeatSeconds: 0, confidence: 1 });
    // 24 loud bars, then 7 quiet bars, then loud from bar 31: the nearest 16-beat boundary is bar 32.
    const bar = 2;
    const samples = new Float32Array(48 * bar * sampleRate);
    for (let i = 0; i < samples.length; i += 1) {
      const barIndex = Math.floor(i / (bar * sampleRate));
      const quiet = barIndex >= 24 && barIndex < 31;
      samples[i] = (quiet ? 0.02 : 0.8) * Math.sin((2 * Math.PI * 50 * i) / sampleRate);
    }
    expect(detectDrops(samples, sampleRate, grid)).toEqual([32 * bar]);
  });
});

describe('waveform summaries', () => {
  it('has finer and coarser levels for the scrolling view, and a fixed-size overview', async () => {
    const { samples, sampleRate, truth } = await loadFixture('drop-128');
    const waveform = summariseWaveform(samples, sampleRate);
    expect(waveform.durationSeconds).toBeCloseTo(truth.durationSeconds, 3);
    expect(waveform.levels.map((level) => level.pointsPerSecond)).toEqual([120, 60, 30, 15]);
    const finest = waveform.levels[0]!;
    expect(finest.peak.length).toBe(Math.ceil(truth.durationSeconds * WAVEFORM_POINTS_PER_SECOND));
    for (const level of [...waveform.levels, waveform.overview]) {
      expect(level.low.length).toBe(level.peak.length);
      expect(level.mid.length).toBe(level.peak.length);
      expect(level.high.length).toBe(level.peak.length);
    }
    expect(waveform.overview.peak.length).toBe(OVERVIEW_POINTS);
    expect(Math.max(...finest.peak)).toBe(255);
  });

  it('shows each kick where it is, and silence as zero', async () => {
    const { samples, sampleRate, truth } = await loadFixture('constant-128');
    const finest = summariseWaveform(samples, sampleRate).levels[0]!;
    for (const time of truth.beatTimes) {
      expect(finest.peak[pointAt(time)]).toBeGreaterThan(100);
      expect(finest.low[pointAt(time) + 1]).toBeGreaterThan(finest.high[pointAt(time) + 1]!);
    }
    // Halfway between two kicks is silent.
    expect(finest.peak[pointAt((truth.beatTimes[0]! + truth.beatTimes[1]!) / 2)]).toBe(0);
  });

  it('shows the quiet breakdown and the loud Drop in the overview', async () => {
    const { samples, sampleRate, truth } = await loadFixture('drop-128');
    const { overview } = summariseWaveform(samples, sampleRate);
    const loudest = (from: number, to: number) => {
      let largest = 0;
      for (let i = Math.floor((from / truth.durationSeconds) * OVERVIEW_POINTS); i < (to / truth.durationSeconds) * OVERVIEW_POINTS; i += 1) {
        largest = Math.max(largest, overview.low[i]!);
      }
      return largest;
    };
    const breakdown = truth.sections.find((section) => section.kind === 'breakdown')!;
    const drop = truth.sections.find((section) => section.kind === 'drop')!;
    expect(loudest(breakdown.startTime + 0.2, drop.startTime - 0.2)).toBeLessThan(loudest(drop.startTime, truth.durationSeconds) / 4);
  });

  it('is compact enough to cache per Track: well under half a megabyte for six minutes', () => {
    const sampleRate = 22_050;
    const samples = new Float32Array(6 * 60 * sampleRate);
    for (let i = 0; i < samples.length; i += 1) samples[i] = Math.sin(i / 7) * 0.5;
    const bytes = waveformBytes(summariseWaveform(samples, sampleRate));
    expect(bytes).toBeLessThan(400_000);
  });
});

describe('Beat Grid maths', () => {
  const grid: BeatGrid = createBeatGrid({ bpm: 120, firstDownbeatSeconds: 0.25, confidence: 0.9 });

  it('keeps the first downbeat within the first bar', () => {
    expect(createBeatGrid({ bpm: 120, firstDownbeatSeconds: 4.25, confidence: 1 }).firstDownbeatSeconds).toBeCloseTo(0.25, 12);
    expect(createBeatGrid({ bpm: 120, firstDownbeatSeconds: -0.25, confidence: 1 }).firstDownbeatSeconds).toBeCloseTo(1.75, 12);
  });

  it('lists the beats and downbeats in a range for the overlay', () => {
    expect(beatsBetween(grid, 0, 2.3)).toEqual([
      { seconds: 0.25, index: 0, downbeat: true },
      { seconds: 0.75, index: 1, downbeat: false },
      { seconds: 1.25, index: 2, downbeat: false },
      { seconds: 1.75, index: 3, downbeat: false },
      { seconds: 2.25, index: 4, downbeat: true },
    ]);
    expect(beatsBetween(grid, 0, 0.2)).toEqual([]);
    expect(beatsBetween(grid, 5, 1)).toEqual([]);
  });

  it('finds beat phase, the nearest beat and the beat at or before a position', () => {
    expect(beatPhase(grid, 0.5)).toBeCloseTo(0.5, 12);
    expect(nearestBeat(grid, 0.9)).toBeCloseTo(0.75, 12);
    expect(beatAtOrBefore(grid, 1.2)).toBeCloseTo(0.75, 12);
    expect(beatAtOrBefore(grid, 1.25)).toBeCloseTo(1.25, 12);
    expect(phaseDifference(0.9, 0.1)).toBeCloseTo(0.2, 12);
    expect(phaseDifference(0.1, 0.9)).toBeCloseTo(-0.2, 12);
  });

  it('shifts the grid earlier or later in small steps', () => {
    expect(shiftBeatGrid(grid, 0.005).firstDownbeatSeconds).toBeCloseTo(0.255, 12);
    expect(shiftBeatGrid(grid, -0.3).firstDownbeatSeconds).toBeCloseTo(1.95, 12);
    expect(shiftBeatGrid(grid, 0.005).edited).toBe(true);
  });

  it('sets the downbeat at a position', () => {
    const moved = setDownbeat(grid, 10.6);
    expect(moved.bpm).toBe(120);
    expect(moved.edited).toBe(true);
    expect(beatsBetween(moved, 10.5, 10.7)).toEqual([{ seconds: expect.closeTo(10.6, 9), index: expect.any(Number), downbeat: true }]);
  });

  it('halves and doubles the BPM, keeping the first downbeat', () => {
    expect(scaleBpm(grid, 2)).toMatchObject({ bpm: 240, firstDownbeatSeconds: 0.25 });
    expect(scaleBpm(grid, 0.5)).toMatchObject({ bpm: 60, firstDownbeatSeconds: 0.25 });
    expect(scaleBpm({ ...grid, bpm: 200 }, 2)).toBeNull();
  });

  it('changes the BPM around the beat nearest the playhead', () => {
    const retempoed = retempoBeatGrid(grid, 125, 30.3);
    // Beat 60 (30.25 s) stays put.
    expect(beatsBetween(retempoed, 30.2, 30.3)[0]!.seconds).toBeCloseTo(30.25, 9);
    expect(retempoed.bpm).toBe(125);
    // It's still a downbeat (beat 60 is the start of bar 16).
    expect(beatsBetween(retempoed, 30.2, 30.3)[0]!.downbeat).toBe(true);
  });

  it('works out tap tempo from at least four taps', () => {
    expect(tapTempoBpm([0, 0.5, 1])).toBeNull();
    expect(tapTempoBpm([0, 0.5, 1, 1.5])).toBe(120);
    // A sloppy tap barely moves it.
    expect(Math.abs(tapTempoBpm([0, 0.47, 1.02, 1.5, 2])! - 120)).toBeLessThan(1);
    // Taps heard at +10% speed are a slower Track.
    expect(tapTempoBpm([0, 0.5, 1, 1.5], 1.1)).toBeCloseTo(109.09, 2);
    expect(tapTempoBpm([0, 0, 0, 0])).toBeNull();
  });
});

describe('analysis runners', () => {
  it('analyses in-process after the current task', async () => {
    const { samples, sampleRate } = await loadFixture('constant-120');
    const pending = createInProcessAnalysisRunner().analyse({ samples, sampleRate });
    const result = await pending;
    expect(result.beatGrid?.bpm).toBeCloseTo(120, 6);
  });

  it('sends samples to a Worker as a transfer and matches replies to requests', async () => {
    const posted: { message: AnalysisRequest; transfer: Transferable[] }[] = [];
    const listeners: ((event: MessageEvent<AnalysisResponse>) => void)[] = [];
    const runner = createWorkerAnalysisRunner(() => ({
      postMessage: (message, transfer) => posted.push({ message, transfer }),
      addEventListener: (type: string, listener: (event: never) => void) => {
        if (type === 'message') listeners.push(listener as (event: MessageEvent<AnalysisResponse>) => void);
      },
    }));
    const first = runner.analyse({ samples: new Float32Array(4), sampleRate: 22_050 });
    const second = runner.analyse({ samples: new Float32Array(4), sampleRate: 22_050 });
    expect(posted.map((entry) => entry.message.id)).toEqual([1, 2]);
    const firstRequest = posted[0]!.message;
    expect(firstRequest.kind === 'analyse' && posted[0]!.transfer).toEqual([firstRequest.kind === 'analyse' ? firstRequest.samples.buffer : null]);
    const waveform = summariseWaveform(new Float32Array(10), 22_050);
    const reply = (data: AnalysisResponse) => listeners[0]!({ data } as unknown as MessageEvent<AnalysisResponse>);
    reply({ id: 2, ok: false, message: 'nope' });
    reply({ id: 1, ok: true, analysis: { beatGrid: null, drops: [], moments: [], waveform } });
    await expect(first).resolves.toMatchObject({ beatGrid: null, drops: [] });
    await expect(second).rejects.toThrow('nope');
  });

  it('starts the Worker once, when asked to prepare or on the first Track', () => {
    let created = 0;
    const runner = createWorkerAnalysisRunner(() => {
      created += 1;
      return { postMessage: () => {}, addEventListener: () => {} };
    });
    expect(created).toBe(0);
    runner.prepare!();
    void runner.analyse({ samples: new Float32Array(4), sampleRate: 22_050 });
    expect(created).toBe(1);
  });

  it('fails waiting requests if the Worker dies', async () => {
    let fail: (() => void) | null = null;
    const runner = createWorkerAnalysisRunner(() => ({
      postMessage: () => {},
      addEventListener: (type: string, listener: (event: never) => void) => {
        if (type === 'error') fail = listener as () => void;
      },
    }));
    const pending = runner.analyse({ samples: new Float32Array(4), sampleRate: 22_050 });
    fail!();
    await expect(pending).rejects.toThrow('The analysis Worker stopped');
  });
});
