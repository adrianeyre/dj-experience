import type { Engine, EngineEvent, EngineSnapshot } from '@dj-experience/audio-engine';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';

/**
 * Mirrors the engine snapshot into React, once per animation frame, so
 * positions and rates move smoothly. The UI keeps no audio state of its own.
 *
 * With `everyFrame: false` it updates only on engine events, for UI that
 * shows discrete state: the 3D Booth reads moving values in its frame loop
 * instead of re-rendering (ADR-0005).
 */
export function useEngineSnapshot(engine: Engine, { everyFrame = true }: { everyFrame?: boolean } = {}): EngineSnapshot {
  const [snapshot, setSnapshot] = useState(() => engine.getSnapshot());
  useEffect(() => {
    let frame = 0;
    const tick = () => {
      setSnapshot(engine.getSnapshot());
      frame = requestAnimationFrame(tick);
    };
    if (everyFrame) frame = requestAnimationFrame(tick);
    const unsubscribe = engine.subscribe(() => setSnapshot(engine.getSnapshot()));
    return () => {
      cancelAnimationFrame(frame);
      unsubscribe();
    };
  }, [engine, everyFrame]);
  return snapshot;
}

/** Calls `listener` for every engine event while mounted. */
export function useEngineEvents(engine: Engine, listener: (event: EngineEvent) => void): void {
  const latest = useRef(listener);
  useLayoutEffect(() => {
    latest.current = listener;
  });
  useEffect(() => engine.subscribe((event) => latest.current(event)), [engine]);
}
