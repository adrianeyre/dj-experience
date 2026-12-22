// Renders the site's icons and social share card from the sources in `brand/`
// into `public/`. The outputs are committed, so this only runs when the brand
// changes: `pnpm --filter @dj-experience/web brand:render`.
//
// It drives Playwright's Chromium, so it needs no image tools. The share card
// uses the Booth screenshot in `public/images/` (captured from the app with the
// HUD hidden), so it shows the real game.
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium, type Page } from '@playwright/test';
import { SITE } from '../src/site/site.ts';
import { packIco } from './ico.ts';

const root = (path: string) => fileURLToPath(new URL(`../${path}`, import.meta.url));
const ICON = readFileSync(root('brand/icon.svg'), 'utf8');
const ICON_SMALL = readFileSync(root('brand/icon-small.svg'), 'utf8');
/** The icon without rounded corners, for tiles the platform masks itself (Apple touch icons, maskable icons). */
const ICON_FULL_BLEED = ICON.replace('rx="112"', 'rx="0"');

const dataUrl = (svg: string) => `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;

async function renderSvg(page: Page, svg: string, size: number): Promise<Buffer> {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<html><body style="margin:0;background:transparent"><img src="${dataUrl(svg)}" width="${size}" height="${size}" style="display:block"></body></html>`);
  await page.locator('img').evaluate((img: HTMLImageElement) => img.decode());
  return page.screenshot({ omitBackground: true, type: 'png' });
}

function shareCard(): string {
  const booth = `data:image/webp;base64,${readFileSync(root('public/images/booth-2400.webp')).toString('base64')}`;
  return `<!doctype html><html><head><style>
    * { box-sizing: border-box; margin: 0; }
    body { width: 1200px; height: 630px; overflow: hidden; background: #0b0a10; color: #f4f2fa;
      font-family: -apple-system, 'SF Pro Display', 'Segoe UI', Roboto, sans-serif; position: relative; }
    .shot { position: absolute; inset: 0 0 0 340px; background: url(${booth}) 46% 30% / cover no-repeat; }
    .fade { position: absolute; inset: 0;
      background: linear-gradient(90deg, #0b0a10 30%, rgb(11 10 16 / 0.88) 44%, rgb(11 10 16 / 0.15) 72%, rgb(11 10 16 / 0) 100%),
                  linear-gradient(0deg, rgb(11 10 16 / 0.9), rgb(11 10 16 / 0) 30%); }
    .glow { position: absolute; left: -160px; top: -200px; width: 720px; height: 720px; border-radius: 50%;
      background: radial-gradient(closest-side, rgb(255 79 139 / 0.32), rgb(255 79 139 / 0)); }
    .copy { position: absolute; left: 72px; top: 72px; bottom: 64px; width: 600px; display: flex; flex-direction: column; }
    .brand { display: flex; align-items: center; gap: 20px; }
    .brand img { width: 88px; height: 88px; }
    .eyebrow { font-size: 22px; font-weight: 700; letter-spacing: 0.2em; text-transform: uppercase; color: #ff8fb5; }
    h1 { margin-top: 40px; font-size: 92px; line-height: 0.95; font-weight: 850; letter-spacing: -0.035em; }
    p { margin-top: 26px; font-size: 31px; line-height: 1.3; color: #d8d5e3; max-width: 540px; }
    .pills { margin-top: auto; display: flex; gap: 12px; }
    .pill { padding: 10px 20px; border-radius: 999px; font-size: 22px; font-weight: 650; border: 2px solid rgb(255 255 255 / 0.18); background: rgb(255 255 255 / 0.06); }
    .pill.accent { background: #ff4f8b; border-color: #ff4f8b; color: #16040b; }
    .url { position: absolute; right: 56px; bottom: 44px; font-size: 22px; font-weight: 600; color: rgb(255 255 255 / 0.85); }
  </style></head><body>
    <div class="shot"></div><div class="glow"></div><div class="fade"></div>
    <div class="copy">
      <div class="brand"><img src="${dataUrl(ICON)}" alt=""><span class="eyebrow">Free 3D DJ game</span></div>
      <h1>DJ<br>Experience</h1>
      <p>Mix your own music on realistic decks, in front of a crowd that reacts.</p>
      <div class="pills"><span class="pill accent">Play free</span><span class="pill">No install</span><span class="pill">No account</span></div>
    </div>
    <div class="url">${new URL(SITE.url).host}</div>
  </body></html>`;
}

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ deviceScaleFactor: 1 });
  mkdirSync(root('public/icons'), { recursive: true });
  const write = (path: string, data: Uint8Array | string) => {
    writeFileSync(root(`public/${path}`), data);
    console.log(`  public/${path}`);
  };

  // Browsers: the SVG where they support it, PNGs and an .ico where they don't.
  write('favicon.svg', ICON.replace(/\s*<title>.*<\/title>/, ''));
  const small16 = await renderSvg(page, ICON_SMALL, 16);
  const small32 = await renderSvg(page, ICON_SMALL, 32);
  const small48 = await renderSvg(page, ICON_SMALL, 48);
  write('favicon.ico', packIco([
    { size: 16, png: small16 },
    { size: 32, png: small32 },
    { size: 48, png: small48 },
  ]));
  write('icons/favicon-16x16.png', small16);
  write('icons/favicon-32x32.png', small32);
  write('icons/favicon-48x48.png', small48);
  write('icons/favicon-96x96.png', await renderSvg(page, ICON, 96));

  // Apple: opaque and square, iOS rounds the corners itself.
  write('apple-touch-icon.png', await renderSvg(page, ICON_FULL_BLEED, 180));
  for (const size of [120, 152, 167]) write(`icons/apple-touch-icon-${size}x${size}.png`, await renderSvg(page, ICON_FULL_BLEED, size));

  // Android and installed web apps (site.webmanifest): rounded for "any", full bleed for "maskable".
  // The platter stays inside the maskable safe zone (a circle 80% of the icon wide).
  write('icons/icon-192x192.png', await renderSvg(page, ICON, 192));
  write('icons/icon-512x512.png', await renderSvg(page, ICON, 512));
  write('icons/icon-maskable-192x192.png', await renderSvg(page, ICON_FULL_BLEED, 192));
  write('icons/icon-maskable-512x512.png', await renderSvg(page, ICON_FULL_BLEED, 512));

  // Windows tiles (browserconfig.xml) and Safari's pinned tab.
  write('icons/mstile-150x150.png', await renderSvg(page, ICON, 150));
  copyFileSync(root('brand/safari-pinned-tab.svg'), root('public/icons/safari-pinned-tab.svg'));
  console.log('  public/icons/safari-pinned-tab.svg');

  // The share card for social sites.
  await page.setViewportSize({ width: SITE.ogImage.width, height: SITE.ogImage.height });
  await page.setContent(shareCard());
  await page.evaluate(() => Promise.all([...document.images].map((img) => img.decode())));
  write(SITE.ogImage.path.slice(1), await page.screenshot({ type: 'jpeg', quality: 86 }));
} finally {
  await browser.close();
}
