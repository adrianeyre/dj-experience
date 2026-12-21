# Set Recordings and Highlight Clips are made in the browser, from the master and the 3D view

ADR-0026 chose `MediaRecorder` for Set Recordings, with an optional WAV capture. Phase 7 (#108) built it and added Photo Mode and Highlight Clips (PRD §8.6, §11). Three choices came out of real trade-offs.

**What is recorded.** A Set Recording is the Mixer's master output: the Decks, the effects and the sampler, after the limiter, with no Room Effect, cue or crowd (ADR-0035). That's what a DJ's own recording of a gig would be, and it's the same in every Venue. The WAV option uses a second AudioWorklet processor, registered in the playhead's module so the engine still loads one worklet module. It posts the master in blocks over its MessagePort (ADR-0003), and the main thread turns each block into 16-bit samples as it arrives, so a long Set takes two bytes per sample in memory. The backend exposes the master as a `MediaStream` and starts the PCM capture. Recording reads the engine's output and never changes how it plays, so it isn't an engine command (ADR-0010): a recording only listens.

**The Tracklist.** The Tracklist lists a Track when it leads the master (`leadDeck`, ADR-0013, ADR-0030), checked four times a second while recording, with the time it took over. A Track that's only loaded, or mixed in underneath and pulled out again, doesn't count as played.

**Highlight Clips.** A Highlight Clip keeps the last few seconds of the 3D view (`canvas.captureStream`) and the master when a Drop lands at high Crowd Energy (the game's `DropLanded` event with `highEnergy`). A `MediaRecorder` file can't be cut from the middle, because only its start has the headers a player needs, and re-encoding in the browser would need a WebAssembly encoder. So two recorders run on the same stream, started half a segment apart (12 seconds), and each restarts when it's a segment old. One of them has always been running for between 6 and 12 seconds. Two seconds after a big Drop, so the clip shows the Drop itself, the older one stops and its file becomes the clip, and a fresh recorder takes its place. The price is two video encoders running through a Set. Highlight Clips are a setting, on by default, so a player whose frame rate suffers can turn them off. At most ten clips are kept per Set, and the oldest go first.

Everything stays in memory in the tab until the player downloads it, from the HUD or the Set Summary. A new Set starts with an empty list. Nothing is uploaded (ADR-0002, ADR-0026).

**Photo Mode.** Photo Mode saves the 3D canvas as a PNG. It draws a frame and reads the canvas in the same task, so it doesn't need `preserveDrawingBuffer` (which would cost every frame). Freezing the moment stops the Booth's frame loop, and Photo Mode draws a single frame each time the player moves the camera, so the lights and crowd stay frozen while the music carries on.

## Consequences

- The file format of a compressed recording or clip depends on the browser (WebM on Chromium and Firefox, MP4 on Safari). WAV is the same everywhere.
- A browser with no `MediaRecorder` type for audio offers only WAV. One that can't record the canvas says Highlight Clips aren't available. Neither stops the Set.
- Recordings and clips are lost if the tab closes before they're downloaded. Keeping them in IndexedDB would need quota and clean-up rules, and can come later.
