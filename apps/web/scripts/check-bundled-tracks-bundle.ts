// Bundle check for #49: the bundled Tracks load lazily, not with the app page. Runs after `vite build`.
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { BUNDLE_REPORT_PATH, type BundleReport } from './bundle-report.ts';
import { checkBundledTracksLazy } from './bundled-tracks-bundle.ts';
import manifest from '../src/app/tracks/bundled-tracks.json' with { type: 'json' };

const report = JSON.parse(readFileSync(BUNDLE_REPORT_PATH, 'utf8')) as BundleReport;
const violations = checkBundledTracksLazy(report);

// The audio is copied from public/ into the site, ready to fetch.
const dist = fileURLToPath(new URL('../dist/', import.meta.url));
for (const track of manifest.tracks) {
  for (const file of Object.values(track.files)) {
    if (!existsSync(`${dist}${file.path}`)) violations.push(`dist/${file.path} is missing`);
  }
}

if (violations.length > 0) {
  console.error('Bundled Tracks bundle check failed:');
  for (const violation of violations) console.error(`  - ${violation}`);
  process.exit(1);
}
console.log(`Bundled Tracks bundle OK: the Track picker and manifest load lazily, and all ${manifest.tracks.length} Tracks are in dist/tracks.`);
