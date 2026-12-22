/**
 * Decodes the crowd's assets (ADR-0054), in the same lazy chunk as the glTF
 * loaders: the crowd's model, whose every body, outfit and hair style is a
 * skinned mesh on the one shared skeleton, and the bone animation texture.
 * The crowd draws each part as an instanced mesh skinned in the vertex shader
 * from that texture, so it keeps only the parts' geometry, not their skeletons.
 */
import { DataTexture, HalfFloatType, Matrix4, NearestFilter, RGBAFormat, SkinnedMesh, type BufferGeometry, type MeshStandardMaterial, type Texture, type WebGLRenderer } from 'three';
import { CROWD_ASSET, assetUrl, type AssetManifest, type CrowdCatalogue } from './manifest.ts';
import { partNode } from '../booth3d/people-crowd.ts';
import { boneTable, holdInRightHand, type BoneTable } from '../booth3d/crowd-bones.ts';
import { gltfLoader } from './gltf.ts';

/** Which of the model's three materials a part was made with: it says how the part is tinted. */
export type CrowdPartKind = 'skin' | 'cloth' | 'hair';

export interface CrowdPart {
  geometry: BufferGeometry;
  kind: CrowdPartKind;
  triangles: number;
}

export interface CrowdAssets {
  catalogue: CrowdCatalogue;
  /** Every body, outfit and hair style at each level of detail, by node name. */
  parts: Map<string, CrowdPart>;
  /**
   * The rest skinning matrix (a joint's world matrix at rest times its
   * inverse bind matrix), the same for every bone: it undoes the model's
   * quantisation. A baked bone matrix times this skins a vertex.
   */
  rest: Matrix4;
  /** The bone animation texture: RGBA16F, three texels a bone, one row a frame. */
  bones: DataTexture;
  /**
   * The attachment bones' baked matrices on the CPU (the right hand's and the
   * head's), so props follow them, and each one's world matrix at rest: a
   * baked matrix times it is where the bone is posed.
   */
  attachments: { table: BoneTable; rest: Map<string, Matrix4> };
  /** The face map (R shade, G brows, B lips), from the skin's occlusion texture. */
  face: Texture | null;
  /** The bytes fetched: the model and the animations. */
  bytes: number;
}

const KINDS: Record<string, CrowdPartKind> = { 'crowd-skin': 'skin', 'crowd-cloth': 'cloth', 'crowd-hair': 'hair' };

/** Reads the bone animation texture's float16 texels, checking there are as many as its format says. */
export function boneTexels(buffer: ArrayBuffer, format: CrowdCatalogue['animations']['format']): Uint16Array {
  const expected = format.width * format.height * 4 * 2;
  if (buffer.byteLength !== expected) throw new Error(`The crowd's animations are ${buffer.byteLength} bytes; a ${format.width}×${format.height} RGBA16F texture is ${expected}`);
  return new Uint16Array(buffer);
}

export async function loadCrowd(manifest: AssetManifest, from: string, renderer: WebGLRenderer, onUrl: (url: string) => void): Promise<CrowdAssets> {
  const model = manifest.models[CROWD_ASSET];
  const catalogue = model?.crowd;
  if (!model || !catalogue) throw new Error(`Asset version ${manifest.version} has no crowd`);
  const url = assetUrl(manifest, CROWD_ASSET, from);
  onUrl(url);
  const animationsUrl = new URL(catalogue.animations.url, from).href;
  const [gltf, animations] = await Promise.all([
    gltfLoader(renderer).loadAsync(url),
    fetch(animationsUrl, { mode: 'cors' }).then(async (response) => {
      if (!response.ok) throw new Error(`The crowd's animations ${animationsUrl} answered ${response.status}`);
      return response.arrayBuffer();
    }),
  ]);
  const format = catalogue.animations.format;
  const texels = boneTexels(animations, format);
  // Every prop is held in the right hand, as the Mannequin Crowd holds them: clips keyed with one in the left are mirrored.
  const clips = holdInRightHand(texels, format, catalogue.animations.clips);
  const crowd: CrowdCatalogue = { ...catalogue, animations: { ...catalogue.animations, clips } };
  const attachmentBones = [...new Set(Object.values(catalogue.skeleton.attachments ?? {}))].filter((bone) => format.bones.includes(bone));
  const table = boneTable(texels, format, attachmentBones);
  const bones = new DataTexture(texels, format.width, format.height, RGBAFormat, HalfFloatType);
  bones.minFilter = bones.magFilter = NearestFilter;
  bones.unpackAlignment = 1;
  bones.needsUpdate = true;

  gltf.scene.updateMatrixWorld(true);
  const parts = new Map<string, CrowdPart>();
  let rest: Matrix4 | null = null;
  let face: Texture | null = null;
  const attachmentRest = new Map<string, Matrix4>();
  gltf.scene.traverse((object) => {
    if (attachmentBones.includes(object.name) && !attachmentRest.has(object.name)) attachmentRest.set(object.name, object.matrixWorld.clone());
    if (!(object instanceof SkinnedMesh) || !object.name) return;
    const material = object.material as MeshStandardMaterial;
    const kind = KINDS[material.name];
    if (!kind) return;
    if (!rest) {
      const skeleton = object.skeleton;
      rest = new Matrix4().multiplyMatrices(skeleton.bones[0]!.matrixWorld, skeleton.boneInverses[0]!);
    }
    if (kind === 'skin' && material.aoMap) face = material.aoMap;
    const geometry = object.geometry;
    // The tint mask: renamed, so three.js doesn't take it for vertex colours.
    const mask = geometry.getAttribute('color');
    if (mask) {
      geometry.setAttribute('tintMask', mask);
      geometry.deleteAttribute('color');
    }
    const triangles = (geometry.index ? geometry.index.count : geometry.getAttribute('position').count) / 3;
    parts.set(object.name, { geometry, kind, triangles });
  });
  if (!rest) throw new Error("The crowd's model has no skinned parts");
  // Every body, outfit and hair style the catalogue lists must be in the model.
  const missing = catalogue.bodies.flatMap((body) =>
    (['near', 'far'] as const).flatMap((lod) => [partNode(catalogue, 'body', body.id, 'body', lod), ...body.outfits.map((cut) => partNode(catalogue, 'outfit', body.id, cut, lod)), ...body.hair.map((style) => partNode(catalogue, 'hair', body.id, style, lod))]),
  ).filter((name) => !parts.has(name));
  if (missing.length > 0) throw new Error(`The crowd's model has no ${missing.slice(0, 3).join(', ')}${missing.length > 3 ? ` or ${missing.length - 3} more` : ''}`);
  return { catalogue: crowd, parts, rest, bones, attachments: { table, rest: attachmentRest }, face, bytes: model.bytes + catalogue.animations.bytes };
}
