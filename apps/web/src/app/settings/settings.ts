/**
 * The player's settings (PRD §10), saved through the persistence repository
 * (ADR-0002, ADR-0020): one record per setting in the `settings` collection.
 * Changes apply at once, because everything that uses a setting reads it from
 * here or subscribes to it, and are saved in the background.
 *
 * Reduced-flash mode is on until the player acknowledges the photosensitivity
 * warning (ADR-0016, PRD §7.4). Until then it can't be turned off.
 */
import { DEFAULT_DIFFICULTY, findCosmetic, isDifficulty, type Difficulty } from '@dj-experience/game';
import { useSyncExternalStore } from 'react';
import { clampSensitivity, SENSITIVITY_DEFAULT } from '../booth3d/look.ts';
import { DEFAULT_GRAPHICS_PRESET, isGraphicsPreset, type GraphicsPresetId } from '../graphics/presets.ts';
import type { Repository } from '../storage/repository.ts';

export interface Settings {
  /** How loud everything the player hears is, 0 to 1. */
  masterVolume: number;
  /** How loud the crowd and the Venue's ambience are, 0 to 1, on top of the Venue's own levels. */
  crowdVolume: number;
  /** Multiplies how fast mouse look turns the view. */
  cameraSensitivity: number;
  /** The Graphics Preset for the 3D view. */
  graphics: GraphicsPresetId;
  /** Whether the Venue's strobes fire at all. */
  strobes: boolean;
  /** Reduced-flash mode: every light source is capped at 3 flashes per second (ADR-0016). */
  reducedFlash: boolean;
  /** Whether the player has acknowledged the photosensitivity warning. */
  photosensitivityAcknowledged: boolean;
  /** How tough the crowd is (PRD §8.4). A Set keeps the Difficulty it started with. */
  difficulty: Difficulty;
  /** Whether the Tutorial has been offered, on the player's first launch (PRD §8.5). */
  tutorialOffered: boolean;
  /** Whether the camera cuts to the crowd or a cinematic view when a Drop lands, then returns (PRD §10, #121). */
  dropCamera: boolean;
  /** The Cosmetics the player wears, by id (#120). Only unlocked ones show, one per slot. */
  cosmetics: readonly string[];
  /** Whether Drops landing at high Crowd Energy are kept as Highlight Clips (PRD §8.6). */
  highlightClips: boolean;
}

export type SettingKey = keyof Settings;

export const MASTER_VOLUME_DEFAULT = 1;
export const CROWD_VOLUME_DEFAULT = 0.8;

export const DEFAULT_SETTINGS: Settings = {
  masterVolume: MASTER_VOLUME_DEFAULT,
  crowdVolume: CROWD_VOLUME_DEFAULT,
  cameraSensitivity: SENSITIVITY_DEFAULT,
  graphics: DEFAULT_GRAPHICS_PRESET,
  strobes: true,
  reducedFlash: true,
  photosensitivityAcknowledged: false,
  difficulty: DEFAULT_DIFFICULTY,
  tutorialOffered: false,
  dropCamera: true,
  cosmetics: [],
  highlightClips: true,
};

export const SETTING_KEYS = Object.keys(DEFAULT_SETTINGS) as SettingKey[];

const isSettingKey = (key: string): key is SettingKey => SETTING_KEYS.some((known) => known === key);
const volume = (value: unknown, fallback: number) => (typeof value === 'number' && Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : fallback);
const flag = (value: unknown, fallback: boolean) => (typeof value === 'boolean' ? value : fallback);
/** Known Cosmetic ids, each once. The same list as before is kept as it was, so nothing saves when nothing changed. */
const cosmeticIds = (value: unknown, current: readonly string[]): readonly string[] => {
  if (!Array.isArray(value)) return current;
  const ids = [...new Set(value.filter((id): id is string => typeof id === 'string' && findCosmetic(id) !== null))];
  return ids.length === current.length && ids.every((id, index) => id === current[index]) ? current : ids;
};

/**
 * Applies a change to settings, keeping every value in range. Anything of the
 * wrong type (a hand-edited or corrupt record, say) leaves that setting as it was.
 */
