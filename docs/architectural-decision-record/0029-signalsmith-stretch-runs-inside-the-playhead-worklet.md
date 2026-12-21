# Signalsmith Stretch runs inside the playhead worklet, through a patched export

Outcome of the Signalsmith Stretch spike (#14). The `signalsmith-stretch` npm package only offers its own AudioWorkletNode. It also builds the WebAssembly module that node uses, so a one-line `pnpm patch` (`patches/signalsmith-stretch@1.3.2.patch`) exports that module's factory as `createStretchWasm`. The playhead worklet instantiates the module itself and drives it through `createSignalsmithStretcher` (`packages/audio-engine/src/dsp/signalsmith.ts`). Each block, it fills Stretch's input window from the Track at the playhead and seeks Stretch to it. The window ends `inputLatency × rate + outputLatency` samples ahead of the playhead, which lines the stretched output up with the raw playhead to within about 1 ms. So key lock adds no delay, and switching between raw and stretched audio is a 20 ms crossfade with no echo or click. Key lock is off while the Stretch module loads, and if it fails to load, key lock reports itself unavailable.

## Measurements

- It runs in Chromium, Firefox and WebKit with no COOP/COEP headers. Playwright checks that the page is not cross-origin isolated and that the stretched worklet holds pitch. In Firefox 162, `crossOriginIsolated` is false and `SharedArrayBuffer` is undefined, yet Stretch loads and holds a 440 Hz tone at 440 to 440.5 Hz at rates 0.84, 0.92, 1.08 and 1.16. With key lock off, the same tone plays at 370 to 511 Hz.
- Pitch holds at ±8% and ±16% tempo. Vitest runs the same WebAssembly in Node: a 440 Hz tone stays at 440 Hz at rates 0.84, 0.92, 1.08 and 1.16, and follows the tempo with key lock off. The browser test repeats this at +16%.
- Switching key lock on and off mid-playback, and bypassing it while the jog is touched, never makes a step larger than a clean sine's.
- CPU for one Deck at +8%, measured by rendering 20 s of the real worklet in an `OfflineAudioContext` (the `key-lock-cpu` Playwright test prints it on every run):

| Runtime | Without key lock | With key lock |
| --- | --- | --- |
| Chromium (Apple silicon) | 0.16% of a core | 1.34% of a core |
| WebKit (Apple silicon) | 0.17% of a core | 1.32% of a core |
| Node, the WebAssembly alone | | 1.6 to 1.9% of a core |
| Firefox 162 (Linux in Docker, Apple silicon) | 0.37 to 0.40% of a core | 1.85 to 1.96% of a core |

Firefox has no `OfflineAudioContext.suspend()`, so its render is timed from the start, including Stretch's load. That makes its figure a slight overestimate.

## Considered Options

- **The package's own AudioWorkletNode** for each Deck: that's a second node per Deck with its own idea of position. It breaks the one-playhead rule (ADR-0007), and can't bypass key lock on the exact sample the jog is touched.
- **Vendoring the package's file into the repo**: harder to upgrade and to audit than a patch, which shows exactly what changed.
- **Our own phase vocoder**: possible, but a lot of work for worse quality.

## Consequences

- Upgrading `signalsmith-stretch` means re-applying the patch (`pnpm patch`), and checking the lookahead alignment test still passes.
- Stretch's own latency (about 60 ms in and 60 ms out at 48 kHz) is hidden by reading ahead. Jumps while key lock is on are smoothed by Stretch rather than by the playhead's 2 ms crossfade.
