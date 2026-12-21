/**
 * The baked-animation crowd spike (#155). Throwaway: dev builds only, and only
 * with `?crowdSpike=<variant>` in the URL. The real renderer is #159.
 *
 * Draws the Club's crowd as one CC0 body (MakeHuman) playing one retargeted
 * CMU dance loop, baked by `scripts/crowd-spike/bake.py`, as two
 * InstancedMeshes: the near level of detail for the front rows, the far one
 * behind. Each person has their own phase in the loop, and the loop plays in
 * time to the Lead Deck's beats.
 *
 * Variants, to compare the formats:
 * - `vat-f16`: a vertex animation texture of float16 positions,
 * - `vat-u8`: the same positions quantised to RGB8 within the loop's bounds,
 * - `bones`: a bone animation texture (float16 matrices) skinned in the vertex shader.
 * The VATs share an octahedral RG8 normal texture.
 *
 * `crowdLod=near|far|mixed` (default mixed) and `crowdNear=<metres>` (how
 * deep the near rows go, default 2.5) set the levels of detail.
 */
import { useFrame } from '@react-three/fiber';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DataTexture,
  DataUtils,
  HalfFloatType,
  InstancedBufferAttribute,
  Matrix4,
  MeshDepthMaterial,
  MeshLambertMaterial,
  MeshStandardMaterial,
  NearestFilter,
  RGBADepthPacking,
  RGBAFormat,
  RGFormat,
  UnsignedByteType,
  type InstancedMesh,
  type Material,
  type WebGLProgramParametersWithUniforms,
} from 'three';
import { AGE_GROUPS, CROWD_AREA, CrowdSafeguard, crowdLayout, personRole, type CrowdArea, type CrowdPerson } from '../../booth3d/crowd-pose.ts';
import { crowdView, DANCE_FLOOR_HEIGHT, leadBeats } from '../../booth3d/Crowd.tsx';
import { DEFAULT_CROWD_BEHAVIOUR, type CrowdBehaviour } from '../../venue/config.ts';

export type SpikeVariant = 'vat-f16' | 'vat-u8' | 'bones';
export const SPIKE_VARIANTS: readonly SpikeVariant[] = ['vat-f16', 'vat-u8', 'bones'];
type LodName = 'near' | 'far';

/** Where the bake is served: `.crowd-spike/out/`, by the dev server and dev builds (`scripts/crowd-spike-assets.ts`). */
const BAKE = '/crowd-spike/';
/** VAT texels a row: every WebGL2 GPU takes 2048. */
const VAT_WIDTH = 2048;

const SKIN = ['#f1c7a5', '#e0ac85', '#c68863', '#9a6447', '#6e4630', '#4a2f22'];
const HAIR = ['#14110f', '#2a1c14', '#4a3020', '#7a5a35', '#b89a6a', '#3b3b3b'];
const GREY_HAIR = ['#b9b6b0', '#d8d5cf', '#8f8b85', '#efece6'];
const CLOTHES = ['#2b2f3a', '#3a2440', '#1f3b3a', '#4a3324', '#262626', '#5b5f6e', '#7a2e3b', '#2e4a7a', '#6b5b2e', '#d8d4cc'];

interface FileEntry {
  file: string;
  bytes: number;
  gzipped: number;
}
interface BakeIndex {
  clip: { beats: number; frames: number; bpm: number };
  bones: { count: number; matrices: FileEntry };
  lods: Record<LodName, { vertices: number; triangles: number; bounds: { min: number[]; max: number[] }; indices: FileEntry; groups: FileEntry; positionsF16: FileEntry; positionsU8: FileEntry; normalsOct8: FileEntry; rest: FileEntry; skin: FileEntry }>;
}

interface LodBake {
  vertices: number;
  triangles: number;
  geometry: BufferGeometry;
  positions: DataTexture | null;
  normals: DataTexture | null;
  bounds: { min: number[]; max: number[] };
}
interface Bake {
  index: BakeIndex;
  lods: Record<LodName, LodBake>;
  bones: DataTexture | null;
}

