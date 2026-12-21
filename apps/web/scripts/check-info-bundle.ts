// Build-size assertion for the info page (issue #11, ADR-0006, ADR-0059). Runs after `vite build`.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { BUNDLE_REPORT_PATH, type BundleReport } from './bundle-report.ts';
import { checkInfoBundle, INFO_DEMOS_BUDGET_BYTES, INFO_PAGE_BUDGET_BYTES } from './info-bundle.ts';

const report = JSON.parse(readFileSync(BUNDLE_REPORT_PATH, 'utf8')) as BundleReport;
const infoHtml = readFileSync(fileURLToPath(new URL('../dist/index.html', import.meta.url)), 'utf8');
const result = checkInfoBundle(report, infoHtml);

// Sanity check: the app bundle must contain the audio engine, otherwise the
// module patterns above could be silently wrong and the check would pass vacuously.
const appHasEngine = report.chunks.some((chunk) => chunk.modules.some((module) => module.startsWith('packages/audio-engine/')));
if (!appHasEngine) {
  result.violations.push('Sanity check failed: no chunk contains packages/audio-engine, so the module report looks wrong');
}

if (result.violations.length > 0) {
  console.error('Info page bundle check failed:');
  for (const violation of result.violations) console.error(`  - ${violation}`);
  process.exit(1);
}

console.log(
  `Info page bundle OK: ${result.files.length} file(s), ${result.bytes} of ${INFO_PAGE_BUDGET_BYTES} bytes, no Three.js, React Three Fiber, React or engine code.`,
);
console.log(
  `Info page demos OK: ${result.deferredFiles.length} file(s) loaded later, ${result.deferredBytes} of ${INFO_DEMOS_BUDGET_BYTES} bytes, no Three.js, React Three Fiber, engine, game or app code.`,
);
