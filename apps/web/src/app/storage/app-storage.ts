/**
 * The app's one repository, opened before the app first renders so saved
 * settings (and the photosensitivity acknowledgement), progress, MIDI mappings,
 * the Library's list of Tracks and the saved Booth (with its Sampler Models'
 * kits, patterns and own samples) are in place from the first frame.
 */
import { useSyncExternalStore } from 'react';
import { midi } from '../input/midi-access.ts';
import { library } from '../library/library.ts';
import { musicFolder } from '../library/music-folder.ts';
import { progressStore } from '../progress/progress.ts';
import { loadSamplerSaves } from '../sampler/app-sampler.ts';
import { settingsStore } from '../settings/settings.ts';
import { openRepository, type AppRepository, type StorageStatus } from './repository.ts';

let repository: AppRepository | null = null;
const listeners = new Set<() => void>();
const NOT_OPEN: StorageStatus = { kind: 'saved' };

/** Opens the repository and loads the settings, progress and Library from it. Never rejects. */
export async function openAppStorage(): Promise<void> {
  repository = await openRepository();
  repository.onStatusChange(() => {
    for (const listener of listeners) listener();
  });
  for (const listener of listeners) listener();
  await settingsStore.load(repository);
  await progressStore.load(repository);
  await library.load(repository);
  await midi.load(repository);
  // The Music Folder's files are read in the background: a big folder mustn't hold up the first frame.
  void musicFolder.load(repository).catch((error: unknown) => console.warn("The Music Folder couldn't be opened:", error));
  // After progress: the saved Booth's picks are checked against what's unlocked.
  await loadSamplerSaves(repository);
  const status = repository.status();
  if (status.kind === 'memory') console.warn(`Saving is unavailable, so settings and progress are kept in memory: ${status.reason}`);
}

export function storageStatus(): StorageStatus {
  return repository?.status() ?? NOT_OPEN;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useStorageStatus(): StorageStatus {
  return useSyncExternalStore(subscribe, storageStatus, storageStatus);
}
