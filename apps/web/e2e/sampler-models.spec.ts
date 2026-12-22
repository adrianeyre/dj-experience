import type { EngineCommand, EngineEvent } from '@dj-experience/audio-engine';
import { expect, test, type Page } from '@playwright/test';
import { GEAR_BUDGETS } from '../src/app/gear/budgets.ts';
import { choose, settledPoint, snapshot, toneWav } from './helpers.ts';

/**
 * Sampler Models in the Booth (#175, #176, #177, ADR-0056): the Club Booth
 * with a Sampler Model in each sampler slot, outside its Deck, drawn from its
 * primitive parts, framed by the widened default view and within its budget;
 * the Booth builder's sampler pickers and the MC-only HUD; and the 3D
 * controls and screen working the unit in their slot.
 */

test.use({ viewport: { width: 1600, height: 900 } });

const SAMPLERS = { left: 'step-sampler', right: 'step-sampler' } as const;

/** Opens the menu in Free Play (where everything is unlocked) with the given Sampler Models in the Club. */
async function openWith(page: Page, samplers: Partial<Record<'left' | 'right', string | null>>): Promise<void> {
  await page.goto('/app/');
  await expect(page.getByRole('button', { name: 'Start the night' })).toBeVisible();
  const offer = page.getByRole('region', { name: 'New to DJing?' });
  if (await offer.isVisible()) await offer.getByRole('button', { name: 'Not now' }).click();
  await page.getByRole('radio', { name: 'Free Play' }).check();
  await page.evaluate((chosen) => window.djSetup!.update({ venue: 'club', samplers: chosen }), samplers);
  await expect(page.locator('.booth3d')).toHaveAttribute('data-venue', 'club');
}

const controls = (page: Page) => page.evaluate(() => window.djBooth?.controls() ?? []);
const worldX = (page: Page, key: string) => page.evaluate((k) => window.djBooth!.worldPoint(k).x, key);
const nextFrame = (page: Page) => page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)));

test.describe('Sampler Models in the Club Booth (#175)', () => {
  test('stand outside both Decks, all in view, and the view widens to fit them', async ({ page }, testInfo) => {
    await openWith(page, {});
    await expect.poll(async () => (await controls(page)).length).toBeGreaterThan(30);
    const narrow = await page.evaluate(() => window.djBooth!.fov());
    const without = { left: await worldX(page, 'left/play'), right: await worldX(page, 'right/play') };
    expect((await controls(page)).some((key) => key.includes('Sampler/'))).toBe(false);

    await openWith(page, SAMPLERS);
    await expect
      .poll(() => page.evaluate(() => window.djBooth?.gear()))
      .toEqual({ decks: { left: 'compact-digital', right: 'compact-digital' }, mixer: 'club-mixer', samplers: SAMPLERS });
    await expect.poll(async () => (await controls(page)).filter((key) => key.startsWith('leftSampler/') || key.startsWith('rightSampler/')).length).toBe(2 * 41);

    // Sampler, Deck, Mixer, Deck, sampler, and the Decks haven't moved.
    expect({ left: await worldX(page, 'left/play'), right: await worldX(page, 'right/play') }).toEqual(without);
    expect(await worldX(page, 'leftSampler/pad.1')).toBeLessThan(without.left - 0.2);
    expect(await worldX(page, 'rightSampler/pad.4')).toBeGreaterThan(without.right + 0.2);

    // The default framing widens, so both samplers' outer ends are on screen.
    await expect.poll(() => page.evaluate(() => window.djBooth!.fov())).toBeGreaterThan(narrow);
    await nextFrame(page);
    await nextFrame(page);
    const viewport = page.viewportSize()!;
    for (const key of [
      'leftSampler/pad.1',
      'leftSampler/step.1',
      'leftSampler/transport',
      'rightSampler/pad.16',
      'rightSampler/step.16',
      'rightSampler/level',
      'rightSampler/sync',
    ]) {
      const at = await page.evaluate((k) => window.djBooth!.screenPoint(k), key);
      expect(at.x, `${key} across`).toBeGreaterThan(0);
      expect(at.x, `${key} across`).toBeLessThan(viewport.width);
      expect(at.y, `${key} down`).toBeGreaterThan(0);
      expect(at.y, `${key} down`).toBeLessThan(viewport.height);
    }

    // Each sampler is drawn from its primitive parts, within its budget.
    for (const slot of ['leftSampler', 'rightSampler'] as const) {
      const stats = await page.evaluate((s) => window.djBooth!.gearStats(s), slot);
      expect(stats.triangles, `${slot} triangles`).toBeLessThanOrEqual(GEAR_BUDGETS.sampler.triangles);
      expect(stats.drawCalls, `${slot} draw calls`).toBeLessThanOrEqual(GEAR_BUDGETS.sampler.drawCalls);
      expect(stats.texturePixels, `${slot} texture pixels`).toBeLessThanOrEqual(GEAR_BUDGETS.sampler.texturePixels);
    }

    // The night starts with both in the Booth.
    await page.getByRole('button', { name: 'Start the night' }).click();
    await expect.poll(() => snapshot(page).then((s) => s.audio)).toBe('running');
    await expect.poll(() => snapshot(page).then((s) => Object.keys(s.sampler.units))).toEqual(['left', 'right']);
    await testInfo.attach('club-booth-two-samplers', { body: await page.screenshot(), contentType: 'image/png' });
  });

  test('one sampler stands outside its own Deck and leaves the other side alone', async ({ page }, testInfo) => {
    await openWith(page, { right: 'step-sampler' });
    await expect.poll(() => page.evaluate(() => window.djBooth?.gear().samplers)).toEqual({ right: 'step-sampler' });
    const keys = await controls(page);
    expect(keys.some((key) => key.startsWith('leftSampler/'))).toBe(false);
    expect(keys.filter((key) => key.startsWith('rightSampler/'))).toHaveLength(41);
    expect(await worldX(page, 'rightSampler/pad.1')).toBeGreaterThan(await worldX(page, 'right/play'));
    await page.getByRole('button', { name: 'Start the night' }).click();
    await expect.poll(() => snapshot(page).then((s) => s.audio)).toBe('running');
    // One Sampler Model is the Sampler: the HUD keeps only the MC button (#172).
    await expect(page.getByRole('region', { name: 'MC' }).getByRole('button', { name: 'MC: hype the crowd' })).toBeVisible();
    await expect(page.getByRole('button', { name: /^Sampler/ })).toHaveCount(0);
    await expect(page.getByRole('group', { name: 'Sample pads' })).toHaveCount(0);
    await testInfo.attach('club-booth-right-sampler', { body: await page.screenshot(), contentType: 'image/png' });
  });
});

