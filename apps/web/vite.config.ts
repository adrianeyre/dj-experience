import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { basisTranscoder } from './scripts/basis-transcoder.ts';
import { bundleReport } from './scripts/bundle-report.ts';
import { crowdSpikeAssets } from './scripts/crowd-spike-assets.ts';
import { gearAssets } from './scripts/gear-assets.ts';
import { infoCredits } from './scripts/info-credits.ts';
import { sitePages } from './scripts/site-pages.ts';

const entry = (path: string) => fileURLToPath(new URL(path, import.meta.url));

// Two entry points (ADR-0006): the info page at `/` and the app SPA at `/app/`.
// `sitePages` writes their shared <head> (search, share cards, icons) and footer.
// The site is served from the domain root, so `base` is `/` (ADR-0002).
//
// Dev tools (the Engine Debug Panel and FPS overlay) are in every build except
// production: `vite` and `vite build --mode development` have them, the
// deployed `vite build` doesn't.
//
// 3D assets are built in the assets repo (ADR-0024). The build copies the
// pinned asset version to `/gear-assets/` on the app's own site (ADR-0048).
// `DJ_ASSET_SOURCE` copies it from another copy of the assets site, and
// `DJ_ASSET_SITE` makes the app load from another site instead.
export default defineConfig(({ mode }) => ({
  base: '/',
  define: {
    DJ_DEV_TOOLS: JSON.stringify(mode !== 'production'),
    DJ_ASSET_SITE: JSON.stringify(process.env['DJ_ASSET_SITE'] ?? ''),
  },
  plugins: [react(), infoCredits(), sitePages(), bundleReport(), basisTranscoder(), gearAssets(), crowdSpikeAssets()],
  build: {
    // Three.js alone is about 700 kB minified; it loads lazily with the Booth.
    chunkSizeWarningLimit: 1000,
    rollupOptions: {
      input: {
        info: entry('./index.html'),
        app: entry('./app/index.html'),
      },
    },
  },
}));
