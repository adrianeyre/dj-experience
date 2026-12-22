/**
 * Pauses the 3D Booth's render loop, for example while the Engine Debug
 * Panel is open, so tuning and 3D-free tests don't pay for the scene.
 */
import { useSyncExternalStore } from 'react';

let paused = false;
const listeners = new Set<() => void>();

export function setBoothRenderPaused(value: boolean): void {
  if (paused === value) return;
  paused = value;
  for (const listener of listeners) listener();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export function useBoothRenderPaused(): boolean {
  return useSyncExternalStore(subscribe, () => paused, () => paused);
}
