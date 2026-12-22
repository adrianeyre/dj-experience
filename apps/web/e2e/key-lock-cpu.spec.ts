import { expect, test } from '@playwright/test';
import { startTheNight } from './helpers.ts';

/**
 * Measures one Deck's CPU cost, with and without key lock, by rendering the
 * real playhead worklet in an OfflineAudioContext as fast as the browser can
 * (spike #14, ADR-0029). The figures are annotated on the test.
 */
test('one Deck renders far faster than real time, with and without key lock', async ({ page }, testInfo) => {
  await startTheNight(page);
  const seconds = 20;
  const result = await page.evaluate(async (duration) => {
    const url = window.djBackend!.workletUrl;
    const sampleRate = 48_000;
    const tone = Float32Array.from({ length: (duration + 2) * sampleRate }, (_, i) => 0.5 * Math.sin((2 * Math.PI * 440 * i) / sampleRate));

    const render = async (keyLock: boolean) => {
      const context = new OfflineAudioContext(2, duration * sampleRate, sampleRate);
      await context.audioWorklet.addModule(url);
      // The Track and settings go in with the processor, because some browsers only deliver
      // port messages to an offline context's worklet while it renders.
      const messages = [
        { type: 'load', channels: [tone.slice(), tone.slice()], sampleRate },
        { type: 'setTempoRate', rate: 1.08 },
        { type: 'setKeyLock', enabled: keyLock },
        { type: 'play' },
      ];
      const node = new AudioWorkletNode(context, 'dj-playhead', { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2], processorOptions: { messages } });
      node.connect(context.destination);
      let ready = false;
      let activeReports = 0;
      node.port.addEventListener('message', (event: MessageEvent<{ type: string; keyLockActive?: boolean }>) => {
        if (event.data.type === 'keyLockReady') ready = true;
        if (event.data.type === 'report' && event.data.keyLockActive) activeReports += 1;
      });
      node.port.start();
      // Stop just after the start and give Stretch's WebAssembly a moment to load, then time the rest.
      // Browsers that only run the worklet while rendering load it in the first blocks instead.
      // Firefox has no OfflineAudioContext.suspend(), so there the whole render is timed, Stretch's load included.
      const warmUp = 0.05;
      let started = 0;
      if (typeof context.suspend !== 'function') started = performance.now();
      else void context.suspend(warmUp).then(async () => {
        const deadline = performance.now() + 1000;
        while (performance.now() < deadline) {
          if (!keyLock || ready) break;
          await new Promise((resolve) => setTimeout(resolve, 20));
        }
        started = performance.now();
        await context.resume();
      });
      const rendered = await context.startRendering();
      const milliseconds = performance.now() - started;
      await new Promise((resolve) => setTimeout(resolve, 100));
      const tail = rendered.getChannelData(0).subarray(-sampleRate);
      const audible = tail.some((sample) => Math.abs(sample) > 0.1);
      return { milliseconds: (milliseconds * duration) / (duration - warmUp), ready, activeReports, audible };
    };
    // Key lock was heard for this share of the render, if Stretch loaded partway through.
    const stretchedShare = (run: { activeReports: number }) => Math.min(1, run.activeReports / ((duration - 0.05) * 60));

    // Warm up once, so compilation isn't counted.
    await render(true);
    const raw = await render(false);
    const stretched = await render(true);
    return { raw, stretched, stretchedShare: stretchedShare(stretched) };
  }, seconds);

  const percent = (ms: number) => ((ms / (seconds * 1000)) * 100).toFixed(2);
  const line = `${testInfo.project.name}: one Deck uses ${percent(result.raw.milliseconds)}% of a core without key lock and ${percent(result.stretched.milliseconds)}% with it (${seconds} s rendered in ${result.raw.milliseconds.toFixed(0)} ms and ${result.stretched.milliseconds.toFixed(0)} ms, key lock heard for ${(result.stretchedShare * 100).toFixed(0)}% of it)`;
  testInfo.annotations.push({ type: 'cpu', description: line });
  console.log(line);

  expect(result.raw.audible).toBe(true);
  expect(result.stretched.audible).toBe(true);
  expect(result.stretched.ready).toBe(true);
  expect(result.stretchedShare).toBeGreaterThan(0.9);
  // Two Decks with key lock must fit comfortably in real time.
  expect(result.stretched.milliseconds).toBeLessThan(seconds * 1000 * 0.25);
});
