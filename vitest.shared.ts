import { fileURLToPath } from 'node:url';

/**
 * Settings every workspace project shares. The `#fixtures` alias gives any
 * package's tests the synthetic audio fixtures (see fixtures/README.md).
 */
export const sharedResolve = {
  alias: {
    '#fixtures': fileURLToPath(new URL('./fixtures/src/index.ts', import.meta.url)),
  },
};
