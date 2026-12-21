import { gunzipSync, gzipSync } from 'node:zlib';
import { renderFixture, type FixtureSpec } from './synth.ts';
import { encodeWav } from './wav.ts';

export interface FixtureFile {
  file: string;
  /** The file's logical content. `.wav.gz` files hold this gzipped. */
  content: Uint8Array;
}

export const isGzipped = (file: string) => file.endsWith('.gz');

/** The logical content of a fixture's audio file and sidecar JSON. */
export function renderFixtureFiles(spec: FixtureSpec): FixtureFile[] {
  const { truth, samples } = renderFixture(spec);
  return [
    { file: truth.file, content: encodeWav(samples, truth.sampleRate) },
    { file: `${truth.name}.json`, content: new TextEncoder().encode(`${JSON.stringify(truth, null, 2)}\n`) },
  ];
}

/** Bytes to write to disk for a fixture file. */
export function encodeFixtureFile({ file, content }: FixtureFile): Uint8Array {
  return isGzipped(file) ? gzipSync(content, { level: 9 }) : content;
}

/** Logical content of a fixture file read from disk. */
export function decodeFixtureFile(file: string, bytes: Uint8Array): Uint8Array {
  return isGzipped(file) ? gunzipSync(bytes) : bytes;
}
