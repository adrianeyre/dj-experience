// Takes the pictures in the README and the docs from the real app, into
// `docs/images/`: screenshots of the game, and a picture of each piece of
// gear, Venue and Cosmetic for `docs/3d-models.md`. `hero` is the picture at
// the top of the README, which the info page and the share card use too, so it
// goes into `public/images/`. The outputs are committed, so this only runs when
// the way something looks changes:
//
//   pnpm --filter @dj-experience/web docs:images [hero|screenshots|gear|venues|cosmetics|props ...]
//
// It serves the app with Vite's dev server, which has every unlock switched on
// for the pictures, and draws with this computer's GPU in Playwright's
// Chromium. Models are pictured by hiding the rest of the Booth's own scene
// and drawing it once from a studio camera, so they're exactly what's played.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ACHIEVEMENTS, COSMETICS } from '@dj-experience/game';
import { chromium, type Page } from '@playwright/test';
import type * as Three from 'three';
import { createServer } from 'vite';
import { SEASONAL_DATE } from './docs-models.ts';
import type { SetupStore } from '../src/app/set-setup.ts';
import { VENUES } from '../src/app/venue/venues.ts';

const repo = fileURLToPath(new URL('../../../', import.meta.url));
const app = fileURLToPath(new URL('..', import.meta.url));
const wanted = new Set(process.argv.slice(2));
const wants = (group: string) => wanted.size === 0 || wanted.has(group);

type Vec3 = [number, number, number];

/** What the pictures need of the page: the renderer the Booth draws with, and Three.js. */
interface Studio {
  three: typeof Three;
  gl: Three.WebGLRenderer;
  scene: Three.Scene;
  camera: Three.PerspectiveCamera;
}
declare global {
  interface Window {
    docsStudio?: Studio;
  }
}

function save(name: string, dataUrl: string, folder = 'docs/images/'): void {
  const prefix = 'data:image/webp;base64,';
  if (!dataUrl.startsWith(prefix)) throw new Error(`${name} did not render as WebP`);
  const path = `${repo}${folder}${name}.webp`;
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, Buffer.from(dataUrl.slice(prefix.length), 'base64'));
  console.log(`  ${folder}${name}.webp`);
}

/** Saves what's on the page, HUD and all. */
async function screenshot(page: Page, name: string): Promise<void> {
  const png = (await page.screenshot()).toString('base64');
  save(
    name,
    await page.evaluate(async (base64) => {
      const image = new Image();
      image.src = `data:image/png;base64,${base64}`;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.width;
      canvas.height = image.height;
      canvas.getContext('2d')!.drawImage(image, 0, 0);
      return canvas.toDataURL('image/webp', 0.86);
    }, png),
  );
}

/** Opens the app with everything unlocked and the settings the pictures use, and finds the Booth's renderer. */
async function open(page: Page, url: string): Promise<void> {
  await page.goto(`${url}/app/`);
  await page.waitForFunction(() => (window.djBooth?.controls().length ?? 0) > 30, undefined, { timeout: 15_000 });
  await page.evaluate(async () => {
    // The dev server serves each source file as its own module, so these are the app's own instances.
    const { progressStore } = await import(/* @vite-ignore */ '/src/app/progress/progress.ts' as string);
    const { settingsStore } = await import(/* @vite-ignore */ '/src/app/settings/settings.ts' as string);
    const { CrowdSafeguard } = await import(/* @vite-ignore */ '/src/app/booth3d/crowd-pose.ts' as string);
    // The whole crowd, even on a computer too slow to play with it.
    CrowdSafeguard.prototype.frame = () => false;
    progressStore.setUnlockAll(true);
    settingsStore.acknowledgePhotosensitivity({ reducedFlash: false });
    settingsStore.update({ graphics: 'high', tutorialOffered: true, dropCamera: false, highlightClips: false, masterVolume: 0 });
    // On its own: changing the Mode puts back the Booth saved for it.
    window.djSetup!.update({ mode: 'freePlay' });
  });
  await attach(page);
}

