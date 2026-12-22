import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';

interface Manifest {
  name: string;
  private?: boolean;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
}

const read = async (path: string) => JSON.parse(await readFile(new URL(`../${path}`, import.meta.url), 'utf8')) as Manifest;

/** Workspace packages a manifest depends on, in any dependency field. */
function workspaceDeps(manifest: Manifest): string[] {
  const all = { ...manifest.dependencies, ...manifest.devDependencies, ...manifest.peerDependencies, ...manifest.optionalDependencies };
  return Object.keys(all).filter((name) => name.startsWith('@dj-experience/')).toSorted();
}

describe('workspace dependency graph (ADR-0004)', () => {
  it('names every package and keeps it private', async () => {
    for (const [path, name] of [
      ['packages/audio-engine/package.json', '@dj-experience/audio-engine'],
      ['packages/game/package.json', '@dj-experience/game'],
      ['apps/web/package.json', '@dj-experience/web'],
    ] as const) {
      const manifest = await read(path);
      expect(manifest.name).toBe(name);
      expect(manifest.private).toBe(true);
    }
  });

  it('goes web -> game -> audio-engine and nothing else', async () => {
    expect(workspaceDeps(await read('packages/audio-engine/package.json'))).toEqual([]);
    expect(workspaceDeps(await read('packages/game/package.json'))).toEqual(['@dj-experience/audio-engine']);
    expect(workspaceDeps(await read('apps/web/package.json'))).toEqual(['@dj-experience/audio-engine', '@dj-experience/game']);
  });

  it('keeps React and Three.js out of audio-engine and game', async () => {
    for (const path of ['packages/audio-engine/package.json', 'packages/game/package.json']) {
      const manifest = await read(path);
      const all = Object.keys({ ...manifest.dependencies, ...manifest.devDependencies, ...manifest.peerDependencies });
      expect(all.filter((name) => /^(react|react-dom|three|@react-three\/)/.test(name))).toEqual([]);
    }
  });
});
