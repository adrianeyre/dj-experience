/**
 * Loads gear assets from the assets site (ADR-0024): fetches the pinned
 * version's manifest once, then each model's GLB, decoding Meshopt geometry
 * and transcoding KTX2 textures for the player's GPU. Each model loads once
 * and is shared; the Booth clones what it draws.
 *
 * GitHub Pages answers with `Access-Control-Allow-Origin: *`, so the app can
 * fetch from the assets site's origin.
 */
import type { Object3D, WebGLRenderer } from 'three';
import { ASSET_SITE, ASSET_VERSION, assetUrl, manifestUrl, parseAssetManifest, type AssetManifest } from './manifest.ts';

export interface GearAsset {
  id: string;
  url: string;
  /** A named node in the model, if it has one. */
  node(name: string): Object3D | undefined;
}

export type AssetLoad = { status: 'loading' } | { status: 'ready'; asset: GearAsset } | { status: 'failed'; message: string } | { status: 'off' };

/**
 * Set this localStorage key to `off` to draw every model from its primitives.
 * The browser tests do, except the asset tests: the controls behave the same
 * either way, and software-rendered test browsers draw primitives faster.
 */
export const GEAR_ASSETS_SWITCH = 'dj-experience:gear-assets';

function assetsSwitchedOff(): boolean {
  try {
    return globalThis.localStorage?.getItem(GEAR_ASSETS_SWITCH) === 'off';
  } catch {
    return false;
  }
}

export interface AssetReport {
  status: AssetLoad['status'];
  url: string | null;
  /** Nodes a gear manifest asked for that the model doesn't have. */
  missingNodes: string[];
  message: string | null;
}

declare global {
  interface Window {
    /** The assets the Booth loaded, for the browser tests. */
    djAssets?: {
      site: string;
      version: number;
      manifest: string;
      models: Record<string, AssetReport>;
      /** The asset each gear slot draws, or `null` while it's drawn from primitives. */
      drawn: Record<string, string | null>;
    };
  }
}

const loads = new Map<string, AssetLoad>();
const listeners = new Set<() => void>();
let manifest: Promise<AssetManifest> | null = null;

function reports(): NonNullable<Window['djAssets']> | null {
  if (typeof window === 'undefined') return null;
  window.djAssets ??= { site: ASSET_SITE, version: ASSET_VERSION, manifest: pinnedManifest(), models: {}, drawn: {} };
  return window.djAssets;
}

/** Records how an asset's load is going, in `window.djAssets`, for the browser tests. */
export function reportAsset(id: string, change: Partial<AssetReport>): void {
  const all = reports();
  if (!all) return;
  const previous = all.models[id] ?? { status: 'loading', url: null, missingNodes: [], message: null };
  all.models[id] = { ...previous, ...change };
}

function set(id: string, load: AssetLoad): void {
  loads.set(id, load);
  reportAsset(id, { status: load.status, message: load.status === 'failed' ? load.message : null });
  for (const listener of listeners) listener();
}

/** Says which asset a gear slot draws, or `null` for primitives. */
export function reportDrawn(slot: string, id: string | null): void {
  const all = reports();
  if (all) all.drawn[slot] = id;
}

/** Says which nodes a gear manifest needs that the model doesn't have. */
export function reportMissingNodes(id: string, missing: string[]): void {
  if (missing.length > 0) console.warn(`Asset "${id}" has no node ${missing.map((name) => `"${name}"`).join(', ')}; those controls stay as primitives`);
  reportAsset(id, { missingNodes: missing });
}

/** The pinned manifest's full URL: usually on the app's own site. */
export function pinnedManifest(): string {
  return new URL(manifestUrl(), window.location.href).href;
}

/** The pinned version's manifest, fetched once and shared by the gear and the crowd. */
export function fetchManifest(): Promise<AssetManifest> {
  manifest ??= (async () => {
    const response = await fetch(pinnedManifest(), { mode: 'cors' });
    if (!response.ok) throw new Error(`The asset manifest ${pinnedManifest()} answered ${response.status}`);
    return parseAssetManifest(await response.json());
  })();
  // A failed fetch (offline, say) is tried again next time.
  manifest.catch(() => (manifest = null));
  return manifest;
}

/** Starts loading an asset, once. */
export function loadGearAsset(id: string, renderer: WebGLRenderer): void {
  if (loads.has(id) && loads.get(id)!.status !== 'failed') return;
  if (assetsSwitchedOff()) {
    set(id, { status: 'off' });
    return;
  }
  set(id, { status: 'loading' });
  Promise.all([fetchManifest(), import('./gltf.ts')])
    .then(async ([pinned, { addReflections, gltfLoader }]) => {
      const url = assetUrl(pinned, id, pinnedManifest());
      reportAsset(id, { url });
      const gltf = await gltfLoader(renderer).loadAsync(url);
      addReflections(gltf.scene, renderer);
      const nodes = new Map<string, Object3D>();
      gltf.scene.traverse((object) => {
        if (object.name && !nodes.has(object.name)) nodes.set(object.name, object);
      });
      set(id, { status: 'ready', asset: { id, url, node: (name) => nodes.get(name) } });
    })
    .catch((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      console.warn(`Asset "${id}" couldn't load, so its model stays as primitives: ${message}`);
      set(id, { status: 'failed', message });
    });
}

export function assetLoad(id: string): AssetLoad {
  return loads.get(id) ?? { status: 'loading' };
}

export function subscribeToAssets(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
