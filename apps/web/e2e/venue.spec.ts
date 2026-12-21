import { expect, test, type Page } from '@playwright/test';
import { choose, installTap, loadThroughEngine, recordTap, send, snapshot, startTheNight, toneWav, waitForAudio } from './helpers.ts';

/**
 * The Club Venue (#51): the lazy-loaded Venue and its loading screen (#62),
 * its room effect and ambience (#63) and the Graphics Presets with their FPS
 * safeguard (#65).
 */

const graphics = (page: Page) => page.evaluate(() => window.djBooth!.graphics());
const crowd = (page: Page) => page.evaluate(() => window.djBooth!.crowd());
const rms = (samples: number[]) => Math.sqrt(samples.reduce((sum, sample) => sum + sample * sample, 0) / Math.max(1, samples.length));

async function chooseGraphics(page: Page, preset: 'low' | 'medium' | 'high'): Promise<void> {
  const settings = page.getByRole('group', { name: 'Settings' });
  if (!(await settings.isVisible())) await page.getByRole('button', { name: 'Settings' }).click();
  await choose(settings.getByRole('combobox', { name: 'Graphics' }), preset);
}

test('entering the Club shows the loading screen with its progress, then the Venue', async ({ page }) => {
  // Hold the Club's own chunk back, so the loading screen stays up long enough to see.
  const { promise: held, resolve: release } = Promise.withResolvers<void>();
  await page.route(/\/assets\/club-[\w-]+\.js$/, async (route) => {
    await held;
    await route.continue();
  });
  await page.goto('/app/');
  const loading = page.getByRole('region', { name: 'Loading the Club' });
  await expect(loading).toBeVisible();
  await expect(loading.getByRole('heading', { name: 'Entering the Club' })).toBeVisible();
  await expect(loading.getByRole('progressbar', { name: 'Loading the Club' })).toBeVisible();
  await expect(loading.getByRole('status')).toContainText('%');
  await expect(page.getByRole('button', { name: 'Start the night' })).toHaveCount(0);

  release();
  await expect(loading).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Booth' })).toHaveAttribute('data-venue', 'club');
  await expect(page.locator('canvas')).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.djVenue)).toEqual({ id: 'club', status: 'ready', name: 'the Club' });
  await expect(page.getByRole('button', { name: 'Start the night' })).toBeVisible();
});

test('a Set plays in the Club with its room effect, ambience and crowd', async ({ page }) => {
  await startTheNight(page);
  const room = await snapshot(page).then((s) => s.mixer.room);
  expect(room.reverb).toBeGreaterThan(0);
  await expect.poll(() => page.evaluate(() => window.djVenueAudio!.state())).toEqual({ venue: 'club', crowdLevel: expect.closeTo(0.64, 6), ambienceLevel: expect.closeTo(0.4, 6) });

  // The ambience is playing.
  const ambienceLevel = () =>
    page.evaluate(async () => {
      const ambience = window.djAmbience!;
      const context = ambience.output.context as AudioContext;
      const analyser = context.createAnalyser();
      ambience.output.connect(analyser);
      await new Promise((resolve) => setTimeout(resolve, 400));
      const samples = new Float32Array(analyser.fftSize);
      analyser.getFloatTimeDomainData(samples);
      ambience.output.disconnect(analyser);
      return Math.sqrt(samples.reduce((sum, sample) => sum + sample * sample, 0) / samples.length);
    });
  await expect.poll(ambienceLevel).toBeGreaterThan(0.001);

  // The crowd volume setting scales the crowd and the ambience.
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('slider', { name: /Crowd volume/ }).fill('0');
  await expect.poll(() => page.evaluate(() => window.djVenueAudio!.state())).toMatchObject({ crowdLevel: 0, ambienceLevel: 0 });
  await expect.poll(ambienceLevel).toBeLessThan(0.0005);
});

