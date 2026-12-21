import { execFile } from 'node:child_process';
import { rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';

const run = promisify(execFile);
const root = fileURLToPath(new URL('..', import.meta.url));
const probes: string[] = [];

/** Writes a throwaway file inside a package and lints it with the repo config. */
async function lint(packageDir: string, source: string): Promise<{ ok: boolean; output: string }> {
  const file = `${packageDir}/src/__lint-probe-${process.pid}-${probes.length}.ts`;
  probes.push(file);
  await writeFile(`${root}${file}`, source);
  try {
    const { stdout } = await run('pnpm', ['exec', 'oxlint', '--deny-warnings', file], { cwd: root });
    return { ok: true, output: stdout };
  } catch (error) {
    const { stdout = '', stderr = '' } = error as { stdout?: string; stderr?: string };
    return { ok: false, output: stdout + stderr };
  }
}

afterEach(async () => {
  await Promise.all(probes.splice(0).map((file) => rm(`${root}${file}`, { force: true })));
});

describe('package boundary lint rule (ADR-0004)', () => {
  const forbidden = [
    "import { useState } from 'react';",
    "import { createRoot } from 'react-dom/client';",
    "import { Canvas } from '@react-three/fiber';",
    "import * as THREE from 'three';",
    "import { App } from '@dj-experience/web';",
    "import { App } from '../../../apps/web/src/app/App.tsx';",
  ];

  for (const pkg of ['packages/audio-engine', 'packages/game']) {
    it.each(forbidden)(`fails in ${pkg} for %s`, async (source) => {
      const result = await lint(pkg, `${source}\nexport {};\n`);
      expect(result.ok, result.output).toBe(false);
      expect(result.output).toMatch(/no-restricted-imports/);
    });
  }

  it('fails when audio-engine imports game', async () => {
    const result = await lint('packages/audio-engine', "import { clampCrowdEnergy } from '@dj-experience/game';\nexport { clampCrowdEnergy };\n");
    expect(result.ok, result.output).toBe(false);
  });

  it('allows game to import audio-engine', async () => {
    const result = await lint('packages/game', "import { DECK_IDS } from '@dj-experience/audio-engine';\nexport { DECK_IDS };\n");
    expect(result.ok, result.output).toBe(true);
  });

  it('allows apps/web to import React', async () => {
    const result = await lint('apps/web', "import { useState } from 'react';\nexport { useState };\n");
    expect(result.ok, result.output).toBe(true);
  });
});
