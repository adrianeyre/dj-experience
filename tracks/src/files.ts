/**
 * Where the bundled Tracks live, their licence and credit, and the check that
 * the committed files match the manifest and the specs (`pnpm tracks:check`).
 */
import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { BUNDLED_FORMATS, manifestProblems, type BundledFormat, type BundledLicence, type BundledManifest } from '../../apps/web/src/app/tracks/manifest.ts';
import { keyName } from './compose.ts';
import { authoredMoments } from './moments.ts';
import { ARTIST, TRACK_SPECS } from './specs.ts';

/** The encoded Tracks, served from the site root at `/tracks/`. */
export const PUBLIC_DIR = fileURLToPath(new URL('../../apps/web/public/tracks/', import.meta.url));
/** The manifest the app reads. */
export const MANIFEST_PATH = fileURLToPath(new URL('../../apps/web/src/app/tracks/bundled-tracks.json', import.meta.url));
const REPO_LICENCE_PATH = fileURLToPath(new URL('../../LICENSE', import.meta.url));

/** The bundled Tracks are the project's own work, under the repo's licence, shipped beside them. */
export const LICENCE: BundledLicence = { spdx: 'MIT', name: 'MIT Licence', path: 'tracks/LICENSE.txt' };

const EXTENSIONS: Record<BundledFormat, string> = { opus: 'opus', aac: 'm4a' };

export function trackFileName(id: string, format: BundledFormat): string {
  return `${id}.${EXTENSIONS[format]}`;
}

export function trackAttribution(title: string): string {
  return `“${title}” by ${ARTIST}: an original composition made for DJ Experience, free to share under the ${LICENCE.name}.`;
}

export function sha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

/** Everything wrong with the committed bundled Tracks, or an empty list. */
export async function checkBundledTracks(): Promise<string[]> {
  let manifest: BundledManifest;
  try {
    manifest = JSON.parse(await readFile(MANIFEST_PATH, 'utf8')) as BundledManifest;
  } catch (error) {
    return [`Can't read ${MANIFEST_PATH}: ${(error as Error).message}. Run pnpm tracks:render.`];
  }
  const problems = manifestProblems(manifest);
  if (problems.length > 0) return problems;

  const ids = manifest.tracks.map((track) => track.id);
  const specIds = TRACK_SPECS.map((spec) => spec.id);
  if (ids.join() !== specIds.join()) problems.push(`The manifest lists ${ids.join(', ')} but the specs are ${specIds.join(', ')}. Run pnpm tracks:render.`);

  const expectedFiles = new Set(['LICENSE.txt']);
  for (const track of manifest.tracks) {
    const spec = TRACK_SPECS.find((candidate) => candidate.id === track.id);
    if (spec) {
      const expected = { title: spec.title, artist: ARTIST, genre: spec.genre, key: keyName(spec.key), bpm: spec.bpm, attribution: trackAttribution(spec.title) };
      for (const [field, value] of Object.entries(expected)) {
        if (track[field as keyof typeof expected] !== value) problems.push(`${track.id}: ${field} is ${JSON.stringify(track[field as keyof typeof expected])} in the manifest but ${JSON.stringify(value)} in its spec. Run pnpm tracks:render.`);
      }
    }
    if (spec && JSON.stringify(track.moments) !== JSON.stringify(authoredMoments(spec))) problems.push(`${track.id}: its Music Moments don't match its arrangement. Run pnpm tracks:moments.`);
    if (JSON.stringify(track.licence) !== JSON.stringify(LICENCE)) problems.push(`${track.id}: licence should be ${JSON.stringify(LICENCE)}`);
    for (const format of BUNDLED_FORMATS) {
      const file = track.files[format];
      const name = trackFileName(track.id, format);
      expectedFiles.add(name);
      if (file.path !== `tracks/${name}`) problems.push(`${track.id}: files.${format}.path should be tracks/${name}`);
      const bytes = await readFile(`${PUBLIC_DIR}${name}`).catch(() => null);
      if (!bytes) problems.push(`${track.id}: ${name} is missing from apps/web/public/tracks`);
      else if (bytes.byteLength !== file.bytes || sha256(bytes) !== file.sha256) problems.push(`${track.id}: ${name} doesn't match its size and SHA-256 in the manifest`);
    }
  }
  for (const file of await readdir(PUBLIC_DIR).catch(() => [] as string[])) {
    if (!expectedFiles.has(file)) problems.push(`apps/web/public/tracks/${file} isn't in the manifest`);
  }
  const [shipped, repo] = await Promise.all([readFile(`${PUBLIC_DIR}LICENSE.txt`, 'utf8').catch(() => null), readFile(REPO_LICENCE_PATH, 'utf8')]);
  if (shipped !== repo) problems.push('apps/web/public/tracks/LICENSE.txt must be a copy of the repo LICENSE');
  return problems;
}
