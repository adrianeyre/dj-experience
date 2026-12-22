/**
 * The crowd's assets (ADR-0054): the bodies, outfits and hair in the crowd's
 * model, and the bone animation texture every body plays its Dance Loops from.
 * They come from the pinned asset version on the app's own site, like the
 * gear's (ADR-0048), and load lazily with a Venue that has a crowd in the
 * room. They load once a session and every Venue reuses them. Until they
 * arrive, if they fail, and on the Low Graphics Preset, the Mannequin Crowd
 * is drawn instead (`booth3d/crowd-choice.ts`).
 */
import type { WebGLRenderer } from 'three';
import { CROWD_ASSET } from './manifest.ts';
import { fetchManifest, pinnedManifest, reportAsset } from './load.ts';
import type { CrowdAssets } from './crowd-gltf.ts';

export type { CrowdAssets, CrowdPart } from './crowd-gltf.ts';

export type CrowdAssetsLoad = { status: 'idle' } | { status: 'loading' } | { status: 'ready'; assets: CrowdAssets } | { status: 'failed'; message: string } | { status: 'off' };

/**
 * Set this localStorage key to `off` to keep the Mannequin Crowd and never
 * fetch the crowd's assets. The browser tests do, except the crowd's own:
 * software-rendered test browsers draw the mannequins faster (ADR-0054).
 */
export const CROWD_ASSETS_SWITCH = 'dj-experience:crowd-assets';

export function crowdAssetsSwitchedOff(): boolean {
  try {
    return globalThis.localStorage?.getItem(CROWD_ASSETS_SWITCH) === 'off';
  } catch {
    return false;
  }
}

let load: CrowdAssetsLoad = { status: 'idle' };
const listeners = new Set<() => void>();

function set(next: CrowdAssetsLoad): void {
  load = next;
  reportAsset(CROWD_ASSET, { status: next.status === 'idle' ? 'loading' : next.status, message: next.status === 'failed' ? next.message : null });
  for (const listener of listeners) listener();
}

/**
 * Starts fetching the crowd's assets, unless they're loading, loaded or
 * switched off. A failed load is tried again the next time a Venue asks.
 */
export function loadCrowdAssets(renderer: WebGLRenderer): void {
  if (load.status === 'loading' || load.status === 'ready') return;
  if (crowdAssetsSwitchedOff()) {
    if (load.status !== 'off') set({ status: 'off' });
    return;
  }
  set({ status: 'loading' });
  // The renderer's chunk comes with the assets, so the crowd swaps as soon as they're ready.
  Promise.all([fetchManifest(), import('./crowd-gltf.ts'), import('../booth3d/PeopleCrowd.tsx')])
    .then(async ([pinned, { loadCrowd }]) => {
      const assets = await loadCrowd(pinned, pinnedManifest(), renderer, (url) => reportAsset(CROWD_ASSET, { url }));
      set({ status: 'ready', assets });
    })
    .catch((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      console.warn(`The crowd's assets couldn't load, so the Mannequin Crowd stays: ${message}`);
      set({ status: 'failed', message });
    });
}

export function crowdAssetsLoad(): CrowdAssetsLoad {
  return load;
}

export function subscribeToCrowdAssets(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Forgets the loaded assets, for the unit tests. */
export function resetCrowdAssetsForTests(): void {
  load = { status: 'idle' };
}
