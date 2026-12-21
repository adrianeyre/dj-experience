import { devices, expect, test, type CDPSession, type Page } from '@playwright/test';
import { boothSettled, browserFixture, loadThroughEngine, snapshot } from './helpers.ts';

/**
 * Touch play on the 3D Booth (#122), on a phone held in landscape. Fingers
 * are real touch input through the DevTools protocol, which only Chromium
 * has: Playwright can tap in Firefox and WebKit but not drag, pinch or hold
 * two fingers down. The controls take pointer events, so a finger on a
 * control works it as the mouse does; a finger off the controls looks around.
 */

type Point = { x: number; y: number };

const { defaultBrowserType: _browser, ...phone } = devices['Pixel 7 landscape'];
test.use(phone);
test.skip(({ browserName }) => browserName !== 'chromium', 'Multi-touch drags need the DevTools protocol, which only Chromium has');

const point = (page: Page, key: string) => page.evaluate((control) => window.djBooth!.screenPoint(control), key);
const panelPoint = (page: Page, slot: 'left' | 'right' | 'mixer', x: number, z: number) =>
  page.evaluate(({ s, px, pz }) => window.djBooth!.panelPoint(s, px, pz), { s: slot, px: x, pz: z });
const look = (page: Page) => page.evaluate(() => window.djBooth!.look());

/** Fingers on the touch screen, each by id. Every event lists all the fingers still down, as a real screen reports them. */
class Fingers {
  private readonly down = new Map<number, Point>();
  private readonly cdp: CDPSession;

  constructor(cdp: CDPSession) {
    this.cdp = cdp;
  }

  static async on(page: Page): Promise<Fingers> {
    return new Fingers(await page.context().newCDPSession(page));
  }

  private points() {
    return [...this.down].map(([id, { x, y }]) => ({ id, x, y, radiusX: 4, radiusY: 4, force: 1 }));
  }

  async press(id: number, at: Point): Promise<void> {
    this.down.set(id, at);
    await this.cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: this.points() });
  }

  async move(id: number, to: Point): Promise<void> {
    this.down.set(id, to);
    await this.cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: this.points() });
  }

  async lift(id: number): Promise<void> {
    this.down.delete(id);
    await this.cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: this.points() });
  }

  /** Slides one finger from where it is to `to`, in steps. */
  async slide(id: number, to: Point, steps = 8): Promise<void> {
    const from = this.down.get(id)!;
    for (let step = 1; step <= steps; step += 1) await this.move(id, { x: from.x + ((to.x - from.x) * step) / steps, y: from.y + ((to.y - from.y) * step) / steps });
  }

  async drag(id: number, from: Point, to: Point): Promise<void> {
    await this.press(id, from);
    await this.slide(id, to);
    await this.lift(id);
  }

  async tap(id: number, at: Point): Promise<void> {
    await this.press(id, at);
    await this.lift(id);
  }
}

async function openBooth(page: Page): Promise<void> {
  await page.goto('/app/#/booth');
  await expect.poll(() => page.evaluate(() => window.djBooth?.controls().length ?? 0)).toBeGreaterThan(60);
  // The start screen's button is tapped, not clicked.
  const start = page.getByRole('button', { name: 'Start the night' });
  await start.tap();
  await expect.poll(() => snapshot(page).then((s) => s.audio)).toBe('running');
  await boothSettled(page);
  await page.evaluate(() => window.djEngine!.send({ type: 'mixer.setMasterLevel', level: 0.2 }));
}

/** A spot on the canvas with no gear or HUD over it: the floor to the right of the Booth, low down. */
async function emptySpot(page: Page): Promise<Point> {
  const box = (await page.getByLabel('The Booth in 3D').locator('canvas').boundingBox())!;
  return { x: box.x + box.width - 60, y: box.y + box.height - 60 };
}

test('a finger off the gear looks around', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await openBooth(page);
  const fingers = await Fingers.on(page);
  const before = await look(page);
  const from = await emptySpot(page);
  // Dragging the scene left and up turns the view right and down.
  await fingers.drag(1, from, { x: from.x - 120, y: from.y - 40 });
  const after = await look(page);
  expect(after.yaw).toBeLessThan(before.yaw);
  expect(after.pitch).toBeLessThan(before.pitch);
  expect(errors).toEqual([]);
});

