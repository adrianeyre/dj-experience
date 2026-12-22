// Bundle check for #41 and #42: the production build must ship none of the dev-only tools. Runs after `vite build`.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BUNDLE_REPORT_PATH, type BundleReport } from './bundle-report.ts';
import { checkDevToolsExcluded } from './dev-tools-bundle.ts';

const dist = fileURLToPath(new URL('../dist/', import.meta.url));
const report = JSON.parse(readFileSync(BUNDLE_REPORT_PATH, 'utf8')) as BundleReport;
const outputs = new Map<string, string>();
for (const entry of readdirSync(dist, { recursive: true, withFileTypes: true })) {
  if (entry.isFile() && /\.(?:js|css|html)$/.test(entry.name)) {
    const path = join(entry.parentPath, entry.name);
    outputs.set(path.slice(dist.length), readFileSync(path, 'utf8'));
  }
}

// Sanity check: the app is in the report, so an empty report can't pass vacuously.
const violations = checkDevToolsExcluded(report, outputs);
if (!report.chunks.some((chunk) => chunk.modules.some((module) => module.startsWith('apps/web/src/app/booth3d/')))) {
  violations.push('Sanity check failed: no chunk contains the 3D Booth, so the module report looks wrong');
}

if (violations.length > 0) {
  console.error('Dev tools bundle check failed:');
  for (const violation of violations) console.error(`  - ${violation}`);
  process.exit(1);
}
console.log(`Dev tools bundle OK: no Engine Debug Panel or FPS overlay code in ${outputs.size} production file(s).`);
