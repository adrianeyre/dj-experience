import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';

export interface BundleReportChunk {
  fileName: string;
  isEntry: boolean;
  /** Entry module, relative to apps/web (for example `index.html`). */
  facadeModule: string | null;
  imports: string[];
  dynamicImports: string[];
  /** Every module bundled into this chunk, relative to the repo root. */
  modules: string[];
  bytes: number;
}

export interface BundleReport {
  chunks: BundleReportChunk[];
  assets: { fileName: string; bytes: number }[];
}

const webRoot = fileURLToPath(new URL('..', import.meta.url));
const repoRoot = fileURLToPath(new URL('../../..', import.meta.url));
export const BUNDLE_REPORT_PATH = fileURLToPath(new URL('../build-report/bundle.json', import.meta.url));

/** The report for a build mode: production writes `bundle.json`, other modes `bundle-<mode>.json`. */
export function bundleReportPath(mode: string): string {
  return mode === 'production' ? BUNDLE_REPORT_PATH : fileURLToPath(new URL(`../build-report/bundle-${mode}.json`, import.meta.url));
}

/** Normalise a module id to a repo-relative path, keeping virtual ids as they are. */
function toRepoPath(id: string): string {
  const clean = id.replace(/\?.*$/, '');
  return clean.startsWith(repoRoot) ? relative(repoRoot, clean) : clean;
}

/**
 * Writes the module list of every output chunk to `build-report/bundle.json`
 * (outside `dist`, so it is never deployed). `check-info-bundle.ts` reads it
 * to prove the info page ships no 3D or audio code.
 */
export function bundleReport(): Plugin {
  let reportPath = BUNDLE_REPORT_PATH;
  return {
    name: 'dj-experience:bundle-report',
    apply: 'build',
    configResolved(config) {
      reportPath = bundleReportPath(config.mode);
    },
    generateBundle(_options, bundle) {
      const report: BundleReport = { chunks: [], assets: [] };
      for (const output of Object.values(bundle)) {
        if (output.type === 'chunk') {
          report.chunks.push({
            fileName: output.fileName,
            isEntry: output.isEntry,
            facadeModule: output.facadeModuleId ? relative(webRoot, output.facadeModuleId.replace(/\?.*$/, '')) : null,
            imports: [...output.imports],
            dynamicImports: [...output.dynamicImports],
            modules: (output.moduleIds ?? Object.keys(output.modules)).map(toRepoPath),
            bytes: Buffer.byteLength(output.code),
          });
        } else {
          const bytes = typeof output.source === 'string' ? Buffer.byteLength(output.source) : output.source.byteLength;
          report.assets.push({ fileName: output.fileName, bytes });
        }
      }
      mkdirSync(dirname(reportPath), { recursive: true });
      writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`);
    },
  };
}
