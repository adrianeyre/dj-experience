import { describe, expect, it } from 'vitest';
import type { BundleReport } from './bundle-report.ts';
import { checkInfoBundle, INFO_DEMOS_BUDGET_BYTES, INFO_PAGE_BUDGET_BYTES, referencedFiles } from './info-bundle.ts';

const html = `<!doctype html><script type="module" crossorigin src="/assets/info-abc.js"></script>
<link rel="modulepreload" crossorigin href="/assets/shared-def.js"><link rel="stylesheet" crossorigin href="/assets/info-123.css">`;

function report(sharedModules: string[], extraBytes = 0, demoModules?: string[], demoBytes = 100): BundleReport {
  return {
    chunks: [
      {
        fileName: 'assets/info-abc.js',
        isEntry: true,
        facadeModule: 'index.html',
        imports: ['assets/shared-def.js'],
        dynamicImports: demoModules ? ['assets/mount-ghi.js'] : [],
        modules: ['apps/web/src/info/main.ts'],
        bytes: 200 + extraBytes,
      },
      {
        fileName: 'assets/shared-def.js',
        isEntry: false,
        facadeModule: null,
        imports: [],
        dynamicImports: [],
        modules: sharedModules,
        bytes: 100,
      },
      ...(demoModules
        ? [
            {
              fileName: 'assets/mount-ghi.js',
              isEntry: false,
              facadeModule: null,
              imports: ['assets/shared-def.js'],
              dynamicImports: [],
              modules: demoModules,
              bytes: demoBytes,
            },
          ]
        : []),
      {
        fileName: 'assets/app-xyz.js',
        isEntry: true,
        facadeModule: 'app/index.html',
        imports: [],
        dynamicImports: [],
        modules: ['packages/audio-engine/src/index.ts', 'node_modules/.pnpm/three@0.1.0/node_modules/three/build/three.module.js'],
        bytes: 900_000,
      },
    ],
    assets: [{ fileName: 'assets/info-123.css', bytes: 300 }],
  };
}

describe('info page bundle check', () => {
  it('finds scripts, preloads and stylesheets in the HTML', () => {
    expect(referencedFiles(html)).toEqual(['assets/info-abc.js', 'assets/shared-def.js', 'assets/info-123.css']);
  });

  it('passes when the info page only loads its own code', () => {
    const result = checkInfoBundle(report(['apps/web/src/info/util.ts']), html);
    expect(result.violations).toEqual([]);
    expect(result.bytes).toBe(600);
  });

  it.each([
    ['Three.js', 'node_modules/.pnpm/three@0.180.0/node_modules/three/build/three.module.js'],
    ['React Three Fiber', 'node_modules/.pnpm/@react-three+fiber@9.0.0/node_modules/@react-three/fiber/dist/index.js'],
    ['React', 'node_modules/.pnpm/react@19.3.1/node_modules/react/index.js'],
    ['audio-engine', 'packages/audio-engine/src/index.ts'],
  ])('fails when the info page pulls in %s', (label, module) => {
    const result = checkInfoBundle(report([module]), html);
    expect(result.violations).toHaveLength(1);
    expect(result.violations[0]).toContain(label);
  });

  it('fails when the info page is over budget', () => {
    const result = checkInfoBundle(report([], INFO_PAGE_BUDGET_BYTES), html);
    expect(result.violations.join()).toMatch(/budget/);
  });

  describe('the demos it loads later (ADR-0059)', () => {
    const react = 'node_modules/.pnpm/react-dom@19.3.1/node_modules/react-dom/cjs/react-dom-client.production.js';

    it('allows React in the demos, and counts them apart from the page', () => {
      const result = checkInfoBundle(report([], 0, ['apps/web/src/info/demos/mount.tsx', react]), html);
      expect(result.violations).toEqual([]);
      expect(result.bytes).toBe(600);
      expect(result.deferredFiles).toEqual(['assets/mount-ghi.js']);
      expect(result.deferredBytes).toBe(100);
    });

    it.each([
      ['Three.js', 'node_modules/.pnpm/three@0.180.0/node_modules/three/build/three.module.js'],
      ['audio-engine', 'packages/audio-engine/src/index.ts'],
      ['game', 'packages/game/src/index.ts'],
      ['app code', 'apps/web/src/app/booth3d/BoothScene.tsx'],
    ])('fails when the demos pull in %s', (label, module) => {
      const result = checkInfoBundle(report([], 0, [react, module]), html);
      expect(result.violations).toHaveLength(1);
      expect(result.violations[0]).toContain(label);
    });

    it('fails when the demos are over their budget', () => {
      const result = checkInfoBundle(report([], 0, [react], INFO_DEMOS_BUDGET_BYTES + 1), html);
      expect(result.violations.join()).toMatch(/demos load .* over/);
    });
  });
});
