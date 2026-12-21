import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { devices, expect, test, type Page } from '@playwright/test';
import { settledPoint, snapshot } from './helpers.ts';

/**
 * Input Actions for Sampler Models (#179, ADR-0051, ADR-0053, ADR-0056): the
 * keyboard works the Sampler Model on the Deck Focus side (or the only one
 * placed), and touch and WebXR work its 3D controls as they work the Decks'.
 * Each check reads the engine's own pad events, so it sees which unit played.
 */

type Side = 'left' | 'right';

/** The emulated headset IWER installs (see webxr.spec.ts). */
interface XrWindow {
  djXrDevice: {
    controllers: Record<Side, { position: { set(x: number, y: number, z: number): void }; quaternion: { set(x: number, y: number, z: number, w: number): void }; updateButtonValue(id: string, value: number): void }>;
  };
}

/** Opens the Club in Free Play with these Sampler Models, starts the night and records pad events by unit. */
async function startWith(page: Page, samplers: Partial<Record<Side, string>>, { touch = false } = {}): Promise<void> {
  await page.goto('/app/');
  await expect(page.getByRole('button', { name: 'Start the night' })).toBeVisible();
  const offer = page.getByRole('region', { name: 'New to DJing?' });
  if (await offer.isVisible()) await offer.getByRole('button', { name: 'Not now' }).click();
  await page.getByRole('radio', { name: 'Free Play' }).check();
  await page.evaluate((chosen) => window.djSetup!.update({ venue: 'club', samplers: chosen }), samplers);
  const placed = Object.keys(samplers).length;
  await expect.poll(() => page.evaluate(() => window.djBooth?.controls().filter((key) => key.includes('Sampler/')).length ?? 0)).toBe(placed * 41);
  // On a touch screen the start button is tapped, as a player would.
  const start = page.getByRole('button', { name: 'Start the night' });
  await (touch ? start.tap() : start.click());
  await expect.poll(() => snapshot(page).then((s) => s.audio)).toBe('running');
  await page.evaluate(() => {
    window.djEngine!.send({ type: 'mixer.setMasterLevel', level: 0.2 });
    const pads: string[] = [];
    (window as unknown as { djPads: string[] }).djPads = pads;
    window.djEngine!.subscribe((event) => {
      if (event.type === 'SamplePadTriggered' && event.sampler) pads.push(`${event.sampler}:${event.pad}`);
    });
  });
}

/** The units whose pads have played, in order, as `left:<sound>`. */
const pads = (page: Page) => page.evaluate(() => [...(window as unknown as { djPads: string[] }).djPads]);
const units = (page: Page) => pads(page).then((played) => played.map((entry) => entry.split(':')[0]));
const unit = (page: Page, side: Side) => snapshot(page).then((s) => s.sampler.units[side]);

test.describe('keyboard (#179)', () => {
  test.use({ viewport: { width: 1600, height: 900 } });

  test('a pad key plays the pad on the Deck Focus side, and follows Deck Focus', async ({ page }) => {
    await startWith(page, { left: 'step-sampler', right: 'step-sampler' });
    const focus = page.getByRole('group', { name: 'Deck Focus' });
    await expect(focus.getByRole('button', { name: /Left Deck/ })).toHaveAttribute('aria-pressed', 'true');

    // Alt+1 is pad 1, top left of the 4×4 block.
    await page.keyboard.press('Alt+Digit1');
    await expect.poll(() => units(page)).toEqual(['left']);
    const [first] = await pads(page);
    expect(first).toBe(`left:${(await unit(page, 'left')).pads[0]}`);

    // 2 moves Deck Focus to the Right Deck, and the same key plays the right unit's pad.
    await page.keyboard.press('Digit2');
    await expect(focus.getByRole('button', { name: /Right Deck/ })).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Alt+KeyV');
    await expect.poll(() => units(page)).toEqual(['left', 'right']);
    expect((await pads(page))[1]).toBe(`right:${(await unit(page, 'right')).pads[15]}`);

    // T starts the right unit's Step Sequencer; the left one stays stopped.
    await page.keyboard.press('KeyT');
    await expect.poll(() => unit(page, 'right').then((u) => u.playing)).toBe(true);
    expect((await unit(page, 'left')).playing).toBe(false);
    await page.keyboard.press('KeyT');
    await expect.poll(() => unit(page, 'right').then((u) => u.playing)).toBe(false);

    // N turns the kit select a notch; M the sync switch.
    const kit = (await unit(page, 'right')).kit;
    await page.keyboard.press('KeyN');
    await expect.poll(() => unit(page, 'right').then((u) => u.kit)).not.toBe(kit);
    await page.keyboard.press('KeyM');
    await expect.poll(() => unit(page, 'right').then((u) => u.sync)).toBe('left');
    expect((await unit(page, 'left')).kit).toBe(kit);
  });

  test('with one Sampler Model, pad keys play it whichever Deck has Deck Focus', async ({ page }) => {
    await startWith(page, { right: 'step-sampler' });
    await page.keyboard.press('Alt+KeyQ');
    await expect.poll(() => units(page)).toEqual(['right']);
    await page.keyboard.press('Digit2');
    await page.keyboard.press('Alt+KeyQ');
    await expect.poll(() => units(page)).toEqual(['right', 'right']);
  });

  test('the shortcuts overlay lists the Sampler keys', async ({ page }) => {
    await startWith(page, { left: 'step-sampler' });
    await page.keyboard.press('Shift+Slash');
    const overlay = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
    const sampler = overlay.getByRole('region', { name: 'The Sampler Model on the Deck Focus side' });
    for (const row of ['Sample Pads 1 to 4', 'Sample Pads 13 to 16', 'Start or stop the Step Sequencer', 'Next Sampler Kit', 'Previous Sync Source']) {
      await expect(sampler.getByRole('cell', { name: row, exact: true })).toBeVisible();
    }
  });
});

