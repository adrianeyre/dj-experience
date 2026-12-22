/**
 * Synthetic audio fixtures with exact ground truth, for any package's tests.
 * Import from `#fixtures` (aliased in vitest.shared.ts and tsconfig.base.json).
 */
import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import type { FixtureTruth } from './synth.ts';
import { decodeWav } from './wav.ts';

export type { FixtureDrop, FixtureSection, FixtureTruth, TempoSpec } from './synth.ts';
export { decodeWav, encodeWav } from './wav.ts';
export { buildTaggedFixture, TAGGED_FIXTURE_SPECS, taggedFixture, taggedFixtures, type TaggedFixture, type TaggedFixtureSpec, type TaggedFormat } from './tagged.ts';

/** Absolute path of the directory holding the committed `.wav.gz` and `.json` files. */
export const FIXTURES_DIR = fileURLToPath(new URL('../audio/', import.meta.url));

export interface LoadedFixture {
  truth: FixtureTruth;
  sampleRate: number;
  samples: Float32Array;
  /** The decompressed WAV file, for example to hand to `decodeAudioData` in a browser test. */
  wav: Uint8Array;
  /** Absolute path of the committed `.wav.gz` file. */
  path: string;
}

export async function listFixtures(): Promise<string[]> {
  const files = await readdir(FIXTURES_DIR);
  return files
    .filter((file) => file.endsWith('.json'))
    .map((file) => file.slice(0, -'.json'.length))
    .toSorted();
}

export async function loadFixtureTruth(name: string): Promise<FixtureTruth> {
  return JSON.parse(await readFile(`${FIXTURES_DIR}${name}.json`, 'utf8')) as FixtureTruth;
}

export async function loadFixture(name: string): Promise<LoadedFixture> {
  const truth = await loadFixtureTruth(name);
  const path = `${FIXTURES_DIR}${truth.file}`;
  const wav = gunzipSync(await readFile(path));
  const { sampleRate, samples } = decodeWav(wav);
  return { truth, sampleRate, samples, wav, path };
}
