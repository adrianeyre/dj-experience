# Our own constant-tempo Beat Grid detector

BPM and Beat Grid detection is our own code. It builds an onset envelope, finds the tempo by autocorrelation, then fits the phase. It runs in the analysis Web Worker and produces a constant-tempo Beat Grid: BPM, first-downbeat offset and a confidence score. Every Beat Grid in v1 is constant-tempo. The target is dance music, where that holds, and the PRD accepts imperfection, with tap tempo and nudge as corrections. The detector sits behind an `Analyser` interface so it can be swapped out.

## Considered Options

- **Essentia.js**: capable, but AGPL-3.0, which ADR-0001 rules out.
- **web-audio-beat-detector** (MIT): gives only BPM and an offset, with no confidence score, which isn't enough for Beat Grids or Clash detection.
- **Variable-tempo grids**: deferred. They make Clash detection, sync and lighting more complex for little gain with the target music.