export function applySettingsChange(current: Settings, change: { [K in SettingKey]?: unknown }): Settings {
  const photosensitivityAcknowledged = flag(change.photosensitivityAcknowledged, current.photosensitivityAcknowledged);
  return {
    masterVolume: volume(change.masterVolume, current.masterVolume),
    crowdVolume: volume(change.crowdVolume, current.crowdVolume),
    cameraSensitivity: typeof change.cameraSensitivity === 'number' ? clampSensitivity(change.cameraSensitivity) : current.cameraSensitivity,
    graphics: isGraphicsPreset(change.graphics) ? change.graphics : current.graphics,
    strobes: flag(change.strobes, current.strobes),
    // Reduced-flash mode stays on until the warning has been acknowledged.
    reducedFlash: photosensitivityAcknowledged ? flag(change.reducedFlash, current.reducedFlash) : true,
    photosensitivityAcknowledged,
    difficulty: isDifficulty(change.difficulty) ? change.difficulty : current.difficulty,
    tutorialOffered: flag(change.tutorialOffered, current.tutorialOffered),
    dropCamera: flag(change.dropCamera, current.dropCamera),
    cosmetics: cosmeticIds(change.cosmetics, current.cosmetics),
    highlightClips: flag(change.highlightClips, current.highlightClips),
  };
}

export interface SettingsStore {
  get(): Settings;
  update(change: Partial<Settings>): void;
  /** The player has read the photosensitivity warning, and chosen whether to keep reduced-flash mode on. */
  acknowledgePhotosensitivity(choice: { reducedFlash: boolean }): void;
  /** Shows the photosensitivity warning again: reduced-flash mode goes back on until it's acknowledged. */
  resetPhotosensitivity(): void;
  subscribe(listener: () => void): () => void;
  /** Reads saved settings from the repository, then saves every later change to it. */
  load(repository: Repository): Promise<void>;
}

export function createSettingsStore(): SettingsStore {
  let settings = DEFAULT_SETTINGS;
  let repository: Repository | null = null;
  const listeners = new Set<() => void>();

  const commit = (next: Settings) => {
    const changed = SETTING_KEYS.filter((key) => next[key] !== settings[key]);
    if (changed.length === 0) return;
    settings = next;
    for (const key of changed) void repository?.set('settings', key, next[key]);
    for (const listener of listeners) listener();
  };

  return {
    get: () => settings,
    update: (change) => commit(applySettingsChange(settings, change)),
    acknowledgePhotosensitivity: ({ reducedFlash }) => commit(applySettingsChange(settings, { photosensitivityAcknowledged: true, reducedFlash })),
    resetPhotosensitivity: () => commit(applySettingsChange(settings, { photosensitivityAcknowledged: false })),
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    async load(from) {
      const saved: { [K in SettingKey]?: unknown } = {};
      for (const { key, value } of await from.list('settings')) if (isSettingKey(key)) saved[key] = value;
      // The acknowledgement first, so a saved reduced-flash choice isn't overruled by the default.
      const loaded = applySettingsChange(applySettingsChange(DEFAULT_SETTINGS, { photosensitivityAcknowledged: saved.photosensitivityAcknowledged }), saved);
      const changed = SETTING_KEYS.some((key) => loaded[key] !== settings[key]);
      settings = loaded;
      repository = from;
      if (changed) for (const listener of listeners) listener();
    },
  };
}

/** The app's settings. */
export const settingsStore = createSettingsStore();

export const getSettings = (): Settings => settingsStore.get();
export const updateSettings = (change: Partial<Settings>): void => settingsStore.update(change);
export const subscribeSettings = (listener: () => void): (() => void) => settingsStore.subscribe(listener);
export const acknowledgePhotosensitivity = (choice: { reducedFlash: boolean }): void => settingsStore.acknowledgePhotosensitivity(choice);

export const resetPhotosensitivity = (): void => settingsStore.resetPhotosensitivity();

export function useSettings(): Settings {
  return useSyncExternalStore(subscribeSettings, getSettings, getSettings);
}
