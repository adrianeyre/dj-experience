import type { EngineEvent, SamplerId } from '@dj-experience/audio-engine';
import { expect, test, type Page } from '@playwright/test';
import { browserFixture, choose, loadThroughEngine, openDebugPanel, snapshot } from './helpers.ts';

/**
 * Sampler Models in the Engine Debug Panel (#180, ADR-0056): with a unit in
 * each sampler slot, the panel shows both units' state and plays their pads,
 * and the engine says which unit played. Driven through the panel's controls
 * and checked against the engine snapshot and events.
 */

test.use({ viewport: { width: 1600, height: 900 } });

const SAMPLERS = { left: 'step-sampler', right: 'step-sampler' } as const;

/** Opens the menu in Free Play (where everything is unlocked) with a Sampler Model in both slots, and starts the Set. */
async function startWithTwoSamplers(page: Page): Promise<void> {
  await page.goto('/app/');
  await expect(page.getByRole('button', { name: 'Start the night' })).toBeVisible();
  const offer = page.getByRole('region', { name: 'New to DJing?' });
  if (await offer.isVisible()) await offer.getByRole('button', { name: 'Not now' }).click();
  await page.getByRole('radio', { name: 'Free Play' }).check();
  await page.evaluate((samplers) => window.djSetup!.update({ venue: 'club', samplers }), SAMPLERS);
  await expect.poll(() => page.evaluate(() => window.djBooth?.gear().samplers)).toEqual(SAMPLERS);
  await page.getByRole('button', { name: 'Start the night' }).click();
  await expect.poll(() => snapshot(page).then((s) => s.audio)).toBe('running');
  // Keep the speakers quiet; the units play into the master.
  await page.evaluate(() => window.djEngine!.send({ type: 'mixer.setMasterLevel', level: 0 }));
}

/** Records every engine event from now on. */
async function recordEvents(page: Page): Promise<() => Promise<EngineEvent[]>> {
  await page.evaluate(() => {
    const events: EngineEvent[] = [];
    (window as unknown as { djEvents: EngineEvent[] }).djEvents = events;
    window.djEngine!.subscribe((event) => events.push(event));
  });
  return () => page.evaluate(() => (window as unknown as { djEvents: EngineEvent[] }).djEvents);
}

const padsPlayed = async (events: () => Promise<EngineEvent[]>): Promise<[SamplerId | undefined, string][]> =>
  (await events()).flatMap((event) => (event.type === 'SamplePadTriggered' ? [[event.sampler, event.pad] as [SamplerId | undefined, string]] : []));

