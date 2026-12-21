import { defineConfig, devices } from '@playwright/test';

// Set BASE_URL to smoke-test a deployed site (for example the live URL after a
// deploy). Without it, Playwright serves the built `dist` with `vite preview`.
//
// `*.devtools.spec.ts` files drive the dev-only Engine Debug Panel (PRD §13),
// so they run against a dev build (`dist-dev`, port 4174) and never against a
// deployed production site.
const baseURL = process.env['BASE_URL'];
const isCI = Boolean(process.env['CI']);
const DEV_TOOLS_URL = 'http://localhost:4174';
const DEV_TOOLS_SPECS = /\.devtools\.spec\.ts$/;

// The tests draw gear from primitives, so they don't depend on the assets site
// and software-rendered browsers stay fast; the controls behave the same
// (ADR-0048). `e2e/assets.spec.ts` turns the assets back on.
// They draw the Mannequin Crowd too, and never fetch the crowd's assets (ADR-0054);
// `e2e/crowd-assets.spec.ts` turns those on.
// `GEAR_ASSETS_SWITCH` in src/app/assets/load.ts and `CROWD_ASSETS_SWITCH` in
// src/app/assets/crowd.ts, written out so the config loads no app code.
const GEAR_ASSETS_SWITCH = 'dj-experience:gear-assets';
const CROWD_ASSETS_SWITCH = 'dj-experience:crowd-assets';
// `RENDER_SCALE_SWITCH` in src/app/graphics/presets.ts: a quarter of the pixels
// each way, because CI draws WebGL on the CPU (ADR-0055).
const RENDER_SCALE_SWITCH = 'dj-experience:render-scale';
// `DRAW_EVERY_SWITCH` in src/app/booth3d/DrawLessOften.tsx: four pictures a
// second. The Booth's logic, which the tests check, still runs every frame.
const DRAW_EVERY_SWITCH = 'dj-experience:draw-every';
const primitivesOnly = (url: string) => ({
  cookies: [],
  origins: [
    {
      origin: new URL(url).origin,
      localStorage: [
        { name: GEAR_ASSETS_SWITCH, value: 'off' },
        { name: CROWD_ASSETS_SWITCH, value: 'off' },
        { name: RENDER_SCALE_SWITCH, value: '0.25' },
        { name: DRAW_EVERY_SWITCH, value: '250' },
      ],
    },
  ],
});

const browsers = [
  // The browsers are muted: the tests play Tracks, and nothing should come out of the speakers.
  { name: 'chromium', use: { ...devices['Desktop Chrome'], launchOptions: { args: ['--mute-audio'] } } },
  { name: 'firefox', use: { ...devices['Desktop Firefox'], launchOptions: { firefoxUserPrefs: { 'media.volume_scale': '0.0' } } } },
  { name: 'webkit', use: { ...devices['Desktop Safari'] } },
];

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: isCI,
  retries: isCI ? 1 : 0,
  // A CI runner draws the Booth on the CPU, so everything on screen takes longer to happen.
  timeout: isCI ? 60_000 : 30_000,
  expect: { timeout: isCI ? 15_000 : 5_000 },
  // The JSON report has how long each test took, for balancing the shards.
  reporter: isCI ? [['github'], ['html', { open: 'never' }], ['json', { outputFile: 'test-results/timings.json' }]] : 'list',
  use: {
    baseURL: baseURL ?? 'http://localhost:4173',
    trace: 'on-first-retry',
  },
  projects: [
    ...browsers.map((browser) => ({ ...browser, use: { ...browser.use, storageState: primitivesOnly(baseURL ?? 'http://localhost:4173') }, testIgnore: DEV_TOOLS_SPECS })),
    ...(baseURL
      ? []
      : browsers.map((browser) => ({
          name: `${browser.name} (dev tools)`,
          testMatch: DEV_TOOLS_SPECS,
          use: { ...browser.use, baseURL: DEV_TOOLS_URL, storageState: primitivesOnly(DEV_TOOLS_URL) },
        }))),
  ],
  ...(baseURL
    ? {}
    : {
        webServer: [
          { command: 'pnpm preview', url: 'http://localhost:4173', reuseExistingServer: !isCI },
          // Builds the dev-tools version too, so the debug panel tests never run against a stale build.
          // CI builds `dist-dev` once and hands it to every e2e shard (E2E_PREBUILT, ADR-0055).
          {
            command: process.env['E2E_PREBUILT'] ? 'pnpm preview:dev-tools' : 'pnpm build:dev-tools && pnpm preview:dev-tools',
            url: DEV_TOOLS_URL,
            reuseExistingServer: !isCI,
            timeout: 180_000,
          },
        ],
      }),
});
