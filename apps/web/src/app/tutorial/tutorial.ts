/**
 * The Tutorial in the app (PRD §8.5, #82): when a Tutorial Set starts, it sets
 * the Booth up through the command API, then checks the current step against
 * the engine snapshot and the game snapshot on every game tick (the steps
 * themselves are in `@dj-experience/game`). "Show me" sends a step's own
 * commands; "Load it for me" loads the step's bundled Track through the same
 * command API the Track picker uses.
 */
import { advanceTutorial, startTutorial, TUTORIAL_STEPS, tutorialSetup, type TutorialSnapshot } from '@dj-experience/game';
import { useSyncExternalStore } from 'react';
import { engine } from '../engine.ts';
import { game } from '../game.ts';
import { TUTORIAL_LOADS, TUTORIAL_TRACKS } from './tracks.ts';

export interface TutorialStore {
  /** The running Tutorial, or null when the Set isn't a Tutorial Set. */
  get(): TutorialSnapshot | null;
  subscribe(listener: () => void): () => void;
  /** Does the current step for the player through the command API. Resolves when the commands are sent (or the Track has loaded). */
  showMe(): Promise<void>;
}

let tutorial: TutorialSnapshot | null = null;
let seed: number | null = null;
const listeners = new Set<() => void>();
const notify = () => {
  for (const listener of listeners) listener();
};

/** Starts the Tutorial when a Tutorial Set starts, and drops it when another Set starts. */
function followSet(): void {
  const { phase, mode } = game.getSet();
  const snapshot = game.getSnapshot();
  if (phase !== 'playing' || mode !== 'tutorial') {
    if (phase === 'playing' && tutorial) {
      tutorial = null;
      seed = null;
      notify();
    }
    return;
  }
  if (snapshot && snapshot.seed !== seed) {
    // A new Tutorial Set: set the Booth up, then start at the first step.
    seed = snapshot.seed;
    for (const command of tutorialSetup(engine.getSnapshot())) engine.send(command);
    tutorial = startTutorial(snapshot);
    notify();
  }
}

game.subscribeSet(followSet);
// This module can load after a Tutorial Set has started.
followSet();

game.subscribe(() => {
  const snapshot = game.getSnapshot();
  if (!tutorial || !snapshot || game.getSet().phase !== 'playing' || game.getSet().mode !== 'tutorial') return;
  const next = advanceTutorial(tutorial, { engine: engine.getSnapshot(), game: snapshot }, TUTORIAL_TRACKS, 1 / 20);
  if (next !== tutorial && (next.step !== tutorial.step || next.finished !== tutorial.finished || next.memory.eqCut !== tutorial.memory.eqCut)) {
    tutorial = next;
    notify();
  } else {
    tutorial = next;
  }
});

export const tutorialStore: TutorialStore = {
  get: () => tutorial,
  subscribe(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  async showMe() {
    const step = tutorial && !tutorial.finished ? TUTORIAL_STEPS[tutorial.step] : null;
    if (!step) return;
    const load = TUTORIAL_LOADS[step.id];
    if (load) {
      // The bundled Tracks' manifest loads only when it's needed.
      const { BUNDLED_TRACKS, browserFormat, loadBundledTrack } = await import('../tracks/bundled.ts');
      const track = BUNDLED_TRACKS.find((candidate) => candidate.id === load.track.id);
      if (!track) throw new Error(`The Tutorial's Track "${load.track.title}" isn't bundled`);
      await loadBundledTrack(engine, load.deck, track, { format: browserFormat(), base: import.meta.env.BASE_URL });
      return;
    }
    for (const command of step.assist({ engine: engine.getSnapshot(), game: game.getSnapshot() }) ?? []) engine.send(command);
  },
};

declare global {
  interface Window {
    /** The running Tutorial, for the browser tests. */
    djTutorial?: TutorialStore;
  }
}
window.djTutorial = tutorialStore;

export function useTutorial(): TutorialSnapshot | null {
  return useSyncExternalStore(tutorialStore.subscribe, tutorialStore.get, tutorialStore.get);
}
