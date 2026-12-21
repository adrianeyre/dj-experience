/**
 * The persistence repository (ADR-0002, ADR-0020, ADR-0037): the one seam
 * between the app and where its data is saved. Its only implementation keeps
 * records in IndexedDB. When the browser won't let the page store anything
 * (private browsing, blocked site data, a full disk), it carries on in memory
 * and says so, so the player knows their settings and progress will reset
 * when the page closes.
 *
 * Every collection is read into memory when the repository opens, after the
 * migration runner has brought its records up to the current schema. Reads
 * come from memory; writes go to memory and then to IndexedDB.
 *
 * The Library's analysis and audio are too big to hold in memory, so they live
 * in on-demand collections (ADR-0043): each record is read, and migrated, only
 * when it's asked for.
 */
import { migrateRecord, MIGRATIONS, runMigrations, SCHEMA_VERSION, type Migrations, type StoredRecord } from './records.ts';

/**
 * The collections read into memory at start-up: settings, career progress (XP,
 * unlocks, Reputation, Achievements) and the Library's list of Tracks.
 */
export const COLLECTIONS = ['settings', 'progress', 'library'] as const;
export type Collection = (typeof COLLECTIONS)[number];

/**
 * Collections read one record at a time, never all at once (ADR-0043): each
 * Track's cached analysis, and its audio (a file handle or the file's Blob).
 */
export const ON_DEMAND_COLLECTIONS = ['analysis', 'files'] as const;
export type OnDemandCollection = (typeof ON_DEMAND_COLLECTIONS)[number];

export interface Entry {
  key: string;
  value: unknown;
}

/** Saved data, by collection and key. Values must be structured-cloneable. */
export interface Repository {
  /** The value saved under a key, or undefined if there isn't one. */
  get(collection: Collection, key: string): Promise<unknown>;
  /** Saves a value under a key, replacing any value already there. */
  set(collection: Collection, key: string, value: unknown): Promise<void>;
  /** Every value in a collection. */
  list(collection: Collection): Promise<Entry[]>;
  /** Removes the value under a key, if there is one. */
  delete(collection: Collection, key: string): Promise<void>;
}

/**
 * Large records, read on demand (ADR-0043). Unlike `set`, a failed write here
 * rejects (a full disk, say) and the rest of the repository carries on saving.
 */
export interface OnDemandRepository {
  /** The value saved under a key, brought up to the current schema, or undefined. */
  getOnDemand(collection: OnDemandCollection, key: string): Promise<unknown>;
  setOnDemand(collection: OnDemandCollection, key: string, value: unknown): Promise<void>;
  deleteOnDemand(collection: OnDemandCollection, key: string): Promise<void>;
}

export type StorageStatus =
  /** Saving to IndexedDB. */
  | { kind: 'saved' }
  /** Keeping everything in memory, because the browser wouldn't let the page save it. */
  | { kind: 'memory'; reason: string };

export interface AppRepository extends Repository, OnDemandRepository {
  status(): StorageStatus;
  /** Called when storage stops working and the repository falls back to memory. */
  onStatusChange(listener: (status: StorageStatus) => void): () => void;
}

export interface OpenRepositoryOptions {
  /** The IndexedDB factory: `window.indexedDB` by default, or a fake one in tests. Null means there isn't one. */
  indexedDB?: IDBFactory | null;
  /** The database's name. */
  name?: string;
  migrations?: Migrations;
  /** The schema version records are migrated to and written with. Only tests change it. */
  schemaVersion?: number;
  /** How long to wait for the database to open before carrying on in memory. */
  timeoutMs?: number;
}

export const DATABASE_NAME = 'dj-experience';
/** IndexedDB's own version: bump it when an object store is added (not when a record's schema changes). 2 added `progress`, 3 the Library's stores. */
export const DATABASE_VERSION = 3;
const OPEN_TIMEOUT_MS = 3000;

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.addEventListener('success', () => resolve(req.result));
    req.addEventListener('error', () => reject(req.error ?? new Error('IndexedDB request failed')));
  });
}

function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.addEventListener('complete', () => resolve());
    transaction.addEventListener('error', () => reject(transaction.error ?? new Error('IndexedDB transaction failed')));
    transaction.addEventListener('abort', () => reject(transaction.error ?? new Error('IndexedDB transaction aborted')));
  });
}

