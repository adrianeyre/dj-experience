import { expect, test, type Page } from '@playwright/test';
import type { EngineCommandType } from '@dj-experience/audio-engine';
import { boothSettled, browserFixture, drawEveryFrame, settledPoint, snapshot, startTheNight, type BrowserFixture } from './helpers.ts';

/**
 * The 3D Booth (#26): first-person camera, shared gear controls, the
 * compact digital Deck Model and the club Mixer Model. Everything is driven with
 * the mouse on the canvas, as a player would, and checked against the engine
 * snapshot. `window.djBooth` only says where controls are on screen.
 */

// Big enough that the HUD is clear of the gear: in a smaller window it covers some of the Mixer's knobs.
test.use({ viewport: { width: 1600, height: 1000 } });

type Point = { x: number; y: number };

interface DeckScreenView {
  title: string;
  elapsed: string;
  remaining: string;
  key: string;
  bpm: string;
  status: string[];
  drawn: { waveform: boolean; overview: boolean; beats: number; downbeats: number; drops: number; moments: Record<string, number> };
}

const point = (page: Page, key: string) => page.evaluate((control) => window.djBooth!.screenPoint(control), key);
const panelPoint = (page: Page, slot: 'left' | 'right' | 'mixer', x: number, z: number) =>
  page.evaluate(({ s, px, pz }) => window.djBooth!.panelPoint(s, px, pz), { s: slot, px: x, pz: z });
const controlState = (page: Page, key: string) => page.evaluate((control) => window.djBooth!.state(control), key);
const controlValue = (page: Page, key: string) => page.evaluate((control) => window.djBooth!.value(control), key);

/** Opens the Booth at `#/booth` and starts the night, which clears the start screen off the controls. */
async function openBooth(page: Page): Promise<void> {
  await page.goto('/app/#/booth');
  await expect.poll(() => page.evaluate(() => window.djBooth?.controls().length ?? 0)).toBeGreaterThan(60);
  await page.getByRole('button', { name: 'Start the night' }).click();
  await expect.poll(() => snapshot(page).then((s) => s.audio)).toBe('running');
  await boothSettled(page);
}

async function click(page: Page, key: string, modifiers: { shift?: boolean } = {}): Promise<void> {
  const at = await point(page, key);
  await page.mouse.move(at.x, at.y);
  if (modifiers.shift) await page.keyboard.down('Shift');
  await page.mouse.down();
  await page.mouse.up();
  if (modifiers.shift) await page.keyboard.up('Shift');
}

async function drag(page: Page, from: Point, to: Point, steps = 8): Promise<void> {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  for (let step = 1; step <= steps; step += 1) await page.mouse.move(from.x + ((to.x - from.x) * step) / steps, from.y + ((to.y - from.y) * step) / steps);
  await page.mouse.up();
}

/** Drags round a jog from a point at `radius` metres from its centre, a quarter turn clockwise. */
async function spinJog(page: Page, deck: 'left' | 'right', radius: number, hold = false): Promise<void> {
  const centre = [-0.02, 0.06] as const;
  const at = (angle: number) => panelPoint(page, deck, centre[0] + radius * Math.cos(angle), centre[1] + radius * Math.sin(angle));
  const start = await at(0);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  for (let step = 1; step <= 6; step += 1) {
    const next = await at((step / 6) * (Math.PI / 2));
    await page.mouse.move(next.x, next.y);
  }
  if (!hold) await page.mouse.up();
}

/** Makes the file picker return this fixture, in every browser (the File System Access API where it exists, else the file input). */
async function queueFile(page: Page, fixture: BrowserFixture): Promise<void> {
  await page.evaluate(
    ({ base64, fileName }) => {
      const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
      const file = new File([bytes], fileName, { type: 'audio/wav' });
      (window as unknown as { showOpenFilePicker: () => Promise<{ getFile(): Promise<File> }[]> }).showOpenFilePicker = async () => [{ getFile: async () => file }];
    },
    { base64: fixture.base64, fileName: fixture.fileName },
  );
}

