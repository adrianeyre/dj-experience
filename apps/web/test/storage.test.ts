import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it, vi } from 'vitest';
import { dailyDate } from '@dj-experience/game';
import { achievementDatesMigration, boothRecordMigration, MIGRATIONS, migrateRecord, runMigrations, SCHEMA_VERSION, type StoredRecord } from '../src/app/storage/records.ts';
import { openRepository } from '../src/app/storage/repository.ts';

function result<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.addEventListener('success', () => resolve(req.result));
    req.addEventListener('error', () => reject(req.error));
  });
}

/** Every raw record in a collection, straight from IndexedDB. */
async function rawRecords(factory: IDBFactory, collection = 'settings'): Promise<unknown[]> {
  const db = await result(factory.open('dj-experience'));
  const records = await result(db.transaction(collection, 'readonly').objectStore(collection).getAll());
  db.close();
  return records;
}

/** Writes raw records into a collection, as an older or newer app might have. */
async function seed(factory: IDBFactory, records: unknown[], collection = 'settings'): Promise<void> {
  // Opening the repository once creates the database and its collections.
  expect((await openRepository({ indexedDB: factory })).status()).toEqual({ kind: 'saved' });
  const db = await result(factory.open('dj-experience'));
  const transaction = db.transaction(collection, 'readwrite');
  for (const record of records) transaction.objectStore(collection).put(record);
  await new Promise((resolve) => transaction.addEventListener('complete', resolve));
  db.close();
}

/** A fake IndexedDB whose writes can be made to fail, like a full disk. */
function failingWrites(): { factory: IDBFactory; fail: () => void } {
  const factory = new IDBFactory();
  let failing = false;
  const open = factory.open.bind(factory);
  factory.open = (name: string, version?: number) => {
    const req = open(name, version);
    req.addEventListener('success', () => {
      const db = req.result;
      const transaction = db.transaction.bind(db);
      db.transaction = ((stores: string | string[], mode?: IDBTransactionMode) => {
        if (failing && mode === 'readwrite') throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
        return transaction(stores, mode);
      }) as IDBDatabase['transaction'];
    });
    return req;
  };
  return { factory, fail: () => (failing = true) };
}

describe('migration runner', () => {
  it('is at schemaVersion 3, with a migration from each earlier schema', () => {
    expect(SCHEMA_VERSION).toBe(3);
    expect(Object.keys(MIGRATIONS)).toEqual(['1', '2']);
  });

  it('leaves current records alone', () => {
    const record: StoredRecord = { key: 'masterVolume', schemaVersion: 3, value: 0.5 };
    expect(migrateRecord(record, 'settings')).toEqual({ status: 'current', record });
  });

  it('chains forward migrations one version at a time', () => {
    const migrations = {
      1: (record: StoredRecord) => ({ ...record, value: { volume: record.value } }),
      2: (record: StoredRecord) => ({ ...record, value: { ...(record.value as object), muted: false } }),
    };
    expect(migrateRecord({ key: 'masterVolume', schemaVersion: 1, value: 0.5 }, 'settings', migrations, 3)).toEqual({
      status: 'migrated',
      record: { key: 'masterVolume', schemaVersion: 3, value: { volume: 0.5, muted: false } },
    });
  });

  it('refuses records from a newer app, and anything that is not a record', () => {
    expect(migrateRecord({ key: 'x', schemaVersion: 4, value: 1 }, 'settings')).toEqual({ status: 'newer', schemaVersion: 4 });
    expect(migrateRecord({ key: 'x', value: 1 }, 'settings').status).toBe('unreadable');
    expect(migrateRecord('nope', 'settings').status).toBe('unreadable');
    expect(migrateRecord({ key: 'x', schemaVersion: 0, value: 1 }, 'settings').status).toBe('unreadable');
    expect(migrateRecord({ key: 'x', schemaVersion: 1, value: 1 }, 'settings', {}, 2)).toEqual({ status: 'unreadable', reason: 'no migration from schemaVersion 1' });
  });

  it('writes back only the records it migrated', async () => {
    const write = vi.fn(async () => {});
    const { readable, report } = await runMigrations(
      [
        { key: 'a', schemaVersion: 1, value: 1 },
        { key: 'b', schemaVersion: 2, value: 2 },
        { key: 'c', schemaVersion: 3, value: 3 },
        'junk',
      ],
      'settings',
      write,
      { 1: (record) => record },
      2,
    );
    expect(report).toEqual({ current: 1, migrated: 1, newer: 1, unreadable: 1 });
    expect(readable.map((record) => record.key)).toEqual(['a', 'b']);
    expect(write).toHaveBeenCalledExactlyOnceWith({ key: 'a', schemaVersion: 2, value: 1 });
  });
});

