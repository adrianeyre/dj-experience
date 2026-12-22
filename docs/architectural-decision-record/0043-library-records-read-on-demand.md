# Library audio and analysis are read on demand, by TrackId

The Library (ADR-0019) lives in the same IndexedDB database and repository as settings and progress (ADR-0037), but in three collections with two loading rules:

- `library`: one small record per Track (title, Genre, Key, BPM, where its audio is), keyed by TrackId (ADR-0018). Like settings and progress, it's read into memory before the app first renders, so the Track picker lists the Library at once.
- `analysis`: each Track's Beat Grid, Drop markers and Waveform, with the player's corrections, keyed by TrackId.
- `files`: each Track's audio, a `FileSystemFileHandle` on Chromium or the file's Blob elsewhere, keyed by TrackId.

`analysis` and `files` are read one record at a time, when a Track loads, and never all at once. Each record still carries a `schemaVersion` and is migrated as it's read (ADR-0020). A failed write to them (a full disk, say) rejects, and the Track isn't kept, but it doesn't switch the whole repository to memory as a failed settings write does: a full Library mustn't stop settings and progress saving.

The engine doesn't know about IndexedDB. It takes an `AnalysisCache` (get and put by TrackId). The analysis Worker hashes the file while it decodes, and the engine asks the cache before analysing. A hit is applied once the Playhead has the Track (`TrackAnalysed` with `cached: true`). The engine saves the analysis after analysing and after every Beat Grid or Drop correction. Cached analysis records carry an `ANALYSIS_VERSION`, so a change to the detector, the Drop finder or the Waveform makes older results be analysed afresh rather than trusted.

## Consequences

- Reloading a Track costs one IndexedDB read for its analysis and one for its audio; nothing else in the Library is held in memory.
- A Track loaded some other way (the dev-only debug panel, tests driving the engine) still has its analysis cached, but isn't added to the Library, because the app doesn't have its file.
- WebKit won't store a Blob in IndexedDB in private browsing, so if storing the Blob fails the file's bytes are stored instead, and loading turns them back into a Blob.
- On Chromium the browser forgets a handle's permission when the page reloads, so loading a Library Track may ask the player to allow access again.

## Considered Options

- **Reading the whole Library into memory, like settings**: rejected. Audio Blobs and Waveforms run to megabytes per Track.
- **A second IndexedDB database for the Library**: rejected. One database keeps one migration runner and one fallback, as ADR-0037 chose.
- **Caching analysis inside the engine package**: rejected. The engine stays free of storage and DOM APIs (ADR-0004), and tests use an in-memory cache.