/** Loads a fixture with the Deck Model's LOAD button, choosing your own file in the Track picker (#49). */
async function loadWith3dDeck(page: Page, deck: 'left' | 'right', name: string): Promise<BrowserFixture> {
  const fixture = await browserFixture(name);
  await queueFile(page, fixture);
  await click(page, `${deck}/load`);
  const picker = page.getByRole('dialog', { name: `Load a Track onto the ${deck === 'left' ? 'Left' : 'Right'} Deck` });
  await picker.getByRole('button', { name: 'Choose your own file…' }).click();
  await expect(picker).toBeHidden();
  await expect.poll(() => snapshot(page).then((s) => s.decks[deck].track?.fileName)).toBe(fixture.fileName);
  return fixture;
}

async function recordCommands(page: Page): Promise<() => Promise<string[]>> {
  await page.evaluate(() => {
    const engine = window.djEngine!;
    const send = engine.send.bind(engine);
    const seen = new Set<string>();
    (window as unknown as { djSent: Set<string> }).djSent = seen;
    engine.send = (command) => {
      seen.add(command.type);
      send(command);
    };
  });
  return () => page.evaluate(() => [...(window as unknown as { djSent: Set<string> }).djSent].toSorted());
}

async function quieten(page: Page): Promise<void> {
  // Muted browsers still render audio; keep the master low anyway.
  await page.evaluate(() => window.djEngine!.send({ type: 'mixer.setMasterLevel', level: 0.2 }));
}

test.describe('3D Booth scene (#37)', () => {
  test('renders the Booth in first person and looks around with the mouse', async ({ page }) => {
    // Draws every frame, so on CI's CPU each move of the mouse can take a second or two.
    test.slow();
    await drawEveryFrame(page);
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await openBooth(page);
    const canvas = page.getByLabel('The Booth in 3D').locator('canvas');
    await expect(canvas).toBeVisible();
    expect(await canvas.evaluate((element) => Boolean((element as HTMLCanvasElement).getContext('webgl2') ?? (element as HTMLCanvasElement).getContext('webgl')))).toBe(true);

    // Both Decks and the Mixer are in view from where the player stands.
    const box = (await canvas.boundingBox())!;
    for (const key of ['left/jog', 'right/jog', 'mixer/crossfader']) {
      const at = await point(page, key);
      expect(at.x).toBeGreaterThan(box.x);
      expect(at.x).toBeLessThan(box.x + box.width);
      expect(at.y).toBeGreaterThan(box.y);
      expect(at.y).toBeLessThan(box.y + box.height);
    }

    const before = await canvas.screenshot();
    const look = await page.evaluate(() => window.djBooth!.look());
    // Right-drag to the left: the view turns left (yaw grows).
    const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    await page.mouse.move(centre.x, centre.y);
    await page.mouse.down({ button: 'right' });
    await page.mouse.move(centre.x - 150, centre.y - 50, { steps: 5 });
    await page.mouse.up({ button: 'right' });
    const after = await page.evaluate(() => window.djBooth!.look());
    expect(after.yaw).toBeGreaterThan(look.yaw);
    expect(after.pitch).toBeGreaterThan(look.pitch);
    await expect.poll(async () => Buffer.compare(await canvas.screenshot(), before)).not.toBe(0);
    // A left drag off the controls steps the DJ along the Booth, moving the viewpoint without turning it.
    expect(await page.evaluate(() => window.djBooth!.step())).toBe(0);
    const stepping = await canvas.screenshot();
    await drag(page, { x: box.x + 200, y: box.y + box.height - 20 }, { x: box.x + 400, y: box.y + box.height - 60 });
    const right = await page.evaluate(() => window.djBooth!.step());
    expect(right).toBeGreaterThan(0);
    expect(await page.evaluate(() => window.djBooth!.look())).toEqual(after);
    await expect.poll(async () => Buffer.compare(await canvas.screenshot(), stepping)).not.toBe(0);
    await drag(page, { x: box.x + 400, y: box.y + box.height - 20 }, { x: box.x + 200, y: box.y + box.height - 20 });
    expect(await page.evaluate(() => window.djBooth!.step())).toBeLessThan(right);
    const stepped = await page.evaluate(() => window.djBooth!.step());
    // A left drag on a control works the control and leaves the DJ where they are.
    const fader = await settledPoint(page, 'mixer/crossfader');
    await drag(page, fader, { x: fader.x + 60, y: fader.y });
    expect(await page.evaluate(() => window.djBooth!.step())).toBe(stepped);
    expect(await page.evaluate(() => window.djBooth!.look())).toEqual(after);
    expect(errors).toEqual([]);
  });

  test('camera sensitivity is configurable', async ({ page }) => {
    await openBooth(page);
    const turn = async () => {
      const before = await page.evaluate(() => window.djBooth!.look().yaw);
      await page.mouse.move(700, 600);
      await page.mouse.down({ button: 'right' });
      await page.mouse.move(650, 600, { steps: 5 });
      await page.mouse.up({ button: 'right' });
      return (await page.evaluate(() => window.djBooth!.look().yaw)) - before;
    };
    const normal = await turn();
    await page.getByRole('button', { name: 'Settings' }).click();
    await page.getByRole('slider', { name: /Camera sensitivity/ }).fill('2');
    const fast = await turn();
    expect(fast).toBeCloseTo(normal * 2, 6);
  });

  test('the mouse wheel zooms in and out, but turns a knob it is over', async ({ page }) => {
    await openBooth(page);
    const box = (await page.getByLabel('The Booth in 3D').locator('canvas').boundingBox())!;
    const widest = await page.evaluate(() => window.djBooth!.fov());
    // Over the empty floor below the gear, scrolling up zooms in and scrolling down zooms back out, no further than the Booth's framing.
    await page.mouse.move(box.x + box.width / 2, box.y + box.height * 0.86);
    await page.mouse.wheel(0, -300);
    await expect.poll(() => page.evaluate(() => window.djBooth!.fov())).toBeLessThan(widest);
    await page.mouse.wheel(0, 1000);
    await expect.poll(() => page.evaluate(() => window.djBooth!.fov())).toBe(widest);

    // Over a knob, the wheel turns the knob and leaves the zoom alone.
    const key = 'mixer/left.eq.low';
    // The camera takes the zoom on its next frame, so aim at the knob again until the pointer is over it.
    await expect
      .poll(async () => {
        const at = await point(page, key);
        await page.mouse.move(at.x, at.y, { steps: 2 });
        return (await controlState(page, key)).hovered;
      })
      .toBe(true);
    const before = await controlValue(page, key);
    await page.mouse.wheel(0, -100);
    // A knob or fader reads a number; this one is a knob.
    await expect.poll(() => controlValue(page, key)).toBeGreaterThan(Number(before));
    expect(await page.evaluate(() => window.djBooth!.fov())).toBe(widest);
  });
});

