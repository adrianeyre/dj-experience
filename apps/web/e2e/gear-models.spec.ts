import { expect, test, type Page } from '@playwright/test';
import type { BoothChoice } from '../src/app/gear/booth.ts';
import { GEAR_BUDGETS } from '../src/app/gear/budgets.ts';
import { boothSettled, choose, loadThroughEngine, send, snapshot, toneWav } from './helpers.ts';

/**
 * The production gear (#94): the vinyl Deck Models' platter, tonearm,
 * start/stop, 33/45, pitch and reverse (#100), slip and reverse limited to the
 * Deck Models that have them (#102), the battle Mixer Model's curve control
 * and the club Mixer Model's effects section (#101), all driven from the 3D
 * Booth as a player would.
 */

test.use({ viewport: { width: 1600, height: 1000 } });

const gear = (page: Page) => page.evaluate(() => window.djBooth!.gear());
const controlValue = (page: Page, key: string) => page.evaluate((k) => window.djBooth!.value(k), key);

/** Opens the menu, picks the Booth in Free Play (where everything is unlocked) and starts the night. */
async function startWith(page: Page, booth: BoothChoice): Promise<void> {
  await page.goto('/app/');
  await expect(page.getByRole('button', { name: 'Start the night' })).toBeVisible();
  const offer = page.getByRole('region', { name: 'New to DJing?' });
  if (await offer.isVisible()) await offer.getByRole('button', { name: 'Not now' }).click();
  await expect.poll(() => page.evaluate(() => window.djBooth?.controls().length ?? 0)).toBeGreaterThan(30);
  await page.getByRole('radio', { name: 'Free Play' }).check();
  await choose(page.getByLabel('Left Deck Model'), booth.decks.left);
  await choose(page.getByLabel('Right Deck Model'), booth.decks.right);
  await choose(page.getByLabel('Mixer Model'), booth.mixer);
  await expect.poll(() => gear(page)).toEqual(booth);
  await page.getByRole('button', { name: 'Start the night' }).click();
  await expect.poll(() => snapshot(page).then((s) => s.audio)).toBe('running');
  await send(page, { type: 'mixer.setMasterLevel', level: 0.2 });
  await boothSettled(page);
}

/** Where a control is on screen, turning to look at it first when it is out of view. */
async function point(page: Page, key: string): Promise<{ x: number; y: number }> {
  const viewport = page.viewportSize()!;
  const inView = (at: { x: number; y: number }) => at.x > 40 && at.x < viewport.width - 40 && at.y > 160 && at.y < viewport.height - 60;
  let at = await page.evaluate((k) => window.djBooth!.screenPoint(k), key);
  for (let turn = 0; turn < 10 && !inView(at); turn += 1) {
    // Right-drag the view towards the control: dragging right looks right, dragging down looks down.
    const dx = Math.sign(at.x - viewport.width / 2) * Math.min(60, Math.abs(at.x - viewport.width / 2) / 6);
    const dy = Math.sign(at.y - viewport.height / 2) * Math.min(60, Math.abs(at.y - viewport.height / 2) / 6);
    await page.mouse.move(viewport.width / 2, viewport.height / 2);
    await page.mouse.down({ button: 'right' });
    await page.mouse.move(viewport.width / 2 + dx, viewport.height / 2 + dy, { steps: 4 });
    await page.mouse.up({ button: 'right' });
    // The camera turns on the next frame.
    await nextFrame(page);
    await nextFrame(page);
    at = await page.evaluate((k) => window.djBooth!.screenPoint(k), key);
  }
  expect(inView(at), `${key} is in view`).toBe(true);
  return at;
}

async function click(page: Page, key: string): Promise<void> {
  const at = await point(page, key);
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.mouse.up();
}

const nextFrame = (page: Page) => page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)));

/** Drags as a hand would, over several frames, so every browser sees the moves before the release. */
async function drag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }, steps = 8): Promise<void> {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  for (let step = 1; step <= steps; step += 1) {
    await page.mouse.move(from.x + ((to.x - from.x) * step) / steps, from.y + ((to.y - from.y) * step) / steps);
    await nextFrame(page);
  }
  await page.mouse.up();
}

const TURNTABLES: BoothChoice = { decks: { left: 'vinyl-turntable', right: 'battle-turntable' }, mixer: 'battle-mixer' };

