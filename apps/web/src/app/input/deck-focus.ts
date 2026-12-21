/**
 * Deck Focus: the Deck that keyboard shortcuts work on (PRD §3.5). The
 * player moves it with 1 and 2; the HUD shows which Deck has it.
 */
import type { DeckId } from '@dj-experience/audio-engine';
import { useSyncExternalStore } from 'react';

export interface DeckFocusStore {
  get(): DeckId;
  set(deck: DeckId): void;
  subscribe(listener: () => void): () => void;
}

export function createDeckFocus(initial: DeckId = 'left'): DeckFocusStore {
  let focused = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => focused,
    set(deck) {
      if (deck === focused) return;
      focused = deck;
      for (const listener of listeners) listener();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

/** The app's Deck Focus. */
export const deckFocus = createDeckFocus();

export function useDeckFocus(store: DeckFocusStore = deckFocus): DeckId {
  return useSyncExternalStore(store.subscribe, store.get, store.get);
}