test.describe('shared 3D controls (#38)', () => {
  test('hovering and dragging a knob changes its value; double-click resets it', async ({ page }) => {
    await openBooth(page);
    const key = 'mixer/left.trim';
    const at = await point(page, key);
    await page.mouse.move(at.x, at.y);
    await expect.poll(() => controlState(page, key)).toMatchObject({ hovered: true, grabbed: false });
    expect(await page.evaluate(() => document.body.style.cursor)).toBe('grab');

    await page.mouse.down();
    await expect.poll(() => controlState(page, key)).toMatchObject({ grabbed: true });
    expect(await page.evaluate(() => document.body.style.cursor)).toBe('grabbing');
    // Up 60 px turns a -1…1 knob by half its range.
    await page.mouse.move(at.x, at.y - 30, { steps: 3 });
    await page.mouse.move(at.x, at.y - 60, { steps: 3 });
    await page.mouse.up();
    await expect.poll(() => snapshot(page).then((s) => s.mixer.channels.left.trim)).toBeCloseTo(0.5, 2);
    expect(await controlValue(page, key)).toBeCloseTo(0.5, 2);
    expect((await controlState(page, key)).grabbed).toBe(false);

    await page.mouse.dblclick(at.x, at.y);
    await expect.poll(() => snapshot(page).then((s) => s.mixer.channels.left.trim)).toBe(0);
    await page.mouse.move(at.x + 300, at.y + 200);
    await expect.poll(() => controlState(page, key)).toMatchObject({ hovered: false });
  });

  test('a fader cap follows the pointer along its slot', async ({ page }) => {
    await openBooth(page);
    await quieten(page);
    // The tempo fader runs from -1 (away) to +1 (towards the player), centred at z 0.085 with 0.1 m of travel.
    await drag(page, await point(page, 'left/tempo'), await panelPoint(page, 'left', 0.125, 0.085 + 0.025));
    await expect.poll(() => snapshot(page).then((s) => s.decks.left.tempo.fader)).toBeCloseTo(0.5, 1);
  });

  test('the jog tells grab-to-scratch from nudge-to-bend', async ({ page }) => {
    await openBooth(page);
    await loadWith3dDeck(page, 'left', 'constant-120');
    expect((await snapshot(page)).decks.left.vinylMode).toBe(true);

    // The top, in vinyl mode: a scratch.
    await spinJog(page, 'left', 0.025, true);
    await expect.poll(() => controlState(page, 'left/jog')).toMatchObject({ grabbed: true, zone: 'top' });
    await expect.poll(() => snapshot(page).then((s) => s.decks.left.jog)).toBe('scratch');
    await page.mouse.up();
    await expect.poll(() => snapshot(page).then((s) => s.decks.left.jog)).toBeNull();

    // The outer ring: a nudge.
    await spinJog(page, 'left', 0.065, true);
    await expect.poll(() => controlState(page, 'left/jog')).toMatchObject({ grabbed: true, zone: 'edge' });
    await expect.poll(() => snapshot(page).then((s) => s.decks.left.jog)).toBe('nudge');
    await page.mouse.up();
  });
});