/** Finds the renderer the Booth draws with. Each Venue mounts a new one. */
async function attach(page: Page): Promise<void> {
  await page.waitForFunction(async () => {
    const loaded = performance.getEntriesByType('resource').map((entry) => entry.name);
    const [fiber, three] = ['@react-three_fiber', 'three'].map((name) => loaded.find((entry) => entry.includes(`/deps/${name}.js`)));
    if (!fiber || !three) return false;
    const { _roots: roots } = (await import(/* @vite-ignore */ fiber)) as { _roots: Map<HTMLCanvasElement, { store: { getState(): Studio } }> };
    const root = [...roots].find(([canvas]) => canvas.isConnected);
    if (!root || !window.djBooth) return false;
    const { gl, scene, camera } = root[1].store.getState();
    window.docsStudio = { three: await import(/* @vite-ignore */ three), gl, scene, camera };
    return true;
  }, undefined, { timeout: 15_000 });
}

const update = (page: Page, change: Parameters<SetupStore['update']>[0]) => page.evaluate((next) => window.djSetup!.update(next), change);
const wear = (page: Page, cosmetics: string[]) =>
  page.evaluate(async (ids) => {
    const { settingsStore } = await import(/* @vite-ignore */ '/src/app/settings/settings.ts' as string);
    settingsStore.update({ cosmetics: ids });
  }, cosmetics);

async function goTo(page: Page, venue: string): Promise<void> {
  await update(page, { venue: venue as keyof typeof VENUES });
  await page.waitForFunction((id) => document.querySelector('.booth3d')?.getAttribute('data-venue') === id && window.djBooth, venue, { timeout: 15_000 });
  if (venue !== 'pirate-radio') await page.waitForFunction(() => window.djBooth?.crowd().crowd === 'people', undefined, { timeout: 15_000 });
  await page.waitForTimeout(1500);
  await attach(page);
}

/** Starts a Set with a Track on each Deck, the left one playing, and the crowd going wild. */
async function startMixing(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Start the night' }).click();
  await page.waitForFunction(() => window.djEngine?.getSnapshot().audio === 'running');
  await page.evaluate(async () => {
    for (const [deck, track] of [['left', 'last-train-home'], ['right', 'sunday-organ']] as const) {
      const file = await (await fetch(`/tracks/${track}.opus`)).blob();
      window.djEngine!.send({ type: 'deck.load', deck, file, fileName: `${track}.opus` });
    }
  });
  await page.waitForFunction(() => {
    const { left, right } = window.djEngine!.getSnapshot().decks;
    return Boolean(left.track && right.track);
  }, undefined, { timeout: 15_000 });
  await page.waitForTimeout(3000);
  await page.evaluate(() => {
    for (const deck of ['left', 'right'] as const) window.djEngine!.send({ type: 'deck.seek', deck, seconds: 62 });
    // One Deck only: two that aren't beat matched are a Trainwreck, and the crowd boos.
    window.djEngine!.send({ type: 'deck.play', deck: 'left' });
    window.djGame!.send({ type: 'game.setCrowdEnergy', value: 92 });
  });
  await page.waitForTimeout(2500);
}

const energise = (page: Page) => page.evaluate(() => window.djGame!.send({ type: 'game.setCrowdEnergy', value: 95 }));

/** Draws the scene as it is from a camera at `from`, looking at `to`. */
async function view(page: Page, name: string, from: Vec3, to: Vec3, fov = 62): Promise<void> {
  save(
    name,
    await page.evaluate(
      ({ position, target, angle }) => {
        const { gl, scene, camera } = window.docsStudio!;
        const shot = camera.clone();
        shot.fov = angle;
        shot.position.set(...position);
        shot.lookAt(...target);
        shot.updateProjectionMatrix();
        shot.updateMatrixWorld(true);
        gl.render(scene, shot);
        return gl.domElement.toDataURL('image/webp', 0.82);
      },
      { position: from, target: to, angle: fov },
    ),
  );
}

