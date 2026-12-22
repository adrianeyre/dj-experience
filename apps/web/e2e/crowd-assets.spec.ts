import { expect, test, type Page, type Request } from '@playwright/test';
import { CROWD_ASSETS_SWITCH } from '../src/app/assets/crowd.ts';
import { GEAR_ASSETS_SWITCH } from '../src/app/assets/load.ts';
import { ASSET_VERSION } from '../src/app/assets/manifest.ts';
import { assetSite, boothSettled, choose, drawLightly, snapshot, waitForSavedSetting, waitForCrowd } from './helpers.ts';

// The crowd's assets load lazily with a Venue that has a crowd in the room,
// from the pinned asset version on the app's own site, and the Mannequin
// Crowd is drawn until they arrive, if they fail, and on the Low preset
// (ADR-0054, ADR-0048). The other tests keep the mannequins
// (playwright.config.ts); these turn the crowd's assets on, and keep the
// gear drawn from primitives.

test.use({ storageState: { cookies: [], origins: [] } });
// Wide enough that the HUD's buttons stay clear of the Booth's controls.
test.use({ viewport: { width: 1600, height: 1000 } });
test.beforeEach(async ({ page }) => {
  await drawLightly(page);
  await page.addInitScript((key) => localStorage.setItem(key, 'off'), GEAR_ASSETS_SWITCH);
});
// Rigged people are slow to draw in software-rendered test browsers.
test.describe.configure({ timeout: 120_000 });

/** What the crowd is doing on screen, once the Booth is up. */
const crowd = (page: Page) => page.evaluate(() => window.djBooth?.crowd() ?? null);
const crowdStatus = (page: Page) => page.evaluate(() => window.djAssets?.models['crowd']?.status ?? null);

/** Every request for the crowd's model or its animations. */
function watchCrowdRequests(page: Page, baseURL: string | undefined): Request[] {
  const files = [`${assetSite(baseURL)}/v${ASSET_VERSION}/models/crowd.glb`, `${assetSite(baseURL)}/v${ASSET_VERSION}/models/crowd-animations.bin`];
  const requests: Request[] = [];
  page.on('request', (request) => {
    if (files.includes(request.url())) requests.push(request);
  });
  return requests;
}

/** Opens the menu in Free Play and picks a Venue. */
async function pickVenue(page: Page, id: string): Promise<void> {
  await page.getByRole('radio', { name: 'Free Play' }).check();
  await page.getByRole('group', { name: 'Venue' }).locator(`[data-venue="${id}"]`).getByRole('radio').check();
  await expect(page.getByRole('region', { name: 'Booth' })).toHaveAttribute('data-venue', id, { timeout: 20_000 });
  await expect.poll(() => page.evaluate(() => Boolean(window.djBooth))).toBe(true);
}

