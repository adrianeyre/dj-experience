import { useEffect, useRef, useState } from 'react';
import { CAPTURE_SECONDS, captureResult, RollingFrames, type CaptureResult } from './stats.ts';

declare global {
  interface Window {
    /** The dev-only FPS overlay, so a capture can be scripted. */
    djFps?: { capture(seconds?: number): Promise<CaptureResult>; lastCapture: CaptureResult | null };
  }
}

const fps = (value: number) => (value > 0 ? value.toFixed(1) : '–');

/**
 * Dev-only FPS overlay (PRD §12.6): the current, average and 5th-percentile
 * frame rate over a rolling window, and a capture mode that records a
 * 60-second run and outputs the figures. It measures with its own animation
 * frame loop and writes the numbers straight to the DOM, so it doesn't add
 * React renders to what it measures.
 */
export function FpsOverlay() {
  const current = useRef<HTMLElement>(null);
  const average = useRef<HTMLElement>(null);
  const p5 = useRef<HTMLElement>(null);
  const recording = useRef<{ times: number[]; seconds: number; startedAt: string; resolve: (result: CaptureResult) => void } | null>(null);
  const [capturing, setCapturing] = useState<number | null>(null);
  const [result, setResult] = useState<CaptureResult | null>(null);

  useEffect(() => {
    const rolling = new RollingFrames();
    let last = performance.now();
    let lastPaint = 0;
    let frame = 0;
    const tick = (now: number) => {
      const ms = now - last;
      last = now;
      rolling.push(ms);
      const run = recording.current;
      if (run) {
        run.times.push(ms);
        if (run.times.reduce((sum, value) => sum + value, 0) >= run.seconds * 1000) {
          recording.current = null;
          const canvas = document.querySelector('canvas');
          run.resolve(
            captureResult(run.times, {
              scene: window.location.hash || '#/',
              startedAt: run.startedAt,
              userAgent: navigator.userAgent,
              devicePixelRatio: window.devicePixelRatio,
              canvas: canvas ? { width: canvas.width, height: canvas.height } : null,
            }),
          );
        }
      }
      if (now - lastPaint > 250) {
        lastPaint = now;
        const stats = rolling.stats();
        if (current.current) current.current.textContent = fps(rolling.current());
        if (average.current) average.current.textContent = fps(stats.averageFps);
        if (p5.current) p5.current.textContent = fps(stats.p5Fps);
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);

    const capture = (seconds = CAPTURE_SECONDS) =>
      new Promise<CaptureResult>((resolve) => {
        setCapturing(seconds);
        setResult(null);
        recording.current = {
          times: [],
          seconds,
          startedAt: new Date().toISOString(),
          resolve: (captured) => {
            setCapturing(null);
            setResult(captured);
            if (window.djFps) window.djFps.lastCapture = captured;
            console.info('FPS capture', JSON.stringify(captured, null, 2));
            resolve(captured);
          },
        };
      });
    window.djFps = { capture, lastCapture: null };
    return () => {
      cancelAnimationFrame(frame);
      delete window.djFps;
    };
  }, []);

  const download = () => {
    if (!result) return;
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([JSON.stringify(result, null, 2)], { type: 'application/json' }));
    link.download = `fps-capture-${result.startedAt.replaceAll(':', '-')}.json`;
    link.click();
    URL.revokeObjectURL(link.href);
  };

  return (
    <aside className="dev-fps" aria-label="FPS overlay">
      <dl>
        <dt>Now</dt>
        <dd ref={current} data-testid="fps-current">
          –
        </dd>
        <dt>Avg</dt>
        <dd ref={average} data-testid="fps-average">
          –
        </dd>
        <dt>5%</dt>
        <dd ref={p5} data-testid="fps-p5">
          –
        </dd>
      </dl>
      <button type="button" disabled={capturing !== null} onClick={() => void window.djFps?.capture()}>
        {capturing === null ? `Capture ${CAPTURE_SECONDS} s` : `Capturing ${capturing} s…`}
      </button>
      {result && (
        <div className="dev-fps-result" role="status">
          <p>
            {result.seconds.toFixed(1)} s, {result.frames} frames: avg <strong>{fps(result.averageFps)}</strong>, 5% <strong>{fps(result.p5Fps)}</strong>, min {fps(result.minFps)} fps
          </p>
          <p>
            {result.targets.reference.device} target (≥ {result.targets.reference.averageFps} avg, ≥ {result.targets.reference.p5Fps} at 5%):{' '}
            {result.targets.reference.met ? 'met' : 'missed'}
            <br />
            {result.targets.standIn.device} stand-in (≥ {result.targets.standIn.averageFps} avg): {result.targets.standIn.met ? 'met' : 'missed'}
          </p>
          <button type="button" onClick={download}>
            Download JSON
          </button>
        </div>
      )}
    </aside>
  );
}
