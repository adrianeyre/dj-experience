# Headphone cue on a single output device

Headphone cueing uses one audio output. A Cue Mix knob blends cue and master, and a Split Cue mode puts master in one ear and cue in the other (each in mono), as on real mixers. Most players have a single output, usually headphones on a laptop, and one AudioContext keeps the decks on one clock.

## Considered Options

- **A second output device through `AudioContext.setSinkId`**: deferred. It needs a second AudioContext whose clock drifts from the first, and browser support is incomplete. Revisit only as a Chromium-only option.
