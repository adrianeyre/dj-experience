/**
 * Progress files (ADR-0020, ADR-0044): the player's Progress written to a
 * JSON file, so it can move to another browser or device, and read back in.
 *
 * A file carries the `schemaVersion` its records were written with. Reading
 * one runs the same forward migrations the repository runs on load, so a file
 * from an older version of the app still imports. A file from a newer version
 * is refused with a clear message, because this version can't know what its
 * records mean. Settings aren't in the file: they belong to each browser
 * (its graphics, its photosensitivity acknowledgement). From schema 3 the
 * saved Booth is in it too (ADR-0057): the picks, and each Sampler Model
 * unit's kit, pattern and own samples' names. The samples' audio stays in the
 * browser it was chosen in, as the Library's does (ADR-0019), so in another
 * browser those pads play their kit sounds until the files are chosen again.
 *
 * These are pure functions. The Progress panel downloads and picks the file,
 * and asks the player before an import replaces their Progress.
 */
import { dailyDate, parseProgress, PROGRESS_KEYS, type Progress } from '@dj-experience/game';
import { BOOTH_RECORD, parseSavedBooth, type SavedBooth } from '../sampler/booth-save.ts';
import { MIGRATIONS, migrateRecord, SCHEMA_VERSION, type Migrations } from '../storage/records.ts';

/** What every progress file says it is, so a different JSON file isn't mistaken for one. */
export const PROGRESS_FILE_APP = 'dj-experience';
export const PROGRESS_FILE_KIND = 'progress';
/** Far bigger than any real progress file; anything larger isn't one. */
export const PROGRESS_FILE_MAX_BYTES = 1_000_000;

export interface ProgressFile {
  app: typeof PROGRESS_FILE_APP;
  kind: typeof PROGRESS_FILE_KIND;
  /** The schema version the progress was written with. */
  schemaVersion: number;
  /** When the file was exported, as an ISO timestamp. */
  exportedAt: string;
  /** One value per part of Progress, as the repository saves them, and the saved Booth (`booth`) from schema 3. */
  progress: Record<string, unknown>;
}

/** The file for some Progress, and the saved Booth if there is one, at the current schema version. */
export function exportProgress(progress: Progress, now: Date, { booth = null, schemaVersion = SCHEMA_VERSION }: { booth?: SavedBooth | null; schemaVersion?: number } = {}): ProgressFile {
  return {
    app: PROGRESS_FILE_APP,
    kind: PROGRESS_FILE_KIND,
    schemaVersion,
    exportedAt: now.toISOString(),
    progress: {
      ...Object.fromEntries(PROGRESS_KEYS.map((key) => [key, structuredClone(progress[key])])),
      ...(booth ? { [BOOTH_RECORD]: structuredClone(booth) } : {}),
    },
  };
}

/** The file's text: indented, so a player can read it. */
export const progressFileText = (file: ProgressFile): string => `${JSON.stringify(file, null, 2)}\n`;

/** The download's name, with the date in the player's own calendar. */
export const progressFileName = (now: Date): string => `dj-experience-progress-${dailyDate(now)}.json`;

export type ProgressFileResult =
  /** Readable: the Progress it holds, brought up to the current schema, and its saved Booth (null in a file without one, such as schema 2's). */
  | { ok: true; progress: Progress; booth: SavedBooth | null; schemaVersion: number; migrated: boolean }
  /** Not importable, with a message for the player. */
  | { ok: false; message: string };

const NOT_A_PROGRESS_FILE = "That file isn't a DJ Experience progress file. Choose a file made with Export progress.";
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * Reads a progress file's text: checks it's a progress file, refuses one
 * from a newer schema, migrates older records forward, and parses what's left
 * the same way saved Progress is parsed.
 */
export function readProgressFile(text: string, migrations: Migrations = MIGRATIONS, target = SCHEMA_VERSION): ProgressFileResult {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { ok: false, message: NOT_A_PROGRESS_FILE };
  }
  if (!isRecord(data) || data['app'] !== PROGRESS_FILE_APP || data['kind'] !== PROGRESS_FILE_KIND) return { ok: false, message: NOT_A_PROGRESS_FILE };

  const schemaVersion = data['schemaVersion'];
  if (typeof schemaVersion !== 'number' || !Number.isInteger(schemaVersion) || schemaVersion < 1) {
    return { ok: false, message: "That progress file has no valid schemaVersion, so it can't be read." };
  }
  if (schemaVersion > target) {
    return {
      ok: false,
      message: `That progress file was exported from a newer version of DJ Experience (schema ${schemaVersion}), and this version reads up to schema ${target}. Reload the page to get the latest version, then import it again. Your progress hasn't changed.`,
    };
  }
  const saved = data['progress'];
  if (!isRecord(saved)) return { ok: false, message: NOT_A_PROGRESS_FILE };

  const values: Partial<Record<keyof Progress | typeof BOOTH_RECORD, unknown>> = {};
  for (const key of [...PROGRESS_KEYS, BOOTH_RECORD] as const) {
    if (!(key in saved)) continue;
    const result = migrateRecord({ key, schemaVersion, value: saved[key] }, 'progress', migrations, target);
    if (result.status === 'current' || result.status === 'migrated') values[key] = result.record.value;
    else return { ok: false, message: `That progress file can't be read: ${result.status === 'newer' ? `schema ${result.schemaVersion} is newer than this version` : result.reason}.` };
  }
  return { ok: true, progress: parseProgress(values), booth: parseSavedBooth(values[BOOTH_RECORD]), schemaVersion, migrated: schemaVersion < target };
}
