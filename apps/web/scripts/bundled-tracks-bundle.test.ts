import { describe, expect, it } from 'vitest';
import type { BundleReport, BundleReportChunk } from './bundle-report.ts';
import { checkBundledTracksLazy, initialChunks } from './bundled-tracks-bundle.ts';

const chunk = (fileName: string, modules: string[], options: Partial<BundleReportChunk> = {}): BundleReportChunk => ({
  fileName,
  isEntry: false,
  facadeModule: null,
  imports: [],
  dynamicImports: [],
  modules,
  bytes: 1,
  ...options,
});

const entry = (imports: string[], dynamicImports: string[]) => chunk('app.js', ['apps/web/src/app/main.tsx'], { isEntry: true, facadeModule: 'app/index.html', imports, dynamicImports });
const picker = chunk('TrackPicker.js', ['apps/web/src/app/tracks/TrackPicker.tsx', 'apps/web/src/app/tracks/bundled-tracks.json']);

describe('bundled Tracks bundle check', () => {
  it('passes when the picker and manifest are only imported lazily', () => {
    const report: BundleReport = { chunks: [entry(['react.js'], ['TrackPicker.js']), chunk('react.js', ['node_modules/react/index.js']), picker], assets: [] };
    expect(initialChunks(report).map((c) => c.fileName)).toEqual(['app.js', 'react.js']);
    expect(checkBundledTracksLazy(report)).toEqual([]);
  });

  it('fails when the manifest is in a chunk the app page loads up front', () => {
    const report: BundleReport = { chunks: [entry(['TrackPicker.js'], []), picker], assets: [] };
    expect(checkBundledTracksLazy(report)).toEqual([
      'TrackPicker.js loads with the app page but contains apps/web/src/app/tracks/TrackPicker.tsx',
      'TrackPicker.js loads with the app page but contains apps/web/src/app/tracks/bundled-tracks.json',
    ]);
  });

  it('fails when the picker is missing or audio is bundled', () => {
    const report: BundleReport = { chunks: [entry([], [])], assets: [{ fileName: 'assets/last-train-home.opus', bytes: 1 }] };
    expect(checkBundledTracksLazy(report)).toEqual([
      'No chunk contains the bundled Tracks manifest, so the Track picker is missing from the build',
      'assets/last-train-home.opus is bundled; bundled Tracks are served from /tracks/ and fetched when chosen',
    ]);
  });
});
