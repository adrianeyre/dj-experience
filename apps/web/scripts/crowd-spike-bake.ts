/**
 * The baked-animation crowd spike (#155), throwaway: bakes one CC0 body and
 * one CMU dance loop for the prototype crowd (`src/app/dev/crowd-spike/`) and
 * prints the size of each bake.
 *
 *   pnpm --filter @dj-experience/web spike:crowd-bake [--frames-per-beat 8] [--beats 4] [--near 5000] [--far 700]
 *
 * Needs Blender 5.3+ on the PATH (or `BLENDER=/path/to/blender`). Downloads
 * the two sources once, pinned to a commit and checked against their SHA-256,
 * into `.crowd-spike/sources/`, and bakes into `.crowd-spike/out/`. Neither is
 * committed: the real assets are built in the assets repo (ADR-0024, #156, #157).
 *
 * Sources:
 * - MakeHuman's base mesh (hm08), released as CC0 in September 2020.
 * - CMU Graphics Lab Motion Capture Database clip 111_05 ("Dance"), in Bruce
 *   Hahne's BVH conversion. CMU: "free for all uses"; no credit required.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { CROWD_SPIKE_OUT } from './crowd-spike-assets.ts';

const { values } = parseArgs({
  options: {
    'frames-per-beat': { type: 'string', default: '8' },
    beats: { type: 'string', default: '4' },
    near: { type: 'string', default: '5000' },
    far: { type: 'string', default: '700' },
    out: { type: 'string', default: CROWD_SPIKE_OUT },
  },
});

const SOURCES_FOLDER = fileURLToPath(new URL('../.crowd-spike/sources/', import.meta.url));
const SOURCES = {
  body: {
    file: 'base.obj',
    url: 'https://raw.githubusercontent.com/makehumancommunity/makehuman/3c701a8e52f09e69922e8b598d23be2d7dfc49e3/makehuman/data/3dobjs/base.obj',
    sha256: '8e761e6624b8f54536409135d1636da63b32486a90d4897f84e121d144f6fb4c',
  },
  clip: {
    file: '111_05.bvh',
    url: 'https://raw.githubusercontent.com/una-dinosauria/cmu-mocap/5d98bb6b62b4735d89ff5f53e96899de2b92d8b4/data/111/111_05.bvh',
    sha256: '8dec4d7ab3949cf332592a46e6419e13dbc714e839585c57ddb5dce2e2d7a091',
  },
};

const sha256 = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');

async function source({ file, url, sha256: expected }: { file: string; url: string; sha256: string }): Promise<string> {
  const path = join(SOURCES_FOLDER, file);
  if (!existsSync(path)) {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`${url} answered ${response.status}`);
    mkdirSync(SOURCES_FOLDER, { recursive: true });
    writeFileSync(path, Buffer.from(await response.arrayBuffer()));
  }
  const actual = sha256(readFileSync(path));
  if (expected && actual !== expected) throw new Error(`${file} has SHA-256 ${actual}, not ${expected}; delete it to download it again`);
  return path;
}

const body = await source(SOURCES.body);
const clip = await source(SOURCES.clip);
const options = {
  beats: Number(values.beats),
  framesPerBeat: Number(values['frames-per-beat']),
  lods: { near: Number(values.near), far: Number(values.far) },
  beatRange: [0.4, 0.5],
};
const blender = process.env['BLENDER'] ?? 'blender';
const started = performance.now();
execFileSync(blender, ['-b', '--factory-startup', '--python', fileURLToPath(new URL('./crowd-spike/bake.py', import.meta.url)), '--', body, clip, values.out, JSON.stringify(options)], { stdio: ['ignore', 'inherit', 'inherit'] });
console.log(`\nBaked in ${((performance.now() - started) / 1000).toFixed(1)} s into ${values.out}\n`);

interface Entry {
  bytes: number;
  gzipped: number;
}
const index = JSON.parse(readFileSync(join(values.out, 'index.json'), 'utf8')) as {
  clip: { beats: number; bpm: number; frames: number; framesPerBeat: number; startSeconds: number };
  bones: { count: number; matrices: Entry };
  lods: Record<string, { vertices: number; triangles: number; seamErrorMetres: number; skinningErrorMetres: number; indices: Entry; groups: Entry; positionsF16: Entry; positionsU8: Entry; normalsOct8: Entry; rest: Entry; skin: Entry }>;
};
const kb = (bytes: number) => `${(bytes / 1024).toFixed(1)} kB`;
const { clip: loop } = index;
console.log(`Loop: ${loop.beats} beats at ${loop.bpm} BPM from ${loop.startSeconds} s, ${loop.frames} frames (${loop.framesPerBeat} a beat)\n`);
console.log('| Level of detail | Vertices | Triangles | Mesh (indices, groups) | VAT float16 positions + oct8 normals | VAT RGB8 positions + oct8 normals | Bone texture (shared) + rest pose and weights |');
console.log('| --- | ---: | ---: | ---: | ---: | ---: | ---: |');
for (const [name, lod] of Object.entries(index.lods)) {
  const both = (a: Entry, b: Entry) => `${kb(a.bytes + b.bytes)} (${kb(a.gzipped + b.gzipped)} gz)`;
  const mesh = { bytes: lod.indices.bytes + lod.groups.bytes, gzipped: lod.indices.gzipped + lod.groups.gzipped };
  const skinned = { bytes: lod.rest.bytes + lod.skin.bytes, gzipped: lod.rest.gzipped + lod.skin.gzipped };
  console.log(`| ${name} | ${lod.vertices} | ${lod.triangles} | ${both(mesh, { bytes: 0, gzipped: 0 })} | ${both(lod.positionsF16, lod.normalsOct8)} | ${both(lod.positionsU8, lod.normalsOct8)} | ${both(index.bones.matrices, skinned)} |`);
}
console.log(`\nBone texture: ${index.bones.count} bones × ${loop.frames} frames = ${kb(index.bones.matrices.bytes)} (${kb(index.bones.matrices.gzipped)} gz) a clip, whatever the level of detail.`);
for (const [name, lod] of Object.entries(index.lods)) {
  console.log(`${name}: per beat, VAT float16 ${kb((lod.positionsF16.gzipped + lod.normalsOct8.gzipped) / loop.beats)} gz, VAT RGB8 ${kb((lod.positionsU8.gzipped + lod.normalsOct8.gzipped) / loop.beats)} gz; seam before easing ${(lod.seamErrorMetres * 100).toFixed(0)} cm; bones vs VAT ${(lod.skinningErrorMetres * 1000).toFixed(1)} mm`);
}
console.log(`Bones per beat: ${kb(index.bones.matrices.gzipped / loop.beats)} gz`);
