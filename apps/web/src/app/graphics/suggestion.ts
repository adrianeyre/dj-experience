/**
 * The FPS safeguard's suggestion, shared by the 3D scene (which measures)
 * and the HUD (which asks the player).
 */
import { useSyncExternalStore } from 'react';
import type { GraphicsPresetId } from './presets.ts';

export interface GraphicsSuggestion {
  /** The preset suggested. */
  preset: GraphicsPresetId;
  /** The preset in use when the frame rate was low. */
  from: GraphicsPresetId;
  /** The frame rate that prompted it. */
  fps: number;
}

let suggestion: GraphicsSuggestion | null = null;
const listeners = new Set<() => void>();

export function setGraphicsSuggestion(value: GraphicsSuggestion | null): void {
  suggestion = value;
  for (const listener of listeners) listener();
}

export function getGraphicsSuggestion(): GraphicsSuggestion | null {
  return suggestion;
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export function useGraphicsSuggestion(): GraphicsSuggestion | null {
  return useSyncExternalStore(subscribe, getGraphicsSuggestion, getGraphicsSuggestion);
}
