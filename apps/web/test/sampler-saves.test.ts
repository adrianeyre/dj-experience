/**
 * The player's own samples on pads (#184) and the Booth saved with each
 * Sampler Model unit's kit and pattern (#185), ADR-0057: stored like Library
 * files, restored next Set, with the kit sound when a file goes missing.
 */
import { createEngine, NO_SAMPLES, SEQUENCER_PRESETS, type Engine } from '@dj-experience/audio-engine';
import { decodeWav, encodeWav } from '#fixtures';
import { EMPTY_PROGRESS, UNLOCKS } from '@dj-experience/game';
import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import { createFakeBackend } from '../../../packages/audio-engine/src/testing/fake-backend.ts';
import type { FileHandle } from '../src/app/library/library.ts';
import { BOOTH_RECORD, createBoothSave, parseSavedBooth, type SavedBooth } from '../src/app/sampler/booth-save.ts';
import { createPadSamples, padSampleKey } from '../src/app/sampler/pad-samples.ts';
import { createSetupStore, DEFAULT_SETUP } from '../src/app/set-setup.ts';
import { openRepository, type AppRepository, type OnDemandRepository } from '../src/app/storage/repository.ts';

const EMPTY = '.'.repeat(16);
const unlocked = { ...EMPTY_PROGRESS, xp: UNLOCKS.find((unlock) => unlock.id === 'step-sampler')!.xp };

const wav = (name: string, seconds = 0.05) =>
  new File([encodeWav(Float32Array.from({ length: Math.round(seconds * 8000) }, (_, i) => 0.4 * Math.sin(i / 3)), 8000) as Uint8Array<ArrayBuffer>], name, { type: 'audio/wav' });

