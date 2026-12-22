/**
 * Frame times for the crowd (#159, ADR-0054, PRD §12.6): the Club at each
 * Graphics Preset with a Track playing on both Decks, the lights running,
 * the gear drawn from its assets and Crowd Energy high, so the crowd jumps
 * as it does on a Drop. It draws the Mannequin Crowd and the crowd drawn from
 * its assets in turn, and says how many people each drew, and in how many
 * draw calls. The crowd's own FPS safeguard still runs, so a slow GPU shows
 * as fewer people drawn.
 *
 *   pnpm --filter @dj-experience/web perf:crowd [--url <site>] [--gpu hardware|vulkan|software] [--seconds <n>] [--presets low,medium,high] [--crowds mannequins,people] [--uncapped] [--screenshots <dir>]
 *
 * Serve a production build first: `pnpm --filter @dj-experience/web build && pnpm --filter @dj-experience/web preview`.
 * `--gpu hardware` draws with this computer's GPU (Playwright's full
 * Chromium); `vulkan` with it through ANGLE's Vulkan backend in the headless
 * shell, for a Linux computer without a desktop; `software` with SwiftShader,
 * as the browser tests in CI do.
 * PRD §12.6's target at Medium is at least 60 fps average and 45 fps at the
 * 5th percentile on an M1 MacBook Air (120 fps average on the M5 Max stand-in).
 */
import { chromium, devices, type Page } from '@playwright/test';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { loadFixture } from '../../../fixtures/src/index.ts';
import { frameStats } from '../src/app/dev/fps/stats.ts';
import { GRAPHICS_PRESETS } from '../src/app/graphics/presets.ts';

const { values } = parseArgs({
  options: {
    url: { type: 'string', default: 'http://localhost:4173' },
    seconds: { type: 'string', default: '8' },
    gpu: { type: 'string', default: 'hardware' },
    crowds: { type: 'string', default: 'mannequins,people' },
    presets: { type: 'string', default: GRAPHICS_PRESETS.join(',') },
    width: { type: 'string', default: '1440' },
    height: { type: 'string', default: '900' },
    screenshots: { type: 'string' },
    uncapped: { type: 'boolean', default: false },
  },
});
const site = values.url.replace(/\/+$/, '');
const seconds = Number(values.seconds);

const track = await loadFixture('constant-120');
const wav = Buffer.from(track.wav).toString('base64');

async function openClub(page: Page, crowd: string, preset: string): Promise<void> {
  await page.goto(`${site}/app/#/booth`);
  await page.waitForFunction(() => (window.djBooth?.controls().length ?? 0) > 60, undefined, { timeout: 60_000 });
  await page.getByRole('button', { name: 'Start the night' }).click();
  await page.waitForFunction(() => window.djEngine?.getSnapshot().audio === 'running');
  await page.getByRole('button', { name: 'Settings' }).click();
  // The Graphics dropdown: open its list and pick the preset.
  await page.getByRole('group', { name: 'Settings' }).getByLabel('Graphics').click();
  await page.getByRole('listbox').locator(`[role="option"][data-value="${preset}"]`).click();
  await page.waitForFunction((id) => window.djBooth?.graphics().preset === id, preset);
  await page.getByRole('button', { name: 'Settings' }).click();
  const drawn = crowd === 'people' && preset !== 'low' ? 'people' : 'mannequins';
  await page.waitForFunction((want) => window.djBooth?.crowd().crowd === want, drawn, { timeout: 90_000 });
  // A Track playing on both Decks, so the audio and the crowd cost what they do in a Set.
  await page.evaluate((base64) => {
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
    const engine = window.djEngine!;
    engine.send({ type: 'mixer.setMasterLevel', level: 0.1 });
    for (const deck of ['left', 'right'] as const) engine.send({ type: 'deck.load', deck, file: new Blob([bytes], { type: 'audio/wav' }), fileName: 'constant-120.wav' });
  }, wav);
  await page.waitForFunction(() => {
    const decks = window.djEngine!.getSnapshot().decks;
    return Boolean(decks.left.track && decks.right.track);
  });
  await page.evaluate(() => {
    for (const deck of ['left', 'right'] as const) window.djEngine!.send({ type: 'deck.play', deck });
    // The crowd jumps, as on a Drop.
    window.djGame!.send({ type: 'game.setCrowdEnergy', value: 95 });
  });
}

