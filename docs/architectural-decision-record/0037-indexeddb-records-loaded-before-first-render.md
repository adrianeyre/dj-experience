# Saved data in IndexedDB, read into memory before the app first renders

The persistence repository (ADR-0002, ADR-0020) has one implementation, on IndexedDB. Each collection (only `settings` for now; progress and the Library come later) is an object store. Each saved value is its own record, `{ key, schemaVersion, value }`: settings are one record per setting, so a change writes only that setting.

When the app starts, it opens the database and the migration runner reads every record, brings older ones up to the current `schemaVersion` and writes them back. Only then does the app render. Reads come from that in-memory copy; writes go to memory and then to IndexedDB. Because the settings, the photosensitivity acknowledgement and reduced-flash mode are in place before the first frame, the warning never flashes up and then disappears, and reduced-flash mode is never briefly off (ADR-0016).

If the browser won't let the page store anything (no IndexedDB, private browsing, blocked site data, an open that never answers within 3 seconds, or a write that fails), the repository carries on in memory for the rest of the visit and the app shows a notice that settings won't be saved.

## Consequences

- Records written by a newer build (a higher `schemaVersion`) are left untouched and not read, so going back to an older build doesn't destroy them.
- The whole of each collection is read at start-up. That's fine for settings and progress; the Library's audio blobs (ADR-0019) will need to be read on demand instead of held in memory.
- Two tabs don't see each other's changes until they reload.
- The IndexedDB database version only changes when an object store is added. Record shapes change through `schemaVersion` and migrations.

## Considered Options

- **localStorage for settings**: rejected. It's synchronous and simpler, but the Library needs IndexedDB anyway, and one store with one migration runner is easier to keep right than two.
- **Rendering first and applying settings when they arrive**: rejected, because the photosensitivity warning and reduced-flash mode must be right from the first frame.
