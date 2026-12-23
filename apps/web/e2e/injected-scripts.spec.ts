import { expect, test } from '@playwright/test';

/**
 * The Privacy Policy promises no analytics and no third-party services. The
 * live site is served through Cloudflare, which can add its analytics script to
 * every page, so the pages' own policy stops browsers running it (ADR-0063).
 */
const BEACON = 'https://static.cloudflareinsights.com/beacon.min.js/test';

declare global {
  interface Window {
    beaconRan?: boolean;
    blockedScripts?: string[];
  }
}

for (const path of ['/', '/app/']) {
  test(`${path} doesn’t run an analytics script added on the way to the browser`, async ({ page }) => {
    await page.addInitScript(() => {
      window.blockedScripts = [];
      document.addEventListener('securitypolicyviolation', (event) => window.blockedScripts!.push(event.blockedURI));
    });
    await page.route(BEACON, (route) => route.fulfill({ contentType: 'text/javascript', body: 'window.beaconRan = true;' }));
    await page.route(path, async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, body: (await response.text()).replace('</body>', `<script defer src="${BEACON}"></script></body>`) });
    });
    await page.goto(path);

    await expect.poll(() => page.evaluate(() => window.blockedScripts)).toContain(BEACON);
    expect(await page.evaluate(() => window.beaconRan)).toBeUndefined();
  });
}