/** Draws the Booth and the crowd without the HUD, and saves it at each width. */
async function hero(page: Page, widths: number[]): Promise<void> {
  const pictures = await page.evaluate((sizes) => {
    const { gl, scene, camera } = window.docsStudio!;
    const shot = camera.clone();
    // A little above and behind the DJ's eyes, and looking further up, so the crowd is in the picture as well as the gear.
    shot.fov = 48;
    shot.position.set(0, 1.5, 0.62);
    shot.lookAt(0, 0.9, -0.38);
    shot.updateProjectionMatrix();
    shot.updateMatrixWorld(true);
    gl.render(scene, shot);
    return sizes.map((width) => {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = Math.round((width * gl.domElement.height) / gl.domElement.width);
      const context = canvas.getContext('2d')!;
      context.imageSmoothingQuality = 'high';
      context.drawImage(gl.domElement, 0, 0, canvas.width, canvas.height);
      return { name: `booth-${width}`, picture: canvas.toDataURL('image/webp', 0.86) };
    });
  }, widths);
  for (const { name, picture } of pictures) save(name, picture, 'apps/web/public/images/');
}

/** Pictures named objects on their own, lit like a studio, from a direction, filling the frame. */
async function portrait(page: Page, name: string, objects: string[], direction: Vec3, fill = 0.9): Promise<void> {
  save(
    name,
    await page.evaluate(
      ({ names, from, room }) => {
        const { three, gl, scene, camera } = window.docsStudio!;
        const kept = names.map((id) => {
          const object = scene.getObjectByName(id);
          if (!object) throw new Error(`Nothing in the scene is called ${id}`);
          return object;
        });
        const hidden: Three.Object3D[] = [];
        const keep = new Set<Three.Object3D>();
        for (const object of kept) {
          object.traverse((child) => keep.add(child));
          object.traverseAncestors((parent) => keep.add(parent));
        }
        scene.traverse((object) => {
          if (keep.has(object) || !object.visible) return;
          object.visible = false;
          hidden.push(object);
        });
        const { background, fog } = scene;
        scene.background = new three.Color('#23262f');
        scene.fog = null;
        const lights = new three.Group();
        lights.add(new three.HemisphereLight('#ffffff', '#5a6072', 2.2));
        for (const [colour, strength, at] of [['#ffffff', 3.2, [2, 4, 3]], ['#b9c8ff', 1.8, [-3, 2, 1]], ['#ffd9b0', 1.2, [0, 2, -4]]] as const) {
          const light = new three.DirectionalLight(colour, strength);
          light.position.set(at[0], at[1], at[2]);
          lights.add(light);
        }
        scene.add(lights);
        scene.updateMatrixWorld(true);

        const box = new three.Box3();
        // Only what's drawn: the controls' hit areas are bigger than the controls.
        for (const object of kept) {
          object.traverseVisible((child) => {
            const mesh = child as Three.Mesh<Three.BufferGeometry, Three.Material>;
            if (mesh.isMesh && mesh.name !== 'hit-area' && mesh.material.visible !== false && mesh.material.opacity > 0) {
              mesh.geometry.computeBoundingBox();
              box.union(mesh.geometry.boundingBox!.clone().applyMatrix4(mesh.matrixWorld));
            }
          });
        }
        const centre = box.getCenter(new three.Vector3());
        const shot = camera.clone();
        shot.fov = 28;
        shot.near = 0.01;
        const towards = new three.Vector3(...from).normalize();
        const corners = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => new three.Vector3(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z));
        const frame = () => {
          const points = corners.map((corner) => corner.clone().project(shot));
          const [xs, ys] = [points.map((point) => point.x), points.map((point) => point.y)];
          return { left: Math.min(...xs), right: Math.max(...xs), bottom: Math.min(...ys), top: Math.max(...ys) };
        };
        // Back off until the whole box fits in the frame, then shift the lens to centre it.
        for (let distance = box.getSize(new three.Vector3()).length() * 0.8; distance < 60; distance *= 1.03) {
          shot.position.copy(centre).addScaledVector(towards, distance);
          shot.lookAt(centre);
          shot.updateProjectionMatrix();
          shot.updateMatrixWorld(true);
          const { left, right, bottom, top } = frame();
          if (right - left < room * 2 && top - bottom < room * 2) break;
        }
        const { left, right, bottom, top } = frame();
        const { width, height } = gl.domElement;
        shot.setViewOffset(width, height, ((left + right) / 4) * width, (-(bottom + top) / 4) * height, width, height);
        gl.render(scene, shot);
        const picture = gl.domElement.toDataURL('image/webp', 0.86);
        scene.remove(lights);
        scene.background = background;
        scene.fog = fog;
        for (const object of hidden) object.visible = true;
        return picture;
      },
      { names: objects, from: direction, room: fill },
    ),
  );
}

