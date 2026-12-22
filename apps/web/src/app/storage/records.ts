/**
 * Stored records and the migration runner (ADR-0020, ADR-0037, ADR-0044).
 * Every record the app saves, and every progress file it exports, carries the
 * `schemaVersion` it was written with. When the app loads, and when a
 * progress file is imported, a chain of forward migrations brings older
 * records up to the current version.
 *
 * Schema history:
 * - 1: the first schema.
 * - 2: an Achievement's unlock is saved as the date in the player's own
 *   calendar (YYYY-MM-DD), not an ISO timestamp (ADR-0044).
 * - 3: the `booth` progress record: the Booth choice, with each Sampler
 *   Model unit's kit, pattern and own samples (ADR-0057).
 */
import { dailyDate, isDailyDate } from '@dj-experience/game';

/** The schema version every record is written with today. */
export const SCHEMA_VERSION = 3;

/** One saved value, in one collection, under one key. */
export interface StoredRecord {
  key: string;
  schemaVersion: number;
  value: unknown;
}

/**
 * Turns a record written at version `n` into one at version `n + 1`. The
 * runner sets the new `schemaVersion`; a migration only reshapes the record.
 * It's told which collection the record is in, since a key means something
 * only within its collection.
 */
export type Migration = (record: StoredRecord, collection: string) => StoredRecord;

/** Migrations by the version they migrate from: `1` turns a version 1 record into a version 2 one. */
export type Migrations = Readonly<Record<number, Migration>>;

/**
 * Schema 1 to 2: the `achievements` progress record maps each Achievement's
 * id to when it unlocked. Version 1 saved an ISO timestamp; version 2 saves
 * the date in the player's own calendar, as YYYY-MM-DD, which is all the
 * Progress panel shows, and keeps the time of day out of exported files. A
 * value that is already a date is kept, and one that isn't a time at all is
 * dropped (parseProgress would have kept it as a meaningless string).
 */
export function achievementDatesMigration(record: StoredRecord, collection: string): StoredRecord {
  if (collection !== 'progress' || record.key !== 'achievements') return record;
  const value = record.value;
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return record;
  const dates: Record<string, string> = {};
  for (const [id, at] of Object.entries(value)) {
    if (typeof at !== 'string') continue;
    if (isDailyDate(at)) {
      dates[id] = at;
      continue;
    }
    const time = Date.parse(at);
    if (Number.isFinite(time)) dates[id] = dailyDate(new Date(time));
  }
  return { ...record, value: dates };
}

/**
 * Schema 2 to 3 adds the `booth` progress record (ADR-0057): the Booth choice,
 * and each Sampler Model unit's kit, pattern and the names of its own samples,
 * restored next Set. Nothing saved before had that shape, and no other record
 * changes, so every schema 2 record is carried over as it is, only at the new
 * version. A schema 2 progress file has no `booth`, so importing one leaves
 * the player's Booth alone.
 */
export function boothRecordMigration(record: StoredRecord): StoredRecord {
  return record;
}

/** The app's migrations. */
export const MIGRATIONS: Migrations = { 1: achievementDatesMigration, 2: boothRecordMigration };

export type MigrationResult =
  /** Already at the current version. */
  | { status: 'current'; record: StoredRecord }
  /** Brought up to the current version; it needs writing back. */
  | { status: 'migrated'; record: StoredRecord }
  /** Written by a newer version of the app, so this one can't read it. It's left alone. */
  | { status: 'newer'; schemaVersion: number }
  /** Not a record, or a version with no migration path. */
  | { status: 'unreadable'; reason: string };

export function isStoredRecord(value: unknown): value is StoredRecord {
  if (typeof value !== 'object' || value === null) return false;
  const record = value as Partial<StoredRecord>;
  return typeof record.key === 'string' && Number.isInteger(record.schemaVersion) && 'value' in record;
}

/** Brings one record in a collection up to `target`, one version at a time. */
export function migrateRecord(raw: unknown, collection: string, migrations: Migrations = MIGRATIONS, target = SCHEMA_VERSION): MigrationResult {
  if (!isStoredRecord(raw)) return { status: 'unreadable', reason: 'not a stored record' };
  if (raw.schemaVersion > target) return { status: 'newer', schemaVersion: raw.schemaVersion };
  if (raw.schemaVersion < 1) return { status: 'unreadable', reason: `schemaVersion ${raw.schemaVersion} is not a version` };
  let record = raw;
  while (record.schemaVersion < target) {
    const migration = migrations[record.schemaVersion];
    if (!migration) return { status: 'unreadable', reason: `no migration from schemaVersion ${record.schemaVersion}` };
    record = { ...migration(record, collection), key: record.key, schemaVersion: record.schemaVersion + 1 };
  }
  return record === raw ? { status: 'current', record } : { status: 'migrated', record };
}

/** What a migration run did, for logging and tests. */
export interface MigrationReport {
  current: number;
  migrated: number;
  newer: number;
  unreadable: number;
}

/**
 * Runs the migrations over every record in a collection. Migrated records are
 * passed to `write`; records from a newer app are left untouched, so going back
 * to an older build never destroys them. Returns the records the app can read.
 */
export async function runMigrations(
  records: readonly unknown[],
  collection: string,
  write: (record: StoredRecord) => Promise<void>,
  migrations: Migrations = MIGRATIONS,
  target = SCHEMA_VERSION,
): Promise<{ readable: StoredRecord[]; report: MigrationReport }> {
  const readable: StoredRecord[] = [];
  const report: MigrationReport = { current: 0, migrated: 0, newer: 0, unreadable: 0 };
  for (const raw of records) {
    const result = migrateRecord(raw, collection, migrations, target);
    report[result.status] += 1;
    if (result.status === 'migrated') await write(result.record);
    if (result.status === 'current' || result.status === 'migrated') readable.push(result.record);
  }
  return { readable, report };
}
