import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { pinnedFiles } from './gear-assets.ts';

const model = Buffer.from('glTF model bytes');
const sha = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');

let root: string;
let source: string;
let cache: string;

function publish(bytes: Buffer, sha256 = sha(bytes)) {
  mkdirSync(join(source, 'v4', 'models'), { recursive: true });
  writeFileSync(join(source, 'v4', 'models', 'deck.glb'), bytes);
  const manifest = { version: 4, models: { deck: { url: 'models/deck.glb', bytes: model.byteLength, sha256, triangles: 10, nodes: ['body'] } } };
  writeFileSync(join(source, 'v4', 'manifest.json'), JSON.stringify(manifest));
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'gear-assets-'));
  source = join(root, 'site');
  cache = join(root, 'cache');
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe('copying the pinned asset version into the build', () => {
  it('reads the manifest and every model it lists', async () => {
    publish(model);
    const files = await pinnedFiles(source, 4, cache);
    expect(files.map((file) => file.path)).toEqual(['manifest.json', 'models/deck.glb']);
    expect(files[1]!.bytes.equals(model)).toBe(true);
  });

  it('refuses a model that does not match its SHA-256', async () => {
    publish(model, sha(Buffer.from('something else')));
    await expect(pinnedFiles(source, 4, cache)).rejects.toThrow(`doesn't match the SHA-256`);
  });

  it('refuses a manifest for another version', async () => {
    publish(model);
    mkdirSync(join(source, 'v5'), { recursive: true });
    writeFileSync(join(source, 'v5', 'manifest.json'), readFileSync(join(source, 'v4', 'manifest.json')));
    await expect(pinnedFiles(source, 5, cache)).rejects.toThrow();
  });

  it('uses the cache once a version is downloaded', async () => {
    publish(model);
    await pinnedFiles(source, 4, cache);
    rmSync(source, { recursive: true });
    const files = await pinnedFiles(source, 4, cache);
    expect(files[1]!.bytes.equals(model)).toBe(true);
  });

  it("copies the crowd's bone animation texture beside its model, checked against the manifest", async () => {
    const crowd = Buffer.from('crowd model');
    const animations = Buffer.from('bone animation texture');
    const publishCrowd = (animationSha: string) => {
      mkdirSync(join(source, 'v4', 'models'), { recursive: true });
      writeFileSync(join(source, 'v4', 'models', 'crowd.glb'), crowd);
      writeFileSync(join(source, 'v4', 'models', 'crowd-animations.bin'), animations);
      const catalogue = {
        skeleton: { height: 1.66, bones: ['hips'] },
        nodes: { body: '<body>-body-<lod>', outfit: '<body>-outfit-<cut>-<lod>', hair: '<body>-hair-<style>-<lod>' },
        bodies: [{ id: 'adult-01', age: 'adult', height: 1.66, scale: 1, outfits: ['tshirt'], hair: ['crop'] }],
        animations: {
          url: 'models/crowd-animations.bin',
          bytes: animations.byteLength,
          sha256: animationSha,
          format: { type: 'RGBA16F', width: 3, height: 8, texelsPerBone: 3, bones: ['hips'], framesPerBeat: 8 },
          energyGroups: ['idle'],
          clips: { 'idle-wait': { id: 'idle-wait', group: 'idle', beats: 1, bpm: 120, row: 0, frames: 8 } },
        },
      };
      const manifest = { version: 4, models: { crowd: { url: 'models/crowd.glb', bytes: crowd.byteLength, sha256: sha(crowd), triangles: 10, nodes: ['crowd'], crowd: catalogue } } };
      writeFileSync(join(source, 'v4', 'manifest.json'), JSON.stringify(manifest));
    };
    publishCrowd(sha(animations));
    const files = await pinnedFiles(source, 4, cache);
    expect(files.map((file) => file.path)).toEqual(['manifest.json', 'models/crowd.glb', 'models/crowd-animations.bin']);
    expect(files[2]!.bytes.equals(animations)).toBe(true);

    rmSync(cache, { recursive: true });
    publishCrowd(sha(Buffer.from('other animations')));
    await expect(pinnedFiles(source, 4, cache)).rejects.toThrow(`Asset "crowd animations" in version 4 doesn't match the SHA-256`);
  });
});
