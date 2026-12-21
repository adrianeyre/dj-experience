/**
 * Frame-rate figures for the dev-only FPS overlay, measured against the
 * performance target in PRD §12.6. Pure, so they are unit-tested.
 */

/** Seconds of frames the live figures cover. */
export const ROLLING_WINDOW_SECONDS = 5;
/** How long a capture runs. */
export const CAPTURE_SECONDS = 60;

/** PRD §12.6: on the reference device (an M1 MacBook Air) and the M5 Max stand-in. */
export const PERFORMANCE_TARGETS = {
  reference: { device: 'M1 MacBook Air', averageFps: 60, p5Fps: 45 },
  standIn: { device: 'MacBook Pro (M5 Max)', averageFps: 120 },
} as const;

export interface FrameStats {
  frames: number;
  seconds: number;
  /** Frames per second over the whole window: frames ÷ elapsed time. */
  averageFps: number;
  /**
   * The 5th-percentile frame rate: 95% of frames were at least this fast. It
   * is the frame rate of the 95th-percentile frame time.
   */
  p5Fps: number;
  minFps: number;
}

const EMPTY: FrameStats = { frames: 0, seconds: 0, averageFps: 0, p5Fps: 0, minFps: 0 };

/** Nearest-rank percentile of already-sorted values. */
function percentile(sorted: readonly number[], fraction: number): number {
  const rank = Math.max(1, Math.ceil(fraction * sorted.length));
  return sorted[Math.min(sorted.length, rank) - 1]!;
}

/** Figures for a run of frame times, in milliseconds. */
export function frameStats(frameTimesMs: readonly number[]): FrameStats {
  const times = frameTimesMs.filter((ms) => Number.isFinite(ms) && ms > 0);
  if (times.length === 0) return EMPTY;
  const totalMs = times.reduce((sum, ms) => sum + ms, 0);
  const sorted = times.toSorted((a, b) => a - b);
  return {
    frames: times.length,
    seconds: totalMs / 1000,
    averageFps: (times.length * 1000) / totalMs,
    p5Fps: 1000 / percentile(sorted, 0.95),
    minFps: 1000 / sorted.at(-1)!,
  };
}

/** Keeps the last few seconds of frame times. */
export class RollingFrames {
  private readonly times: number[] = [];
  private total = 0;
  private readonly windowSeconds: number;

  constructor(windowSeconds = ROLLING_WINDOW_SECONDS) {
    this.windowSeconds = windowSeconds;
  }

  push(frameMs: number): void {
    if (!(frameMs > 0) || !Number.isFinite(frameMs)) return;
    this.times.push(frameMs);
    this.total += frameMs;
    while (this.total > this.windowSeconds * 1000 && this.times.length > 1) this.total -= this.times.shift()!;
  }

  /** The latest frame's rate. */
  current(): number {
    const last = this.times.at(-1);
    return last ? 1000 / last : 0;
  }

  stats(): FrameStats {
    return frameStats(this.times);
  }
}

export interface CaptureResult extends FrameStats {
  scene: string;
  startedAt: string;
  userAgent: string;
  devicePixelRatio: number;
  canvas: { width: number; height: number } | null;
  targets: {
    reference: { device: string; averageFps: number; p5Fps: number; met: boolean };
    standIn: { device: string; averageFps: number; met: boolean };
  };
}

/** At or above a target, allowing for rounding in the averages. */
const meets = (value: number, target: number) => value >= target - 1e-6;

export function captureResult(frameTimesMs: readonly number[], details: Pick<CaptureResult, 'scene' | 'startedAt' | 'userAgent' | 'devicePixelRatio' | 'canvas'>): CaptureResult {
  const stats = frameStats(frameTimesMs);
  const { reference, standIn } = PERFORMANCE_TARGETS;
  return {
    ...details,
    ...stats,
    targets: {
      reference: { ...reference, met: meets(stats.averageFps, reference.averageFps) && meets(stats.p5Fps, reference.p5Fps) },
      standIn: { ...standIn, met: meets(stats.averageFps, standIn.averageFps) },
    },
  };
}
