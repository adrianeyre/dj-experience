// Gear assets are served from the app's own site, beside the app
// (ADR-0048). They are built and published in the assets repo (ADR-0024,
// ADR-0047). This plugin copies the pinned asset version from there into the
// build, at `/gear-assets/v<n>/`. It also serves that copy in dev. Every
// model, and the crowd's bone animation texture (ADR-0054), is checked
// against the SHA-256 in its asset manifest. The files are
// cached in `.asset-cache/`, so each version downloads once.
//
// `DJ_ASSET_SOURCE` reads the assets from another copy: a URL, or a local
// folder such as the assets repo's `docs/` while making assets.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';
import { ASSET_FOLDER, ASSET_VERSION, parseAssetManifest, versionFiles, type AssetManifest } from '../src/app/assets/manifest.ts';

/** Where the assets repo publishes its asset versions. */
export const ASSET_SOURCE = 'https://adrianeyre.github.io/dj-experience-assets';

const CACHE = fileURLToPath(new URL('../.asset-cache/', import.meta.url));

const CONTENT_TYPES: Record<string, string> = { '.json': 'application/json', '.glb': 'model/gltf-binary', '.bin': 'application/octet-stream' };

export interface PinnedFile {
  /** The path inside the version's folder, such as `manifest.json`, `models/<id>.glb` or the crowd's `models/crowd-animations.bin`. */
  path: string;
  bytes: Buffer;
}

const sha256 = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
const isUrl = (source: string) => /^https?:\/\//.test(source);

async function read(source: string, path: string): Promise<Buffer> {
  if (!isUrl(source)) return readFileSync(join(isAbsolute(source) ? source : resolve(source), path));
  const url = `${source.replace(/\/+$/, '')}/${path}`;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  return Buffer.from(await response.arrayBuffer());
}

/**
 * The files of one asset version: its manifest, every model and the crowd's
 * bone animation texture, each checked against the manifest. A cached file is
 * used when it still matches.
 */
export async function pinnedFiles(source: string = ASSET_SOURCE, version: number = ASSET_VERSION, cache: string = CACHE): Promise<PinnedFile[]> {
  const folder = join(cache, `v${version}`);
  const cachedManifest = join(folder, 'manifest.json');
  let manifestBytes: Buffer;
  let manifest: AssetManifest;
  try {
    manifestBytes = readFileSync(cachedManifest);
    manifest = parseAssetManifest(JSON.parse(manifestBytes.toString('utf8')), version);
  } catch {
    manifestBytes = await read(source, `v${version}/manifest.json`);
    manifest = parseAssetManifest(JSON.parse(manifestBytes.toString('utf8')), version);
  }
  const files: PinnedFile[] = [];
  for (const { id, ...file } of versionFiles(manifest)) {
    const cached = join(folder, file.url);
    const fromCache: Buffer | null = existsSync(cached) ? readFileSync(cached) : null;
    const bytes: Buffer = fromCache && sha256(fromCache) === file.sha256 ? fromCache : await read(source, `v${version}/${file.url}`);
    if (sha256(bytes) !== file.sha256) throw new Error(`Asset "${id}" in version ${version} doesn't match the SHA-256 in its manifest`);
    if (bytes.byteLength !== file.bytes) throw new Error(`Asset "${id}" in version ${version} is ${bytes.byteLength} bytes; its manifest says ${file.bytes}`);
    mkdirSync(dirname(cached), { recursive: true });
    writeFileSync(cached, bytes);
    files.push({ path: file.url, bytes });
  }
  mkdirSync(folder, { recursive: true });
  writeFileSync(cachedManifest, manifestBytes);
  return [{ path: 'manifest.json', bytes: manifestBytes }, ...files];
}

export function gearAssets(): Plugin {
  const source = process.env['DJ_ASSET_SOURCE'] || ASSET_SOURCE;
  const prefix = `/${ASSET_FOLDER}/v${ASSET_VERSION}/`;
  let files: Promise<PinnedFile[]> | null = null;
  const load = () => (files ??= pinnedFiles(source));
  return {
    name: 'dj-experience:gear-assets',
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const path = request.url?.split('?')[0];
        if (!path?.startsWith(prefix)) return next();
        load().then(
          (all) => {
            const file = all.find((candidate) => `${prefix}${candidate.path}` === path);
            if (!file) return next();
            response.setHeader('Content-Type', CONTENT_TYPES[path.slice(path.lastIndexOf('.'))] ?? 'application/octet-stream');
            response.end(file.bytes);
          },
          (error: unknown) => {
            // The Booth still works without its assets, drawn from parametric parts.
            files = null;
            server.config.logger.warn(`Gear assets unavailable from ${source}: ${error instanceof Error ? error.message : String(error)}`);
            response.statusCode = 503;
            response.end();
          },
        );
      });
    },
    async generateBundle() {
      for (const file of await load()) this.emitFile({ type: 'asset', fileName: `${ASSET_FOLDER}/v${ASSET_VERSION}/${file.path}`, source: file.bytes });
    },
  };
}