test.describe("the crowd's assets", () => {
  test('the Club shows the mannequins until the crowd arrives, with the Booth usable meanwhile, then the new crowd on Medium', async ({ page, baseURL }) => {
    const requests = watchCrowdRequests(page, baseURL);
    // Hold the crowd's model back, to see the Booth before it arrives.
    const held = Promise.withResolvers<void>();
    await page.route(`${assetSite(baseURL)}/v${ASSET_VERSION}/models/crowd.glb`, async (route) => {
      await held.promise;
      await route.continue();
    });
    await page.goto('/app/');
    await page.getByRole('button', { name: 'Start the night' }).click();
    await expect.poll(() => snapshot(page).then((s) => s.audio)).toBe('running');
    await expect.poll(() => crowdStatus(page)).toBe('loading');
    // The Booth works before the crowd arrives: the mannequins are drawn, and the controls play.
    await expect.poll(() => crowd(page)).toMatchObject({ crowd: 'mannequins' });
    expect((await crowd(page))!.people).toBeGreaterThan(0);
    await expect.poll(() => page.evaluate(() => window.djBooth?.controls().includes('left/play'))).toBe(true);
    await boothSettled(page);
    const vinyl = await page.evaluate(() => window.djBooth!.screenPoint('left/vinyl'));
    const before = (await snapshot(page)).decks.left.vinylMode;
    await page.mouse.click(vinyl.x, vinyl.y);
    await expect.poll(() => snapshot(page).then((s) => s.decks.left.vinylMode)).toBe(!before);

    held.resolve();
    await expect.poll(() => crowdStatus(page), { timeout: 60_000 }).toBe('ready');
    await expect.poll(() => crowd(page).then((view) => view?.crowd), { timeout: 30_000 }).toBe('people');
    const view = (await crowd(page))!;
    // The same layout, density and safeguard as the mannequins.
    expect(view.density).toBe(0.8);
    expect(view.people).toBeGreaterThan(0);
    expect(view.people).toBeLessThanOrEqual(Math.round(view.total * 0.8));
    // Both files came from the app's own site, once.
    expect(requests.map((request) => new URL(request.url()).pathname.split('/').at(-1)).toSorted()).toEqual(['crowd-animations.bin', 'crowd.glb']);
    if (!process.env['DJ_ASSET_SITE']) for (const request of requests) expect(new URL(request.url()).origin).toBe(new URL(page.url()).origin);
  });

  test("the Club's crowd draws the expected number of people at each preset, in a handful of draw calls", async ({ page }) => {
    // Any shader the crowd fails to compile, such as its shadows' on High, shows up here.
    const shaderErrors: string[] = [];
    page.on('console', (message) => {
      if (/Shader Error|program not valid/.test(message.text())) shaderErrors.push(message.text().slice(0, 300));
    });
    await page.goto('/app/');
    await page.getByRole('button', { name: 'Start the night' }).click();
    await expect.poll(() => crowdStatus(page), { timeout: 60_000 }).toBe('ready');
    for (const [preset, density, drawn] of [
      ['medium', 0.8, 'people'],
      ['high', 1, 'people'],
      ['low', 0.5, 'mannequins'],
    ] as const) {
      await page.getByRole('button', { name: 'Settings' }).click();
      await choose(page.getByRole('group', { name: 'Settings' }).getByLabel('Graphics'), preset);
      await page.getByRole('button', { name: 'Settings' }).click();
      await expect.poll(() => page.evaluate(() => window.djBooth?.graphics().preset)).toBe(preset);
      await expect.poll(() => crowd(page).then((view) => view && [view.crowd, view.density]), { timeout: 30_000 }).toEqual([drawn, density]);
      // A frame or two later, so the safeguard's share and the people drawn agree.
      await page.waitForTimeout(500);
      const view = (await crowd(page))!;
      // Everyone on the Club's floor, thinned by the preset and the FPS safeguard: 280 mannequins, or 176 life-size
      // people, who need more room each (`lifeSizeArea`).
      expect(view.total).toBe(drawn === 'people' ? 176 : 280);
      expect(view.people).toBe(Math.round(view.total * density * view.safeguard));
      expect(view.people).toBeGreaterThan(0);
      if (drawn === 'people') {
        // The front rows near and the rest far, the whole crowd in one draw call for each kind of part at each level of detail.
        expect(view.near + view.far).toBe(view.people);
        expect(view.near).toBeGreaterThan(0);
        expect(view.far).toBeGreaterThan(0);
        expect(view.drawCalls).toBe(6);
        expect((await page.evaluate(() => window.djBooth!.graphics())).shadows).toBe(preset === 'high');
      } else {
        expect(view.near + view.far).toBe(0);
      }
    }
    expect(shaderErrors).toEqual([]);
  });

  test('the Low preset draws the mannequins and never fetches the crowd', async ({ page, baseURL }) => {
    // Choose Low with the crowd's assets switched off, then switch them back on and reload.
    await page.addInitScript((key) => {
      if (!sessionStorage.getItem('crowd-assets-on')) localStorage.setItem(key, 'off');
    }, CROWD_ASSETS_SWITCH);
    await page.goto('/app/');
    await page.getByRole('button', { name: 'Start the night' }).click();
    await page.getByRole('button', { name: 'Settings' }).click();
    await choose(page.getByRole('group', { name: 'Settings' }).getByLabel('Graphics'), 'low');
    await waitForSavedSetting(page, 'graphics', 'low');
    await page.evaluate((key) => {
      sessionStorage.setItem('crowd-assets-on', '1');
      localStorage.removeItem(key);
    }, CROWD_ASSETS_SWITCH);

    const requests = watchCrowdRequests(page, baseURL);
    await page.reload();
    await page.getByRole('button', { name: 'Start the night' }).click();
    await expect.poll(() => page.evaluate(() => window.djBooth?.graphics().preset)).toBe('low');
    await expect.poll(() => crowd(page)).toMatchObject({ crowd: 'mannequins', density: 0.5 });
    // Long enough for a fetch to have started, had it been going to.
    await page.waitForTimeout(2_000);
    expect(requests).toHaveLength(0);
    expect(await crowdStatus(page)).toBeNull();
  });

  test("a blocked request for the crowd's assets leaves the mannequins, still reacting", async ({ page, baseURL }) => {
    await page.route(`${assetSite(baseURL)}/v${ASSET_VERSION}/models/crowd*`, (route) => route.abort('internetdisconnected'));
    await page.goto('/app/');
    await page.getByRole('button', { name: 'Start the night' }).click();
    await expect.poll(() => crowdStatus(page), { timeout: 30_000 }).toBe('failed');
    await expect.poll(() => crowd(page)).toMatchObject({ crowd: 'mannequins' });
    // Their reactions still read: at high Crowd Energy they jump with hands up.
    await expect.poll(() => snapshot(page).then((s) => s.audio)).toBe('running');
    await expect
      .poll(() =>
        page.evaluate(() => {
          // The game takes the command only once its Set is running.
          window.djGame!.send({ type: 'game.setCrowdEnergy', value: 95 });
          return window.djGame!.getSnapshot()?.crowdEnergy ?? 0;
        }),
      )
      .toBeGreaterThan(90);
    await expect.poll(() => crowd(page).then((view) => (view ? view.jumping + view.handsUp : 0)), { timeout: 30_000 }).toBeGreaterThan(0);
    expect((await crowd(page))!.crowd).toBe('mannequins');
  });

  test('a Stream fetches no crowd, and the crowd loads once a session and every Venue after reuses it', async ({ page, baseURL }) => {
    const requests = watchCrowdRequests(page, baseURL);
    // Open the app with the crowd's assets off, so the Club behind the menu doesn't fetch them, then turn them on.
    await page.addInitScript((key) => {
      if (!sessionStorage.getItem('crowd-assets-on')) localStorage.setItem(key, 'off');
    }, CROWD_ASSETS_SWITCH);
    await page.goto('/app/');
    await expect(page.getByRole('region', { name: 'Booth' })).toHaveAttribute('data-venue', 'club', { timeout: 30_000 });
    // The Club has its Mannequin Crowd before the switch changes, or it would fetch the people itself.
    await waitForCrowd(page, 'mannequins');
    await page.evaluate((key) => {
      sessionStorage.setItem('crowd-assets-on', '1');
      localStorage.removeItem(key);
    }, CROWD_ASSETS_SWITCH);

    // The pirate radio has nobody in the room: nothing to fetch.
    await pickVenue(page, 'pirate-radio');
    await expect.poll(() => crowd(page)).toMatchObject({ crowd: null, people: 0 });
    await page.waitForTimeout(2_000);
    expect(requests).toHaveLength(0);

    // The warehouse fetches the crowd...
    await pickVenue(page, 'warehouse');
    await expect.poll(() => crowdStatus(page), { timeout: 60_000 }).toBe('ready');
    await expect.poll(() => crowd(page).then((view) => view?.crowd), { timeout: 30_000 }).toBe('people');
    expect(requests).toHaveLength(2);

    // ...and the Club and the warehouse again reuse it, drawing the new crowd straight away.
    for (const id of ['club', 'warehouse']) {
      await pickVenue(page, id);
      await expect.poll(() => crowd(page).then((view) => view?.crowd)).toBe('people');
    }
    expect(requests).toHaveLength(2);
  });

  test("a Venue with UV turned on shows glowing clothes under its blacklight, on the near and far crowd and the mannequins (#165)", async ({ page }) => {
    const shaderErrors: string[] = [];
    page.on('console', (message) => {
      if (/Shader Error|program not valid/.test(message.text())) shaderErrors.push(message.text().slice(0, 300));
    });
    const lighting = () => page.evaluate(() => window.djLighting?.view() ?? null);
    await page.goto('/app/');
    await pickVenue(page, 'warehouse');
    await page.getByRole('button', { name: 'Start the night' }).click();
    await expect.poll(() => snapshot(page).then((s) => s.audio)).toBe('running');
    await expect.poll(() => crowdStatus(page), { timeout: 60_000 }).toBe('ready');
    await expect.poll(() => crowd(page).then((view) => view?.crowd), { timeout: 30_000 }).toBe('people');

    // With no music the light show is a wash, the Warehouse's UV cue: the blacklight warms up, through the flash limiter...
    await expect.poll(() => lighting().then((view) => view?.blacklight ?? 0), { timeout: 10_000 }).toBeGreaterThan(0.5);
    // ...and the light and fluorescent clothes glow, at both levels of detail; the dark ones don't.
    await expect.poll(() => crowd(page).then((view) => view && view.uv > 0.5 && view.glowingNear > 0 && view.glowingFar > 0), { timeout: 10_000 }).toBe(true);
    const view = (await crowd(page))!;
    expect(view.glowing).toBe(view.glowingNear + view.glowingFar);
    expect(view.glowing).toBeLessThan(view.people);

    // The Low preset's mannequins glow too.
    await page.getByRole('button', { name: 'Settings' }).click();
    await choose(page.getByRole('group', { name: 'Settings' }).getByLabel('Graphics'), 'low');
    await page.getByRole('button', { name: 'Settings' }).click();
    await expect.poll(() => crowd(page).then((next) => next && next.crowd === 'mannequins' && next.glowing > 0), { timeout: 30_000 }).toBe(true);
    await page.getByRole('button', { name: 'Settings' }).click();
    await choose(page.getByRole('group', { name: 'Settings' }).getByLabel('Graphics'), 'medium');
    await page.getByRole('button', { name: 'Settings' }).click();

    // The Club has no blacklight and no UV clothing: nothing glows there.
    await page.getByRole('region', { name: 'Free Play' }).getByRole('button', { name: 'End the Set' }).click();
    await page.getByRole('dialog', { name: 'Set Summary' }).getByRole('button', { name: 'Back to the menu' }).click();
    await pickVenue(page, 'club');
    await expect.poll(() => crowd(page).then((next) => next?.crowd), { timeout: 30_000 }).toBe('people');
    await page.waitForTimeout(1_000);
    expect((await lighting())?.blacklight).toBe(0);
    expect(await crowd(page)).toMatchObject({ uv: 0, glowing: 0, glowingNear: 0, glowingFar: 0 });
    expect(shaderErrors).toEqual([]);
  });
});
