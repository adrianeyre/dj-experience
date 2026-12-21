/**
 * The touch and mobile play spike (#122). Opens the 3D Booth on an emulated
 * mid-range phone and a tablet, held sideways, plays a Track on both Decks,
 * and measures for each Graphics Preset:
 *
 * - the frame rate (average and 5th percentile, as the FPS overlay does), and
 * - how big the controls are on screen, against the 44–48 CSS px that Apple
 *   and Material recommend for a finger.
 *
 *   pnpm --filter @dj-experience/web spike:touch [--url <site>] [--cpu <slowdown>] [--seconds <n>] [--gpu hardware|software] [--screenshots <dir>]
 *
 * At Medium it also pinches all the way in and measures the controls again,
 * saying which are still on screen; `--screenshots` saves that zoomed view.
 *
 * Serve a production build first (`pnpm --filter @dj-experience/web preview`).
 * `--cpu` slows Chromium's CPU, as Lighthouse does for its mobile runs (4×
 * stands in for a mid-range phone). The GPU can't be slowed, so the two
 * `--gpu` runs bracket a phone's: `hardware` draws on this computer's GPU,
 * far faster than a phone's (an upper bound), and `software` draws with
 * SwiftShader on the CPU, slower than any phone GPU (a lower bound).
 */
import { chromium, devices, type CDPSession, type Page } from '@playwright/test';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { loadFixture } from '../../../fixtures/src/index.ts';
import { frameStats } from '../src/app/dev/fps/stats.ts';
import { GRAPHICS_PRESETS } from '../src/app/graphics/presets.ts';

const { values } = parseArgs({
  options: {
    url: { type: 'string', default: 'http://localhost:4173' },
    cpu: { type: 'string', default: '4' },
    seconds: { type: 'string', default: '6' },
    gpu: { type: 'string', default: 'hardware' },
    screenshots: { type: 'string' },
  },
});
const site = values.url.replace(/\/+$/, '');
const cpuSlowdown = Number(values.cpu);
const seconds = Number(values.seconds);

/** A mid-range phone and a tablet, sideways, as the Booth is wide. */
const DEVICES = ['Galaxy A55 landscape', 'Galaxy Tab S9 landscape'] as const;
/** Controls a player reaches for most: the smallest (buttons, knobs) and the biggest (the jog). */
const CONTROLS = ['left/play', 'left/hot-cue-a', 'left/tempo', 'left/jog', 'mixer/left.fader', 'mixer/left.eq.low', 'mixer/crossfader'];
/** The touch target guideline: Apple's 44 pt, in CSS pixels. Material's is 48 dp. */
const MIN_TARGET_PX = 44;

const track = await loadFixture('constant-120');
const wav = Buffer.from(track.wav).toString('base64');

async function openBooth(page: Page, preset: string): Promise<void> {
  await page.goto(`${site}/app/#/booth`);
  await page.waitForFunction(() => (window.djBooth?.controls().length ?? 0) > 60, undefined, { timeout: 60_000 });
  await page.getByRole('button', { name: 'Start the night' }).click();
  await page.waitForFunction(() => window.djEngine?.getSnapshot().audio === 'running');
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('group', { name: 'Settings' }).getByLabel('Graphics').selectOption(preset);
  await page.waitForFunction((id) => window.djBooth?.graphics().preset === id, preset);
  await page.getByRole('button', { name: 'Settings' }).click();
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
/** Prints each control's size on screen, and whether it is on screen at all. */
async function printSizes(page: Page, heading: string): Promise<void> {
  console.log(heading);
  const viewport = page.viewportSize()!;
  for (const key of CONTROLS) {
    const found = await page.evaluate((control) => (window.djBooth!.controls().includes(control) ? { size: window.djBooth!.screenSize(control), at: window.djBooth!.screenPoint(control) } : null), key);
    if (!found) continue;
    const { size, at } = found;
    const smaller = Math.min(size.width, size.height);
    const visible = at.x >= 0 && at.x <= viewport.width && at.y >= 0 && at.y <= viewport.height;
    console.log(`  ${key.padEnd(18)} ${size.width.toFixed(0).padStart(4)} × ${size.height.toFixed(0).padEnd(4)} ${smaller >= MIN_TARGET_PX ? 'ok' : `under ${MIN_TARGET_PX} px`}${visible ? '' : ', off screen'}`);
  }
  console.log('');
}

/** Two fingers spread across an empty spot at the bottom right of the canvas until the view stops narrowing. */
async function pinchAllTheWayIn(page: Page, cdp: CDPSession): Promise<void> {
  const box = (await page.getByLabel('The Booth in 3D').locator('canvas').boundingBox())!;
  const y = box.y + box.height - 30;
  const centre = box.x + box.width - 190;
  const touch = (type: string, spread: number) =>
    cdp.send('Input.dispatchTouchEvent', {
      type: type as 'touchStart',
      touchPoints:
        type === 'touchEnd'
          ? []
          : [
              { id: 1, x: centre - spread, y },
              { id: 2, x: centre + spread, y },
            ],
    });
  await touch('touchStart', 20);
  for (let spread = 30; spread <= 150; spread += 10) await touch('touchMove', spread);
  await touch('touchEnd', 0);
}

const browser = await chromium.launch({ args: ['--mute-audio'], ...(values.gpu === 'hardware' ? { channel: 'chromium' } : {}) });
const renderer = await browser.newPage().then(async (page) => {
  const name = await page.evaluate(() => {
    const gl = document.createElement('canvas').getContext('webgl2');
    const info = gl?.getExtension('WEBGL_debug_renderer_info');
    return gl && info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : 'unknown';
  });
  await page.close();
  return name;
});
console.log(`Touch spike: ${site}, CPU ${cpuSlowdown}× slower, ${seconds} s per run, drawn by ${renderer}\n`);
const rows: string[] = [];

for (const name of DEVICES) {
  const { defaultBrowserType: _browser, ...device } = devices[name];
  for (const preset of GRAPHICS_PRESETS) {
    const context = await browser.newContext({ ...device, storageState: { cookies: [], origins: [{ origin: new URL(site).origin, localStorage: [{ name: 'dj-experience:gear-assets', value: 'on' }] }] } });
    const page = await context.newPage();
    await openBooth(page, preset);
    const cdp = await context.newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpuSlowdown });
    await page.waitForTimeout(2000);
    const stats = frameStats(await measureFrames(page));
    const graphics = await page.evaluate(() => window.djBooth!.graphics());
    rows.push(`| ${name} | ${device.viewport.width}×${device.viewport.height} @${device.deviceScaleFactor}x | ${preset} | ${graphics.pixelRatio} | ${stats.averageFps.toFixed(0)} | ${stats.p5Fps.toFixed(0)} |`);
    if (preset === 'medium') {
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
      await printSizes(page, `${name}: control sizes on screen (CSS px, at the start look)`);
      await pinchAllTheWayIn(page, cdp);
      await printSizes(page, `${name}: zoomed in to ${(await page.evaluate(() => window.djBooth!.fov())).toFixed(0)}°, which of them are on screen`);
      if (values.screenshots) await page.screenshot({ path: join(values.screenshots, `${name.replaceAll(' ', '-').toLowerCase()}-zoomed.png`) });
    }
    await context.close();
  }
}
await browser.close();

console.log('| Device | Viewport | Preset | Pixel ratio | Average fps | 5th percentile fps |');
console.log('| --- | --- | --- | ---: | ---: | ---: |');
for (const row of rows) console.log(row);