test.describe('the compact digital Deck Model (#39, #99)', () => {
  test('loads a fixture with the 3D Deck and plays it', async ({ page }) => {
    await startTheNight(page);
    await boothSettled(page);
    await quieten(page);
    const fixture = await loadWith3dDeck(page, 'right', 'constant-128');
    await click(page, 'right/play');
    await expect.poll(() => snapshot(page).then((s) => s.decks.right.playing)).toBe(true);
    await expect.poll(() => snapshot(page).then((s) => s.decks.right.positionSeconds)).toBeGreaterThan(0.3);
    expect(await controlValue(page, 'right/play')).toBe(true);

    // The Deck screen shows the Track, time, BPM and Key, and once analysis is
    // in, the scrolling waveform with its Beat Grid overlay and the overview.
    await expect.poll(() => snapshot(page).then((s) => s.decks.right.analysis), { timeout: 15_000 }).toBe('ready');
    const screen = () => page.evaluate(() => window.djBooth!.screen('right')) as Promise<DeckScreenView>;
    await expect.poll(async () => (await screen()).drawn.waveform).toBe(true);
    const shown = await screen();
    expect(shown.title).toBe(fixture.fileName);
    expect(shown.elapsed).toMatch(/^\d:\d\d\.\d$/);
    expect(shown.remaining).toMatch(/^-\d+:\d\d\.\d$/);
    expect(shown.bpm).toBe('128.0');
    expect(shown.key).toBe('—');
    expect(shown.drawn.overview).toBe(true);
    // The 4 s ahead of the playhead hold 8 beats at 128 BPM, 2 of them downbeats
    // (the 4 s behind it are cut short this close to the start of the Track).
    expect(shown.drawn.beats).toBeGreaterThanOrEqual(8);
    expect(shown.drawn.downbeats).toBeGreaterThanOrEqual(2);

    await click(page, 'right/play');
    await expect.poll(() => snapshot(page).then((s) => s.decks.right.playing)).toBe(false);

    // The mouse moves the Track: a press halfway across the overview jumps halfway through it...
    const duration = (await snapshot(page)).decks.right.track!.durationSeconds;
    const overview = await page.evaluate(() => window.djBooth!.screenPixel('right', 384, 307));
    await page.mouse.click(overview.x, overview.y);
    await expect.poll(() => snapshot(page).then((s) => s.decks.right.positionSeconds)).toBeCloseTo(duration / 2, 0);
    // ...and dragging the scrolling waveform to the left moves on through the Track, about 2 s for a quarter of its width.
    const halfway = (await snapshot(page)).decks.right.positionSeconds;
    const from = await page.evaluate(() => window.djBooth!.screenPixel('right', 480, 187));
    const to = await page.evaluate(() => window.djBooth!.screenPixel('right', 288, 187));
    await drag(page, from, to);
    await expect.poll(() => snapshot(page).then((s) => s.decks.right.positionSeconds)).toBeGreaterThan(halfway + 1.5);
    expect((await snapshot(page)).decks.right.positionSeconds).toBeLessThan(halfway + 2.5);
  });

  test('both Decks use the model, and every control sends engine commands', async ({ page }) => {
    // Many drags and clicks, each waiting on the engine: more than the default time on a busy machine.
    test.slow();
    await startTheNight(page);
    await boothSettled(page);
    await quieten(page);
    for (const deck of ['left', 'right'] as const) {
      const controls = await page.evaluate((slot) => window.djBooth!.controls().filter((key) => key.startsWith(`${slot}/`)), deck);
      expect(controls).toHaveLength(28);
    }
    await loadWith3dDeck(page, 'left', 'constant-120');
    const sent = await recordCommands(page);

    // Transport and cue. The button pauses only once the Playhead reports playing, so wait for it.
    await click(page, 'left/play');
    await expect.poll(() => snapshot(page).then((s) => s.decks.left.playing)).toBe(true);
    await click(page, 'left/play');
    await click(page, 'left/cue');
    // Hot cues: set, trigger, shift-click to clear.
    await click(page, 'left/hot-cue-a');
    await expect.poll(() => snapshot(page).then((s) => s.decks.left.hotCues[0])).not.toBeNull();
    await click(page, 'left/hot-cue-a');
    await click(page, 'left/hot-cue-a', { shift: true });
    await expect.poll(() => snapshot(page).then((s) => s.decks.left.hotCues[0])).toBeNull();
    // Triggering a hot cue plays, once the Playhead reports it, and loops need the Track moving. Pressing play before then would pause it.
    await expect.poll(() => snapshot(page).then((s) => s.decks.left.playing)).toBe(true);
    // Loops.
    await click(page, 'left/loop-in');
    await page.waitForTimeout(300);
    await click(page, 'left/loop-out');
    await expect.poll(() => snapshot(page).then((s) => s.decks.left.loop?.active)).toBe(true);
    await click(page, 'left/loop-halve');
    await click(page, 'left/loop-double');
    await click(page, 'left/reloop');
    await expect.poll(() => snapshot(page).then((s) => s.decks.left.loop?.active)).toBe(false);
    await click(page, 'left/reloop');
    // Beat jump, sync and quantise.
    await click(page, 'left/beat-jump-back');
    await click(page, 'left/beat-jump-forward');
    await click(page, 'left/sync');
    await click(page, 'left/quantize');
    // Tempo, range, key lock and vinyl mode.
    await drag(page, await point(page, 'left/tempo'), await panelPoint(page, 'left', 0.125, 0.11));
    await click(page, 'left/tempo-range');
    await expect.poll(() => snapshot(page).then((s) => s.decks.left.tempo.range)).toBe(16);
    await click(page, 'left/key-lock');
    await expect.poll(() => snapshot(page).then((s) => s.decks.left.keyLock.enabled)).toBe(true);
    await click(page, 'left/vinyl');
    await expect.poll(() => snapshot(page).then((s) => s.decks.left.vinylMode)).toBe(false);
    // The jog.
    await spinJog(page, 'left', 0.03);
    // Beat jump size is a UI setting: 60 px up turns the 6-detent knob from 4 beats to 8.
    const size = await point(page, 'left/beat-jump-size');
    await drag(page, size, { x: size.x, y: size.y - 60 });
    // Polled, because the screen is redrawn on the next frame.
    await expect.poll(() => page.evaluate(() => (window.djBooth!.screen('left') as { status: string[] }).status)).toContain('JUMP 8');

    const expected: EngineCommandType[] = [
      'deck.play',
      'deck.pause',
      'deck.cue',
      'deck.setHotCue',
      'deck.triggerHotCue',
      'deck.clearHotCue',
      'deck.loopIn',
      'deck.loopOut',
      'deck.loopHalve',
      'deck.loopDouble',
      'deck.loopExit',
      'deck.reloop',
      'deck.setTempo',
      'deck.setTempoRange',
      'deck.setKeyLock',
      'deck.setVinylMode',
      'deck.jog',
    ];
    expect(await sent()).toEqual(expect.arrayContaining([...expected, 'deck.beatJump', 'deck.sync', 'deck.setQuantize']));
  });
});

