# No SharedArrayBuffer: worklets talk over MessagePort only

GitHub Pages cannot send COOP/COEP headers, so the page is never cross-origin isolated and SharedArrayBuffer is unavailable. The main thread and the AudioWorklets therefore communicate only through `MessagePort`. Commands go in as messages. Each worklet reports playhead position and state about 60 times a second, and readers estimate positions between reports using `AudioContext.currentTime`. Libraries that need SharedArrayBuffer or cross-origin isolation are not allowed.

## Considered Options

- **coi-serviceworker** (a service worker that adds COOP/COEP headers to responses): rejected. It needs a reload on the first visit, behaves differently across browsers, and breaks cross-origin asset loading (ADR-0024). It would be a fragile foundation for the most important subsystem.