test.describe('the vinyl Deck Models (#100)', () => {
  test('dropping the needle on the record sets the playback position', async ({ page }) => {
    await startWith(page, TURNTABLES);
    await loadThroughEngine(page, 'left', toneWav(440, 60));
    expect((await snapshot(page)).decks.left.positionSeconds).toBe(0);

    // With a Track loaded, the arm swings from its rest to the start of the record (146 mm out of 152).
    await expect.poll(() => controlValue(page, 'left/tonearm')).toBeCloseTo(146 / 152, 2);
    // Lift it, swing it over the middle and let go.
    const from = await point(page, 'left/tonearm');
    // The arm points where the pointer is, so aim at the spot two-thirds of the way out on the record, where its stylus lands.
    const to = await page.evaluate(() => window.djBooth!.panelPoint('left', 0.022, 0.072));
    await drag(page, from, to);
    // The grooves run from the outer edge (the start, 146 mm out on a 12-inch record) in to the run-out (the end, 60 mm), so two-thirds out is a little over half-way in.
    const radius = 0.65;
    const expected = (60 * (146 / 152 - radius)) / ((146 - 60) / 152);
    // Within a couple of seconds: where the pointer meets the panel differs by a pixel or two between browsers.
    await expect.poll(() => snapshot(page).then((s) => Math.abs(s.decks.left.positionSeconds - expected))).toBeLessThan(2);
    // And the arm stays where it landed, following the playback position from there.
    await expect.poll(() => controlValue(page, 'left/tonearm')).toBeCloseTo(radius, 1);
    expect((await snapshot(page)).decks.left.playing).toBe(false);
  });

  test('start/stop spins the platter up and brakes it, and 33/45, pitch and pitch reset change the speed', async ({ page }) => {
    await startWith(page, TURNTABLES);
    await loadThroughEngine(page, 'left', toneWav(440, 60));
    const left = () => snapshot(page).then((s) => s.decks.left);
    // A turntable is always a vinyl-mode Deck, and has only the ranges its Deck Model lists.
    expect(await left()).toMatchObject({ vinylMode: true, platterSpeed: 33, capabilities: { reverse: false, slip: false, platterSpeeds: [33, 45], tempoRanges: [8, 16] } });

    await click(page, 'left/start-stop');
    await expect.poll(async () => (await left()).playing).toBe(true);
    await expect.poll(async () => (await left()).motorRate).toBeCloseTo(1, 2);

    await click(page, 'left/speed-45');
    await expect.poll(async () => (await left()).platterSpeed).toBe(45);
    await expect.poll(async () => (await left()).motorRate).toBeCloseTo(1.35, 2);
    expect(await controlValue(page, 'left/speed-45')).toBe(true);
    await click(page, 'left/speed-33');
    await expect.poll(async () => (await left()).platterSpeed).toBe(33);

    // The pitch fader, its range button and pitch reset.
    await send(page, { type: 'deck.setTempo', deck: 'left', fader: 0.5 });
    await click(page, 'left/tempo-range');
    await expect.poll(async () => (await left()).tempo.range).toBe(16);
    await click(page, 'left/tempo-reset');
    await expect.poll(async () => (await left()).tempo.fader).toBe(0);

    // Stop brakes the platter: the record slows down rather than stopping dead.
    await click(page, 'left/start-stop');
    const braking = await left();
    expect(braking.motorRate).toBeGreaterThan(0);
    await expect.poll(async () => (await left()).motorRate).toBe(0);
    expect((await left()).playing).toBe(false);
  });

  test('the battle turntable plays in reverse; the other has no reverse switch, and the engine refuses one', async ({ page }) => {
    await startWith(page, TURNTABLES);
    expect(await page.evaluate(() => window.djBooth!.controls())).not.toContain('left/reverse');
    await loadThroughEngine(page, 'right', toneWav(440, 60));
    await send(page, { type: 'deck.seek', deck: 'right', seconds: 20 });
    await click(page, 'right/start-stop');
    await expect.poll(() => snapshot(page).then((s) => s.decks.right.playing)).toBe(true);
    await click(page, 'right/reverse');
    await expect.poll(() => snapshot(page).then((s) => s.decks.right.reverse)).toBe(true);
    const before = (await snapshot(page)).decks.right.positionSeconds;
    await expect.poll(() => snapshot(page).then((s) => s.decks.right.positionSeconds)).toBeLessThan(before - 0.3);

    // The other turntable has no reverse; a command from elsewhere (MIDI, the console) is refused too.
    await send(page, { type: 'deck.setReverse', deck: 'left', enabled: true });
    await page.waitForTimeout(100);
    expect((await snapshot(page)).decks.left.reverse).toBe(false);
  });
});

