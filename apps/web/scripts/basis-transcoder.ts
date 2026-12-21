// The KTX2 textures in gear assets (ADR-0024) are transcoded in the browser by
// three.js's Basis Universal transcoder (Apache-2.0), which `KTX2Loader` loads
// from one folder by fixed file names. This plugin serves that folder at
// `/basis/` in dev and writes it into the build, straight from the installed
// `three`, so the transcoder always matches the loader.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';

export const TRANSCODER_FOLDER = 'basis';
export const TRANSCODER_FILES = ['basis_transcoder.js', 'basis_transcoder.wasm'] as const;

const CONTENT_TYPES: Record<string, string> = { '.js': 'text/javascript', '.wasm': 'application/wasm' };

/** Where the installed `three` keeps the transcoder. */
export function transcoderSource(): string {
  // `three` doesn't export its package.json; its entry point is in `build/`.
  return join(dirname(fileURLToPath(import.meta.resolve('three'))), '..', 'examples', 'jsm', 'libs', 'basis');
}

export function basisTranscoder(): Plugin {
  const source = transcoderSource();
  return {
    name: 'dj-experience:basis-transcoder',
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const file = TRANSCODER_FILES.find((name) => request.url?.split('?')[0] === `/${TRANSCODER_FOLDER}/${name}`);
        if (!file) return next();
        response.setHeader('Content-Type', CONTENT_TYPES[file.slice(file.lastIndexOf('.'))]!);
        response.end(readFileSync(join(source, file)));
      });
    },
    generateBundle() {
      for (const file of TRANSCODER_FILES) {
        this.emitFile({ type: 'asset', fileName: `${TRANSCODER_FOLDER}/${file}`, source: readFileSync(join(source, file)) });
      }
    },
  };
}