test.describe('Sampler Models in the Engine Debug Panel (#180)', () => {
  test('two placed units show their state, and a pad on each plays that unit', async ({ page }) => {
    await startWithTwoSamplers(page);
    const panel = await openDebugPanel(page);
    const sampler = panel.getByRole('region', { name: 'Sampler' });
    const left = sampler.getByRole('group', { name: 'Left Sampler', exact: true });
    const right = sampler.getByRole('group', { name: 'Right Sampler', exact: true });

    // Both units' kit, level, Step Sequencer and Sync Source, as the engine has them: each starts on the House preset.
    await expect(left.getByTestId('sampler-left-state')).toHaveText('Drums kit, level 80%, Step Sequencer stopped (18 steps set), Sync Source Auto');
    await expect(right.getByTestId('sampler-right-state')).toHaveText('Drums kit, level 80%, Step Sequencer stopped (18 steps set), Sync Source Auto');
    await expect(left.getByRole('combobox', { name: 'Left Sampler kit' })).toHaveAttribute('data-value', 'drums');
    await expect(right.getByRole('combobox', { name: 'Right Sampler sync' })).toHaveAttribute('data-value', 'auto');
    await expect(left.getByRole('slider', { name: 'Left Sampler level' })).toHaveValue('0.8');
    await expect(left.getByRole('checkbox', { name: 'Left Sampler sequencer on' })).not.toBeChecked();

    // A pad on each unit: the engine's events carry the unit that played.
    const events = await recordEvents(page);
    await left.getByRole('button', { name: 'Left Sampler pad 1', exact: true }).click();
    await right.getByRole('button', { name: 'Right Sampler pad 2', exact: true }).click();
    await expect.poll(() => padsPlayed(events)).toEqual([
      ['left', 'kick'],
      ['right', 'clap'],
    ]);

    // Change the right unit only; the panel follows the engine, and the left unit is untouched.
    await choose(right.getByRole('combobox', { name: 'Right Sampler kit' }), 'fx');
    await choose(right.getByRole('combobox', { name: 'Right Sampler sync' }), 'free');
    await right.getByRole('slider', { name: 'Right Sampler level' }).fill('0.5');
    await expect(right.getByTestId('sampler-right-state')).toHaveText('FX kit, level 50%, Step Sequencer stopped (18 steps set), Sync Source Free');
    await expect(left.getByTestId('sampler-left-state')).toHaveText('Drums kit, level 80%, Step Sequencer stopped (18 steps set), Sync Source Auto');
    expect((await snapshot(page)).sampler.units).toMatchObject({ left: { kit: 'drums', sync: 'auto', level: 0.8 }, right: { kit: 'fx', sync: 'free', level: 0.5 } });

    // The right unit's pad 1 now plays its FX kit's first sound.
    const fxFirst = (await snapshot(page)).sampler.units.right.pads[0]!;
    await right.getByRole('button', { name: 'Right Sampler pad 1', exact: true }).click();
    await expect.poll(async () => (await padsPlayed(events)).at(-1)).toEqual(['right', fxFirst]);
  });

  test('two units run different Step Sequencer patterns at once, each locked to its own Deck', async ({ page }) => {
    await startWithTwoSamplers(page);
    await loadThroughEngine(page, 'left', await browserFixture('constant-120'));
    await loadThroughEngine(page, 'right', await browserFixture('constant-128'));
    await expect.poll(() => snapshot(page).then((s) => s.decks.left.beatGrid !== null && s.decks.right.beatGrid !== null), { timeout: 20_000 }).toBe(true);
    await page.evaluate(() => {
      window.djEngine!.send({ type: 'deck.play', deck: 'left' });
      window.djEngine!.send({ type: 'deck.play', deck: 'right' });
    });

    const panel = await openDebugPanel(page);
    const sampler = panel.getByRole('region', { name: 'Sampler' });
    const left = sampler.getByRole('group', { name: 'Left Sampler', exact: true });
    const right = sampler.getByRole('group', { name: 'Right Sampler', exact: true });

    // The left unit: the Techno preset, locked to the Left Deck.
    await choose(left.getByRole('combobox', { name: 'Left Sampler sync' }), 'left');
    await choose(left.getByRole('combobox', { name: 'Left Sampler preset' }), 'techno');
    await left.getByRole('button', { name: 'Load Left Sampler preset' }).click();
    // The right unit: its own House pattern with pad 1 down to one step, on its FX kit, locked to the Right Deck.
    await choose(right.getByRole('combobox', { name: 'Right Sampler kit' }), 'fx');
    await choose(right.getByRole('combobox', { name: 'Right Sampler sync' }), 'right');
    await right.getByRole('button', { name: 'Clear Right Sampler pad' }).click();
    await right.getByRole('checkbox', { name: 'Right Sampler step 1', exact: true }).click();

    await left.getByRole('checkbox', { name: 'Left Sampler sequencer on' }).click();
    await right.getByRole('checkbox', { name: 'Right Sampler sequencer on' }).click();

    await expect.poll(() => snapshot(page).then((s) => [s.sampler.units.left.playing, s.sampler.units.right.playing])).toEqual([true, true]);
    const { units } = (await snapshot(page)).sampler;
    expect(units.left.steps).not.toEqual(units.right.steps);
    expect(units.right.steps[0]).toBe('x...............');
    expect(units.left).toMatchObject({ sync: 'left', syncDeck: 'left' });
    expect(units.right).toMatchObject({ sync: 'right', syncDeck: 'right' });
    expect(units.left.bpm).toBeCloseTo(120, 0);
    expect(units.right.bpm).toBeCloseTo(128, 0);
    await expect(left.getByTestId('sampler-left-sync')).toHaveText(/^Locked to the Left Deck, 120\.\d BPM$/);
    await expect(right.getByTestId('sampler-right-sync')).toHaveText(/^Locked to the Right Deck, 128\.\d BPM$/);
    await expect(left.getByTestId('sampler-left-state')).toContainText(/Step Sequencer playing.*Sync Source Left Deck$/);
    await expect(right.getByTestId('sampler-right-state')).toContainText(/Step Sequencer playing.*, Sync Source Right Deck$/);
    // Both sequencers move through their bars.
    await expect.poll(() => snapshot(page).then((s) => s.sampler.units.left.step !== null && s.sampler.units.right.step !== null)).toBe(true);
  });
});