const fetchBytes = async (file: string) => {
  const response = await fetch(`${BAKE}${file}`);
  if (!response.ok) throw new Error(`${BAKE}${file} answered ${response.status}; run \`pnpm --filter @dj-experience/web spike:crowd-bake\``);
  return new Uint8Array(await response.arrayBuffer());
};

/** Spreads `channels` values a texel into RGBA texels, `fill` in the rest, in a texture `VAT_WIDTH` wide. */
function rgba<T extends Uint8Array | Uint16Array>(source: T, channels: number, texels: number, fill: number, make: (length: number) => T): { data: T; height: number } {
  const height = Math.ceil(texels / VAT_WIDTH);
  const data = make(VAT_WIDTH * height * 4);
  for (let texel = 0; texel < texels; texel += 1) {
    for (let channel = 0; channel < 4; channel += 1) data[texel * 4 + channel] = channel < channels ? source[texel * channels + channel]! : fill;
  }
  return { data, height };
}

function dataTexture(data: Uint8Array | Uint16Array, width: number, height: number, format: typeof RGBAFormat | typeof RGFormat, type: typeof HalfFloatType | typeof UnsignedByteType): DataTexture {
  const texture = new DataTexture(data, width, height, format, type);
  texture.minFilter = texture.magFilter = NearestFilter;
  texture.unpackAlignment = 1;
  texture.needsUpdate = true;
  return texture;
}

async function loadBake(variant: SpikeVariant): Promise<Bake> {
  const response = await fetch(`${BAKE}index.json`);
  if (!response.ok) throw new Error(`${BAKE}index.json answered ${response.status}; run \`pnpm --filter @dj-experience/web spike:crowd-bake\``);
  const index = (await response.json()) as BakeIndex;
  const frames = index.clip.frames;
  const lods = {} as Record<LodName, LodBake>;
  for (const name of ['near', 'far'] as const) {
    const lod = index.lods[name];
    const [indices, groups, rest, skin] = await Promise.all([fetchBytes(lod.indices.file), fetchBytes(lod.groups.file), fetchBytes(lod.rest.file), fetchBytes(lod.skin.file)]);
    const geometry = new BufferGeometry();
    geometry.setIndex(new BufferAttribute(new Uint16Array(indices.buffer), 1));
    // Rest positions and normals: the bone variant skins them; the VATs replace them.
    const half = new Uint16Array(rest.buffer);
    const position = new Float32Array(lod.vertices * 3);
    const normal = new Float32Array(lod.vertices * 3);
    for (let v = 0; v < lod.vertices; v += 1) {
      for (let k = 0; k < 3; k += 1) {
        position[v * 3 + k] = DataUtils.fromHalfFloat(half[v * 6 + k]!);
        normal[v * 3 + k] = DataUtils.fromHalfFloat(half[v * 6 + 3 + k]!);
      }
    }
    geometry.setAttribute('position', new BufferAttribute(position, 3));
    geometry.setAttribute('normal', new BufferAttribute(normal, 3));
    geometry.setAttribute('aGroup', new BufferAttribute(groups, 1));
    const bones = new Uint8Array(lod.vertices * 4);
    const weights = new Uint8Array(lod.vertices * 4);
    for (let v = 0; v < lod.vertices; v += 1) {
      for (let k = 0; k < 4; k += 1) {
        bones[v * 4 + k] = skin[v * 8 + k]!;
        weights[v * 4 + k] = skin[v * 8 + 4 + k]!;
      }
    }
    geometry.setAttribute('aBones', new BufferAttribute(bones, 4));
    geometry.setAttribute('aWeights', new BufferAttribute(weights, 4, true));
    let positions: DataTexture | null = null;
    let normals: DataTexture | null = null;
    if (variant !== 'bones') {
      const texels = frames * lod.vertices;
      if (variant === 'vat-f16') {
        const raw = await fetchBytes(lod.positionsF16.file);
        const { data, height } = rgba(new Uint16Array(raw.buffer), 3, texels, DataUtils.toHalfFloat(1), (length) => new Uint16Array(length));
        positions = dataTexture(data, VAT_WIDTH, height, RGBAFormat, HalfFloatType);
      } else {
        const raw = await fetchBytes(lod.positionsU8.file);
        const { data, height } = rgba(raw, 3, texels, 255, (length) => new Uint8Array(length));
        positions = dataTexture(data, VAT_WIDTH, height, RGBAFormat, UnsignedByteType);
      }
      const raw = await fetchBytes(lod.normalsOct8.file);
      const height = Math.ceil(texels / VAT_WIDTH);
      const data = new Uint8Array(VAT_WIDTH * height * 2);
      data.set(raw);
      normals = dataTexture(data, VAT_WIDTH, height, RGFormat, UnsignedByteType);
    }
    lods[name] = { vertices: lod.vertices, triangles: lod.triangles, geometry, positions, normals, bounds: lod.bounds };
  }
  let bones: DataTexture | null = null;
  if (variant === 'bones') {
    const raw = await fetchBytes(index.bones.matrices.file);
    bones = dataTexture(new Uint16Array(raw.buffer), index.bones.count * 3, frames, RGBAFormat, HalfFloatType);
  }
  return { index, lods, bones };
}

