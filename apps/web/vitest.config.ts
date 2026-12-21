import { defineProject } from 'vitest/config';
import { sharedResolve } from '../../vitest.shared.ts';

export default defineProject({
  resolve: sharedResolve,
  test: {
    name: 'web',
    environment: 'node',
    include: ['test/**/*.test.{ts,tsx}', 'scripts/**/*.test.ts'],
  },
});
