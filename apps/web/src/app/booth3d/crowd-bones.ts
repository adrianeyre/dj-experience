/**
 * The crowd's bones on the CPU (ADR-0054, #163): what's held in a hand or
 * worn on a head follows the bone it's attached to. The bone animation
 * texture is decoded once for just those bones, and sampled the way the
 * vertex shader samples it, so a phone stays in the hand that holds it with
 * no read-back from the GPU. Pure, so it's unit-tested.
 *
 * Every prop is held in the right hand: a clip keyed with a prop in the left
 * hand (the lighter) is mirrored to the right as the assets load.
 */
import { DataUtils } from 'three';
import type { CrowdAnimations, CrowdClip } from '../assets/manifest.ts';
import type { ClipMix } from './crowd-dance.ts';
import { clipFrame } from './crowd-dance.ts';

/** Floats a bone's matrix takes: three rows of four (rotation and scale, then translation). */
export const MATRIX_FLOATS = 12;

/** Some bones' baked matrices at every row of the bone animation texture, as floats. */
export interface BoneTable {
  bones: readonly string[];
  rows: number;
  /** Row-major: `[(row × bones + bone) × 12 + r × 4 + c]` is M[r][c]. */
  data: Float32Array;
}

/** Decodes the rows of `bones` from the bone animation texture's float16 texels. */
export function boneTable(texels: Uint16Array, format: Pick<CrowdAnimations['format'], 'width' | 'height' | 'bones' | 'texelsPerBone'>, bones: readonly string[]): BoneTable {
  const data = new Float32Array(format.height * bones.length * MATRIX_FLOATS);
  const columns = bones.map((bone) => {
    const index = format.bones.indexOf(bone);
    if (index < 0) throw new Error(`The crowd's skeleton has no ${bone} bone`);
    return index * format.texelsPerBone;
  });
  for (let row = 0; row < format.height; row += 1) {
    columns.forEach((column, bone) => {
      for (let value = 0; value < MATRIX_FLOATS; value += 1) data[(row * bones.length + bone) * MATRIX_FLOATS + value] = DataUtils.fromHalfFloat(texels[(row * format.width + column) * 4 + value]!);
    });
  }
  return { bones, rows: format.height, data };
}

/** A clip as the shader plays it: its first row, frames and beats, and the beat the person starts it on. */
export interface ClipAt {
  clip: Pick<CrowdClip, 'row' | 'frames' | 'beats'>;
  offset: number;
}

/** Adds `weight` of a bone's matrix in one clip, `beats` into the Dance Clock, to `out`: the two frames either side, blended as the shader does. */
function addClip(table: BoneTable, bone: number, played: ClipAt, beats: number, weight: number, out: Float32Array): void {
  const { clip } = played;
  const at = clipFrame(clip, beats, played.offset);
  const f0 = Math.floor(at);
  const f1 = (f0 + 1) % clip.frames;
  const t = at - f0;
  const base0 = ((clip.row + f0) * table.bones.length + bone) * MATRIX_FLOATS;
  const base1 = ((clip.row + f1) * table.bones.length + bone) * MATRIX_FLOATS;
  for (let value = 0; value < MATRIX_FLOATS; value += 1) out[value]! += weight * (table.data[base0 + value]! * (1 - t) + table.data[base1 + value]! * t);
}

/**
 * A bone's matrix for a person's mix, into `out` (12 floats): clip `a`
 * crossfading to clip `b` by `w`, as the vertex shader blends them. Returns
 * false with nothing to play.
 */
export function sampleBone(table: BoneTable, bone: string, mix: ClipMix<ClipAt & { id: string }>, beats: number, out: Float32Array): boolean {
  const index = table.bones.indexOf(bone);
  if (index < 0 || !mix.a) return false;
  out.fill(0);
  const w = mix.b ? mix.w : 0;
  if (w < 1) addClip(table, index, mix.a, beats, 1 - w, out);
  if (mix.b && w > 0) addClip(table, index, mix.b, beats, w, out);
  return true;
}

/** The bone on the other side: `hand-l` for `hand-r`, and itself for a bone down the middle. */
export function mirrorBone(bone: string): string {
  if (bone.endsWith('-l')) return `${bone.slice(0, -2)}-r`;
  if (bone.endsWith('-r')) return `${bone.slice(0, -2)}-l`;
  return bone;
}

/** The sign a matrix entry takes when mirrored across the body's middle (x): S × M × S, with S = diag(−1, 1, 1). */
const MIRROR_SIGN = [1, -1, -1, -1, -1, 1, 1, 1, -1, 1, 1, 1] as const;

/**
 * Mirrors a clip's rows left to right in place, in the bone animation
 * texture's float16 texels: each bone plays its opposite's matrix, mirrored
 * across the body's middle. The skeleton's rest pose is symmetrical, so the
 * mirrored clip is the same move with the other hand.
 */
export function mirrorRows(texels: Uint16Array, format: Pick<CrowdAnimations['format'], 'width' | 'bones' | 'texelsPerBone'>, rows: { row: number; frames: number }): void {
  const { width, bones, texelsPerBone } = format;
  for (let row = rows.row; row < rows.row + rows.frames; row += 1) {
    const original = texels.slice(row * width * 4, (row + 1) * width * 4);
    bones.forEach((bone, index) => {
      const from = bones.indexOf(mirrorBone(bone));
      const source = (from < 0 ? index : from) * texelsPerBone * 4;
      const target = row * width * 4 + index * texelsPerBone * 4;
      for (let value = 0; value < MATRIX_FLOATS; value += 1) {
        const sign = MIRROR_SIGN[value]!;
        texels[target + value] = sign > 0 ? original[source + value]! : original[source + value]! ^ 0x8000;
      }
    });
  }
}

/**
 * Makes every clip that holds a prop hold it in the right hand (#163): a
 * clip keyed with it in the left hand has its rows mirrored in place, and
 * its `holds` moved to the right. Returns the clips with the change.
 */
export function holdInRightHand(texels: Uint16Array, format: Pick<CrowdAnimations['format'], 'width' | 'bones' | 'texelsPerBone'>, clips: Record<string, CrowdClip>): Record<string, CrowdClip> {
  const mirrored = new Set<number>();
  const result: Record<string, CrowdClip> = {};
  for (const [id, clip] of Object.entries(clips)) {
    const left = Object.entries(clip.holds ?? {}).filter(([bone]) => bone.endsWith('-l'));
    if (left.length === 0) {
      result[id] = clip;
      continue;
    }
    // Versions of a clip share its rows: mirror them once.
    if (!mirrored.has(clip.row)) {
      mirrorRows(texels, format, clip);
      mirrored.add(clip.row);
    }
    result[id] = { ...clip, holds: Object.fromEntries(Object.entries(clip.holds!).map(([bone, prop]) => [mirrorBone(bone), prop])) };
  }
  return result;
}
