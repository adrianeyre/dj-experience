# Local-only progress with versioned schemas and JSON export

Settings, progress, unlocks, achievements, local best Scores and the Library live only in the browser (localStorage and IndexedDB, behind the repository interface from ADR-0002). Every stored record and every JSON export carries a `schemaVersion`. A chain of forward migrations runs on load and on import. Importing data from a newer schema than the app understands is rejected with a clear message. Players can export and import progress as JSON to move between devices, and are warned that clearing browser data resets their progress.