const VERTEX_HEADER = /* glsl */ `
uniform highp sampler2D uVat;
uniform highp sampler2D uVatNormals;
uniform highp sampler2D uBoneTexture;
uniform float uBeats;
uniform float uLoopBeats;
uniform float uFrames;
uniform int uVertices;
uniform vec3 uMin;
uniform vec3 uMax;
attribute float aGroup;
attribute float aPhase;
attribute vec3 aTintSkin;
attribute vec3 aTintHair;
attribute vec3 aTintTop;
attribute vec3 aTintBottom;
attribute vec4 aBones;
attribute vec4 aWeights;
#ifdef SPIKE_TINT
varying vec3 vTint;
#endif

// The bake is Blender's: z up, facing -y. Three.js is y up; people face +z, towards the Booth.
vec3 spikeToThree(vec3 v) { return vec3(v.x, v.z, -v.y); }

ivec2 spikeTexel(int frame) {
  int i = frame * uVertices + gl_VertexID;
  return ivec2(i % ${VAT_WIDTH}, i / ${VAT_WIDTH});
}

vec3 spikeOctahedral(vec2 e) {
  e = e * 2.0 - 1.0;
  vec3 n = vec3(e, 1.0 - abs(e.x) - abs(e.y));
  if (n.z < 0.0) n.xy = (1.0 - abs(n.yx)) * vec2(n.x >= 0.0 ? 1.0 : -1.0, n.y >= 0.0 ? 1.0 : -1.0);
  return normalize(n);
}

mat4 spikeBone(int frame, float bone) {
  int column = int(bone) * 3;
  // Rows of the bone's 3×4 matrix; as columns they make its transpose.
  return mat4(texelFetch(uBoneTexture, ivec2(column, frame), 0), texelFetch(uBoneTexture, ivec2(column + 1, frame), 0), texelFetch(uBoneTexture, ivec2(column + 2, frame), 0), vec4(0.0, 0.0, 0.0, 1.0));
}

mat4 spikeSkin(int frame) {
  return spikeBone(frame, aBones.x) * aWeights.x + spikeBone(frame, aBones.y) * aWeights.y + spikeBone(frame, aBones.z) * aWeights.z + spikeBone(frame, aBones.w) * aWeights.w;
}

void spikeSample(out vec3 p, out vec3 n) {
  float at = mod(uBeats + aPhase, uLoopBeats) / uLoopBeats * uFrames;
  int f0 = int(floor(at));
  int f1 = (f0 + 1) % int(uFrames);
  float t = fract(at);
#ifdef SPIKE_BONES
  mat4 skin = spikeSkin(f0) * (1.0 - t) + spikeSkin(f1) * t;
  p = (vec4(position, 1.0) * skin).xyz;
  n = normalize((vec4(normal, 0.0) * skin).xyz);
#else
  p = mix(texelFetch(uVat, spikeTexel(f0), 0).xyz, texelFetch(uVat, spikeTexel(f1), 0).xyz, t);
#ifdef SPIKE_U8
  p = uMin + p * (uMax - uMin);
#endif
  n = normalize(mix(spikeOctahedral(texelFetch(uVatNormals, spikeTexel(f0), 0).xy), spikeOctahedral(texelFetch(uVatNormals, spikeTexel(f1), 0).xy), t));
#endif
  p = spikeToThree(p);
  n = spikeToThree(n);
}
`;

