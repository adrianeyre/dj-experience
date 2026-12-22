import { StrictMode, useEffect, useState, type ComponentType } from 'react';
import { createRoot } from 'react-dom/client';
import HeroMix from './HeroMix.tsx';
import KeysTile from './KeysTile.tsx';
import LibraryTile from './LibraryTile.tsx';
import RecordTile from './RecordTile.tsx';

/**
 * The info page's Stageshow demos (ADR-0059). They load as one chunk after
 * the page has loaded, so the page itself stays as light as ever; each one
 * mounts into the `[data-demo]` slot the HTML reserves at its final size.
 */
const DEMOS: Record<string, ComponentType> = {
  hero: HeroMix,
  library: LibraryTile,
  keys: KeysTile,
  record: RecordTile,
};

/**
 * A demo with a Replay button in the page: pressing it remounts the demo at
 * its start (references/kit.md, Explicit replay).
 */
function Replayable({ Demo, onReplay }: { Demo: ComponentType; onReplay: (replay: () => void) => () => void }) {
  const [run, setRun] = useState(0);
  useEffect(() => onReplay(() => setRun((n) => n + 1)), [onReplay]);
  return <Demo key={run} />;
}

/**
 * Wires a demo's Replay button, which is in the HTML already: shown once
 * there's a demo to replay, and hidden under reduced motion, where the demo
 * is a still.
 */
function replayButton(button: HTMLButtonElement | null): (replay: () => void) => () => void {
  return (replay) => {
    if (!button) return () => {};
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    const show = () => {
      button.hidden = reduced.matches;
    };
    show();
    reduced.addEventListener('change', show);
    button.addEventListener('click', replay);
    return () => {
      reduced.removeEventListener('change', show);
      button.removeEventListener('click', replay);
      button.hidden = true;
    };
  };
}

export function mountDemos(root: ParentNode = document): void {
  for (const slot of root.querySelectorAll<HTMLElement>('[data-demo]')) {
    const name = slot.dataset['demo'] ?? '';
    const Demo = DEMOS[name];
    if (!Demo || slot.dataset['mounted']) continue;
    slot.dataset['mounted'] = 'true';
    const onReplay = replayButton(document.querySelector<HTMLButtonElement>(`[data-replay="${name}"]`));
    createRoot(slot).render(
      <StrictMode>
        <Replayable Demo={Demo} onReplay={onReplay} />
      </StrictMode>,
    );
  }
}
