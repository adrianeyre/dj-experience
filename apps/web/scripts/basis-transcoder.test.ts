import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { TRANSCODER_PATH } from '../src/app/assets/gltf.ts';
import { TRANSCODER_FILES, TRANSCODER_FOLDER, transcoderSource } from './basis-transcoder.ts';

describe('the KTX2 transcoder', () => {
  it('comes from the installed three', () => {
    for (const file of TRANSCODER_FILES) expect(existsSync(join(transcoderSource(), file))).toBe(true);
  });

  it('is served where the loader looks for it', () => {
    expect(TRANSCODER_PATH).toBe(`/${TRANSCODER_FOLDER}/`);
  });
});
