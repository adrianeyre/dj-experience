# The engine enforces each model's capabilities, and the Playhead gains a motor, Slip and Reverse

ADR-0011 maps a Gear Manifest's controls onto engine capability flags. Until Phase 6 the flags were only checked when a manifest loaded: a model without `reverse` simply had no reverse button. Issue #102 asks that slip and reverse work only on Deck Models that have them, and the keyboard, MIDI and tutorial scripts send commands too, not just the 3D panel. So the Booth's gear now puts its capabilities into the engine:

- **`deck.setCapabilities`** gives a Deck what its Deck Model can do: `reverse`, `slip`, `keyLock`, `vinylMode` (`switchable`, or `always` for a turntable), its `platterSpeeds` and its `tempoRanges`. **`mixer.setCapabilities`** gives the Mixer its EQ band count and whether it has an effects section. The app sends both whenever the Booth is built or changed, and they work before the night starts.
- The engine **refuses** a command beyond them with a `CommandRejected` reason (for example "This Deck Model can't play in reverse"), whatever sent it, and **switches off** what a newly placed model lacks: reverse, slip and Key Lock go off, vinyl mode goes on for a turntable, the platter speed and tempo range move to the nearest the model has. A new EQ band count rebuilds the Channels' EQ in the graph, flat.
- Without a Booth (the engine's own tests, the debug panel's "Any Deck Model"), `ANY_DECK_MODEL` allows everything, as before.

The Playhead (ADR-0007) gains three things, all in the worklet kernel so they're sample-accurate and tested in Vitest:

- **A motor**: `deck.play` and `deck.pause` take an optional `motorRampSeconds`, and the motor's speed ramps linearly from stopped to the tempo rate, or back, over that time. A turntable's start/stop button uses its manifest's start-up and brake times; a CDJ-style play button still starts and stops dead. **Platter speed** (33 or 45) multiplies the motor's rate, so 45 plays 1.35 times as fast and the BPM, Sync and effects follow.
- **Reverse** flips the motor's direction. Loops wrap the other way, and reaching the start of the Track stops the Deck.
- **Slip**: while slip is on, a silent slip playhead keeps running forwards at the motor's speed from the moment the heard playhead is diverted (a scratch or held platter, a loop, reverse) and the heard playhead returns to it when the diversion ends (release, loop exit, reverse off). A seek or Hot Cue moves both. The snapshot shows the slip position so screens can draw it.

**The effects section** of a club Mixer Model (#101) is part of the Mixer graph: an echo (a delay line with feedback, up to 8 seconds) and a flanger (a short modulated delay with feedback), sent from one Channel after its fader or from the master, and returned to the master. The beat selector syncs the effect's time to the target Deck's BPM, or for the master to the Deck heard loudest, falling back to 120 BPM without a Beat Grid, and resyncs when the tempo changes. More effects (reverb, sweep filter) are left to #103.

**The battle Mixer Model's curve control** is `mixer.setCrossfaderShape`, from 0 (the blend curve) to 1 (a cut that reaches full level 1.2% of the travel from the edge), so scratch DJs can set how sharp the cut is.

## Consequences

- Every input gets the same limits, and a test can check a model's limits with the engine alone.
- The engine needs telling about the gear. The app does it in one place (`applyBoothToEngine`), on start-up and whenever the Booth changes.
- Slip, reverse and the motor are more state in the kernel, each with its own tests (`turntable-slip-reverse.test.ts`).
- Effects are fixed parameters on Web Audio nodes, not a plug-in system. Adding #103's effects means more nodes in the same section.

## Considered Options

- **Limits in the 3D controls only**: rejected; MIDI, the keyboard and scripts would bypass them.
- **A slip playhead in the main thread, estimated from reports**: rejected; it would drift from the audio and return to the wrong beat.
- **Effects as an AudioWorklet**: rejected for now; delays, an oscillator and gains already do it with no extra worklet, and the graph is easy to test in the fake backend.