const SAMPLE = /* glsl */ `
vec3 spikePosition;
vec3 spikeNormal;
spikeSample(spikePosition, spikeNormal);
#ifdef SPIKE_TINT
vTint = aGroup < 0.5 ? aTintSkin : aGroup < 1.5 ? aTintHair : aGroup < 2.5 ? aTintTop : aGroup < 3.5 ? aTintBottom : vec3(0.05);
#endif
`;

/** A uniform the frame loop moves on. */
class Beats {
  value = 0;
  set(value: number): void {
    this.value = value;
  }
}

interface Uniforms {
  uBeats: Beats;
  uLoopBeats: { value: number };
  uFrames: { value: number };
}

/** Patches a three.js material to draw the baked animation. */
function bakedMaterial<M extends Material>(material: M, variant: SpikeVariant, lod: LodBake, bake: Bake, shared: Uniforms, tint: boolean): M {
  material.defines = { ...material.defines, ...(variant === 'bones' ? { SPIKE_BONES: '' } : {}), ...(variant === 'vat-u8' ? { SPIKE_U8: '' } : {}), ...(tint ? { SPIKE_TINT: '' } : {}) };
  material.onBeforeCompile = (shader: WebGLProgramParametersWithUniforms) => {
    Object.assign(shader.uniforms, shared, {
      uVat: { value: lod.positions },
      uVatNormals: { value: lod.normals },
      uBoneTexture: { value: bake.bones },
      uVertices: { value: lod.vertices },
      uMin: { value: lod.bounds.min },
      uMax: { value: lod.bounds.max },
    });
    shader.vertexShader = VERTEX_HEADER + shader.vertexShader;
    if (shader.vertexShader.includes('#include <beginnormal_vertex>')) {
      shader.vertexShader = shader.vertexShader.replace('#include <beginnormal_vertex>', `${SAMPLE}\nvec3 objectNormal = spikeNormal;\n#ifdef USE_TANGENT\nvec3 objectTangent = vec3( tangent.xyz );\n#endif`);
      shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', 'vec3 transformed = spikePosition;');
    } else {
      shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', `${SAMPLE}\nvec3 transformed = spikePosition;`);
    }
    if (tint) {
      shader.fragmentShader = `varying vec3 vTint;\n${shader.fragmentShader.replace('vec4 diffuseColor = vec4( diffuse, opacity );', 'vec4 diffuseColor = vec4( diffuse * vTint, opacity );')}`;
    }
  };
  material.customProgramCacheKey = () => `crowd-spike-${variant}-${tint}`;
  return material;
}

/** Reads the spike's settings from the page's URL. */
export function spikeSettings(search: string): { variant: SpikeVariant; lod: 'near' | 'far' | 'mixed'; nearDepth: number } | null {
  const params = new URLSearchParams(search);
  const variant = params.get('crowdSpike');
  if (!SPIKE_VARIANTS.includes(variant as SpikeVariant)) return null;
  const lod = params.get('crowdLod');
  const nearDepth = Number(params.get('crowdNear') ?? 2.5);
  return { variant: variant as SpikeVariant, lod: lod === 'near' || lod === 'far' ? lod : 'mixed', nearDepth: Number.isFinite(nearDepth) ? nearDepth : 2.5 };
}

