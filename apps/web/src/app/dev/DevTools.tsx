import { useEffect, useState } from 'react';
import { useSetState } from '../game.ts';
import { progressStore } from '../progress/progress.ts';
import { setSetup } from '../set-setup.ts';
import { EngineDebugPanel } from './debug-panel/EngineDebugPanel.tsx';
import { FpsOverlay } from './fps/FpsOverlay.tsx';

/** Keys that toggle the dev tools. */
export const DEBUG_PANEL_KEY = 'Backquote';
export const FPS_OVERLAY_KEY = 'F8';
/** Matched on the character, not the key, as ~ is on a different key on UK and US keyboards. */
export const UNLOCK_ALL_KEY = '~';

const isTyping = (target: EventTarget | null) => target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));

declare global {
  interface Window {
    /** Set once the lazily loaded dev tools are listening for their keys, for the browser tests. */
    djDevTools?: { ready: true };
  }
}

/**
 * Dev-only tools, left out of production builds entirely (see `App.tsx`):
 * - ` opens the Engine Debug Panel: build, audio, analysis and game state, and the Phase 1 controls;
 * - F8 shows the FPS overlay;
 * - ~ on the home screen ("Start the night") unlocks everything, and pressed again locks what was locked
 *   before. The override is never saved, so a reload locks everything again too.
 */
export default function DevTools({ onHomeScreen }: { onHomeScreen: boolean }) {
  const [panel, setPanel] = useState(false);
  const [fps, setFps] = useState(false);
  const { phase } = useSetState();
  const home = onHomeScreen && phase === 'menu';
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.repeat || isTyping(event.target)) return;
      if (event.key === UNLOCK_ALL_KEY) {
        if (!home) return;
        event.preventDefault();
        const on = !progressStore.unlockAll();
        progressStore.setUnlockAll(on);
        // A pick that's locked again goes back to the starting gear or Venue.
        setSetup.update({});
        setNotice(on ? 'Everything unlocked. Press ~ to lock it again.' : 'Locks restored.');
      } else if (event.code === DEBUG_PANEL_KEY && !event.shiftKey) {
        event.preventDefault();
        setPanel((open) => !open);
      } else if (event.code === FPS_OVERLAY_KEY) {
        event.preventDefault();
        setFps((open) => !open);
      }
    };
    window.addEventListener('keydown', onKey);
    window.djDevTools = { ready: true };
    return () => {
      window.removeEventListener('keydown', onKey);
      delete window.djDevTools;
    };
  }, [home]);

  useEffect(() => {
    if (notice === null) return;
    const timer = window.setTimeout(() => setNotice(null), 2500);
    return () => window.clearTimeout(timer);
  }, [notice]);

  return (
    <>
      <p className="dev-toast" role="status" aria-label="Dev tools">
        {notice}
      </p>
      {panel && <EngineDebugPanel onClose={() => setPanel(false)} />}
      {fps && <FpsOverlay />}
    </>
  );
}
