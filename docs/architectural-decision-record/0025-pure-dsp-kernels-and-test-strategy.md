# DSP as pure TypeScript kernels; Vitest plus a cross-browser Playwright matrix

Node has no Web Audio, so the DSP and analysis logic (playhead resampling, EQ and filter maths, Clash detection maths, the Beat Grid detector) is written as pure TypeScript functions over sample buffers and plain state. AudioWorklets and Workers are thin wrappers around them. The kernels and the game simulation are unit-tested in Vitest. A small Playwright suite covers real-browser audio behaviour across Chromium, Firefox and WebKit, because AudioWorklet behaviour and latency differ between them.