interface BakedCrowdProps {
  variant: SpikeVariant;
  lod: 'near' | 'far' | 'mixed';
  nearDepth: number;
  area?: CrowdArea;
  floor?: number;
  clothes?: readonly string[];
  behaviour?: CrowdBehaviour;
  density?: number;
  shadows?: boolean;
}

export interface SpikeCrowdProps extends Partial<Omit<BakedCrowdProps, 'variant' | 'lod' | 'nearDepth'>> {
  /** The page's query string, with the spike's settings. */
  search: string;
}

declare global {
  interface Window {
    /** The crowd spike's state, for `scripts/crowd-spike.ts`. */
    djCrowdSpike?: { status: 'loading' | 'ready' | 'failed'; message?: string; variant: SpikeVariant; near: number; far: number; triangles: number };
  }
}

export default function SpikeCrowd({ search, area = CROWD_AREA, floor = DANCE_FLOOR_HEIGHT, clothes = CLOTHES, behaviour = DEFAULT_CROWD_BEHAVIOUR, density = 1, shadows = false }: SpikeCrowdProps) {
  const settings = useMemo(() => spikeSettings(search), [search]);
  const variant = settings?.variant ?? 'vat-f16';
  const [bake, setBake] = useState<Bake | null>(null);
  useEffect(() => {
    if (!settings) {
      console.error(`crowdSpike must be one of ${SPIKE_VARIANTS.join(', ')}`);
      return;
    }
    window.djCrowdSpike = { status: 'loading', variant, near: 0, far: 0, triangles: 0 };
    let live = true;
    loadBake(variant).then(
      (loaded) => live && setBake(loaded),
      (error: unknown) => {
        console.error(error);
        window.djCrowdSpike = { status: 'failed', message: String(error), variant, near: 0, far: 0, triangles: 0 };
      },
    );
    return () => {
      live = false;
    };
  }, [settings, variant]);
  if (!bake || !settings) return null;
  return <BakedCrowd bake={bake} variant={variant} lod={settings.lod} nearDepth={settings.nearDepth} area={area} floor={floor} clothes={clothes} behaviour={behaviour} density={density} shadows={shadows} />;
}