test.describe('the Mixer Models (#101)', () => {
  test('the battle Mixer Model’s curve control sharpens the crossfader', async ({ page }) => {
    await startWith(page, TURNTABLES);
    expect((await snapshot(page)).mixer).toMatchObject({ eqBands: ['low', 'mid', 'high'], effects: { available: false } });
    const knob = await point(page, 'mixer/crossfader-shape');
    // Knobs turn with a vertical drag; up turns them clockwise.
    await drag(page, knob, { x: knob.x, y: knob.y + 80 }, 4);
    await expect.poll(() => snapshot(page).then((s) => s.mixer.crossfader.shape ?? 1)).toBeLessThan(1);
    for (let turn = 0; turn < 3; turn += 1) await drag(page, knob, { x: knob.x, y: knob.y - 200 }, 6);
    await expect.poll(() => snapshot(page).then((s) => s.mixer.crossfader)).toMatchObject({ shape: 1, curve: 'cut' });
    // At the sharpest cut, a crossfader barely off the far side still brings the Channel in fully.
    await send(page, { type: 'mixer.setCrossfader', position: -0.97 });
    await expect.poll(() => snapshot(page).then((s) => s.mixer.channels.right.audibleGain)).toBeGreaterThan(0.9);
  });

  test('the club Mixer Model has a four-band EQ and an effects section', async ({ page }) => {
    await startWith(page, { decks: { left: 'compact-digital', right: 'flagship-digital' }, mixer: 'club-mixer' });
    expect((await snapshot(page)).mixer).toMatchObject({ eqBands: ['low', 'lowMid', 'highMid', 'high'], effects: { available: true, on: false } });
    await click(page, 'mixer/fx-flanger');
    await click(page, 'mixer/fx-ch2');
    await click(page, 'mixer/fx-beat-up');
    await click(page, 'mixer/fx-on');
    await expect.poll(() => snapshot(page).then((s) => s.mixer.effects)).toMatchObject({ type: 'flanger', target: 'right', beats: 1, on: true });
    expect(await controlValue(page, 'mixer/fx-on')).toBe(true);
    // The reverb and sweep filter (#103).
    await click(page, 'mixer/fx-reverb');
    await expect.poll(() => snapshot(page).then((s) => s.mixer.effects.type)).toBe('reverb');
    await click(page, 'mixer/fx-sweep');
    await expect.poll(() => snapshot(page).then((s) => s.mixer.effects.type)).toBe('sweep');
    await click(page, 'mixer/fx-echo');
    await expect.poll(() => snapshot(page).then((s) => s.mixer.effects.type)).toBe('echo');
  });
});

test.describe('slip and reverse on the digital Deck Models (#102)', () => {
  test('slip carries on silently under a scratch and returns on release', async ({ page }) => {
    await startWith(page, { decks: { left: 'compact-digital', right: 'flagship-digital' }, mixer: 'club-mixer' });
    await loadThroughEngine(page, 'left', toneWav(440, 60));
    await click(page, 'left/slip');
    await expect.poll(() => snapshot(page).then((s) => s.decks.left.slip.enabled)).toBe(true);
    await send(page, { type: 'deck.play', deck: 'left' });
    await expect.poll(() => snapshot(page).then((s) => s.decks.left.positionSeconds)).toBeGreaterThan(1);

    // Hold the platter still for a moment: the slip playhead runs on.
    await send(page, { type: 'deck.jog', deck: 'left', action: 'touch', zone: 'top' });
    await page.waitForTimeout(600);
    const held = (await snapshot(page)).decks.left;
    expect(held.slip.positionSeconds).not.toBeNull();
    expect(held.slip.positionSeconds!).toBeGreaterThan(held.positionSeconds + 0.3);
    await send(page, { type: 'deck.jog', deck: 'left', action: 'release' });
    await expect.poll(() => snapshot(page).then((s) => s.decks.left.slip.positionSeconds)).toBeNull();
    expect((await snapshot(page)).decks.left.positionSeconds).toBeGreaterThan(held.slip.positionSeconds! - 0.05);

    await click(page, 'left/reverse');
    await expect.poll(() => snapshot(page).then((s) => s.decks.left.reverse)).toBe(true);
  });
});

test.describe('every production model (#99)', () => {
  test('stays within its polygon, draw-call and texture budget', async ({ page }) => {
    const booths: [BoothChoice, Record<'left' | 'mixer' | 'right', keyof typeof GEAR_BUDGETS>][] = [
      [{ decks: { left: 'compact-digital', right: 'flagship-digital' }, mixer: 'club-mixer' }, { left: 'digital', mixer: 'club', right: 'digital' }],
      [TURNTABLES, { left: 'vinyl', mixer: 'battle', right: 'vinyl' }],
    ];
    for (const [booth, styles] of booths) {
      await startWith(page, booth);
      for (const slot of ['left', 'mixer', 'right'] as const) {
        const stats = await page.evaluate((s) => window.djBooth!.gearStats(s), slot);
        const budget = GEAR_BUDGETS[styles[slot]];
        expect(stats.triangles, `${slot} triangles`).toBeLessThanOrEqual(budget.triangles);
        expect(stats.drawCalls, `${slot} draw calls`).toBeLessThanOrEqual(budget.drawCalls);
        expect(stats.texturePixels, `${slot} texture pixels`).toBeLessThanOrEqual(budget.texturePixels);
        expect(stats.triangles, `${slot} is drawn`).toBeGreaterThan(1000);
      }
    }
  });
});
