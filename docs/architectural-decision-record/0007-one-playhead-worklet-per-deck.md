# One variable-rate playhead worklet per Deck

Each Deck has a single AudioWorklet "playhead" that plays its Track at a variable rate. Every way of moving playback goes through it: the jog wheel, platter drag and scratching, needle drop, pitch bend, the tempo fader, reverse, brake and slip. Deck Models never get their own playback code. They only map their controls onto this playhead (ADR-0011), which is why any Deck Model can sit in either slot and the turntables and CDJs feel the same. Key lock (time-stretch) runs inside the same worklet. It is **bypassed while the platter or jog is touched**, so scratching gives the raw pitch shift of real vinyl rather than a stretched artefact.

## Consequences

- The scratch "feel" lives entirely in the playhead's resampling and smoothing, which is where tuning effort goes (Phase 1).
