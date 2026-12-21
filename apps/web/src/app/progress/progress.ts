/**
 * The player's career progress (PRD §8.2, ADR-0020, ADR-0040): XP, unlocks,
 * Reputation with each Venue, Achievements and each date's Daily best
 * (ADR-0042), saved through the persistence
 * repository in the `progress` collection, one record per part, each with its
 * `schemaVersion` (ADR-0037). It's read before the app first renders, and a
 * change is saved in the background as soon as it happens, so progress
 * survives a reload.
 *
 * Progress lives only in this browser: clearing its site data resets it,
 * which the "Start the night" screen says.
 */
import { COSMETICS, EMPTY_PROGRESS, parseProgress, PROGRESS_KEYS, UNLOCKS, unlocksAt, type Progress } from '@dj-experience/game';
import { useSyncExternalStore } from 'react';
import type { Repository } from '../storage/repository.ts';

type ProgressKey = (typeof PROGRESS_KEYS)[number];

export interface ProgressStore {
  get(): Progress;
  /** Replaces progress, saving only the parts that changed. */
  set(next: Progress): void;
  /**
   * Replaces all of progress, as an import does (#91), saving every part.
   * Resolves once every part is saved, so the player can close the page
   * straight after.
   */
  replace(next: Progress): Promise<void>;
  subscribe(listener: () => void): () => void;
  /**
   * A dev-only override (~ on the home screen): while on, everything reads as
   * unlocked. It's never saved, so turning it off (or reloading) puts back
   * exactly what was locked before; progress earned meanwhile is kept.
   */
  setUnlockAll(on: boolean): void;
  unlockAll(): boolean;
  /** Reads saved progress from the repository, then saves every later change to it. */
  load(repository: Repository): Promise<void>;
}

const isProgressKey = (key: string): key is ProgressKey => PROGRESS_KEYS.some((known) => known === key);

/** Every id that can be unlocked: the XP unlocks and every Cosmetic, including those an Achievement unlocks. */
const EVERY_UNLOCK_ID: readonly string[] = [...new Set([...UNLOCKS.map((unlock) => unlock.id), ...COSMETICS.map((cosmetic) => cosmetic.id)])];

export function createProgressStore(): ProgressStore {
  let progress = EMPTY_PROGRESS;
  let unlockAll = false;
  /** What `get` returns while `unlockAll` is on, rebuilt when progress changes. */
  let view: Progress | null = null;
  let repository: Repository | null = null;
  const listeners = new Set<() => void>();
  const notify = () => {
    for (const listener of listeners) listener();
  };
  const get = (): Progress => {
    if (!unlockAll) return progress;
    view ??= { ...progress, unlocks: [...new Set([...progress.unlocks, ...EVERY_UNLOCK_ID])] };
    return view;
  };

  return {
    get,
    set(requested) {
      // Changes made while everything reads as unlocked keep only the real unlocks: those saved before and those within the new XP.
      const next =
        unlockAll && view !== null && requested.unlocks !== progress.unlocks
          ? {
              ...requested,
              unlocks:
                requested.unlocks === view.unlocks
                  ? progress.unlocks
                  : [...new Set([...progress.unlocks, ...unlocksAt(requested.xp).map((unlock) => unlock.id)])].filter((id) => requested.unlocks.includes(id)),
            }
          : requested;
      const changed = PROGRESS_KEYS.filter((key) => next[key] !== progress[key]);
      if (changed.length === 0) return;
      progress = next;
      view = null;
      for (const key of changed) void repository?.set('progress', key, structuredClone(next[key]));
      notify();
    },
    async replace(next) {
      progress = next;
      view = null;
      notify();
      await Promise.all(PROGRESS_KEYS.map((key) => repository?.set('progress', key, structuredClone(next[key]))));
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    async load(from) {
      const saved: Partial<Record<ProgressKey, unknown>> = {};
      for (const { key, value } of await from.list('progress')) if (isProgressKey(key)) saved[key] = value;
      progress = parseProgress(saved);
      view = null;
      repository = from;
      notify();
    },
    setUnlockAll(on) {
      if (on === unlockAll) return;
      unlockAll = on;
      view = null;
      notify();
    },
    unlockAll: () => unlockAll,
  };
}

/** The app's progress. */
export const progressStore = createProgressStore();

export const getProgress = (): Progress => progressStore.get();

declare global {
  interface Window {
    /** The player's progress, for the browser tests and debugging in the console. */
    djProgress?: { get(): Progress };
  }
}

// Not in the unit tests, which run without a window.
if (typeof window !== 'undefined') window.djProgress = { get: getProgress };

export function useProgress(): Progress {
  return useSyncExternalStore(progressStore.subscribe, getProgress, getProgress);
}
