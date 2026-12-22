// Runs Lighthouse against the built info page (issue #92) and fails if any
// score is below its minimum. Runs after `vite build`: it serves `dist` with
// `vite preview` on a free port and drives Playwright's Chromium, so it needs
// no installed Chrome. Pass a URL to audit a deployed site instead.
//
//   node scripts/lighthouse.ts [url]
import { mkdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import lighthouse from 'lighthouse';
import { preview } from 'vite';
import { checkLighthouseScores, INFO_PAGE_MIN_SCORES } from './lighthouse-budget.ts';

const REPORT_PATH = fileURLToPath(new URL('../build-report/lighthouse-info.html', import.meta.url));

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      server.close(() => (typeof address === 'object' && address ? resolve(address.port) : reject(new Error('No port'))));
    });
  });
}

const target = process.argv[2];
const server = target ? null : await preview({ root: fileURLToPath(new URL('..', import.meta.url)), preview: { port: await freePort(), strictPort: true, host: '127.0.0.1' }, logLevel: 'warn' });
const url = target ?? `${server!.resolvedUrls!.local[0]!.replace(/\/$/, '')}/`;

const debuggingPort = await freePort();
// Full Chromium in new headless mode: Lighthouse doesn't support the headless shell.
const browser = await chromium.launch({ channel: 'chromium', args: [`--remote-debugging-port=${debuggingPort}`] });

try {
  const result = await lighthouse(url, {
    port: debuggingPort,
    output: 'html',
    logLevel: 'error',
    onlyCategories: Object.keys(INFO_PAGE_MIN_SCORES),
  });
  if (!result) throw new Error('Lighthouse returned no result');

  mkdirSync(fileURLToPath(new URL('../build-report/', import.meta.url)), { recursive: true });
  writeFileSync(REPORT_PATH, String(result.report));

  const { categories } = result.lhr;
  console.log(`Lighthouse for ${url} (mobile, simulated throttling):`);
  for (const id of Object.keys(INFO_PAGE_MIN_SCORES)) {
    const category = categories[id];
    console.log(`  ${category?.title ?? id}: ${category?.score === null || category === undefined ? 'no score' : Math.round(category.score * 100)}`);
  }
  console.log(`Report: ${REPORT_PATH}`);

  const failures = checkLighthouseScores(categories);
  if (failures.length > 0) {
    console.error('Lighthouse check failed:');
    for (const failure of failures) console.error(`  - ${failure}`);
    process.exitCode = 1;
  }
} finally {
  await browser.close();
  await server?.close();
}
