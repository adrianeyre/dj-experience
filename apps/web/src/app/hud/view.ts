/**
 * How the player sees game mode: with or without the HUD (every bit of text
 * and every button over the 3D Booth), and full screen or not. Hiding the HUD
 * leaves only the Booth, the crowd and a faint button to bring the HUD back;
 * the keyboard and MIDI still play. It's for this visit only: the next Set
 * starts with the HUD showing, so a new player never meets a bare screen.
 */
import { useSyncExternalStore } from 'react';

export interface ViewState {
  hudHidden: boolean;
  fullScreen: boolean;
}

/** The parts of `document` full screen uses, so tests can stand in for it. */
export interface FullScreenDocument {
  readonly fullscreenEnabled?: boolean;
  readonly fullscreenElement: Element | null;
  readonly documentElement: { requestFullscreen?(options?: FullscreenOptions): Promise<void> };
  exitFullscreen?(): Promise<void>;
  addEventListener(type: 'fullscreenchange', listener: () => void): void;
}

export interface ViewStore {
  get(): ViewState;
  subscribe(listener: () => void): () => void;
  setHudHidden(hidden: boolean): void;
  toggleHud(): void;
  /** Whether the browser can show the page full screen (iPhone Safari can't). */
  canFullScreen(): boolean;
  /** Goes full screen, or back. Call it from a click or key press: browsers only allow it then. */
  toggleFullScreen(): Promise<void>;
}

export function createViewStore(doc: FullScreenDocument | null = typeof document === 'undefined' ? null : document): ViewStore {
  let state: ViewState = { hudHidden: false, fullScreen: doc?.fullscreenElement != null };
  const listeners = new Set<() => void>();
  const change = (next: Partial<ViewState>) => {
    if (Object.entries(next).every(([key, value]) => state[key as keyof ViewState] === value)) return;
    state = { ...state, ...next };
    for (const listener of listeners) listener();
  };
  // The browser leaves full screen on Escape without asking the page, so follow it.
  doc?.addEventListener('fullscreenchange', () => change({ fullScreen: doc.fullscreenElement != null }));

  const canFullScreen = () => doc !== null && doc.fullscreenEnabled !== false && typeof doc.documentElement.requestFullscreen === 'function';

  return {
    get: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    setHudHidden: (hidden) => change({ hudHidden: hidden }),
    toggleHud: () => change({ hudHidden: !state.hudHidden }),
    canFullScreen,
    async toggleFullScreen() {
      if (!doc || !canFullScreen()) return;
      try {
        if (doc.fullscreenElement) await doc.exitFullscreen?.();
        else await doc.documentElement.requestFullscreen!({ navigationUI: 'hide' });
      } catch (error) {
        console.warn("Full screen isn't available:", error);
      }
      change({ fullScreen: doc.fullscreenElement != null });
    },
  };
}

export const view: ViewStore = createViewStore();

export function useView(store: ViewStore = view): ViewState {
  return useSyncExternalStore(store.subscribe, store.get, store.get);
}
