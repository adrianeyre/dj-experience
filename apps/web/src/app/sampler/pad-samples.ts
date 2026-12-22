/**
 * The player's own samples on a Sampler Model's pads (#184, ADR-0057). A
 * sample is a local audio file, decoded in this tab and never uploaded
 * (ADR-0017), and stored as the Library stores Tracks (ADR-0019): a file
 * handle where the browser has the File System Access API (Chromium; the
 * player grants permission again after a reload), else the file's Blob (or
 * its bytes, where the browser won't store a Blob), in the `files` collection
 * under a key of its own for the unit and pad.
 *
 * Which pad has which sample is saved with the Booth (`booth-save.ts`). When
 * a saved sample can't be opened (its file is gone, or permission isn't
 * granted yet) or can't be decoded, the pad keeps playing its kit sound, and
 * the Pad Samples dialog says why.
 */
import { KIT_PADS, SAMPLER_IDS, type Engine, type SamplerId } from '@dj-experience/audio-engine';
import { useSyncExternalStore } from 'react';
import type { FileHandle } from '../library/library.ts';
import type { PickedFile } from '../pick-file.ts';
import type { OnDemandRepository } from '../storage/repository.ts';

/** Where a pad's own sample is: playing, on its way, or not playing (so the kit sound plays) and why. */
export type PadSampleStatus = 'loading' | 'loaded' | 'missing' | 'permission' | 'failed';

export interface PadSample {
  /** The file's name. */
  name: string;
  status: PadSampleStatus;
  /** Why it isn't playing, for the player, when it isn't. */
  message: string | null;
}

export type PadSampleAssignments = Readonly<Record<SamplerId, readonly (PadSample | null)[]>>;

/** How a sample's file is kept: as a Library Track's is, with the name it was chosen under, so a pad never plays a different file than it names. */
type FileRecord = ({ handle: FileHandle } | { blob: Blob } | { bytes: ArrayBuffer; type: string }) & { name?: string };

/** The `files` key a unit's pad keeps its sample under. Library Tracks use their TrackId, so these can't clash. */
export const padSampleKey = (sampler: SamplerId, pad: number): string => `sampler-pad:${sampler}:${pad}`;

const missingMessage = (name: string) => `“${name}” isn't saved in this browser, so the kit sound plays. Choose the file again to put it back.`;
const permissionMessage = (name: string) => `DJ Experience needs your permission to read “${name}” again. Press Allow; until then the kit sound plays.`;

export interface PadSamplesStore {
  get(): PadSampleAssignments;
  subscribe(listener: () => void): () => void;
  /** The file names on each unit's pads, for saving with the Booth. */
  names(): Record<SamplerId, (string | null)[]>;
  /** Puts a picked file on a pad: stores it, then the engine decodes it. Resolves once it's stored. */
  assign(sampler: SamplerId, pad: number, picked: PickedFile): Promise<void>;
  /** Puts a pad's kit sound back and forgets its file. */
  clear(sampler: SamplerId, pad: number): Promise<void>;
  /** Opens each saved sample and loads it; a missing file leaves the kit sound playing. Doesn't ask for permission. */
  restore(names: Readonly<Record<SamplerId, readonly (string | null)[]>>): Promise<void>;
  /** Asks again for a sample that needs permission (call it from a click) and loads it if granted. */
  allow(sampler: SamplerId, pad: number): Promise<void>;
}

const emptyUnit = (): (PadSample | null)[] => Array.from({ length: KIT_PADS }, () => null);

