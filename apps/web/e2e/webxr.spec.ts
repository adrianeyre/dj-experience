import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, test, type Page } from '@playwright/test';
import { browserFixture, loadThroughEngine, snapshot } from './helpers.ts';

/**
 * The WebXR Booth prototype (#123), in an emulated Meta Quest 3. IWER (the
 * Immersive Web Emulation Runtime) stands in for the headset: it provides
 * `navigator.xr`, the headset's pose and two controllers the test can aim and
 * pull the trigger on. The Booth draws into it as it would a real headset.
 */

const IWER = readFileSync(createRequire(import.meta.url).resolve('iwer/build/iwer.min.js'), 'utf8');

type Vec = { x: number; y: number; z: number };

declare global {
  interface Window {
    /** The emulated headset. */
    djXrDevice?: {
      controllers: Record<'left' | 'right', { position: { set(x: number, y: number, z: number): void }; quaternion: { set(x: number, y: number, z: number, w: number): void }; updateButtonValue(id: string, value: number): void }>;
    };
  }
}

/** Where the right controller is held, in the headset's floor space: in front of the player's chest. */
const HAND = { x: 0.12, y: 1.15, z: -0.05 };
/** The Booth's eye position is 0.48 m behind the origin (EYE_POSITION), so the floor space is moved by that much. */
const STEP_BACK = 0.48;


test.beforeEach(async ({ page }) => {
  await page.addInitScript(`${IWER};
    const device = new IWER.XRDevice(IWER.metaQuest3);
    device.installRuntime({ forceInstall: true });
    window.djXrDevice = device;`);
});

/** Points the right controller, from in front of the chest, at a point in the scene. */
async function aimAt(page: Page, target: Vec): Promise<void> {
  await page.evaluate(
    ({ hand, stepBack, to }) => {
      const from = { x: hand.x, y: hand.y, z: hand.z + stepBack };
      const d = { x: to.x - from.x, y: to.y - from.y, z: to.z - from.z };
      const length = Math.hypot(d.x, d.y, d.z);
      const b = { x: d.x / length, y: d.y / length, z: d.z / length };
      // The rotation from straight ahead (-z) to `b`: axis a × b, angle from a · b.
      const a = { x: 0, y: 0, z: -1 };
      const cross = { x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x };
      const w = 1 + (a.x * b.x + a.y * b.y + a.z * b.z);
      const norm = Math.hypot(cross.x, cross.y, cross.z, w);
      const controller = window.djXrDevice!.controllers.right;
      controller.position.set(hand.x, hand.y, hand.z);
      controller.quaternion.set(cross.x / norm, cross.y / norm, cross.z / norm, w / norm);
    },
    { hand: HAND, stepBack: STEP_BACK, to: target },
  );
}

const trigger = (page: Page, value: 0 | 1) => page.evaluate((v) => window.djXrDevice!.controllers.right.updateButtonValue('trigger', v), value);
const worldPoint = (page: Page, key: string) => page.evaluate((control) => window.djBooth!.worldPoint(control), key);
const xr = (page: Page) => page.evaluate(() => window.djBooth!.xr());

async function enterTheBoothInVr(page: Page): Promise<void> {
  await page.goto('/app/#/booth');
  await expect.poll(() => page.evaluate(() => window.djBooth?.controls().length ?? 0)).toBeGreaterThan(60);
  await page.getByRole('button', { name: 'Start the night' }).click();
  await expect.poll(() => snapshot(page).then((s) => s.audio)).toBe('running');
  await page.evaluate(() => window.djEngine!.send({ type: 'mixer.setMasterLevel', level: 0.2 }));
  await page.getByRole('button', { name: 'Enter VR (preview)' }).click();
  await expect.poll(() => xr(page).then((state) => state.status)).toBe('presenting');
}

test('enters the Booth in a headset and plays a Track with the trigger', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await enterTheBoothInVr(page);
  await loadThroughEngine(page, 'left', await browserFixture('constant-120'));

  await aimAt(page, await worldPoint(page, 'left/play'));
  await expect.poll(() => xr(page).then((state) => state.pointing)).toContain('left/play');
  await expect.poll(() => page.evaluate(() => window.djBooth!.state('left/play').hovered)).toBe(true);
  await trigger(page, 1);
  await expect.poll(() => snapshot(page).then((s) => s.decks.left.playing)).toBe(true);
  await trigger(page, 0);
  expect(errors).toEqual([]);
});

test('the trigger grabs a fader and the controller slides it', async ({ page }) => {
  await enterTheBoothInVr(page);
  const cap = await worldPoint(page, 'mixer/left.fader');
  await aimAt(page, cap);
  await expect.poll(() => xr(page).then((state) => state.pointing)).toContain('mixer/left.fader');
  await trigger(page, 1);
  await expect.poll(() => xr(page).then((state) => state.holding)).toContain('mixer/left.fader');
  // Down the slot, towards the player: the fader comes down.
  for (let step = 1; step <= 6; step += 1) await aimAt(page, { ...cap, z: cap.z + (0.04 * step) / 6 });
  await expect.poll(() => snapshot(page).then((s) => s.mixer.channels.left.fader)).toBeLessThan(0.75);
  await trigger(page, 0);
  await expect.poll(() => xr(page).then((state) => state.holding)).toEqual([null, null]);
});

test('without a headset there is no Enter VR button', async ({ browser }) => {
  // A page without IWER: the browsers under test have no headset.
  const page = await browser.newPage();
  await page.goto('/app/#/booth');
  await expect.poll(() => page.evaluate(() => window.djBooth?.controls().length ?? 0)).toBeGreaterThan(60);
  await expect(page.getByRole('button', { name: /Enter VR/ })).toHaveCount(0);
  await page.close();
});