function openDatabase(factory: IDBFactory, name: string, timeoutMs: number): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const settle = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fn();
    };
    const timer = setTimeout(() => settle(() => reject(new Error(`IndexedDB didn't open within ${timeoutMs} ms`))), timeoutMs);
    let req: IDBOpenDBRequest;
    try {
      req = factory.open(name, DATABASE_VERSION);
    } catch (error) {
      settle(() => reject(error));
      return;
    }
    req.addEventListener('upgradeneeded', () => {
      for (const collection of [...COLLECTIONS, ...ON_DEMAND_COLLECTIONS]) {
        if (!req.result.objectStoreNames.contains(collection)) req.result.createObjectStore(collection, { keyPath: 'key' });
      }
    });
    req.addEventListener('success', () => {
      // A database that opens after the timeout is closed again: the app is already running in memory.
      if (settled) req.result.close();
      settle(() => resolve(req.result));
    });
    req.addEventListener('error', () => settle(() => reject(req.error ?? new Error('IndexedDB failed to open'))));
    req.addEventListener('blocked', () => settle(() => reject(new Error('IndexedDB is blocked by another tab'))));
  });
}

const describe = (error: unknown) => (error instanceof Error ? error.message : String(error));

function defaultFactory(): IDBFactory | null {
  try {
    return globalThis.indexedDB ?? null;
  } catch {
    // Some browsers throw on access when site data is blocked.
    return null;
  }
}

/**
 * Opens the repository: IndexedDB if the browser allows it, else memory. It
 * never rejects, so the app always starts.
 */
export async function openRepository({ indexedDB = defaultFactory(), name = DATABASE_NAME, migrations = MIGRATIONS, schemaVersion = SCHEMA_VERSION, timeoutMs = OPEN_TIMEOUT_MS }: OpenRepositoryOptions = {}): Promise<AppRepository> {
  const memory = new Map<Collection, Map<string, unknown>>(COLLECTIONS.map((collection) => [collection, new Map()]));
  // On-demand records only stay in memory when there's no IndexedDB to keep them in.
  const memoryOnDemand = new Map<OnDemandCollection, Map<string, unknown>>(ON_DEMAND_COLLECTIONS.map((collection) => [collection, new Map()]));
  const listeners = new Set<(status: StorageStatus) => void>();
  let database: IDBDatabase | null = null;
  let status: StorageStatus;

  const fallBack = (reason: string) => {
    database?.close();
    database = null;
    status = { kind: 'memory', reason };
    for (const listener of listeners) listener(status);
  };

  if (!indexedDB) {
    status = { kind: 'memory', reason: 'This browser has no IndexedDB.' };
  } else {
    try {
      const db = await openDatabase(indexedDB, name, timeoutMs);
      for (const collection of COLLECTIONS) {
        const raw = await request(db.transaction(collection, 'readonly').objectStore(collection).getAll());
        const { readable } = await runMigrations(
          raw,
          collection,
          async (record) => {
            const transaction = db.transaction(collection, 'readwrite');
            transaction.objectStore(collection).put(record);
            await transactionDone(transaction);
          },
          migrations,
          schemaVersion,
        );
        for (const record of readable) memory.get(collection)!.set(record.key, record.value);
      }
      database = db;
      status = { kind: 'saved' };
    } catch (error) {
      status = { kind: 'memory', reason: describe(error) };
    }
  }

  const write = async (collection: Collection | OnDemandCollection, mutate: (store: IDBObjectStore) => void) => {
    const transaction = database!.transaction(collection, 'readwrite');
    mutate(transaction.objectStore(collection));
    await transactionDone(transaction);
  };

  return {
    async get(collection, key) {
      return memory.get(collection)!.get(key);
    },
    async delete(collection, key) {
      memory.get(collection)!.delete(key);
      if (!database) return;
      try {
        await write(collection, (store) => store.delete(key));
      } catch (error) {
        fallBack(describe(error));
      }
    },
    async getOnDemand(collection, key) {
      if (!database) return memoryOnDemand.get(collection)!.get(key);
      const raw = await request(database.transaction(collection, 'readonly').objectStore(collection).get(key));
      if (raw === undefined) return undefined;
      const result = migrateRecord(raw, collection, migrations, schemaVersion);
      if (result.status === 'migrated') await write(collection, (store) => store.put(result.record)).catch(() => {});
      return result.status === 'current' || result.status === 'migrated' ? result.record.value : undefined;
    },
    async setOnDemand(collection, key, value) {
      if (!database) {
        memoryOnDemand.get(collection)!.set(key, value);
        return;
      }
      const record: StoredRecord = { key, schemaVersion, value };
      await write(collection, (store) => store.put(record));
    },
    async deleteOnDemand(collection, key) {
      memoryOnDemand.get(collection)!.delete(key);
      if (database) await write(collection, (store) => store.delete(key));
    },
    async set(collection, key, value) {
      memory.get(collection)!.set(key, value);
      if (!database) return;
      const record: StoredRecord = { key, schemaVersion, value };
      try {
        const transaction = database.transaction(collection, 'readwrite');
        transaction.objectStore(collection).put(record);
        await transactionDone(transaction);
      } catch (error) {
        fallBack(describe(error));
      }
    },
    async list(collection) {
      return [...memory.get(collection)!].map(([key, value]) => ({ key, value }));
    },
    status: () => status,
    onStatusChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