test.describe('touch (#179, ADR-0053)', () => {
  const { defaultBrowserType: _browser, ...phone } = devices['Pixel 7 landscape'];
  test.use(phone);
  test.skip(({ browserName }) => browserName !== 'chromium', 'Touch drags need the DevTools protocol, which only Chromium has');

  test('a finger taps a pad on either Sampler Model and turns its level knob', async ({ page }) => {
    await startWith(page, { left: 'step-sampler', right: 'step-sampler' }, { touch: true });
    const cdp = await page.context().newCDPSession(page);
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', at?: { x: number; y: number }) =>
      cdp.send('Input.dispatchTouchEvent', { type, touchPoints: at ? [{ id: 1, x: at.x, y: at.y, radiusX: 4, radiusY: 4, force: 1 }] : [] });
    const point = (key: string) => page.evaluate((k) => window.djBooth!.screenPoint(k), key);
    // On a phone the view eases in to fit the gear once the night starts: wait until it's still.
    await settledPoint(page, 'rightSampler/pad.6');

    await touch('touchStart', await point('rightSampler/pad.6'));
    await touch('touchEnd');
    await expect.poll(() => units(page)).toEqual(['right']);
    await touch('touchStart', await point('leftSampler/pad.1'));
    await touch('touchEnd');
    await expect.poll(() => units(page)).toEqual(['right', 'left']);

    // A finger dragged down on the level knob turns it down, as the mouse does.
    const before = (await unit(page, 'left')).level;
    const knob = await point('leftSampler/level');
    await touch('touchStart', knob);
    for (let step = 1; step <= 6; step += 1) await touch('touchMove', { x: knob.x, y: knob.y + step * 10 });
    await touch('touchEnd');
    await expect.poll(() => unit(page, 'left').then((u) => u.level)).toBeLessThan(before);
    expect((await unit(page, 'right')).level).toBe(before);
  });
});

/** Pulls or lets go of the emulated right controller's trigger. */
const trigger = (page: Page, value: 0 | 1) => page.evaluate((v) => (window as unknown as XrWindow).djXrDevice.controllers.right.updateButtonValue('trigger', v), value);

test.describe('WebXR (#179, ADR-0053)', () => {
  const IWER = readFileSync(createRequire(import.meta.url).resolve('iwer/build/iwer.min.js'), 'utf8');
  /** Where the right controller is held, in the headset's floor space, and how far the Booth's eye is moved back (as in webxr.spec.ts). */
  const HAND = { x: 0.12, y: 1.15, z: -0.05 };
  const STEP_BACK = 0.48;

  test.beforeEach(async ({ page }) => {
    await page.addInitScript(`${IWER};
      const device = new IWER.XRDevice(IWER.metaQuest3);
      device.installRuntime({ forceInstall: true });
      window.djXrDevice = device;`);
  });

  /** Points the right controller, from in front of the chest, at a point in the scene. */
  const aimAt = (page: Page, target: { x: number; y: number; z: number }) =>
    page.evaluate(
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
        const controller = (window as unknown as XrWindow).djXrDevice.controllers.right;
        controller.position.set(hand.x, hand.y, hand.z);
        controller.quaternion.set(cross.x / norm, cross.y / norm, cross.z / norm, w / norm);
      },
      { hand: HAND, stepBack: STEP_BACK, to: target },
    );

  test("the controller's trigger plays a pad and starts the sequencer on a Sampler Model", async ({ page }) => {
    await startWith(page, { left: 'step-sampler', right: 'step-sampler' });
    await page.getByRole('button', { name: 'Enter VR (preview)' }).click();
    await expect.poll(() => page.evaluate(() => window.djBooth!.xr().status)).toBe('presenting');

    for (const [key, check] of [
      ['rightSampler/pad.1', async () => expect.poll(() => units(page)).toEqual(['right'])],
      ['rightSampler/transport', async () => expect.poll(() => unit(page, 'right').then((u) => u.playing)).toBe(true)],
    ] as const) {
      await aimAt(page, await page.evaluate((k) => window.djBooth!.worldPoint(k), key));
      await expect.poll(() => page.evaluate(() => window.djBooth!.xr().pointing)).toContain(key);
      await trigger(page, 1);
      await check();
      await trigger(page, 0);
    }
    expect((await unit(page, 'left')).playing).toBe(false);
  });
});
