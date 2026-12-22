import { expect, test, type Page } from '@playwright/test';
import { browserFixture, choose, loadThroughEngine, snapshot, startTheNight } from './helpers.ts';

/**
 * The sampler beside the Booth (#104, #105): sample pads, the Drum Machine
 * and the MC button, each sending engine commands, and the crowd's take on
 * them shown in the panel (ADR-0049).
 */

/** Collects engine and game events in the page, for checks after the fact. */
async function listen(page: Page): Promise<void> {
  await page.evaluate(() => {
    const seen: string[] = [];
    (window as unknown as { djSeen: string[] }).djSeen = seen;
    window.djEngine!.subscribe((event) => {
      if (event.type === 'SamplePadTriggered') seen.push(`pad:${event.pad}`);
      if (event.type === 'McShouted') seen.push(`mc:${event.shout}`);
    });
    window.djGame!.onEvent((event) => {
      if (event.type === 'ExtraUsed') seen.push(`${event.extra}:${event.judgement}`);
    });
  });
}

const seen = (page: Page) => page.evaluate(() => [...(window as unknown as { djSeen: string[] }).djSeen]);

async function openSampler(page: Page) {
  await expect.poll(() => page.evaluate(() => window.djGame!.getSet().phase)).toBe('playing');
  await page.getByRole('button', { name: 'Sampler' }).click();
  const sampler = page.getByRole('region', { name: 'Sampler' });
  await expect(sampler).toBeVisible();
  return sampler;
}

test.describe('the Sampler', () => {
  test('plays the pads, runs the Drum Machine and shouts, and the crowd answers', async ({ page }) => {
    await startTheNight(page);
    await listen(page);
    const sampler = await openSampler(page);
    await expect(sampler.getByText('Free running, 120.0 BPM')).toBeVisible();

    for (const pad of ['Airhorn', 'Riser', 'Downlifter', 'Impact']) await sampler.getByRole('button', { name: pad, exact: true }).click();
    await expect.poll(() => seen(page)).toEqual(expect.arrayContaining(['pad:airhorn', 'pad:riser', 'pad:downlifter', 'pad:impact']));

    const drums = sampler.getByRole('button', { name: 'Drum Machine' });
    await drums.click();
    await expect(drums).toHaveAttribute('aria-pressed', 'true');
    await choose(sampler.getByRole('combobox', { name: 'Pattern' }), 'techno');
    await expect.poll(() => snapshot(page).then((s) => s.sampler.drumMachine)).toMatchObject({ on: true, pattern: 'techno' });
    // The step moves on as the Drum Machine plays.
    const first = (await snapshot(page)).sampler.drumMachine.step;
    await expect.poll(() => snapshot(page).then((s) => s.sampler.drumMachine.step)).not.toBe(first);

    // With nothing playing there's no big moment to shout into, and a second shout straight after is too much.
    const mc = sampler.getByRole('button', { name: 'MC: hype the crowd' });
    await mc.click();
    await expect(sampler.getByRole('status')).toHaveText('“Hey!” Shout in the run-up to the next big moment');
    await mc.click();
    await expect(sampler.getByRole('status')).toHaveText('Too much! The crowd is tiring of it');
    expect(await seen(page)).toEqual(expect.arrayContaining(['mc:hey', 'mc:yeah', 'mc:neutral', 'mc:overused']));

    // Folded away, it keeps playing and says so.
    await sampler.getByRole('button', { name: 'Fold the Sampler away' }).click();
    await expect(page.getByRole('button', { name: 'Sampler · drums on' })).toBeVisible();
    await page.getByRole('button', { name: 'Sampler · drums on' }).click();
    await page.getByRole('region', { name: 'Sampler' }).getByRole('button', { name: 'Drum Machine' }).click();
    await expect.poll(() => snapshot(page).then((s) => s.sampler.drumMachine.on)).toBe(false);
  });

  test('locks to the playing Deck, and a shout in the run-up to a boundary lifts Crowd Energy', async ({ page }) => {
    await startTheNight(page);
    await listen(page);
    await loadThroughEngine(page, 'left', await browserFixture('constant-120'));
    await expect.poll(() => snapshot(page).then((s) => s.decks.left.beatGrid !== null), { timeout: 20_000 }).toBe(true);
    await page.evaluate(() => window.djEngine!.send({ type: 'deck.play', deck: 'left' }));
    const sampler = await openSampler(page);
    await expect(sampler.getByText(/^Locked to the Left Deck, 120\.\d BPM$/)).toBeVisible();

    // Shout when the Lead Deck is two to three beats before a 16-beat boundary.
    await page.evaluate(
      () =>
        new Promise<void>((resolve) => {
          const check = () => {
            const { decks } = window.djEngine!.getSnapshot();
            const { positionSeconds, beatGrid } = decks.left;
            const beats = (positionSeconds - beatGrid!.firstDownbeatSeconds) / (60 / beatGrid!.bpm);
            const intoSection = ((beats % 16) + 16) % 16;
            if (intoSection >= 13 && intoSection <= 14) {
              window.djEngine!.send({ type: 'mc.shout' });
              resolve();
            } else requestAnimationFrame(check);
          };
          check();
        }),
    );
    await expect.poll(() => seen(page)).toContain('mc:good');
    await expect(sampler.getByRole('status')).toHaveText('“Hey!” The crowd roars back');
    expect(await page.evaluate(() => window.djGame!.getSnapshot()!.counts.goodExtras)).toBe(1);
  });
});