test('pinching two fingers apart zooms in on the gear', async ({ page }) => {
  await openBooth(page);
  const fingers = await Fingers.on(page);
  const spot = await emptySpot(page);
  const y = spot.y;
  const centre = spot.x - 130;
  const fovBefore = await page.evaluate(() => window.djBooth!.fov());
  const lookBefore = await look(page);
  await fingers.press(1, { x: centre - 40, y });
  await fingers.press(2, { x: centre + 40, y });
  await fingers.slide(1, { x: centre - 110, y });
  await fingers.slide(2, { x: centre + 110, y });
  await fingers.lift(1);
  await fingers.lift(2);
  const fov = await page.evaluate(() => window.djBooth!.fov());
  expect(fov).toBeLessThan(fovBefore * 0.6);
  // A pinch zooms without turning the view.
  expect(await look(page)).toEqual(lookBefore);
});

test('a finger on a fader moves the fader, not the view', async ({ page }) => {
  await openBooth(page);
  const fingers = await Fingers.on(page);
  const before = await look(page);
  // The tempo fader runs from -1 (away) to +1 (towards the player), centred at z 0.085 with 0.1 m of travel.
  await fingers.drag(1, await point(page, 'left/tempo'), await panelPoint(page, 'left', 0.125, 0.085 + 0.025));
  await expect.poll(() => snapshot(page).then((s) => s.decks.left.tempo.fader)).toBeCloseTo(0.5, 1);
  expect(await look(page)).toEqual(before);
});

test('two fingers move both channel faders at once', async ({ page }) => {
  await openBooth(page);
  const fingers = await Fingers.on(page);
  const down = (x: number) => panelPoint(page, 'mixer', x, 0.112 + 0.01875);
  // Both fingers go down, then slide together, as a DJ pulls two faders.
  await fingers.press(1, await point(page, 'mixer/left.fader'));
  await fingers.press(2, await point(page, 'mixer/right.fader'));
  const left = await down(-0.105);
  const right = await down(0.105);
  for (let step = 1; step <= 8; step += 1) {
    const [l, r] = await Promise.all([point(page, 'mixer/left.fader'), point(page, 'mixer/right.fader')]);
    await fingers.move(1, { x: l.x + ((left.x - l.x) * step) / 8, y: l.y + ((left.y - l.y) * step) / 8 });
    await fingers.move(2, { x: r.x + ((right.x - r.x) * step) / 8, y: r.y + ((right.y - r.y) * step) / 8 });
  }
  await expect.poll(() => page.evaluate(() => [window.djBooth!.state('mixer/left.fader').grabbed, window.djBooth!.state('mixer/right.fader').grabbed])).toEqual([true, true]);
  await fingers.lift(1);
  await fingers.lift(2);
  const mixer = (await snapshot(page)).mixer.channels;
  expect(mixer.left.fader).toBeLessThan(0.5);
  expect(mixer.right.fader).toBeLessThan(0.5);
});

test('tapping play plays, and holding the jog scratches', async ({ page }) => {
  await openBooth(page);
  await loadThroughEngine(page, 'left', await browserFixture('constant-120'));
  const fingers = await Fingers.on(page);
  await fingers.tap(1, await point(page, 'left/play'));
  await expect.poll(() => snapshot(page).then((s) => s.decks.left.playing)).toBe(true);

  // A finger on the jog's top, in vinyl mode, holds the record.
  const centre = [-0.02, 0.06] as const;
  const at = (angle: number) => panelPoint(page, 'left', centre[0] + 0.025 * Math.cos(angle), centre[1] + 0.025 * Math.sin(angle));
  await fingers.press(1, await at(0));
  for (let step = 1; step <= 6; step += 1) await fingers.move(1, await at((step / 6) * (Math.PI / 2)));
  await expect.poll(() => snapshot(page).then((s) => s.decks.left.jog)).toBe('scratch');
  await fingers.lift(1);
  await expect.poll(() => snapshot(page).then((s) => s.decks.left.jog)).toBeNull();
});

test('on a phone the Booth fits the screen, and the hint gives way to the gear', async ({ page }) => {
  await openBooth(page);
  const box = (await page.getByLabel('The Booth in 3D').locator('canvas').boundingBox())!;
  expect(box.y + box.height).toBeLessThanOrEqual(page.viewportSize()!.height + 1);
  await expect(page.locator('.booth3d-hint')).toBeHidden();
});

test.describe('on a tablet', () => {
  const { defaultBrowserType: _tablet, ...tablet } = devices['Galaxy Tab S9 landscape'];
  test.use(tablet);

  test('the hint talks about fingers', async ({ page }) => {
    await openBooth(page);
    await expect(page.locator('.booth3d-hint')).toContainText('pinch to zoom in');
  });
});
