# Progress files carry Progress only, and schema 2 saves Achievement dates as local dates

ADR-0020 says players can export and import progress as JSON, and that a chain of forward migrations runs on load and on import. This records what goes in the file, how an import works, and the first real migration (#85, #91).

**The Progress file** is JSON: `{ app: "dj-experience", kind: "progress", schemaVersion, exportedAt, progress }`, where `progress` holds one value per Progress record (`xp`, `setsPlayed`, `unlocks`, `reputation`, `achievements`, `dailyBests`), exactly as the repository saves them (ADR-0037). The Progress panel on the "Start the night" screen downloads it as `dj-experience-progress-YYYY-MM-DD.json`.

**Importing** checks `app` and `kind`, then the `schemaVersion`:

- Newer than the app's: refused, with a message that names both versions, says to reload for the latest version, and says the player's progress hasn't changed.
- Older: each value is wrapped as a record at the file's version and run through the same `MIGRATIONS` the repository runs on load, one version at a time.
- The migrated values are parsed with `parseProgress`, so a hand-edited file keeps what is sound.

The player then sees their progress now beside the progress in the file (XP, Sets played, Achievements) and confirms before it replaces theirs. The replacement saves every record and finishes before "Progress imported." shows, so closing the page straight after loses nothing.

**Schema 2**, the first migration: the `achievements` record maps each Achievement's id to the date it unlocked in the player's own calendar (`YYYY-MM-DD`, the same form as `dailyBests`), not to an ISO timestamp. The Progress panel shows that date. The time of day was never shown, and it was the only time of day in an exported file. The migration from schema 1 turns each timestamp into the local date in the browser running the migration, keeps values that are already dates, and drops values that aren't times. Every other record, settings included, only has its `schemaVersion` raised. Migrations are now told which collection a record is in, because a key means something only within its collection.

## Consequences

- Settings stay with each browser: graphics suit the device, and the photosensitivity acknowledgement should be given on each one. The Library isn't in the file either; its audio files and handles can't move between browsers (ADR-0019).
- An import replaces progress. It doesn't merge, so progress earned in the second browser before the import is lost; the confirmation shows both sides and suggests exporting first.
- A schema 1 timestamp near midnight becomes the date in the time zone of the browser that migrates it, which may differ from where it was earned. Only the shown date can change, and only by a day.
- Each later schema change adds one migration to `MIGRATIONS`. Files from any earlier schema keep importing, and the chain is tested.

## Considered Options

- **Exporting settings too**: rejected, for the reasons above.
- **Merging an import with existing progress** (highest XP, union of Unlocks and Achievements): rejected for now. Merging Reputation and Daily bests has no single right answer, and a straight replace is easy to explain.
- **A separate migration chain for files**: rejected. The file holds the same records the repository saves, so one chain keeps the two from drifting apart.
- **Storing Achievement dates as timestamps and only formatting them as dates**: rejected. Nothing needs the time of day, and saving the date matches `dailyBests`.
