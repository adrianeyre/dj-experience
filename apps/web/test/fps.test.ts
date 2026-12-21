import { describe, expect, it } from 'vitest';
import { captureResult, frameStats, RollingFrames } from '../src/app/dev/fps/stats.ts';

const details = { scene: 'Booth', startedAt: '2026-12-18T00:00:00.000Z', userAgent: 'test', devicePixelRatio: 2, canvas: null };

describe('FPS figures', () => {
  it('averages frames over elapsed time', () => {
    const stats = frameStats(Array.from({ length: 120 }, () => 1000 / 60));
    expect(stats.frames).toBe(120);
    expect(stats.seconds).toBeCloseTo(2, 9);
    expect(stats.averageFps).toBeCloseTo(60, 9);
    expect(stats.p5Fps).toBeCloseTo(60, 9);
    expect(stats.minFps).toBeCloseTo(60, 9);
  });

  it('takes the 5th percentile from the slowest 5% of frames', () => {
    // 95 frames at 10 ms (100 fps) and 5 at 40 ms (25 fps).
    const times = [...Array.from({ length: 95 }, () => 10), ...Array.from({ length: 5 }, () => 40)];
    const stats = frameStats(times);
    expect(stats.p5Fps).toBeCloseTo(100, 9);
    expect(stats.minFps).toBeCloseTo(25, 9);
    // One more slow frame pushes the 95th-percentile frame time into the slow ones.
    expect(frameStats([...times.slice(1), 40]).p5Fps).toBeCloseTo(25, 9);
    expect(stats.averageFps).toBeCloseTo(100 / 1.15, 6);
  });

  it('ignores nonsense frame times and copes with none', () => {
    expect(frameStats([]).averageFps).toBe(0);
    expect(frameStats([Number.NaN, -1, 0, 20]).frames).toBe(1);
  });

  it('keeps a rolling window of frames', () => {
    const rolling = new RollingFrames(1);
    for (let i = 0; i < 100; i += 1) rolling.push(50);
    rolling.push(10);
    expect(rolling.current()).toBe(100);
    const stats = rolling.stats();
    expect(stats.seconds).toBeLessThanOrEqual(1);
    expect(stats.frames).toBe(20);
  });

  it('checks a capture against the PRD §12.6 targets', () => {
    const smooth = captureResult(Array.from({ length: 7200 }, () => 1000 / 120), details);
    expect(smooth.seconds).toBeCloseTo(60, 6);
    expect(smooth.targets.reference.met).toBe(true);
    expect(smooth.targets.standIn.met).toBe(true);

    const stuttery = captureResult([...Array.from({ length: 900 }, () => 1000 / 70), ...Array.from({ length: 100 }, () => 1000 / 30)], details);
    expect(stuttery.targets.reference).toMatchObject({ averageFps: 60, p5Fps: 45, met: false });
    expect(stuttery.targets.standIn.met).toBe(false);
  });
});