const server = await createServer({ root: app, server: { port: 0 }, logLevel: 'warn' });
await server.listen();
const url = server.resolvedUrls!.local[0]!.replace(/\/$/, '');
const browser = await chromium.launch({ channel: 'chromium', args: ['--mute-audio', '--ignore-gpu-blocklist', '--enable-gpu', ...(process.platform === 'darwin' ? ['--use-angle=metal'] : [])] });

/** A fresh browser, so nothing carries over between groups of pictures. */
async function session(size: { width: number; height: number }, take: (page: Page) => Promise<void>, date?: string): Promise<void> {
  const context = await browser.newContext({ viewport: size });
  const page = await context.newPage();
  page.on('pageerror', (error) => console.error(error));
  // Only the calendar changes: the page's own timers keep running.
  if (date) {
    await page.addInitScript((now) => {
      const offset = new Date(now).getTime() - Date.now();
      const RealDate = Date;
      globalThis.Date = class extends RealDate {
        constructor(...args: [] | [number | string | Date]) {
          super(...((args.length === 0 ? [RealDate.now() + offset] : args) as [number]));
        }
        static override now = () => RealDate.now() + offset;
      } as DateConstructor;
    }, date);
  }
  await open(page, url);
  await take(page);
  await context.close();
}

try {
  if (wants('hero')) {
    await session({ width: 2400, height: 1014 }, async (page) => {
      // It draws its own picture, so the page needn't keep drawing one this big: that starves a computer without a fast GPU.
      await page.evaluate(() => localStorage.setItem('dj-experience:draw-every', '1000'));
      await open(page, url);
      await startMixing(page);
      await goTo(page, 'club');
      await energise(page);
      await page.waitForTimeout(1500);
      await hero(page, [960, 1600, 2400]);
    });
  }

  if (wants('gear')) {
    await session({ width: 960, height: 640 }, async (page) => {
      const above: Vec3 = [0.25, 1, 0.75];
      const ready = (assets: string[]) => page.waitForFunction((ids) => ids.every((id) => window.djAssets?.models[id]?.status === 'ready'), assets, { timeout: 15_000 });
      for (const [left, right] of [['compact-digital', 'flagship-digital'], ['club-digital', 'apex-digital'], ['neon-digital', 'vinyl-turntable'], ['studio-turntable', 'vintage-turntable'], ['battle-turntable', 'compact-digital']] as const) {
        await update(page, { decks: { left, right }, mixer: 'club-mixer' });
        if (left === 'compact-digital') await ready(['compact-digital-deck', 'flagship-digital-deck']);
        await page.waitForTimeout(1200);
        await portrait(page, `gear/${left}`, ['gear:left'], above);
        if (right !== 'compact-digital') await portrait(page, `gear/${right}`, ['gear:right'], above);
      }
      await portrait(page, 'gear/club-mixer', ['gear:mixer'], above);
      await update(page, { mixer: 'battle-mixer', samplers: { left: 'step-sampler' } });
      await ready(['step-sampler']);
      await page.waitForTimeout(1200);
      await portrait(page, 'gear/battle-mixer', ['gear:mixer'], above);
      await portrait(page, 'gear/step-sampler', ['gear:leftSampler'], above);
    });
  }

  if (wants('venues')) {
    const picture = (ids: string[], date?: string) =>
      session(
        { width: 1120, height: 630 },
        async (page) => {
          await startMixing(page);
          for (const id of ids) {
            await goTo(page, id);
            await energise(page);
            await page.waitForTimeout(1500);
            // From just behind the Booth, a little above the DJ's head.
            await view(page, `venues/${id}`, [0, 2.05, 1.15], [0, 1.2, -4], 68);
          }
        },
        date,
      );
    // A few pages at a time, so it takes seconds rather than minutes.
    const ids = Object.keys(VENUES).filter((id) => id !== 'new-years-eve');
    const pages = 4;
    await Promise.all([...Array.from({ length: pages }, (_, n) => picture(ids.filter((__, i) => i % pages === n))), picture(['new-years-eve'], SEASONAL_DATE)]);
  }

  if (wants('cosmetics')) {
    await session({ width: 960, height: 640 }, async (page) => {
      await goTo(page, 'club');
      for (const kind of ['boothTrim', 'boothTape', 'headphones'] as const) {
        const cosmetic = COSMETICS.find((item) => item.look.kind === kind)!;
        await wear(page, [cosmetic.id]);
        await page.waitForTimeout(800);
        await portrait(page, `cosmetics/${cosmetic.id}`, [`cosmetic:${kind}`], kind === 'headphones' ? [0.3, 0.9, 0.8] : [0.2, 0.25, 1]);
      }
    });
  }

  if (wants('props')) {
    await session({ width: 1120, height: 630 }, async (page) => {
      await startMixing(page);
      await goTo(page, 'club');
      await energise(page);
      await page.waitForTimeout(1500);
      await view(page, 'props/crowd', [0.4, 0.95, -0.9], [0, 0.35, -4], 48);
      await goTo(page, 'arena');
      await energise(page);
      await page.waitForTimeout(1500);
      await view(page, 'props/club-lights', [0, 1.6, -3], [0, 6.5, -14], 70);
      await goTo(page, 'club');
      await page.evaluate(() => window.djGame!.send({ type: 'game.triggerRandomEvent', id: 'stageInvader' }));
      await page.waitForFunction(() => window.djBooth!.randomEvents().invader);
      await portrait(page, 'props/stage-invader', ['random-event:invader'], [-0.3, 0.2, 1]);
      await page.getByRole('button', { name: 'Call security' }).click();
      await page.evaluate(() => window.djGame!.send({ type: 'game.triggerRandomEvent', id: 'drinkSpill' }));
      await page.waitForFunction(() => window.djBooth!.randomEvents().spill !== null);
      await portrait(page, 'props/drink-spill', ['random-event:spill', 'gear:mixer'], [0.25, 1, 0.75]);
    });
  }

  if (wants('screenshots')) {
    await session({ width: 1440, height: 810 }, async (page) => {
      await page.waitForTimeout(3000);
      await screenshot(page, 'screenshots/start-the-night');
      await startMixing(page);
      await goTo(page, 'club');
      await energise(page);
      await page.waitForTimeout(1500);
      await screenshot(page, 'screenshots/club');
      await update(page, { venue: 'festival', decks: { left: 'vinyl-turntable', right: 'battle-turntable' }, mixer: 'battle-mixer' });
      await goTo(page, 'festival');
      await energise(page);
      await page.waitForTimeout(1500);
      await screenshot(page, 'screenshots/festival-turntables');
    });
    await session({ width: 1440, height: 810 }, async (page) => {
      // Some earned and some still to earn. It's a new page's own progress, and nobody's career.
      await page.evaluate(async (earned) => {
        const { progressStore } = await import(/* @vite-ignore */ '/src/app/progress/progress.ts' as string);
        progressStore.set({ ...progressStore.get(), achievements: Object.fromEntries(earned.map((id) => [id, '2026-12-18'])) });
        window.location.hash = '#/achievements';
      }, ACHIEVEMENTS.slice(0, 7).map((achievement) => achievement.id));
      await page.waitForTimeout(2500);
      await screenshot(page, 'screenshots/achievements');
      await page.goto(`${url}/`);
      await page.waitForTimeout(3000);
      await screenshot(page, 'screenshots/info-page');
    });
  }
} finally {
  await browser.close();
  await server.close();
}