test.describe('the club Mixer Model (#40, #101)', () => {
  test('moving a 3D channel fader changes the snapshot gain', async ({ page }) => {
    await openBooth(page);
    const before = (await snapshot(page)).mixer.channels.left;
    expect(before.fader).toBe(1);
    // Fully up is away from the player; drag the cap three quarters of the way down its 0.075 m slot.
    await drag(page, await point(page, 'mixer/left.fader'), await panelPoint(page, 'mixer', -0.105, 0.112 + 0.01875));
    await expect.poll(() => snapshot(page).then((s) => s.mixer.channels.left.fader)).toBeCloseTo(0.25, 1);
    const after = (await snapshot(page)).mixer.channels.left;
    expect(after.audibleGain).toBeLessThan(before.audibleGain / 4);
    expect(await controlValue(page, 'mixer/left.fader')).toBeCloseTo(after.fader, 6);
  });

  test('every control sends engine commands and reflects snapshot state', async ({ page }) => {
    // Many drags and clicks, each waiting on the engine: more than the default time on a busy machine.
    test.slow();
    await openBooth(page);
    const sent = await recordCommands(page);
    const knobs = ['left.trim', 'left.eq.high', 'left.eq.high-mid', 'left.eq.low-mid', 'left.eq.low', 'left.filter', 'right.trim', 'right.eq.high', 'right.eq.high-mid', 'right.eq.low-mid', 'right.eq.low', 'right.filter', 'cue-mix', 'master'];
    for (const knob of knobs) {
      const at = await point(page, `mixer/${knob}`);
      await drag(page, at, { x: at.x, y: at.y + 24 }, 3);
    }
    for (const button of ['left.cue', 'right.cue', 'split-cue', 'crossfader-curve']) await click(page, `mixer/${button}`);
    await drag(page, await point(page, 'mixer/right.fader'), await panelPoint(page, 'mixer', -0.005, 0.13));
    await drag(page, await point(page, 'mixer/crossfader'), await panelPoint(page, 'mixer', -0.085, 0.182));

    expect(await sent()).toEqual(
      [
        'mixer.setCrossfader',
        'mixer.setCrossfaderCurve',
        'mixer.setCue',
        'mixer.setCueMix',
        'mixer.setEq',
        'mixer.setFader',
        'mixer.setFilter',
        'mixer.setMasterLevel',
        'mixer.setSplitCue',
        'mixer.setTrim',
      ].toSorted(),
    );
    const { mixer } = await snapshot(page);
    expect(mixer.channels.left).toMatchObject({ cue: true });
    expect(mixer.channels.left.trim).toBeLessThan(0);
    expect(mixer.channels.right.eq.every((value) => value < 0)).toBe(true);
    expect(mixer.headphones).toMatchObject({ splitCue: true });
    expect(mixer.headphones.cueMix).toBeLessThan(0);
    expect(mixer.crossfader).toMatchObject({ curve: 'cut' });
    expect(mixer.crossfader.position).toBeLessThan(-0.4);

    // The other way: commands from elsewhere (MIDI, the tutorial) show on the 3D controls.
    await page.evaluate(() => {
      window.djEngine!.send({ type: 'mixer.setEq', deck: 'left', band: 'highMid', value: 0.75 });
      window.djEngine!.send({ type: 'mixer.setCue', deck: 'left', enabled: false });
    });
    await expect.poll(() => controlValue(page, 'mixer/left.eq.high-mid')).toBe(0.75);
    await expect.poll(() => controlValue(page, 'mixer/left.cue')).toBe(false);
    await expect.poll(() => controlValue(page, 'mixer/split-cue')).toBe(true);
  });
});

