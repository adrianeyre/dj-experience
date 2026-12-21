// The baked-animation crowd spike (#155), throwaway: serves the local bake in
// `.crowd-spike/out/` at `/crowd-spike/` on the dev server, and copies it into
// dev-tools builds (`vite build --mode development`) when it exists. The
// production build never gets it, and the bake is never committed: make it with
// `pnpm --filter @dj-experience/web spike:crowd-bake`.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';

export const CROWD_SPIKE_OUT = fileURLToPath(new URL('../.crowd-spike/out/', import.meta.url));
const PATH = '/crowd-spike/';

export function crowdSpikeAssets(): Plugin {
  let production = true;
  return {
    name: 'dj-crowd-spike-assets',
    configResolved(config) {
      production = config.mode === 'production';
    },
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const url = request.url?.split('?')[0] ?? '';
        if (!url.startsWith(PATH)) return next();
        const file = join(CROWD_SPIKE_OUT, url.slice(PATH.length));
        if (!file.startsWith(CROWD_SPIKE_OUT) || !existsSync(file)) return next();
        response.setHeader('Content-Type', file.endsWith('.json') ? 'application/json' : 'application/octet-stream');
        response.end(readFileSync(file));
      });
    },
    generateBundle() {
      if (production || !existsSync(CROWD_SPIKE_OUT)) return;
      for (const name of readdirSync(CROWD_SPIKE_OUT)) {
        if (/\.(?:json|bin)$/.test(name)) this.emitFile({ type: 'asset', fileName: `crowd-spike/${name}`, source: readFileSync(join(CROWD_SPIKE_OUT, name)) });
      }
    },
  };
}