/** Lets IndexedDB, decoding and the engine's events finish. */
const settle = async () => {
  for (let i = 0; i < 40; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
};

async function startedEngine(): Promise<Engine> {
  const engine = createEngine({
    backend: createFakeBackend({
      decode: async (data) => {
        const { sampleRate, samples } = decodeWav(new Uint8Array(data));
        return { sampleRate, channels: [samples] };
      },
    }),
  });
  engine.send({ type: 'engine.start' });
  await settle();
  return engine;
}

/** A file handle like Chromium's, whose permission the test controls. */
function handle(file: File, permission: { state: PermissionState; grant: PermissionState }): FileHandle {
  return {
    kind: 'file',
    name: file.name,
    getFile: async () => file,
    queryPermission: async () => permission.state,
    requestPermission: async () => {
      permission.state = permission.grant;
      return permission.state;
    },
  };
}

/** An on-demand store in memory: a real file handle survives IndexedDB, but this fake one (with functions) can't be cloned into it. */
function memoryFiles(): OnDemandRepository {
  const files = new Map<string, unknown>();
  return {
    getOnDemand: async (_collection, key) => files.get(key),
    setOnDemand: async (_collection, key, value) => void files.set(key, value),
    deleteOnDemand: async (_collection, key) => void files.delete(key),
  };
}

async function setup(factory = new IDBFactory()) {
  const repository: AppRepository = await openRepository({ indexedDB: factory });
  const engine = await startedEngine();
  const samples = createPadSamples({ engine, repository: () => repository });
  return { factory, repository, engine, samples };
}

describe('own samples on pads (#184)', () => {
  it('store the file like a Library Track’s, and play it on the pad once decoded', async () => {
    const { repository, engine, samples } = await setup();
    await samples.assign('left', 4, { file: wav('vocal.wav'), handle: null });
    await settle();
    expect(samples.get().left[4]).toEqual({ name: 'vocal.wav', status: 'loaded', message: null });
    expect(engine.getSnapshot().sampler.units.left.samples[4]).toBe('vocal.wav');
    expect(samples.names().left[4]).toBe('vocal.wav');
    const record = (await repository.getOnDemand('files', padSampleKey('left', 4))) as Record<string, unknown>;
    expect(record['name']).toBe('vocal.wav');
    expect('blob' in record || 'bytes' in record).toBe(true);
  });

  it('keep a file handle where the browser gives one, as the Library does', async () => {
    const engine = await startedEngine();
    const repository = memoryFiles();
    const samples = createPadSamples({ engine, repository: () => repository });
    const file = wav('handle.wav');
    await samples.assign('right', 0, { file, handle: handle(file, { state: 'granted', grant: 'granted' }) });
    await settle();
    const record = (await repository.getOnDemand('files', padSampleKey('right', 0))) as Record<string, unknown>;
    expect(record).toMatchObject({ name: 'handle.wav', handle: { name: 'handle.wav' } });
    expect(samples.get().right[0]?.status).toBe('loaded');
  });

  it('put the kit sound back and forget the file', async () => {
    const { repository, engine, samples } = await setup();
    await samples.assign('left', 1, { file: wav('a.wav'), handle: null });
    await settle();
    await samples.clear('left', 1);
    await settle();
    expect(samples.get().left[1]).toBeNull();
    expect(engine.getSnapshot().sampler.units.left.samples[1]).toBeNull();
    expect(await repository.getOnDemand('files', padSampleKey('left', 1))).toBeUndefined();
  });

  it('fall back to the kit sound, and say why, when a saved file is missing or isn’t audio', async () => {
    const { repository, engine, samples } = await setup();
    await repository.setOnDemand('files', padSampleKey('left', 3), { blob: new Blob(['not audio'], { type: 'text/plain' }), name: 'notes.txt' });
    await repository.setOnDemand('files', padSampleKey('left', 5), { blob: wav('other.wav'), name: 'other.wav' });
    await samples.restore({ left: NO_SAMPLES.map((_, pad) => (pad === 2 ? 'gone.wav' : pad === 3 ? 'notes.txt' : pad === 5 ? 'renamed.wav' : null)), right: NO_SAMPLES });
    await settle();
    const left = samples.get().left;
    expect(left[2]).toMatchObject({ name: 'gone.wav', status: 'missing', message: expect.stringContaining('the kit sound plays') });
    expect(left[3]).toMatchObject({ name: 'notes.txt', status: 'failed', message: expect.stringContaining('The kit sound plays instead.') });
    // A different file under the pad's key never plays in place of the one the pad names.
    expect(left[5]).toMatchObject({ name: 'renamed.wav', status: 'missing' });
    expect(engine.getSnapshot().sampler.units.left.samples).toEqual(NO_SAMPLES);
    // The names stay, so the Booth keeps them until the player chooses again.
    expect(samples.names().left.filter(Boolean)).toEqual(['gone.wav', 'notes.txt', 'renamed.wav']);
  });

  it('wait for permission to read a saved handle, and load when the player allows it', async () => {
    const engine = await startedEngine();
    const repository = memoryFiles();
    const samples = createPadSamples({ engine, repository: () => repository });
    const file = wav('kept.wav');
    const permission = { state: 'prompt' as PermissionState, grant: 'granted' as PermissionState };
    await repository.setOnDemand('files', padSampleKey('right', 7), { handle: handle(file, permission), name: 'kept.wav' });
    await samples.restore({ left: NO_SAMPLES, right: NO_SAMPLES.map((_, pad) => (pad === 7 ? 'kept.wav' : null)) });
    await settle();
    expect(samples.get().right[7]).toMatchObject({ status: 'permission', message: expect.stringContaining('Press Allow') });
    expect(engine.getSnapshot().sampler.units.right.samples[7]).toBeNull();
    await samples.allow('right', 7);
    await settle();
    expect(samples.get().right[7]).toMatchObject({ status: 'loaded', message: null });
    expect(engine.getSnapshot().sampler.units.right.samples[7]).toBe('kept.wav');
  });
});

describe('the saved Booth (#185)', () => {
  const saved: SavedBooth = {
    choice: { decks: { left: 'vinyl-turntable', right: 'compact-digital' }, mixer: 'club-mixer', samplers: { left: 'step-sampler', right: 'step-sampler' } },
    units: {
      left: { kit: 'fx', steps: Array.from({ length: 16 }, (_, pad) => (pad === 1 ? 'x.......x.......' : EMPTY)), samples: NO_SAMPLES },
      right: { kit: 'hype', steps: Array.from({ length: 16 }, (_, pad) => (pad === 0 ? 'xxxx............' : EMPTY)), samples: NO_SAMPLES.map((_, pad) => (pad === 9 ? 'mine.wav' : null)) },
    },
  };

  it('puts back the Booth choice, each unit’s kit and pattern, and its own samples', async () => {
    const { repository, engine, samples } = await setup();
    await repository.setOnDemand('files', padSampleKey('right', 9), { blob: wav('mine.wav'), name: 'mine.wav' });
    await repository.set('progress', BOOTH_RECORD, saved);
    const store = createSetupStore(() => unlocked, DEFAULT_SETUP);
    await createBoothSave({ engine, setup: store, samples }).load(repository);
    await settle();
    expect(store.get().booth).toEqual(saved.choice);
    const { left, right } = engine.getSnapshot().sampler.units;
    expect(left).toMatchObject({ kit: 'fx', steps: saved.units.left.steps });
    expect(right).toMatchObject({ kit: 'hype', steps: saved.units.right.steps });
    expect(right.samples[9]).toBe('mine.wav');
  });

  it('saves the Booth choice and each unit as they change, and restores them next time', async () => {
    const factory = new IDBFactory();
    const first = await setup(factory);
    const store = createSetupStore(() => unlocked, DEFAULT_SETUP);
    const save = createBoothSave({ engine: first.engine, setup: store, samples: first.samples, delayMs: 0 });
    await save.load(first.repository);
    store.update({ samplers: { right: 'step-sampler' } });
    first.engine.send({ type: 'sampler.setKit', sampler: 'right', kit: 'fx' });
    first.engine.send({ type: 'sampler.clearSteps', sampler: 'right' });
    first.engine.send({ type: 'sampler.setStep', sampler: 'right', pad: 3, step: 2, on: true });
    await first.samples.assign('right', 3, { file: wav('mine.wav'), handle: null });
    await settle();
    const record = parseSavedBooth(await first.repository.get('progress', BOOTH_RECORD));
    expect(record?.choice.samplers).toEqual({ right: 'step-sampler' });
    expect(record?.units.right).toMatchObject({ kit: 'fx', samples: NO_SAMPLES.map((_, pad) => (pad === 3 ? 'mine.wav' : null)) });
    expect(record?.units.right.steps[3]).toBe('..x.............');
    expect(record?.units.left).toMatchObject({ kit: 'drums', steps: SEQUENCER_PRESETS.house });

    // Next time: a new engine, setup and repository on the same database.
    const next = await setup(factory);
    const nextSetup = createSetupStore(() => unlocked, DEFAULT_SETUP);
    await createBoothSave({ engine: next.engine, setup: nextSetup, samples: next.samples }).load(next.repository);
    await settle();
    expect(nextSetup.get().booth.samplers).toEqual({ right: 'step-sampler' });
    expect(next.engine.getSnapshot().sampler.units.right).toMatchObject({ kit: 'fx', steps: record!.units.right.steps });
    expect(next.engine.getSnapshot().sampler.units.right.samples[3]).toBe('mine.wav');
  });

  it('leaves a locked Sampler Model’s slot empty, but keeps its unit’s pattern', async () => {
    const { repository, engine, samples } = await setup();
    await repository.set('progress', BOOTH_RECORD, saved);
    const store = createSetupStore(() => EMPTY_PROGRESS, DEFAULT_SETUP);
    await createBoothSave({ engine, setup: store, samples }).load(repository);
    expect(store.get().booth.samplers).toBeUndefined();
    expect(store.get().booth.decks.left).toBe(DEFAULT_SETUP.booth.decks.left);
    expect(engine.getSnapshot().sampler.units.left.kit).toBe('fx');
  });

  it('keeps the player’s locked picks saved, and puts them back in a Mode where they’re unlocked', async () => {
    const { repository, engine, samples } = await setup();
    await repository.set('progress', BOOTH_RECORD, saved);
    const store = createSetupStore(() => EMPTY_PROGRESS, DEFAULT_SETUP);
    const save = createBoothSave({ engine, setup: store, samples, delayMs: 0 });
    await save.load(repository);
    expect(store.get().booth.samplers).toBeUndefined();
    // Another Mode where they're locked, and other changes, keep the locked picks saved…
    store.update({ mode: 'challenge' });
    engine.send({ type: 'sampler.setKit', sampler: 'left', kit: 'drums' });
    await settle();
    expect(save.current().choice).toEqual(saved.choice);
    expect(parseSavedBooth(await repository.get('progress', BOOTH_RECORD))?.choice).toEqual(saved.choice);
    // …and Free Play puts them back.
    store.update({ mode: 'freePlay' });
    expect(store.get().booth).toEqual(saved.choice);
    // A pick the player makes replaces only its own slot.
    store.update({ samplers: { right: null } });
    expect(save.current().choice).toEqual({ ...saved.choice, samplers: { left: 'step-sampler' } });
  });

  it('replaces the Booth from an import, saving it at once and putting kit sounds back where the import has none', async () => {
    const { repository, engine, samples } = await setup();
    const store = createSetupStore(() => unlocked, DEFAULT_SETUP);
    const save = createBoothSave({ engine, setup: store, samples, delayMs: 10_000 });
    await save.load(repository);
    await samples.assign('left', 0, { file: wav('old.wav'), handle: null });
    await settle();
    await save.replace(saved);
    await settle();
    expect(samples.get().left[0]).toBeNull();
    expect(engine.getSnapshot().sampler.units.left.samples[0]).toBeNull();
    expect(parseSavedBooth(await repository.get('progress', BOOTH_RECORD))?.units.left.kit).toBe('fx');
    // The imported sample's file isn't in this browser: its pad plays the kit sound and says so.
    expect(samples.get().right[9]).toMatchObject({ name: 'mine.wav', status: 'missing' });
  });

  it('reads only what is sound', () => {
    expect(parseSavedBooth(null)).toBeNull();
    expect(parseSavedBooth({ choice: { decks: { left: 'a' }, mixer: 'm' } })).toBeNull();
    const parsed = parseSavedBooth({ choice: { decks: { left: 'a', right: 'b' }, mixer: 'm', samplers: { left: '', right: 'step-sampler' } }, units: { right: { kit: 'fx', steps: 'xxx' } } });
    expect(parsed).toEqual({
      choice: { decks: { left: 'a', right: 'b' }, mixer: 'm', samplers: { right: 'step-sampler' } },
      units: {
        left: { kit: 'drums', steps: SEQUENCER_PRESETS.house, samples: NO_SAMPLES },
        right: { kit: 'fx', steps: SEQUENCER_PRESETS.house, samples: NO_SAMPLES },
      },
    });
  });
});
