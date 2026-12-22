# TrackId is the SHA-256 of the file's raw bytes

A Track is identified by the SHA-256 hash of its raw file bytes, computed with `crypto.subtle.digest` in the analysis Worker. The cached analysis (Beat Grid, waveform, Genre) and the Library entries are keyed on this. A renamed or moved copy is the same Track and reuses its analysis. A re-encoded file is a different Track, which is correct, because its audio and timing may differ.

## Considered Options

- **File name, size or modified date**: rejected because it's unstable and can collide.
- **Hashing only part of the file**: rejected. A full hash takes tens to hundreds of milliseconds, even for a large WAV.
