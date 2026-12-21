import type { BundleReport } from './bundle-report.ts';

/** What the info page loads first must stay light: JS plus CSS, uncompressed (ADR-0006). 24 kB since ADR-0059: Vite's 4 kB preload helper, which loads the demos later, comes up front. */
export const INFO_PAGE_BUDGET_BYTES = 24 * 1024;

/**
 * What it loads later, after the page has loaded, for its Stageshow demos
 * (ADR-0059): React, the kit and the demos, uncompressed. About 80 kB gzipped.
 */
export const INFO_DEMOS_BUDGET_BYTES = 300 * 1024;

interface Forbidden {
  label: string;
  pattern: RegExp;
}

const THREE: Forbidden = { label: 'Three.js', pattern: /node_modules\/(?:\.pnpm\/[^/]+\/node_modules\/)?three\// };
const FIBER: Forbidden = { label: 'React Three Fiber', pattern: /node_modules\/(?:\.pnpm\/[^/]+\/node_modules\/)?@react-three\// };
const REACT: Forbidden = { label: 'React', pattern: /node_modules\/(?:\.pnpm\/[^/]+\/node_modules\/)?(?:react|react-dom|scheduler)\// };
const ENGINE: Forbidden = { label: 'audio-engine', pattern: /(?:^|\/)packages\/audio-engine\// };
const GAME: Forbidden = { label: 'game', pattern: /(?:^|\/)packages\/game\// };
const APP: Forbidden = { label: 'app code', pattern: /(?:^|\/)apps\/web\/src\/app\// };

/** Code the info page must never load first (ADR-0006). */
export const FORBIDDEN_IN_INFO_PAGE: Forbidden[] = [THREE, FIBER, REACT, ENGINE, GAME];

/** Code the info page must never load at all, even later: its demos may use React, nothing else of the app's (ADR-0059). */
export const FORBIDDEN_IN_INFO_DEMOS: Forbidden[] = [THREE, FIBER, ENGINE, GAME, APP];

export interface InfoBundleResult {
  /** What the page loads first: its scripts, their static imports, and its stylesheets. */
  files: string[];
  bytes: number;
  /** What it loads later by dynamic import: the demos chunk and what that needs. */
  deferredFiles: string[];
  deferredBytes: number;
  violations: string[];
}

/** Files referenced by an HTML page: scripts, module preloads and stylesheets. */
export function referencedFiles(html: string): string[] {
  const files = new Set<string>();
  for (const match of html.matchAll(/<(?:script|link)\b[^>]*?\b(?:src|href)="\/?([^"]+\.(?:js|css))"/g)) {
    files.add(match[1]!);
  }
  return [...files];
}

/**
 * Checks everything the info page loads: first what it loads up front,
 * following static imports, against the full forbidden list and the page
 * budget; then what it imports dynamically, against the demos' list and
 * budget.
 */
export function checkInfoBundle(report: BundleReport, infoHtml: string): InfoBundleResult {
  const chunks = new Map(report.chunks.map((chunk) => [chunk.fileName, chunk]));
  const assets = new Map(report.assets.map((asset) => [asset.fileName, asset]));
  const violations: string[] = [];

  const walk = (start: string[], seen: Set<string>, forbidden: Forbidden[], follow: 'static' | 'all') => {
    const queue = [...start];
    const dynamic: string[] = [];
    let bytes = 0;
    while (queue.length > 0) {
      const file = queue.shift()!;
      if (seen.has(file)) continue;
      seen.add(file);

      const chunk = chunks.get(file);
      if (chunk) {
        bytes += chunk.bytes;
        queue.push(...chunk.imports);
        if (follow === 'all') queue.push(...chunk.dynamicImports);
        else dynamic.push(...chunk.dynamicImports);
        for (const module of chunk.modules) {
          for (const { label, pattern } of forbidden) {
            if (pattern.test(module)) violations.push(`${label} found in ${file}: ${module}`);
          }
        }
        continue;
      }

      const asset = assets.get(file);
      if (asset) {
        bytes += asset.bytes;
      } else {
        violations.push(`Info page references ${file}, which is not in the bundle report`);
      }
    }
    return { bytes, dynamic };
  };

  const entry = report.chunks.find((chunk) => chunk.isEntry && chunk.facadeModule === 'index.html');
  const initial = new Set<string>();
  const first = walk([...referencedFiles(infoHtml), ...(entry ? [entry.fileName] : [])], initial, FORBIDDEN_IN_INFO_PAGE, 'static');
  if (first.bytes > INFO_PAGE_BUDGET_BYTES) {
    violations.push(`Info page loads ${first.bytes} bytes, over the ${INFO_PAGE_BUDGET_BYTES} byte budget`);
  }

  // Shared chunks already loaded up front are not counted again.
  const deferred = new Set<string>(initial);
  const later = walk(first.dynamic, deferred, FORBIDDEN_IN_INFO_DEMOS, 'all');
  for (const file of initial) deferred.delete(file);
  if (later.bytes > INFO_DEMOS_BUDGET_BYTES) {
    violations.push(`Info page demos load ${later.bytes} bytes, over the ${INFO_DEMOS_BUDGET_BYTES} byte budget`);
  }

  return { files: [...initial], bytes: first.bytes, deferredFiles: [...deferred], deferredBytes: later.bytes, violations };
}
