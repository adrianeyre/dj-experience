# Signalsmith Stretch for key lock

Key lock (master tempo) uses `signalsmith-stretch` (MIT, WebAssembly), built into the playhead worklet from ADR-0007. It is permissively licensed, designed for real-time use, gives good quality for a toy, and needs no SharedArrayBuffer.

## Considered Options

- **Rubber Band** (`rubberband-web`): the best quality, but GPL-2.0+, which ADR-0001 rules out.
- **SoundTouchJS**: pure JS, but LGPL-2.1, lower quality and barely maintained.
