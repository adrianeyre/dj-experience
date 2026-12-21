import { COSMETICS, EMPTY_PROGRESS, isCosmeticUnlocked, isUnlocked, UNLOCKS, unlocksAt, type Progress } from '@dj-experience/game';
import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import { createProgressStore } from '../src/app/progress/progress.ts';
import { DATABASE_NAME, openRepository } from '../src/app/storage/repository.ts';
import { SCHEMA_VERSION } from '../src/app/storage/records.ts';

/** Progress saved through the repository (#75, ADR-0020, ADR-0037): one record per part, each with its schemaVersion. */

/** Lets the store's background writes land. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

function result<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.addEventListener('success', () => resolve(req.result));
    req.addEventListener('error', () => reject(req.error));
  });
}

const played: Progress = { xp: 640, setsPlayed: 2, unlocks: ['neon-booth-trim', 'house-party'], reputation: { club: 14 }, achievements: { 'first-transition': '2026-12-18' }, dailyBests: { '2026-12-18': 512 } };

describe('progress store', () => {
  it('starts empty, and reads nothing from an empty repository', async () => {
    const store = createProgressStore();
    expect(store.get()).toEqual(EMPTY_PROGRESS);
    await store.load(await openRepository({ indexedDB: new IDBFactory() }));
    expect(store.get()).toEqual(EMPTY_PROGRESS);
  });

  it('saves each part as its own record with the current schemaVersion, and survives a reload', async () => {
    const factory = new IDBFactory();
    const store = createProgressStore();
    await store.load(await openRepository({ indexedDB: factory }));
    store.set(played);
    await settle();

    const db = await result(factory.open(DATABASE_NAME));
    const records = await result(db.transaction('progress', 'readonly').objectStore('progress').getAll());
    db.close();
    expect(records).toEqual([
      { key: 'achievements', schemaVersion: SCHEMA_VERSION, value: played.achievements },
      { key: 'dailyBests', schemaVersion: SCHEMA_VERSION, value: played.dailyBests },
      { key: 'reputation', schemaVersion: SCHEMA_VERSION, value: played.reputation },
      { key: 'setsPlayed', schemaVersion: SCHEMA_VERSION, value: 2 },
      { key: 'unlocks', schemaVersion: SCHEMA_VERSION, value: played.unlocks },
      { key: 'xp', schemaVersion: SCHEMA_VERSION, value: 640 },
    ]);

    // A reload: a new store reading the same database.
    const reloaded = createProgressStore();
    await reloaded.load(await openRepository({ indexedDB: factory }));
    expect(reloaded.get()).toEqual(played);
  });

  it('writes only the parts that changed, and tells subscribers', async () => {
    const repository = await openRepository({ indexedDB: new IDBFactory() });
    const writes: string[] = [];
    const set = repository.set.bind(repository);
    repository.set = (collection, key, value) => {
      writes.push(`${collection}/${key}`);
      return set(collection, key, value);
    };
    const store = createProgressStore();
    await store.load(repository);
    let calls = 0;
    store.subscribe(() => (calls += 1));
    store.set({ ...store.get(), xp: 20 });
    store.set({ ...store.get() });
    expect(writes).toEqual(['progress/xp']);
    expect(calls).toBe(1);
  });

  it('replaces all of progress for an import, and resolves once every part is saved', async () => {
    const factory = new IDBFactory();
    const store = createProgressStore();
    await store.load(await openRepository({ indexedDB: factory }));
    store.set({ ...EMPTY_PROGRESS, xp: 640 });
    let calls = 0;
    store.subscribe(() => (calls += 1));
    await store.replace(played);
    expect(store.get()).toEqual(played);
    expect(calls).toBe(1);

    // Already saved, with no wait for background writes: a reload straight away finds it.
    const reloaded = createProgressStore();
    await reloaded.load(await openRepository({ indexedDB: factory }));
    expect(reloaded.get()).toEqual(played);
  });

  it('keeps what is sound in corrupt saved progress', async () => {
    const repository = await openRepository({ indexedDB: new IDBFactory() });
    await repository.set('progress', 'xp', 'lots');
    await repository.set('progress', 'reputation', { club: 30 });
    await repository.set('progress', 'somethingElse', 1);
    const store = createProgressStore();
    await store.load(repository);
    expect(store.get()).toEqual({ ...EMPTY_PROGRESS, reputation: { club: 30 } });
  });

  describe('unlock everything (the dev ~ toggle)', () => {
    it('reads everything as unlocked, then locks exactly what was locked before', () => {
      const store = createProgressStore();
      store.set(played);
      store.setUnlockAll(true);
      expect(store.unlockAll()).toBe(true);
      for (const unlock of UNLOCKS) expect(isUnlocked(store.get(), unlock.id)).toBe(true);
      for (const cosmetic of COSMETICS) expect(isCosmeticUnlocked(store.get(), cosmetic)).toBe(true);
      // The rest of progress is untouched.
      expect({ ...store.get(), unlocks: played.unlocks }).toEqual(played);

      store.setUnlockAll(false);
      expect(store.get()).toBe(played);
    });

    it('never saves the override, but keeps progress earned while it is on', async () => {
      const factory = new IDBFactory();
      const store = createProgressStore();
      await store.load(await openRepository({ indexedDB: factory }));
      store.set(played);
      store.setUnlockAll(true);

      // A Set finishing while everything is unlocked: more XP, unlocking the Kova DD-12 at 1,000 XP.
      const view = store.get();
      store.set({ ...view, xp: 1200, setsPlayed: 3, unlocks: [...view.unlocks, 'vinyl-turntable'] });
      // A change that leaves the unlocks alone.
      store.set({ ...store.get(), reputation: { club: 20 } });
      await settle();

      store.setUnlockAll(false);
      // Only the real unlocks are kept: those saved before and everything within 1,200 XP, as `recordSet` saves.
      const within = unlocksAt(1200).map((unlock) => unlock.id);
      const expected = { ...played, xp: 1200, setsPlayed: 3, unlocks: [...new Set([...played.unlocks, ...within])], reputation: { club: 20 } };
      expect(expected.unlocks).toContain('vinyl-turntable');
      expect(expected.unlocks).not.toContain('arena');
      expect(store.get()).toEqual(expected);

      const reloaded = createProgressStore();
      await reloaded.load(await openRepository({ indexedDB: factory }));
      expect(reloaded.get()).toEqual(expected);
    });
  });
});
