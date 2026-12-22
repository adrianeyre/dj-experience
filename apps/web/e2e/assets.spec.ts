import { expect, test } from '@playwright/test';
import { CROWD_ASSETS_SWITCH } from '../src/app/assets/crowd.ts';
import { ASSET_VERSION } from '../src/app/assets/manifest.ts';
import { GEAR_BUDGETS } from '../src/app/gear/budgets.ts';
import { assetSite, boothSettled, choose, drawLightly, settledPoint, snapshot } from './helpers.ts';

// Gear assets load through the pinned asset manifest, from `/gear-assets/` on
// the app's own site, where the build copies them from the assets repo
// (ADR-0024, ADR-0048), unless the build was pointed elsewhere with DJ_ASSET_SITE.

// The other tests switch the assets off (playwright.config.ts); these turn them on.
test.use({ storageState: { cookies: [], origins: [] } });
// Wide enough that the HUD's buttons stay clear of the Booth's controls.
test.use({ viewport: { width: 1600, height: 1000 } });
// The crowd's assets stay off here: `crowd-assets.spec.ts` covers them.
test.beforeEach(async ({ page }) => {
  await drawLightly(page);
  await page.addInitScript((key) => localStorage.setItem(key, 'off'), CROWD_ASSETS_SWITCH);
});