export function createPadSamples({ engine, repository }: { engine: Engine; repository: () => OnDemandRepository | null }): PadSamplesStore {
  let assignments: PadSampleAssignments = Object.fromEntries(SAMPLER_IDS.map((id) => [id, emptyUnit()])) as Record<SamplerId, (PadSample | null)[]>;
  const listeners = new Set<() => void>();
  const notify = () => {
    for (const listener of listeners) listener();
  };
  const set = (sampler: SamplerId, pad: number, sample: PadSample | null) => {
    assignments = { ...assignments, [sampler]: assignments[sampler].map((each, index) => (index === pad ? sample : each)) };
    notify();
  };
  const update = (sampler: SamplerId, pad: number, name: string, change: Partial<PadSample>) => {
    const current = assignments[sampler][pad];
    // Only the sample still on the pad: a newer choice wins over an older one finishing late.
    if (current?.name === name) set(sampler, pad, { ...current, ...change });
  };

  // The engine says when a sample lands on its pad, or why it couldn't.
  engine.subscribe((event) => {
    if (event.type === 'SamplerChanged' && event.sampler) {
      const unit = engine.getSnapshot().sampler.units[event.sampler];
      assignments[event.sampler].forEach((sample, pad) => {
        if (sample?.status === 'loading' && unit.samples[pad] === sample.name) update(event.sampler!, pad, sample.name, { status: 'loaded', message: null });
      });
    }
    if (event.type === 'SampleLoadFailed') update(event.sampler, event.pad, event.fileName, { status: 'failed', message: `${event.message} The kit sound plays instead.` });
  });

  const load = (sampler: SamplerId, pad: number, name: string, file: Blob) => {
    update(sampler, pad, name, { status: 'loading', message: null });
    engine.send({ type: 'sampler.loadSample', sampler, pad, file, fileName: name });
  };

  const readRecord = async (sampler: SamplerId, pad: number): Promise<FileRecord | null> => {
    const record = (await repository()
      ?.getOnDemand('files', padSampleKey(sampler, pad))
      .catch(() => null)) as FileRecord | null | undefined;
    return record && ('handle' in record || 'blob' in record || 'bytes' in record) ? record : null;
  };

  /** Opens a saved sample's file, asking for permission only when `ask` (from a click). */
  const open = async (sampler: SamplerId, pad: number, name: string, ask: boolean): Promise<void> => {
    const record = await readRecord(sampler, pad);
    if (!record || (record.name !== undefined && record.name !== name)) {
      update(sampler, pad, name, { status: 'missing', message: missingMessage(name) });
      return;
    }
    if ('blob' in record) return load(sampler, pad, name, record.blob);
    if ('bytes' in record) return load(sampler, pad, name, new Blob([record.bytes], { type: record.type }));
    const { handle } = record;
    let permission = (await handle.queryPermission?.({ mode: 'read' }).catch(() => 'prompt' as const)) ?? 'granted';
    if (permission !== 'granted' && ask) permission = (await handle.requestPermission?.({ mode: 'read' }).catch(() => 'denied' as const)) ?? 'denied';
    if (permission !== 'granted') {
      update(sampler, pad, name, { status: 'permission', message: permissionMessage(name) });
      return;
    }
    try {
      load(sampler, pad, name, await handle.getFile());
    } catch {
      update(sampler, pad, name, { status: 'missing', message: `“${name}” couldn't be read. It may have been moved, renamed or deleted, so the kit sound plays. Choose the file again.` });
    }
  };

  return {
    get: () => assignments,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    names: () => Object.fromEntries(SAMPLER_IDS.map((id) => [id, assignments[id].map((sample) => sample?.name ?? null)])) as Record<SamplerId, (string | null)[]>,
    async assign(sampler, pad, { file, handle }) {
      const name = handle?.name ?? file.name;
      set(sampler, pad, { name, status: 'loading', message: null });
      const store = repository();
      const key = padSampleKey(sampler, pad);
      try {
        if (handle) await store?.setOnDemand('files', key, { handle, name } satisfies FileRecord);
        else {
          try {
            await store?.setOnDemand('files', key, { blob: file, name } satisfies FileRecord);
          } catch {
            await store?.setOnDemand('files', key, { bytes: await file.arrayBuffer(), type: file.type, name } satisfies FileRecord);
          }
        }
      } catch {
        // It plays this Set, but won't come back next time; the dialog says so.
        load(sampler, pad, name, file);
        update(sampler, pad, name, { message: `“${name}” couldn't be saved in this browser, so it plays only until the page closes.` });
        return;
      }
      load(sampler, pad, name, file);
    },
    async clear(sampler, pad) {
      set(sampler, pad, null);
      engine.send({ type: 'sampler.clearSample', sampler, pad });
      await repository()
        ?.deleteOnDemand('files', padSampleKey(sampler, pad))
        .catch(() => {});
    },
    async restore(names) {
      const opening: Promise<void>[] = [];
      for (const sampler of SAMPLER_IDS) {
        names[sampler]?.forEach((name, pad) => {
          if (!name || pad >= KIT_PADS) return;
          set(sampler, pad, { name, status: 'loading', message: null });
          opening.push(open(sampler, pad, name, false));
        });
      }
      await Promise.all(opening);
    },
    async allow(sampler, pad) {
      const sample = assignments[sampler][pad];
      if (sample) await open(sampler, pad, sample.name, true);
    },
  };
}

export function usePadSamples(samples: PadSamplesStore): PadSampleAssignments {
  return useSyncExternalStore(samples.subscribe, samples.get, samples.get);
}
