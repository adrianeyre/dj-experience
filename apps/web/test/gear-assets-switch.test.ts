import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { GEAR_ASSETS_SWITCH } from '../src/app/assets/load.ts';

describe('the gear assets switch', () => {
  it('is the key the browser tests set to draw gear from primitives', () => {
    const config = readFileSync(new URL('../playwright.config.ts', import.meta.url), 'utf8');
    expect(config).toContain(`const GEAR_ASSETS_SWITCH = '${GEAR_ASSETS_SWITCH}';`);
  });
});