test.describe('3D assets', () => {
  test("the Decks load their model from the pinned asset version on the app's site", async ({ page, baseURL }) => {
    const site = assetSite(baseURL);
    const manifest = page.waitForResponse((response) => response.url() === `${site}/v${ASSET_VERSION}/manifest.json`);
    const model = page.waitForResponse((response) => response.url() === `${site}/v${ASSET_VERSION}/models/compact-digital-deck.glb`);
    await page.goto('/app/');
    await page.getByRole('button', { name: 'Start the night' }).click();

    for (const response of [await manifest, await model]) {
      if (!process.env['DJ_ASSET_SITE']) expect(new URL(response.url()).origin).toBe(new URL(page.url()).origin);
      expect(response.status()).toBe(200);
    }

    await expect.poll(() => page.evaluate(() => window.djAssets?.models['compact-digital-deck']?.status), { timeout: 30_000 }).toBe('ready');
    const assets = await page.evaluate(() => window.djAssets!);
    expect(new URL(assets.site, page.url()).href).toBe(site);
    expect(assets.version).toBe(ASSET_VERSION);
    expect(assets.models['compact-digital-deck']).toMatchObject({ url: `${site}/v${ASSET_VERSION}/models/compact-digital-deck.glb`, missingNodes: [], message: null });
    // Both Decks are drawn from the model, not from primitives.
    await expect.poll(() => page.evaluate(() => window.djAssets!.drawn)).toMatchObject({ left: 'compact-digital-deck', right: 'compact-digital-deck' });
  });

  test("a Deck drawn from its model is played the same way: the pointer grabs each control's primitive under it", async ({ page }) => {
    await page.goto('/app/');
    await page.getByRole('button', { name: 'Start the night' }).click();
    await expect.poll(() => page.evaluate(() => window.djAssets?.drawn['left']), { timeout: 30_000 }).toBe('compact-digital-deck');
    await boothSettled(page);
    const vinyl = await page.evaluate(() => window.djBooth!.screenPoint('left/vinyl'));
    const before = (await snapshot(page)).decks.left.vinylMode;
    await page.mouse.click(vinyl.x, vinyl.y);
    await expect.poll(() => snapshot(page).then((s) => s.decks.left.vinylMode)).toBe(!before);
  });

  test('each digital Deck Model has its own model, with a node for every control, within its budget', async ({ page }) => {
    await page.goto('/app/');
    await expect(page.getByRole('button', { name: 'Start the night' })).toBeVisible();
    const offer = page.getByRole('region', { name: 'New to DJing?' });
    if (await offer.isVisible()) await offer.getByRole('button', { name: 'Not now' }).click();
    await page.getByRole('radio', { name: 'Free Play' }).check();
    await choose(page.getByLabel('Left Deck Model'), 'compact-digital');
    await choose(page.getByLabel('Right Deck Model'), 'flagship-digital');
    await page.getByRole('button', { name: 'Start the night' }).click();

    await expect.poll(() => page.evaluate(() => window.djAssets?.drawn), { timeout: 30_000 }).toMatchObject({ left: 'compact-digital-deck', right: 'flagship-digital-deck' });
    const { models } = await page.evaluate(() => window.djAssets!);
    for (const id of ['compact-digital-deck', 'flagship-digital-deck']) expect(models[id]).toMatchObject({ status: 'ready', missingNodes: [] });
    // The model drawn in place of the parametric parts keeps to the same budget (ADR-0045).
    for (const slot of ['left', 'right'] as const) {
      const stats = await page.evaluate((s) => window.djBooth!.gearStats(s), slot);
      expect(stats.triangles, `${slot} triangles`).toBeLessThanOrEqual(GEAR_BUDGETS.digital.triangles);
      expect(stats.drawCalls, `${slot} draw calls`).toBeLessThanOrEqual(GEAR_BUDGETS.digital.drawCalls);
      expect(stats.texturePixels, `${slot} texture pixels`).toBeLessThanOrEqual(GEAR_BUDGETS.digital.texturePixels);
    }
  });

  test('the Sampler Model loads its model by node, within its budget, and its pads still play (#181)', async ({ page }) => {
    await page.goto('/app/');
    await expect(page.getByRole('button', { name: 'Start the night' })).toBeVisible();
    const offer = page.getByRole('region', { name: 'New to DJing?' });
    if (await offer.isVisible()) await offer.getByRole('button', { name: 'Not now' }).click();
    await page.getByRole('radio', { name: 'Free Play' }).check();
    await page.evaluate(() => window.djSetup!.update({ venue: 'club', samplers: { left: 'step-sampler', right: 'step-sampler' } }));
    await page.getByRole('button', { name: 'Start the night' }).click();

    await expect.poll(() => page.evaluate(() => window.djAssets?.drawn), { timeout: 30_000 }).toMatchObject({ leftSampler: 'step-sampler', rightSampler: 'step-sampler' });
    expect((await page.evaluate(() => window.djAssets!)).models['step-sampler']).toMatchObject({ status: 'ready', missingNodes: [] });
    for (const slot of ['leftSampler', 'rightSampler'] as const) {
      const stats = await page.evaluate((s) => window.djBooth!.gearStats(s), slot);
      expect(stats.triangles, `${slot} triangles`).toBeLessThanOrEqual(GEAR_BUDGETS.sampler.triangles);
      expect(stats.drawCalls, `${slot} draw calls`).toBeLessThanOrEqual(GEAR_BUDGETS.sampler.drawCalls);
      expect(stats.texturePixels, `${slot} texture pixels`).toBeLessThanOrEqual(GEAR_BUDGETS.sampler.texturePixels);
    }
    // The pointer still grabs each control's primitive under the model's node. Pads play once the engine is running.
    await expect.poll(() => snapshot(page).then((s) => s.audio)).toBe('running');
    await page.evaluate(() => {
      window.djEngine!.send({ type: 'mixer.setMasterLevel', level: 0.2 });
      const played: string[] = [];
      (window as unknown as { djPads: string[] }).djPads = played;
      window.djEngine!.subscribe((event) => {
        if (event.type === 'SamplePadTriggered' && event.sampler) played.push(event.sampler);
      });
    });
    // As a mouse does: over the pad, then a click. The pointer follows the pad while the view eases out to fit the samplers.
    let pad = await settledPoint(page, 'rightSampler/pad.1');
    await expect
      .poll(async () => {
        pad = await page.evaluate(() => window.djBooth!.screenPoint('rightSampler/pad.1'));
        await page.mouse.move(pad.x, pad.y);
        return page.evaluate(() => window.djBooth!.state('rightSampler/pad.1').hovered);
      })
      .toBe(true);
    await page.mouse.click(pad.x, pad.y);
    await expect.poll(() => page.evaluate(() => (window as unknown as { djPads: string[] }).djPads), { timeout: 10_000 }).toEqual(['right']);
  });

  test("the Sampler Model stays playable as primitives when its model can't be fetched (#181)", async ({ page, baseURL }) => {
    await page.route(`${assetSite(baseURL)}/**`, (route) => route.abort('internetdisconnected'));
    await page.goto('/app/');
    await page.getByRole('radio', { name: 'Free Play' }).check();
    await page.evaluate(() => window.djSetup!.update({ venue: 'club', samplers: { right: 'step-sampler' } }));
    await page.getByRole('button', { name: 'Start the night' }).click();
    await expect.poll(() => page.evaluate(() => window.djAssets?.models['step-sampler']?.status)).toBe('failed');
    expect(await page.evaluate(() => window.djAssets!.drawn['rightSampler'] ?? null)).toBeNull();
    await expect.poll(() => page.evaluate(() => window.djBooth?.controls().includes('rightSampler/pad.1'))).toBe(true);
  });

  test("the Decks stay playable as primitives when the assets can't be fetched", async ({ page, baseURL }) => {
    await page.route(`${assetSite(baseURL)}/**`, (route) => route.abort('internetdisconnected'));
    await page.goto('/app/');
    await page.getByRole('button', { name: 'Start the night' }).click();
    await expect.poll(() => page.evaluate(() => window.djAssets?.models['compact-digital-deck']?.status)).toBe('failed');
    expect(await page.evaluate(() => window.djAssets!.drawn)).toMatchObject({ left: null, right: null });
    // The controls are still there to play with.
    await expect.poll(() => page.evaluate(() => window.djBooth?.controls().includes('left/play'))).toBe(true);
  });
});