/** Frame times over `seconds`, in milliseconds, from requestAnimationFrame. */
function measureFrames(page: Page): Promise<number[]> {
  return page.evaluate(
    (duration) =>
      new Promise<number[]>((resolve) => {
        const times: number[] = [];
        let last = performance.now();
        const end = last + duration * 1000;
        const tick = (now: number) => {
          times.push(now - last);
          last = now;
          if (now < end) requestAnimationFrame(tick);
          else resolve(times);
        };
        requestAnimationFrame(tick);
      }),
    seconds,
  );
}

// The full Chromium draws with the GPU even headless; the headless shell (Playwright's default) uses SwiftShader.
// `--uncapped` turns off vsync and the frame rate limit, so a fast GPU shows its headroom rather than the display's rate.
const uncapped = values.uncapped ? ['--disable-gpu-vsync', '--disable-frame-rate-limit'] : [];
const vulkan = values.gpu === 'vulkan' ? ['--use-angle=vulkan', '--enable-features=Vulkan', '--ignore-gpu-blocklist', '--enable-gpu'] : [];
const browser = await chromium.launch({ args: ['--mute-audio', ...uncapped, ...vulkan], ...(values.gpu === 'hardware' ? { channel: 'chromium' } : {}) });
const renderer = await browser.newPage().then(async (page) => {
  const name = await page.evaluate(() => {
    const gl = document.createElement('canvas').getContext('webgl2');
    const info = gl?.getExtension('WEBGL_debug_renderer_info');
    return gl && info ? `${String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL))}, multi-draw ${gl.getExtension('WEBGL_multi_draw') ? 'yes' : 'no'}` : 'unknown';
  });
  await page.close();
  return name;
});
console.log(`Crowd frame times: ${site}, ${values.width}×${values.height}, ${seconds} s a run, drawn by ${renderer}\n`);
const rows: string[] = [];
const { defaultBrowserType: _browser, ...desktop } = devices['Desktop Chrome'];

for (const preset of values.presets.split(',')) {
  for (const crowd of values.crowds.split(',')) {
    const origin = new URL(site).origin;
    const storage = [{ name: 'dj-experience:gear-assets', value: 'on' }, ...(crowd === 'people' ? [] : [{ name: 'dj-experience:crowd-assets', value: 'off' }])];
    const context = await browser.newContext({ ...desktop, viewport: { width: Number(values.width), height: Number(values.height) }, storageState: { cookies: [], origins: [{ origin, localStorage: storage }] } });
    const page = await context.newPage();
    try {
      await openClub(page, crowd, preset);
      await page.waitForTimeout(3000);
      const times = await measureFrames(page);
      const stats = frameStats(times);
      const sorted = times.toSorted((a, b) => a - b);
      const median = sorted[Math.floor(sorted.length / 2)]!;
      const view = await page.evaluate(() => window.djBooth!.crowd());
      const graphics = await page.evaluate(() => window.djBooth!.graphics());
      const lods = view.crowd === 'people' ? ` (${view.near} near, ${view.far} far)` : '';
      rows.push(`| ${preset} | ${view.crowd} | ${graphics.pixelRatio} | ${stats.averageFps.toFixed(0)} | ${stats.p5Fps.toFixed(0)} | ${median.toFixed(1)} | ${view.people} of ${view.total}${lods} | ${view.drawCalls} |`);
      console.log(rows.at(-1));
      if (values.screenshots) await page.screenshot({ path: join(values.screenshots, `${values.gpu}-${preset}-${crowd}.png`) });
    } catch (error) {
      rows.push(`| ${preset} | ${crowd} | failed: ${String(error).split('\n')[0]} |`);
      console.log(rows.at(-1));
    }
    await context.close();
  }
}
await browser.close();

console.log('\n| Preset | Crowd | Pixel ratio | Average fps | 5th percentile fps | Median frame ms | People drawn | Crowd draw calls |');
console.log('| --- | --- | ---: | ---: | ---: | ---: | --- | ---: |');
for (const row of rows) console.log(row);
