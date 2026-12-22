/**
 * The baked-animation crowd spike (#155), throwaway: measures frame times in
 * the Club with the mannequin crowd and with the prototype baked crowd
 * (`src/app/dev/crowd-spike/`), at each Graphics Preset, with a Track playing
 * on both Decks, the lights running and gear drawn from the 3D assets.
 *
 *   pnpm --filter @dj-experience/web spike:crowd [--url <site>] [--gpu hardware|software] [--seconds <n>] [--variants mannequins,vat-f16,vat-u8,bones] [--lod mixed] [--uncapped] [--screenshots <dir>]
 *
 * Bake first (`spike:crowd-bake`), then serve a dev-tools build, which carries
 * the bake: `pnpm --filter @dj-experience/web build:dev-tools && pnpm --filter @dj-experience/web preview:dev-tools`.
 * `--gpu hardware` draws with this computer's GPU (Playwright's full
 * Chromium); `software` draws with SwiftShader, as the browser tests in CI do.
 * The crowd's own FPS safeguard still runs, so the table says how many
 * people were left drawn.
 */
import { chromium, devices, type Page } from '@playwright/test';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { loadFixture } from '../../../fixtures/src/index.ts';
import { frameStats } from '../src/app/dev/fps/stats.ts';
import { GRAPHICS_PRESETS } from '../src/app/graphics/presets.ts';

const { values } = parseArgs({
  options: {
    url: { type: 'string', default: 'http://localhost:4174' },
    seconds: { type: 'string', default: '8' },
    gpu: { type: 'string', default: 'hardware' },
    variants: { type: 'string', default: 'mannequins,vat-f16,vat-u8,bones' },
    presets: { type: 'string', default: GRAPHICS_PRESETS.join(',') },
    lod: { type: 'string', default: 'mixed' },
    near: { type: 'string', default: '2.5' },
    screenshots: { type: 'string' },
    uncapped: { type: 'boolean', default: false },
  },
});
const site = values.url.replace(/\/+$/, '');
const seconds = Number(values.seconds);

const track = await loadFixture('constant-120');
const wav = Buffer.from(track.wav).toString('base64');

async function openClub(page: Page, variant: string, preset: string): Promise<void> {
  const query = variant === 'mannequins' ? '' : `?crowdSpike=${variant}&crowdLod=${values.lod}&crowdNear=${values.near}`;
  await page.goto(`${site}/app/${query}#/booth`);
  await page.waitForFunction(() => (window.djBooth?.controls().length ?? 0) > 60, undefined, { timeout: 60_000 });
  await page.getByRole('button', { name: 'Start the night' }).click();
  await page.waitForFunction(() => window.djEngine?.getSnapshot().audio === 'running');
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('group', { name: 'Settings' }).getByLabel('Graphics').selectOption(preset);
  await page.waitForFunction((id) => window.djBooth?.graphics().preset === id, preset);
  await page.getByRole('button', { name: 'Settings' }).click();
  if (variant !== 'mannequins') {
    await page.waitForFunction(() => window.djCrowdSpike && window.djCrowdSpike.status !== 'loading', undefined, { timeout: 60_000 });
    const spike = await page.evaluate(() => window.djCrowdSpike!);
    if (spike.status !== 'ready') throw new Error(`The spike crowd didn't load: ${spike.message}`);
  }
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
// `--uncapped` turns off vsync and the frame rate limit, so a fast GPU shows its headroom rather than 60 fps.
const uncapped = values.uncapped ? ['--disable-gpu-vsync', '--disable-frame-rate-limit'] : [];
const browser = await chromium.launch({ args: ['--mute-audio', ...uncapped], ...(values.gpu === 'hardware' ? { channel: 'chromium' } : {}) });
const renderer = await browser.newPage().then(async (page) => {
  const name = await page.evaluate(() => {
    const gl = document.createElement('canvas').getContext('webgl2');
    const info = gl?.getExtension('WEBGL_debug_renderer_info');
    return gl && info ? `${String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL))}, max texture ${String(gl.getParameter(gl.MAX_TEXTURE_SIZE))}` : 'unknown';
  });
  await page.close();
  return name;
});
console.log(`Crowd spike: ${site}, ${seconds} s per run, drawn by ${renderer}\n`);
const rows: string[] = [];
const { defaultBrowserType: _browser, ...desktop } = devices['Desktop Chrome'];

for (const preset of values.presets.split(',')) {
  for (const variant of values.variants.split(',')) {
    const context = await browser.newContext({ ...desktop, viewport: { width: 1440, height: 900 }, storageState: { cookies: [], origins: [{ origin: new URL(site).origin, localStorage: [{ name: 'dj-experience:gear-assets', value: 'on' }] }] } });
    const page = await context.newPage();
    try {
      await openClub(page, variant, preset);
      await page.waitForTimeout(3000);
      const times = await measureFrames(page);
      const stats = frameStats(times);
      const sorted = times.toSorted((a, b) => a - b);
      const median = sorted[Math.floor(sorted.length / 2)]!;
      const p95 = sorted[Math.floor(sorted.length * 0.95)]!;
      const crowd = await page.evaluate(() => window.djBooth!.crowd());
      const spike = await page.evaluate(() => window.djCrowdSpike ?? null);
      const triangles = spike ? `${Math.round(spike.triangles / 1000)}k (${spike.near} near, ${spike.far} far)` : '–';
      const graphics = await page.evaluate(() => window.djBooth!.graphics());
      rows.push(`| ${preset} | ${variant} | ${graphics.pixelRatio} | ${stats.averageFps.toFixed(0)} | ${stats.p5Fps.toFixed(0)} | ${median.toFixed(1)} | ${p95.toFixed(1)} | ${crowd.people} of ${crowd.total} | ${triangles} |`);
      console.log(rows.at(-1));
      if (values.screenshots) await page.screenshot({ path: join(values.screenshots, `${values.gpu}-${preset}-${variant}.png`) });
    } catch (error) {
      rows.push(`| ${preset} | ${variant} | failed: ${String(error).split('\n')[0]} |`);
      console.log(rows.at(-1));
    }
    await context.close();
  }
}
await browser.close();

console.log('\n| Preset | Crowd | Pixel ratio | Average fps | 5th percentile fps | Median frame ms | 95th percentile frame ms | People drawn | Crowd triangles |');
console.log('| --- | --- | ---: | ---: | ---: | ---: | ---: | --- | --- |');
for (const row of rows) console.log(row);
