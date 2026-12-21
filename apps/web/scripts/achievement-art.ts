// Renders each Achievement's 3D medal for the Achievements page into
// `public/images/achievements/`, as transparent WebPs at every size in
// `ART_SIZES`. The outputs are committed, so this only runs when an
// Achievement or its art changes: `pnpm --filter @dj-experience/web achievements:render`.
// Pass ids to render only those.
//
// Like `brand-assets.ts`, it drives Playwright's Chromium, so it needs no image
// tools: the scene in `achievement-art/scene.js` is built with Three.js from
// this app's own dependency, served to the page from `node_modules`.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ACHIEVEMENTS } from '@dj-experience/game';
import { chromium } from '@playwright/test';
import { ART_SIZES, achievementTier } from '../src/app/achievements/achievement-art.ts';

const root = (path: string) => fileURLToPath(new URL(`../${path}`, import.meta.url));
const ORIGIN = 'http://achievement-art.local';

const PAGE = `<!doctype html><html><head>
  <script type="importmap">{ "imports": { "three": "/three/build/three.module.js", "three/addons/": "/three/examples/jsm/" } }</script>
  <script type="module" src="/scene.js"></script>
</head><body style="margin:0;background:transparent"></body></html>`;

const only = new Set(process.argv.slice(2));
const achievements = ACHIEVEMENTS.filter((achievement) => only.size === 0 || only.has(achievement.id));

const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
try {
  const page = await browser.newPage();
  page.on('pageerror', (error) => console.error(error));
  await page.route(`${ORIGIN}/**`, async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/') return route.fulfill({ contentType: 'text/html', body: PAGE });
    const file = path === '/scene.js' ? root('scripts/achievement-art/scene.js') : path.startsWith('/three/') ? root(`node_modules${path}`) : undefined;
    if (!file) return route.fulfill({ status: 404 });
    return route.fulfill({ contentType: extname(file) === '.js' ? 'text/javascript' : 'application/octet-stream', body: readFileSync(file) });
  });
  await page.goto(`${ORIGIN}/`);
  await page.waitForFunction(() => (window as unknown as { medalReady?: boolean }).medalReady === true, undefined, { timeout: 60_000 });

  mkdirSync(root('public/images/achievements'), { recursive: true });
  for (const achievement of achievements) {
    const images = await page.evaluate(
      ([id, tier, sizes]) => (window as unknown as { renderMedal: (id: string, tier: string, sizes: readonly number[]) => Record<number, string> }).renderMedal(id, tier, sizes),
      [achievement.id, achievementTier(achievement.id), ART_SIZES] as const,
    );
    for (const size of ART_SIZES) {
      const data = images[size];
      if (!data?.startsWith('data:image/webp;base64,')) throw new Error(`${achievement.id} did not render as WebP at ${size}px`);
      const path = `public/images/achievements/${achievement.id}-${size}.webp`;
      writeFileSync(root(path), Buffer.from(data.slice('data:image/webp;base64,'.length), 'base64'));
      console.log(`  ${path}`);
    }
  }
} finally {
  await browser.close();
}