test('the room effect colours what the room hears, but never the master bus or the cue', async ({ page }) => {
  await startTheNight(page);
  // A fully wet room makes the effect easy to hear.
  const room = await snapshot(page).then((s) => s.mixer.room);
  await send(page, { type: 'mixer.setRoom', room: { ...room, reverb: 1, decaySeconds: 2 } });
  await loadThroughEngine(page, 'left', toneWav(440, 20));
  await send(page, { type: 'deck.play', deck: 'left' });
  await expect.poll(() => snapshot(page).then((s) => s.decks.left.playing)).toBe(true);
  await installTap(page, 'master', { name: 'master' });
  await installTap(page, 'headphones', { name: 'room' });
  await waitForAudio(page, 0.5);

  // Stop the Track: the master bus goes quiet at once, while the room rings on.
  await send(page, { type: 'deck.pause', deck: 'left' });
  await expect.poll(() => snapshot(page).then((s) => s.decks.left.playing)).toBe(false);
  await waitForAudio(page, 0.1);
  const [master, roomTail] = await Promise.all([recordTap(page, 0.2, 'master'), recordTap(page, 0.2, 'room')]);
  expect(rms(master.samples)).toBeLessThan(0.001);
  expect(rms(roomTail.samples)).toBeGreaterThan(0.003);

  // Cue only: the headphones hear the cue dry, so it stops dead when the Track does.
  await send(page, { type: 'mixer.setFader', deck: 'left', position: 0 });
  await send(page, { type: 'mixer.setCue', deck: 'left', enabled: true });
  await send(page, { type: 'mixer.setCueMix', value: -1 });
  await waitForAudio(page, 2.5);
  await send(page, { type: 'deck.play', deck: 'left' });
  await waitForAudio(page, 0.5);
  await send(page, { type: 'deck.pause', deck: 'left' });
  await expect.poll(() => snapshot(page).then((s) => s.decks.left.playing)).toBe(false);
  await waitForAudio(page, 0.1);
  const cueTail = await recordTap(page, 0.2, 'room');
  expect(rms(cueTail.samples)).toBeLessThan(0.001);
});

test('Graphics Presets change beams, haze, shadows, crowd density and resolution', async ({ page }) => {
  await startTheNight(page);
  await expect.poll(() => graphics(page)).toMatchObject({ preset: 'medium', beams: 8, hazeSprites: 12, shadows: false });
  const total = (await crowd(page)).total;
  // The crowd's own FPS safeguard may thin it further on a slow test machine, never the other way.
  await expect.poll(() => crowd(page).then((view) => view.density)).toBe(0.8);
  expect((await crowd(page)).people).toBeLessThanOrEqual(Math.round(total * 0.8));
  const mediumRatio = (await graphics(page)).pixelRatio;

  await chooseGraphics(page, 'high');
  await expect.poll(() => graphics(page)).toMatchObject({ preset: 'high', beams: 12, hazeSprites: 24, shadows: true });
  await expect.poll(() => crowd(page).then((view) => view.density)).toBe(1);
  expect((await graphics(page)).pixelRatio).toBeGreaterThanOrEqual(mediumRatio);

  await chooseGraphics(page, 'low');
  await expect.poll(() => graphics(page)).toMatchObject({ preset: 'low', beams: 4, hazeSprites: 0, shadows: false });
  await expect.poll(() => crowd(page).then((view) => view.density)).toBe(0.5);
  expect((await crowd(page)).people).toBeLessThanOrEqual(Math.round(total * 0.5));
  expect((await graphics(page)).pixelRatio).toBeLessThan(mediumRatio);
});

test('the FPS safeguard suggests a lower preset when the frame rate stays low', async ({ page }) => {
  await startTheNight(page);
  await expect.poll(() => page.evaluate(() => Boolean(window.djGraphics))).toBe(true);
  // Ten seconds of 30 fps frames.
  await page.evaluate(() => window.djGraphics!.simulateFrames(1 / 30, 300));
  const suggestion = page.getByRole('status').filter({ hasText: 'The frame rate has stayed low' });
  await expect(suggestion).toContainText('Switch graphics to Low?');
  await suggestion.getByRole('button', { name: 'Switch to Low' }).click();
  await expect(suggestion).toHaveCount(0);
  await expect.poll(() => graphics(page)).toMatchObject({ preset: 'low' });
});
