import { describe, expect, it } from 'vitest';
import type { BundleReport } from './bundle-report.ts';
import { checkDevToolsExcluded } from './dev-tools-bundle.ts';

const chunk = (fileName: string, modules: string[]) => ({ fileName, isEntry: false, facadeModule: null, imports: [], dynamicImports: [], modules, bytes: 1 });

describe('dev tools bundle check', () => {
  it('passes a build without the dev tools', () => {
    const report: BundleReport = { chunks: [chunk('app.js', ['apps/web/src/app/booth3d/BoothScene.tsx'])], assets: [] };
    expect(checkDevToolsExcluded(report, new Map([['app.js', 'the Booth']]))).toEqual([]);
  });

  it('fails when a dev-only module is bundled', () => {
    const report: BundleReport = { chunks: [chunk('DevTools.js', ['apps/web/src/app/dev/fps/FpsOverlay.tsx'])], assets: [] };
    expect(checkDevToolsExcluded(report, new Map())).toEqual(['DevTools.js contains dev-only apps/web/src/app/dev/fps/FpsOverlay.tsx']);
  });

  it('fails when dev-only text appears in any output', () => {
    const report: BundleReport = { chunks: [], assets: [] };
    expect(checkDevToolsExcluded(report, new Map([['assets/app.js', 'aria-label:"Engine Debug Panel"']]))).toEqual([
      'assets/app.js contains the dev-only text "Engine Debug Panel"',
    ]);
  });
});