function BakedCrowd({ bake, variant, lod, nearDepth, area, floor, clothes, behaviour, density, shadows }: Required<BakedCrowdProps> & { bake: Bake }) {
  const people = useMemo(() => crowdLayout(area), [area]);
  // Who is drawn near and who far, each list in the layout's order, so thinning the crowd drops people from both.
  const split = useMemo(() => {
    const near: number[] = [];
    const far: number[] = [];
    people.forEach((person, index) => {
      const isNear = lod === 'near' || (lod === 'mixed' && person.z > area.front - nearDepth);
      (isNear ? near : far).push(index);
    });
    return { near, far };
  }, [people, lod, area, nearDepth]);
  const near = useRef<InstancedMesh>(null);
  const far = useRef<InstancedMesh>(null);
  const meshOf = (name: LodName) => (name === 'near' ? near : far);
  const shared = useMemo<Uniforms>(() => ({ uBeats: new Beats(), uLoopBeats: { value: bake.index.clip.beats }, uFrames: { value: bake.index.clip.frames } }), [bake]);
  const materials = useMemo(
    () => ({
      near: {
        colour: bakedMaterial(new MeshStandardMaterial({ roughness: 0.75, metalness: 0 }), variant, bake.lods.near, bake, shared, true),
        depth: bakedMaterial(new MeshDepthMaterial({ depthPacking: RGBADepthPacking }), variant, bake.lods.near, bake, shared, false),
      },
      far: {
        colour: bakedMaterial(new MeshLambertMaterial(), variant, bake.lods.far, bake, shared, true),
        depth: bakedMaterial(new MeshDepthMaterial({ depthPacking: RGBADepthPacking }), variant, bake.lods.far, bake, shared, false),
      },
    }),
    [bake, variant, shared],
  );
  useLayoutEffect(() => () => Object.values(materials).forEach(({ colour, depth }) => (colour.dispose(), depth.dispose())), [materials]);
  const safeguard = useMemo(() => new CrowdSafeguard(), []);

  // Each person's place, size, phase in the loop and colours, once.
  useLayoutEffect(() => {
    const matrix = new Matrix4();
    const colour = new Color();
    for (const name of ['near', 'far'] as const) {
      const mesh = (name === 'near' ? near : far).current;
      if (!mesh) continue;
      const indexes = split[name];
      const phase = new Float32Array(indexes.length);
      const tints = { aTintSkin: new Float32Array(indexes.length * 3), aTintHair: new Float32Array(indexes.length * 3), aTintTop: new Float32Array(indexes.length * 3), aTintBottom: new Float32Array(indexes.length * 3) };
      indexes.forEach((index, slot) => {
        const person: CrowdPerson = people[index]!;
        const role = personRole(person, behaviour);
        const scale = person.height * AGE_GROUPS[role.age].scale;
        mesh.setMatrixAt(slot, matrix.makeScale(scale, scale, scale).setPosition(person.x, floor, person.z));
        // Each starts the loop on their own beat, and a little off it.
        phase[slot] = person.phase * bake.index.clip.beats;
        const hair = role.age === 'older' ? GREY_HAIR : HAIR;
        colour.set(SKIN[person.skin % SKIN.length]!).toArray(tints.aTintSkin, slot * 3);
        colour.set(hair[person.hair % hair.length]!).toArray(tints.aTintHair, slot * 3);
        colour.set(clothes[person.clothes % clothes.length]!).toArray(tints.aTintTop, slot * 3);
        colour.set(clothes[(person.clothes * 7 + 3) % clothes.length]!).multiplyScalar(0.7).toArray(tints.aTintBottom, slot * 3);
      });
      mesh.geometry.setAttribute('aPhase', new InstancedBufferAttribute(phase, 1));
      for (const [attribute, values] of Object.entries(tints)) mesh.geometry.setAttribute(attribute, new InstancedBufferAttribute(values, 3));
      mesh.instanceMatrix.needsUpdate = true;
    }
    window.djCrowdSpike = { status: 'ready', variant, near: split.near.length, far: split.far.length, triangles: split.near.length * bake.lods.near.triangles + split.far.length * bake.lods.far.triangles };
  }, [bake, split, people, behaviour, clothes, floor, variant, near, far]);

  useFrame((state, delta) => {
    shared.uBeats.set(leadBeats(state.clock.elapsedTime));
    if (safeguard.frame(delta)) console.info(`Crowd thinned to ${safeguard.density * 100}% to keep the frame rate up`);
    const presetDensity = Math.min(1, Math.max(0, density));
    const shown = Math.round(people.length * presetDensity * safeguard.density);
    for (const name of ['near', 'far'] as const) {
      const mesh = (name === 'near' ? near : far).current;
      if (mesh) mesh.count = split[name].filter((index) => index < shown).length;
    }
    crowdView.current = { ...crowdView.current, people: shown, total: people.length, density: presetDensity };
  });

  return (
    <group name="crowd-spike">
      {(['near', 'far'] as const).map((name) =>
        split[name].length > 0 ? (
          <instancedMesh
            key={`${name}-${variant}`}
            ref={meshOf(name)}
            args={[bake.lods[name].geometry.clone(), materials[name].colour, split[name].length]}
            customDepthMaterial={materials[name].depth}
            frustumCulled={false}
            castShadow={shadows}
          />
        ) : null,
      )}
    </group>
  );
}