describe('the first migration, schema 1 to 2: Achievement dates (ADR-0044)', () => {
  // Version 1 saved `new Date().toISOString()`: here, times on the player's own clock, written as UTC.
  const v1 = { key: 'achievements', schemaVersion: 1, value: { 'first-transition': new Date(2026, 11, 18, 21, 4).toISOString(), 'first-scratch': new Date(2026, 10, 2, 9, 30).toISOString() } };

  it("turns each unlock's ISO timestamp into the date in the player's own calendar", () => {
    expect(migrateRecord(v1, 'progress', MIGRATIONS, 2)).toEqual({
      status: 'migrated',
      record: { key: 'achievements', schemaVersion: 2, value: { 'first-transition': '2026-12-18', 'first-scratch': '2026-11-02' } },
    });
  });

  it('uses the local calendar, so a late-evening unlock keeps its local date', () => {
    const lateEvening = new Date(2026, 11, 18, 23, 30);
    const { value } = achievementDatesMigration({ key: 'achievements', schemaVersion: 1, value: { a: lateEvening.toISOString() } }, 'progress');
    expect(value).toEqual({ a: dailyDate(lateEvening) });
    expect(value).toEqual({ a: '2026-12-18' });
  });

  it('keeps dates, and drops values that are not times', () => {
    expect(achievementDatesMigration({ key: 'achievements', schemaVersion: 1, value: { a: '2026-12-01', b: 'whenever', c: 7 } }, 'progress').value).toEqual({ a: '2026-12-01' });
  });

  it('leaves every other record alone, including a settings record with the same key', () => {
    for (const record of [
      { key: 'xp', schemaVersion: 1, value: 640 },
      { key: 'dailyBests', schemaVersion: 1, value: { '2026-12-18': 512 } },
    ]) {
      expect(migrateRecord(record, 'progress', MIGRATIONS, 2)).toEqual({ status: 'migrated', record: { ...record, schemaVersion: 2 } });
    }
    const settings = { key: 'achievements', schemaVersion: 1, value: { a: '2026-12-18T12:00:00.000Z' } };
    expect(migrateRecord(settings, 'settings', MIGRATIONS, 2)).toEqual({ status: 'migrated', record: { ...settings, schemaVersion: 2 } });
    expect(achievementDatesMigration({ key: 'achievements', schemaVersion: 1, value: 'corrupt' }, 'progress').value).toBe('corrupt');
  });

  it('migrates a schema 1 database as it loads, and writes the records back at the current schema', async () => {
    const factory = new IDBFactory();
    await seed(factory, [v1, { key: 'xp', schemaVersion: 1, value: 640 }], 'progress');
    const repository = await openRepository({ indexedDB: factory });
    expect(await repository.get('progress', 'achievements')).toEqual({ 'first-transition': '2026-12-18', 'first-scratch': '2026-11-02' });
    expect(await rawRecords(factory, 'progress')).toEqual([
      { key: 'achievements', schemaVersion: 3, value: { 'first-transition': '2026-12-18', 'first-scratch': '2026-11-02' } },
      { key: 'xp', schemaVersion: 3, value: 640 },
    ]);
  });
});