/** Opens the menu, past the Tutorial offer. */
async function openMenu(page: Page): Promise<void> {
  await page.goto('/app/');
  await expect(page.getByRole('button', { name: 'Start the night' })).toBeVisible();
  const offer = page.getByRole('region', { name: 'New to DJing?' });
  if (await offer.isVisible()) await offer.getByRole('button', { name: 'Not now' }).click();
}

test.describe('the Booth builder’s sampler slots (#177)', () => {
  test('are empty by default, locked in a Career until mid-Career, and two placed samplers leave only the MC in the HUD', async ({ page }) => {
    await openMenu(page);
    const booth = page.getByRole('group', { name: 'Booth' });
    for (const label of ['Left sampler', 'Right sampler']) await expect(booth.getByLabel(label)).toHaveAttribute('data-value', '');

    // In a Career with no XP, the Sampler Model says how to unlock it, like other locked gear.
    await page.getByRole('radio', { name: 'Career' }).check();
    await booth.getByLabel('Left sampler').click();
    const samplers = page.getByRole('listbox', { name: 'Left sampler' });
    await expect(samplers.getByRole('option', { name: 'Kova SP-16' })).toHaveAttribute('aria-disabled', 'true');
    await expect(samplers.locator('[data-value="step-sampler"]')).toContainText('Reach 4,500 XP to unlock');
    await page.keyboard.press('Escape');

    // In Free Play it's unlocked: one on each side, picked independently.
    await page.getByRole('radio', { name: 'Free Play' }).check();
    await page.getByRole('group', { name: 'Venue' }).getByRole('radio', { name: /The Club/ }).check();
    await choose(booth.getByLabel('Right sampler'), 'step-sampler');
    await expect.poll(() => page.evaluate(() => window.djBooth?.gear().samplers)).toEqual({ right: 'step-sampler' });
    await choose(booth.getByLabel('Left sampler'), 'step-sampler');
    await expect.poll(() => page.evaluate(() => window.djBooth?.gear().samplers)).toEqual(SAMPLERS);

    await page.getByRole('button', { name: 'Start the night' }).click();
    await expect.poll(() => snapshot(page).then((s) => s.audio)).toBe('running');
    await page.evaluate(() => window.djEngine!.send({ type: 'mixer.setMasterLevel', level: 0.2 }));
    expect(await page.evaluate(() => window.djBooth!.gear().samplers)).toEqual(SAMPLERS);
    await expect.poll(async () => (await controls(page)).filter((key) => /^(left|right)Sampler\//.test(key)).length).toBe(2 * 41);

    // The HUD keeps only the MC button and the crowd's reaction line.
    const hud = page.getByRole('region', { name: 'MC' });
    await expect(hud.getByRole('button', { name: 'MC: hype the crowd' })).toBeVisible();
    await expect(page.getByRole('button', { name: /^Sampler/ })).toHaveCount(0);
    await expect(page.getByRole('group', { name: 'Sample pads' })).toHaveCount(0);
    await hud.getByRole('button', { name: 'MC: hype the crowd' }).click();
    await expect.poll(() => snapshot(page).then((s) => s.sampler.mc.lastShout)).not.toBeNull();

    // The choice is remembered for the next Set, like the Decks and Mixer.
    expect(await page.evaluate(() => window.djSetup!.get().booth.samplers)).toEqual(SAMPLERS);
  });

  test('with none placed, the HUD Sampler stays as it was', async ({ page }) => {
    await openMenu(page);
    await page.getByRole('button', { name: 'Start the night' }).click();
    await expect.poll(() => snapshot(page).then((s) => s.audio)).toBe('running');
    await page.getByRole('button', { name: /^Sampler/ }).click();
    await expect(page.getByRole('region', { name: 'Sampler' }).getByRole('group', { name: 'Sample pads' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Sampler' }).getByRole('button', { name: 'MC: hype the crowd' })).toBeVisible();
  });
});

/** Records every command sent and every engine event, in order. */
async function record(page: Page): Promise<{ commands: () => Promise<EngineCommand[]>; events: () => Promise<EngineEvent[]> }> {
  await page.evaluate(() => {
    const engine = window.djEngine!;
    const log = { commands: [] as EngineCommand[], events: [] as EngineEvent[] };
    (window as unknown as { djLog: typeof log }).djLog = log;
    const send = engine.send.bind(engine);
    engine.send = (command) => {
      log.commands.push(command);
      send(command);
    };
    engine.subscribe((event) => log.events.push(event));
  });
  type Log = { djLog: { commands: EngineCommand[]; events: EngineEvent[] } };
  return {
    commands: () => page.evaluate(() => (window as unknown as Log).djLog.commands),
    events: () => page.evaluate(() => (window as unknown as Log).djLog.events),
  };
}

async function click(page: Page, key: string): Promise<void> {
  const at = await page.evaluate((k) => window.djBooth!.screenPoint(k), key);
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.mouse.up();
}

const samplerScreen = (page: Page, sampler: 'left' | 'right') => page.evaluate((s) => window.djBooth!.samplerScreen(s), sampler);

test.describe('a Sampler Model’s 3D controls and screen (#176)', () => {
  test('clicking pads, steps and transport sends `sampler` commands for the unit in that slot, and the screen follows', async ({ page }) => {
    await openWith(page, SAMPLERS);
    await expect.poll(async () => (await controls(page)).filter((key) => /^(left|right)Sampler\//.test(key)).length).toBe(2 * 41);
    await page.getByRole('button', { name: 'Start the night' }).click();
    await expect.poll(() => snapshot(page).then((s) => s.audio)).toBe('running');
    await page.evaluate(() => window.djEngine!.send({ type: 'mixer.setMasterLevel', level: 0.2 }));
    await nextFrame(page);
    const log = await record(page);

    // The screens show each unit's kit, pads, pattern, tempo and sync source.
    await expect.poll(() => samplerScreen(page, 'left')).toMatchObject({ kit: 'Drums', transport: 'STOPPED', selected: 'PAD 1 Kick' });
    const screen = (await samplerScreen(page, 'right'))!;
    expect(screen.pads).toHaveLength(16);
    expect(screen.pads[0]!.name).toBe('Kick');
    expect(screen.sync).toMatch(/^Auto/);
    expect(screen.tempo).toMatch(/BPM$/);

    // A pad on each side plays its own unit.
    await click(page, 'leftSampler/pad.3');
    await click(page, 'rightSampler/pad.5');
    await expect.poll(() => log.commands()).toEqual([
      { type: 'sampler.trigger', sampler: 'left', pad: 2 },
      { type: 'sampler.trigger', sampler: 'right', pad: 4 },
    ]);
    await expect
      .poll(async () => (await log.events()).flatMap((event) => (event.type === 'SamplePadTriggered' ? [[event.sampler, event.pad]] : [])))
      .toEqual([
        ['left', 'closedHat'],
        ['right', 'snare'],
      ]);
    // The screen shows the pad the step buttons now edit.
    await expect.poll(() => samplerScreen(page, 'right').then((s) => s?.selected)).toBe('PAD 5 Snare');

    // A step button edits the right unit's selected pad, and transport starts its Step Sequencer.
    await click(page, 'rightSampler/step.2');
    await expect.poll(() => snapshot(page).then((s) => s.sampler.units.right.steps[4]![1])).toBe('x');
    expect((await snapshot(page)).sampler.units.left.steps[4]![1]).toBe('.');
    await expect.poll(() => samplerScreen(page, 'right').then((s) => s?.pads[4]!.steps[1])).toBe(true);
    await click(page, 'rightSampler/transport');
    await expect.poll(() => snapshot(page).then((s) => s.sampler.units.right.playing)).toBe(true);
    expect((await snapshot(page)).sampler.units.left.playing).toBe(false);
    await expect.poll(() => samplerScreen(page, 'right').then((s) => s?.transport)).toBe('PLAYING');
    await expect.poll(() => samplerScreen(page, 'right').then((s) => s?.playingStep)).not.toBeNull();
    const sent = (await log.commands()).slice(2);
    expect(sent).toEqual([
      { type: 'sampler.setStep', sampler: 'right', pad: 4, step: 1, on: true },
      { type: 'sampler.setPlaying', sampler: 'right', playing: true },
    ]);
    await click(page, 'rightSampler/transport');
    await expect.poll(() => snapshot(page).then((s) => s.sampler.units.right.playing)).toBe(false);
  });
});

/** Where the Kova SP-16's Touch Strip sits on its panel and how long it is (step-sampler.json). */
const STRIP = { at: [-0.152, -0.02], length: 0.11 } as const;

test.describe('a Sampler Model’s Touch Strip, effect, own samples and saved Booth (#182–#185, ADR-0057)', () => {
  test('holding the Touch Strip rolls the selected pad until let go, and the effect button turns the Sampler Effect on', async ({ page }) => {
    await openWith(page, SAMPLERS);
    await expect.poll(async () => (await controls(page)).filter((key) => /^(left|right)Sampler\//.test(key)).length).toBe(2 * 41);
    await page.getByRole('button', { name: 'Start the night' }).click();
    await expect.poll(() => snapshot(page).then((s) => s.audio)).toBe('running');
    await page.evaluate(() => window.djEngine!.send({ type: 'mixer.setMasterLevel', level: 0.2 }));
    await nextFrame(page);

    // The step buttons show pad 5, so the strip rolls it. The strip runs away from the player
    // in four zones, 1/4 nearest to 1/32 furthest: touch the third zone, then slide to the fourth.
    // Wait for the view to finish widening to fit the samplers before aiming.
    await settledPoint(page, 'rightSampler/pad.5');
    await click(page, 'rightSampler/pad.5');
    await expect.poll(() => samplerScreen(page, 'right').then((s) => s?.selected)).toBe('PAD 5 Snare');
    const along = (fraction: number) => page.evaluate(([x, z]) => window.djBooth!.panelPoint('rightSampler', x, z), [STRIP.at[0], STRIP.at[1] - (fraction - 0.5) * STRIP.length] as const);
    const third = await along(0.625);
    await page.mouse.move(third.x, third.y);
    await page.mouse.down();
    await expect.poll(() => snapshot(page).then((s) => s.sampler.units.right.roll)).toEqual({ pad: 4, division: 16 });
    expect((await snapshot(page)).sampler.units.left.roll).toBeNull();
    await expect.poll(() => samplerScreen(page, 'right').then((s) => s?.roll)).toBe('ROLL PAD 5 · 1/16');
    const fourth = await along(0.875);
    await page.mouse.move(fourth.x, fourth.y, { steps: 4 });
    await expect.poll(() => snapshot(page).then((s) => s.sampler.units.right.roll)).toEqual({ pad: 4, division: 32 });
    await page.mouse.up();
    await expect.poll(() => snapshot(page).then((s) => s.sampler.units.right.roll)).toBeNull();
    await expect.poll(() => samplerScreen(page, 'right').then((s) => s?.roll)).toBeNull();

    // The effect button turns the unit's Sampler Effect on and off, and the screen shows it.
    await expect.poll(() => samplerScreen(page, 'left').then((s) => s?.effect)).toEqual({ text: 'ECHO 1/2 · 50%', on: false });
    await click(page, 'leftSampler/fx.on');
    await expect.poll(() => snapshot(page).then((s) => s.sampler.units.left.effect.on)).toBe(true);
    expect((await snapshot(page)).sampler.units.right.effect.on).toBe(false);
    await expect.poll(() => samplerScreen(page, 'left').then((s) => s?.effect.on)).toBe(true);
    await click(page, 'leftSampler/fx.on');
    await expect.poll(() => snapshot(page).then((s) => s.sampler.units.left.effect.on)).toBe(false);
  });

  test('an own sample plays on its pad, and the units’ kits, patterns and samples come back next Set', async ({ page }) => {
    await openWith(page, SAMPLERS);
    await page.getByRole('button', { name: 'Start the night' }).click();
    await expect.poll(() => snapshot(page).then((s) => s.audio)).toBe('running');
    await page.evaluate(() => window.djEngine!.send({ type: 'mixer.setMasterLevel', level: 0.2 }));

    // Put a file on the right unit's pad 2 from the MC HUD's Own samples dialog.
    await page.getByRole('region', { name: 'MC' }).getByRole('button', { name: 'Own samples' }).click();
    const dialog = page.getByRole('dialog', { name: 'Own samples' });
    await expect(dialog.getByRole('region', { name: 'Left Sampler' })).toBeVisible();
    const tone = toneWav(660, 0.3);
    await dialog.getByLabel('File for Right Sampler pad 2', { exact: true }).setInputFiles({ name: 'my-hit.wav', mimeType: 'audio/wav', buffer: Buffer.from(tone.base64, 'base64') });
    await expect.poll(() => page.evaluate(() => window.djBoothSave!.samples().right[1]?.status)).toBe('loaded');
    await expect.poll(() => snapshot(page).then((s) => s.sampler.units.right.samples[1])).toBe('my-hit.wav');
    await expect(dialog.getByRole('button', { name: 'Use Right Sampler pad 2’s kit sound' })).toBeVisible();
    await dialog.getByRole('button', { name: 'Done' }).click();
    await expect(dialog).toHaveCount(0);
    await expect.poll(() => samplerScreen(page, 'right').then((s) => s?.pads[1])).toMatchObject({ name: 'my-hit', own: true });

    // Its pad plays the file, not the kit sound.
    const log = await record(page);
    await settledPoint(page, 'rightSampler/pad.2');
    await click(page, 'rightSampler/pad.2');
    await expect
      .poll(async () => (await log.events()).flatMap((event) => (event.type === 'SamplePadTriggered' ? [[event.sampler, event.sample ?? null]] : [])))
      .toEqual([['right', 'my-hit.wav']]);

    // A kit and pattern on the left unit, then the Set is saved…
    await page.evaluate(() => {
      window.djEngine!.send({ type: 'sampler.setKit', sampler: 'left', kit: 'fx' });
      window.djEngine!.send({ type: 'sampler.setStep', sampler: 'left', pad: 0, step: 3, on: true });
    });
    await expect.poll(() => page.evaluate(() => window.djBoothSave!.current().units.left)).toMatchObject({ kit: 'fx' });
    await page.evaluate(() => window.djBoothSave!.flush());

    // …and the next Set puts it all back. The Mode isn't saved, so the Sampler Models wait, still saved, for Free Play.
    await page.reload();
    await expect(page.getByRole('button', { name: 'Start the night' })).toBeVisible({ timeout: 20_000 });
    const offer = page.getByRole('region', { name: 'New to DJing?' });
    if (await offer.isVisible()) await offer.getByRole('button', { name: 'Not now' }).click();
    expect(await page.evaluate(() => window.djBoothSave!.current().choice.samplers)).toEqual(SAMPLERS);
    await page.getByRole('radio', { name: 'Free Play' }).check();
    await expect.poll(() => page.evaluate(() => window.djBooth?.gear().samplers)).toEqual(SAMPLERS);
    await expect.poll(() => snapshot(page).then((s) => s.sampler.units.left.kit)).toBe('fx');
    expect((await snapshot(page)).sampler.units.left.steps[0]![3]).toBe('x');
    expect((await snapshot(page)).sampler.units.right.kit).not.toBe('fx');
    await expect.poll(() => page.evaluate(() => window.djBoothSave!.samples().right[1])).toMatchObject({ name: 'my-hit.wav' });
    await page.getByRole('button', { name: 'Start the night' }).click();
    await expect.poll(() => snapshot(page).then((s) => s.audio)).toBe('running');
    await expect.poll(() => snapshot(page).then((s) => s.sampler.units.right.samples[1])).toBe('my-hit.wav');
  });
});
