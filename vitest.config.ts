import { defineConfig } from 'vitest/config';
import { sharedResolve } from './vitest.shared.ts';

export default defineConfig({
  test: {
    projects: [
      'packages/*',
      'apps/web',
      {
        resolve: sharedResolve,
        test: {
          name: 'workspace',
          include: ['fixtures/test/**/*.test.ts', 'tracks/test/**/*.test.ts', 'tests/**/*.test.ts', 'scripts/**/*.test.ts'],
          environment: 'node',
        },
      },
    ],
  },
});