test('a full Set can be played using only the 3D Booth (#26)', async ({ page }) => {
  // Many drags and clicks, each waiting on the engine: more than the default time on a busy machine.
  test.slow();
  await startTheNight(page);
  await boothSettled(page);
  const fixtures = { left: await loadWith3dDeck(page, 'left', 'constant-120'), right: await loadWith3dDeck(page, 'right', 'constant-128') };
  expect(fixtures.right.truth.bpm).toBe(128);

  // Start the first Track out loud on the left, with the crossfader hard left.
  await drag(page, await point(page, 'mixer/master'), { ...(await point(page, 'mixer/master')), y: (await point(page, 'mixer/master')).y + 150 }, 4);
  await drag(page, await point(page, 'mixer/crossfader'), await panelPoint(page, 'mixer', -0.16, 0.182));
  await expect.poll(() => snapshot(page).then((s) => s.mixer.channels.right.audibleGain)).toBe(0);
  await click(page, 'left/play');
  await expect.poll(() => snapshot(page).then((s) => s.decks.left.playing)).toBe(true);

  // Cue the next Track in the headphones: cue on the right Channel, Cue Mix towards cue.
  await click(page, 'mixer/right.cue');
  const cueMix = await point(page, 'mixer/cue-mix');
  await drag(page, cueMix, { x: cueMix.x, y: cueMix.y + 60 }, 4);
  await expect.poll(() => snapshot(page).then((s) => s.mixer.channels.right.cue)).toBe(true);

  // Match its tempo by ear with the tempo fader, start it, and nudge it into phase.
  // 120 / 128 is -6.25%: the fader at -0.625 on the ±10% range, 0.03125 m from its centre.
  await drag(page, await point(page, 'right/tempo'), await panelPoint(page, 'right', 0.125, 0.085 - 0.03125));
  await expect.poll(() => snapshot(page).then((s) => s.decks.right.tempo.rate)).toBeCloseTo(120 / 128, 2);
  await click(page, 'right/play');
  await expect.poll(() => snapshot(page).then((s) => s.decks.right.playing)).toBe(true);
  await spinJog(page, 'right', 0.062);
  // Then lock it to the Beat Grid with SYNC once both Tracks are analysed.
  for (const deck of ['left', 'right'] as const) {
    await expect.poll(() => snapshot(page).then((s) => s.decks[deck].analysis), { timeout: 15_000 }).toBe('ready');
  }
  await click(page, 'right/sync');
  await expect.poll(() => snapshot(page).then((s) => s.decks.right.bpm)).toBeCloseTo((await snapshot(page)).decks.left.bpm!, 1);

  // Shape the blend: bass out on the incoming Track, then crossfade across.
  const low = await point(page, 'mixer/right.eq.low');
  await drag(page, low, { x: low.x, y: low.y + 120 }, 4);
  await expect.poll(() => snapshot(page).then((s) => s.mixer.channels.right.eq[0])).toBe(-1);
  await drag(page, await point(page, 'mixer/crossfader'), await panelPoint(page, 'mixer', -0.055, 0.182));
  await expect.poll(() => snapshot(page).then((s) => s.mixer.channels.right.audibleGain)).toBeGreaterThan(0.3);
  await page.mouse.dblclick((await point(page, 'mixer/right.eq.low')).x, (await point(page, 'mixer/right.eq.low')).y);
  await drag(page, await settledPoint(page, 'mixer/crossfader'), await panelPoint(page, 'mixer', 0.0, 0.182));
  await expect.poll(() => snapshot(page).then((s) => s.mixer.channels.left.audibleGain)).toBe(0);

  // Take the cue off, then stop the old Track.
  await click(page, 'mixer/right.cue');
  await click(page, 'left/play');
  await expect.poll(() => snapshot(page).then((s) => s.decks.left.playing)).toBe(false);
  const end = await snapshot(page);
  expect(end.decks.left.playing).toBe(false);
  expect(end.decks.right.playing).toBe(true);
  expect(end.mixer.channels.right.cue).toBe(false);
  expect(end.mixer.channels.right.eq[0]).toBe(0);
  expect(end.mixer.master.level).toBeLessThan(0.5);
});