describe('the second migration, schema 2 to 3: the saved Booth (ADR-0057)', () => {
  it('carries every schema 2 record over as it is, in any collection', () => {
    for (const [collection, record] of [
      ['progress', { key: 'achievements', schemaVersion: 2, value: { 'first-transition': '2026-12-18' } }],
      ['progress', { key: 'xp', schemaVersion: 2, value: 640 }],
      ['settings', { key: 'masterVolume', schemaVersion: 2, value: 0.5 }],
      ['library', { key: 'abc', schemaVersion: 2, value: { fileName: 'a.wav' } }],
    ] as const) {
      expect(boothRecordMigration(record)).toEqual(record);
      expect(migrateRecord(record, collection)).toEqual({ status: 'migrated', record: { ...record, schemaVersion: 3 } });
    }
  });

  it('chains from schema 1 through both migrations', () => {
    const v1 = { key: 'achievements', schemaVersion: 1, value: { a: new Date(2026, 11, 18, 21, 4).toISOString() } };
    expect(migrateRecord(v1, 'progress')).toEqual({ status: 'migrated', record: { key: 'achievements', schemaVersion: 3, value: { a: '2026-12-18' } } });
  });

  it('migrates a schema 2 database as it loads, and keeps reading the Booth record written at schema 3', async () => {
    const factory = new IDBFactory();
    const booth = { choice: { decks: { left: 'compact-digital', right: 'compact-digital' }, mixer: 'club-mixer' }, units: {} };
    await seed(factory, [{ key: 'xp', schemaVersion: 2, value: 640 }, { key: 'booth', schemaVersion: 3, value: booth }], 'progress');
    const repository = await openRepository({ indexedDB: factory });
    expect(await repository.get('progress', 'xp')).toBe(640);
    expect(await repository.get('progress', 'booth')).toEqual(booth);
    expect(await rawRecords(factory, 'progress')).toEqual([
      { key: 'booth', schemaVersion: 3, value: booth },
      { key: 'xp', schemaVersion: 3, value: 640 },
    ]);
  });
});

