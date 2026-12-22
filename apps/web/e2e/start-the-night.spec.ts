import { expect, test } from '@playwright/test';
import { snapshot } from './helpers.ts';

test('audio is suspended until "Start the night", then running', async ({ page }) => {
  // Count every AudioContext the page creates, and remember the last one.
  await page.addInitScript(() => {
    const Original = window.AudioContext;
    const created: AudioContext[] = [];
    (window as unknown as { createdContexts: AudioContext[] }).createdContexts = created;
    window.AudioContext = class extends Original {
      constructor(options?: AudioContextOptions) {
        super(options);
        created.push(this);
      }
    };
  });
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));

  await page.goto('/app/');
  await expect(page.getByRole('heading', { level: 1, name: 'The Booth' })).toBeVisible();
  // The 3D Booth is built before the night starts; only the audio waits.
  await expect.poll(() => page.evaluate(() => window.djBooth?.controls().length ?? 0)).toBeGreaterThan(0);
  expect((await snapshot(page)).audio).toBe('suspended');
  expect(await page.evaluate(() => (window as unknown as { createdContexts: AudioContext[] }).createdContexts.length)).toBe(0);

  await page.getByRole('button', { name: 'Start the night' }).click();

  await expect(page.getByRole('button', { name: 'Start the night' })).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => (window as unknown as { createdContexts: AudioContext[] }).createdContexts.map((c) => c.state))).toEqual(['running']);
  // The engine is running once its worklet has loaded, a moment after the AudioContext.
  await expect.poll(() => snapshot(page).then((s) => s.audio)).toBe('running');
  expect(errors).toEqual([]);
});

test('latency figures are reported for the scratch-feel spike', async ({ page }, testInfo) => {
  await page.goto('/app/');
  await page.getByRole('button', { name: 'Start the night' }).click();
  await expect.poll(() => snapshot(page).then((s) => s.audio)).toBe('running');
  const { sampleRate, baseLatency, outputLatency } = await snapshot(page);
  expect(sampleRate).toBeGreaterThan(0);
  expect(baseLatency).not.toBeNull();
  expect(outputLatency).not.toBeNull();
  const line = `${testInfo.project.name}: sampleRate ${sampleRate} Hz, baseLatency ${(baseLatency! * 1000).toFixed(1)} ms, outputLatency ${(outputLatency! * 1000).toFixed(1)} ms`;
  testInfo.annotations.push({ type: 'latency', description: line });
  console.log(line);
});
