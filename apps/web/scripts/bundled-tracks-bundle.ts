import type { BundleReport, BundleReportChunk } from './bundle-report.ts';

/** Source folder of the Track picker, the bundled Tracks' loader and their manifest (#49). */
export const BUNDLED_TRACKS_SOURCE = 'apps/web/src/app/tracks/';

/** Every chunk the app page loads before anything is imported lazily: its entry chunk and their static imports. */
export function initialChunks(report: BundleReport, entry = 'app/index.html'): BundleReportChunk[] {
  const byFile = new Map(report.chunks.map((chunk) => [chunk.fileName, chunk]));
  const seen = new Set<string>();
  const queue = report.chunks.filter((chunk) => chunk.isEntry && chunk.facadeModule === entry).map((chunk) => chunk.fileName);
  while (queue.length > 0) {
    const file = queue.shift()!;
    if (seen.has(file)) continue;
    seen.add(file);
    queue.push(...(byFile.get(file)?.imports ?? []));
  }
  return report.chunks.filter((chunk) => seen.has(chunk.fileName));
}

/**
 * Checks that the bundled Tracks are lazy-loaded (#49): the picker and the
 * manifest are bundled, but not into any chunk the app page loads up front.
 * The audio itself is never bundled; it's fetched from `/tracks/` when chosen.
 * Returns the violations.
 */
export function checkBundledTracksLazy(report: BundleReport): string[] {
  const violations: string[] = [];
  const initial = initialChunks(report);
  if (initial.length === 0) violations.push('No entry chunk for app/index.html, so the bundle report looks wrong');
  for (const chunk of initial) {
    for (const module of chunk.modules) {
      if (module.startsWith(BUNDLED_TRACKS_SOURCE)) violations.push(`${chunk.fileName} loads with the app page but contains ${module}`);
    }
  }
  if (!report.chunks.some((chunk) => chunk.modules.includes(`${BUNDLED_TRACKS_SOURCE}bundled-tracks.json`))) {
    violations.push('No chunk contains the bundled Tracks manifest, so the Track picker is missing from the build');
  }
  for (const asset of report.assets) {
    if (/\.(?:opus|m4a)$/.test(asset.fileName)) violations.push(`${asset.fileName} is bundled; bundled Tracks are served from /tracks/ and fetched when chosen`);
  }
  return violations;
}
