import { EMPTY_PROGRESS, type Progress } from '@dj-experience/game';
import { describe, expect, it } from 'vitest';
import { exportProgress, progressFileName, progressFileText, readProgressFile } from '../src/app/progress/progress-file.ts';
import type { SavedBooth } from '../src/app/sampler/booth-save.ts';
import { SCHEMA_VERSION, type StoredRecord } from '../src/app/storage/records.ts';

/** Progress files (#91, ADR-0020, ADR-0044): export, then import through the migration chain. */

const played: Progress = {
  xp: 640,
  setsPlayed: 2,
  unlocks: ['neon-booth-trim', 'house-party'],
  reputation: { club: 14 },
  achievements: { 'first-transition': '2026-12-18' },
  dailyBests: { '2026-12-18': 512 },
};
const now = new Date(2026, 11, 18, 21, 4);
const EMPTY = '.'.repeat(16);
const booth: SavedBooth = {
  choice: { decks: { left: 'vinyl-turntable', right: 'compact-digital' }, mixer: 'battle-mixer', samplers: { right: 'step-sampler' } },
  units: {
    left: { kit: 'drums', steps: Array.from({ length: 16 }, () => EMPTY), samples: Array.from({ length: 16 }, () => null) },
    right: { kit: 'hype', steps: Array.from({ length: 16 }, (_, pad) => (pad === 1 ? 'x...x...x...x...' : EMPTY)), samples: Array.from({ length: 16 }, (_, pad) => (pad === 0 ? 'my-vocal.wav' : null)) },
  },
};

/** A file as a given version of the app would have written it. */
const file = (schemaVersion: number, progress: object) => JSON.stringify({ app: 'dj-experience', kind: 'progress', schemaVersion, exportedAt: '2026-12-01T10:00:00.000Z', progress });

describe('exporting progress', () => {
  it('writes every part of Progress with the current schemaVersion', () => {
    expect(exportProgress(played, now)).toEqual({
      app: 'dj-experience',
      kind: 'progress',
      schemaVersion: SCHEMA_VERSION,
      exportedAt: now.toISOString(),
      progress: played,
    });
  });

  it('names the file with the local date, and writes readable JSON', () => {
    expect(progressFileName(now)).toBe('dj-experience-progress-2026-12-18.json');
    const text = progressFileText(exportProgress(played, now));
    expect(text).toContain('\n  "schemaVersion": 3,\n');
    expect(JSON.parse(text)).toMatchObject({ schemaVersion: 3 });
  });

  it('writes the saved Booth beside Progress, from schema 3 (ADR-0057)', () => {
    expect(exportProgress(played, now, { booth }).progress).toEqual({ ...played, booth });
    expect(exportProgress(played, now, { booth }).progress['booth']).not.toBe(booth);
  });

  it("copies the progress, so later changes don't reach an exported file", () => {
    const exported = exportProgress(played, now);
    expect(exported.progress['unlocks']).not.toBe(played.unlocks);
  });
});

describe('importing progress', () => {
  it('reads back exactly what it exported', () => {
    expect(readProgressFile(progressFileText(exportProgress(played, now)))).toEqual({ ok: true, progress: played, booth: null, schemaVersion: 3, migrated: false });
    expect(readProgressFile(progressFileText(exportProgress(played, now, { booth })))).toEqual({ ok: true, progress: played, booth, schemaVersion: 3, migrated: false });
  });

  it('runs the forward migrations on a file from schema 1', () => {
    const v1 = file(1, { ...played, achievements: { 'first-transition': now.toISOString() } });
    expect(readProgressFile(v1)).toEqual({ ok: true, progress: played, booth: null, schemaVersion: 1, migrated: true });
  });

  it('reads a schema 2 file, which has no saved Booth, so an import leaves the Booth alone', () => {
    expect(readProgressFile(file(2, played))).toEqual({ ok: true, progress: played, booth: null, schemaVersion: 2, migrated: true });
  });

  it('keeps what is sound in a hand-edited Booth, and drops one with no Booth choice', () => {
    const edited = { ...booth, units: { left: { kit: 'polka', steps: ['x'], samples: 'none' }, right: booth.units.right } };
    const result = readProgressFile(file(3, { ...played, booth: edited }));
    expect(result).toMatchObject({ ok: true, booth: { choice: booth.choice, units: { right: booth.units.right, left: { kit: 'drums', samples: Array.from({ length: 16 }, () => null) } } } });
    expect(readProgressFile(file(3, { ...played, booth: { units: booth.units } }))).toMatchObject({ ok: true, booth: null });
  });

  it('chains every migration between the file and the app, one version at a time', () => {
    const migrations = {
      1: (record: StoredRecord) => (record.key === 'xp' ? { ...record, value: (record.value as number) * 10 } : record),
      2: (record: StoredRecord) => (record.key === 'xp' ? { ...record, value: (record.value as number) + 1 } : record),
    };
    const result = readProgressFile(file(1, { xp: 64 }), migrations, 3);
    expect(result).toEqual({ ok: true, progress: { ...EMPTY_PROGRESS, xp: 641 }, booth: null, schemaVersion: 1, migrated: true });
  });

  it('rejects a file from a newer schema than the app supports, with a clear message', () => {
    const result = readProgressFile(file(SCHEMA_VERSION + 1, played));
    expect(result).toEqual({
      ok: false,
      message: `That progress file was exported from a newer version of DJ Experience (schema ${SCHEMA_VERSION + 1}), and this version reads up to schema ${SCHEMA_VERSION}. Reload the page to get the latest version, then import it again. Your progress hasn't changed.`,
    });
  });

  it('rejects files that are not progress files', () => {
    const notOurs = "That file isn't a DJ Experience progress file. Choose a file made with Export progress.";
    expect(readProgressFile('not json')).toEqual({ ok: false, message: notOurs });
    expect(readProgressFile('[]')).toEqual({ ok: false, message: notOurs });
    expect(readProgressFile(JSON.stringify({ app: 'something-else', kind: 'progress', schemaVersion: 2, progress: {} }))).toEqual({ ok: false, message: notOurs });
    expect(readProgressFile(JSON.stringify({ app: 'dj-experience', kind: 'progress', schemaVersion: 2, progress: [] }))).toEqual({ ok: false, message: notOurs });
    for (const schemaVersion of [undefined, 0, 1.5, '2']) {
      expect(readProgressFile(JSON.stringify({ app: 'dj-experience', kind: 'progress', schemaVersion, progress: {} }))).toEqual({
        ok: false,
        message: "That progress file has no valid schemaVersion, so it can't be read.",
      });
    }
  });

  it('rejects a file with no migration path to the current schema', () => {
    expect(readProgressFile(file(1, { xp: 5 }), {}, 2)).toEqual({ ok: false, message: "That progress file can't be read: no migration from schemaVersion 1." });
  });

  it('keeps what is sound in a hand-edited file, and ignores parts it does not know', () => {
    const result = readProgressFile(file(2, { xp: 'lots', reputation: { club: 30 }, somethingElse: 1 }));
    expect(result).toEqual({ ok: true, progress: { ...EMPTY_PROGRESS, reputation: { club: 30 } }, booth: null, schemaVersion: 2, migrated: true });
  });
});
