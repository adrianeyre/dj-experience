# Scratching chases the hand's predicted position

Outcome of the scratch-feel spike (#13). Jog and platter input reaches the playhead worklet as relative moves in revolutions (`deck.jog` touch, move and release), whatever the device. While the top is touched, the playhead does not play at a rate the main thread picks. It chases the hand: its target rate is the hand's speed plus the distance to the hand over 12 ms, and the rate is smoothed over 3 ms. That pairing is critically damped, so the record never overshoots a hand it can see. Pointer events arrive only 60 to 120 times a second, so between moves the playhead predicts the hand from its last speed, fading that speed out until the next move is due. On release, the rate eases back to the tempo-fader rate over 60 ms. Touching the jog also bypasses key lock (ADR-0007), so scratches are raw vinyl pitch. The tuning lives in `SCRATCH_TUNING` (`packages/audio-engine/src/dsp/jog.ts`).

## Measurements

`pnpm spike:scratch` renders a baby scratch (quarter-turn strokes, 150 ms each way), a forward scratch (a 100 ms push and a 200 ms return) and a stroke that stops dead. Each is compared with a reference clip: the same hand movement played back with no latency and no smoothing. It writes every rendering and its reference as WAVs for listening. Lag is in milliseconds of time; overshoot is in milliseconds of audio.

| Gesture | Tuning | 60 Hz input: lag | 60 Hz: overshoot | 120 Hz input: lag | 120 Hz: overshoot |
| --- | --- | --- | --- | --- | --- |
| Baby scratch | Chase 12 ms | 21.3 ms | 0 | 18.7 ms | 0 |
| Baby scratch | Chase 12 ms + prediction (chosen) | 10.7 ms | 10.5 ms | 8.0 ms | 3.0 ms |
| Forward scratch | Chase 12 ms | 24.0 ms | 0 | 18.7 ms | 0 |
| Forward scratch | Chase 12 ms + prediction (chosen) | 16.0 ms | 22.0 ms | 10.7 ms | 4.5 ms |
| Stroke and stop | Chase 12 ms | 21.3 ms | 0 | 18.7 ms | 0 |
| Stroke and stop | Chase 12 ms + prediction (chosen) | 13.3 ms | 24.9 ms | 10.7 ms | 6.8 ms |

Browser latency, as `AudioContext.baseLatency` and `outputLatency` report it under Playwright (the "latency figures" test prints them on every run):

| Browser | Sample rate | Base latency | Output latency |
| --- | --- | --- | --- |
| Chromium (headless, macOS) | 48 kHz | 5.3 ms | 24.0 ms |
| WebKit (headless, macOS) | 48 kHz | 2.7 ms | 15.6 ms |
| Firefox 162 (headless, Linux in Docker, PulseAudio null sink) | 44.1 kHz | 0 ms | 35.7 ms |

Headless figures come from virtual devices. Firefox doesn't launch under Playwright on the macOS dev machine, so its figures come from the Linux Playwright image, which has the same Firefox build as CI. Firefox reports `baseLatency` as 0. Real hardware is on the app's Debug page, and is logged to the console when the night starts.

## Considered Options

- **Chase without prediction**: never overshoots, but trails the hand by 19 to 24 ms on top of the browser's output latency.
- **A tighter 6 ms chase**: 11 to 19 ms of lag. It follows every step of the 60 Hz input, so the rate goes zipper-rough.
- **Rate set by the main thread** (it differentiates pointer moves and sends rates): message timing jitter goes straight into the pitch, and the position drifts from the hand.
- **Main thread sends the hand position and the worklet sets its rate to match**: the same as chasing, but absolute positions break when the Track changes under a held jog.

## Consequences

- Input devices only need to send relative movement. MIDI jogs and the 3D platter use the same commands as the 2D jog wheel.
- A dead stop overshoots by at most half of one input event's movement, then settles back. That's about 4 ms of time at scratch speed.
- Browser output latency still adds 15 to 25 ms that hardware doesn't have, as PRD §4.2 accepts.