describe('persistence repository', () => {
  it('gets, sets and lists settings in IndexedDB', async () => {
    const repository = await openRepository({ indexedDB: new IDBFactory() });
    expect(repository.status()).toEqual({ kind: 'saved' });
    expect(await repository.get('settings', 'masterVolume')).toBeUndefined();
    await repository.set('settings', 'masterVolume', 0.4);
    await repository.set('settings', 'strobes', false);
    await repository.set('settings', 'masterVolume', 0.6);
    expect(await repository.get('settings', 'masterVolume')).toBe(0.6);
    expect(await repository.list('settings')).toEqual([
      { key: 'masterVolume', value: 0.6 },
      { key: 'strobes', value: false },
    ]);
  });

  it('stamps every stored record with the current schemaVersion, 3', async () => {
    const factory = new IDBFactory();
    const repository = await openRepository({ indexedDB: factory });
    await repository.set('settings', 'graphics', 'high');
    await repository.set('settings', 'photosensitivityAcknowledged', true);
    expect(await rawRecords(factory)).toEqual([
      { key: 'graphics', schemaVersion: 3, value: 'high' },
      { key: 'photosensitivityAcknowledged', schemaVersion: 3, value: true },
    ]);
  });

  it('adds the progress collection to a database made before it existed, keeping its settings', async () => {
    const factory = new IDBFactory();
    // The database as the first release made it: version 1, settings only.
    const old = factory.open('dj-experience', 1);
    old.addEventListener('upgradeneeded', () => old.result.createObjectStore('settings', { keyPath: 'key' }).put({ key: 'strobes', schemaVersion: 1, value: false }));
    (await result(old)).close();

    const repository = await openRepository({ indexedDB: factory });
    expect(repository.status()).toEqual({ kind: 'saved' });
    expect(await repository.get('settings', 'strobes')).toBe(false);
    await repository.set('progress', 'xp', 120);
    expect(await rawRecords(factory, 'progress')).toEqual([{ key: 'xp', schemaVersion: 3, value: 120 }]);
    // The first release's settings record was migrated up to the current schema as it loaded.
    expect(await rawRecords(factory)).toEqual([{ key: 'strobes', schemaVersion: 3, value: false }]);
    expect(await (await openRepository({ indexedDB: factory })).get('progress', 'xp')).toBe(120);
  });

  it('keeps what it saved across a reload', async () => {
    const factory = new IDBFactory();
    await (await openRepository({ indexedDB: factory })).set('settings', 'crowdVolume', 0.25);
    const reloaded = await openRepository({ indexedDB: factory });
    expect(await reloaded.get('settings', 'crowdVolume')).toBe(0.25);
  });

  it('runs the migrations on load and saves the migrated records', async () => {
    const factory = new IDBFactory();
    await seed(factory, [
      { key: 'masterVolume', schemaVersion: 1, value: 50 },
      { key: 'fromTheFuture', schemaVersion: 9, value: 'keep me' },
      { key: 'broken' },
    ]);
    const repository = await openRepository({ indexedDB: factory, schemaVersion: 2, migrations: { 1: (record) => ({ ...record, value: (record.value as number) / 100 }) } });
    expect(await repository.list('settings')).toEqual([{ key: 'masterVolume', value: 0.5 }]);
    // The migrated record is written back; the newer one is left as it was.
    expect(await rawRecords(factory)).toEqual([
      { key: 'broken' },
      { key: 'fromTheFuture', schemaVersion: 9, value: 'keep me' },
      { key: 'masterVolume', schemaVersion: 2, value: 0.5 },
    ]);
  });

  it('carries on in memory when there is no IndexedDB', async () => {
    const repository = await openRepository({ indexedDB: null });
    expect(repository.status()).toEqual({ kind: 'memory', reason: 'This browser has no IndexedDB.' });
    await repository.set('settings', 'strobes', false);
    expect(await repository.get('settings', 'strobes')).toBe(false);
  });

  it('carries on in memory when IndexedDB refuses to open (private browsing, blocked storage)', async () => {
    const factory = new IDBFactory();
    factory.open = () => {
      throw new DOMException('The operation is insecure.', 'SecurityError');
    };
    const repository = await openRepository({ indexedDB: factory });
    expect(repository.status()).toEqual({ kind: 'memory', reason: 'The operation is insecure.' });
    await repository.set('settings', 'masterVolume', 0.3);
    expect(await repository.list('settings')).toEqual([{ key: 'masterVolume', value: 0.3 }]);
  });

  it('carries on in memory when IndexedDB never answers', async () => {
    const factory = new IDBFactory();
    factory.open = () => ({ addEventListener: () => {} }) as unknown as IDBOpenDBRequest;
    const repository = await openRepository({ indexedDB: factory, timeoutMs: 10 });
    expect(repository.status()).toEqual({ kind: 'memory', reason: "IndexedDB didn't open within 10 ms" });
  });

  it('falls back to memory, and says so, when a write fails', async () => {
    const { factory, fail } = failingWrites();
    const repository = await openRepository({ indexedDB: factory });
    const changes = vi.fn();
    repository.onStatusChange(changes);
    await repository.set('settings', 'masterVolume', 0.9);
    fail();
    await repository.set('settings', 'masterVolume', 0.1);
    expect(repository.status()).toEqual({ kind: 'memory', reason: 'The quota has been exceeded.' });
    expect(changes).toHaveBeenCalledExactlyOnceWith({ kind: 'memory', reason: 'The quota has been exceeded.' });
    // The change still applies for the rest of the visit.
    expect(await repository.get('settings', 'masterVolume')).toBe(0.1);
    await repository.set('settings', 'strobes', false);
    expect(await repository.list('settings')).toEqual([
      { key: 'masterVolume', value: 0.1 },
      { key: 'strobes', value: false },
    ]);
  });
});
