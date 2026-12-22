/**
 * The crowd drawn from its assets (ADR-0054): rigged people playing baked
 * Dance Loops, in place of the Mannequin Crowd once the crowd's assets have
 * loaded. Its own chunk, fetched with the assets.
 *
 * Each person has a body, an outfit cut and a hair style from the catalogue,
 * drawn at the near level of detail in the front rows and the far one
 * behind; nobody changes level, as it depends only on where they stand.
 * The crowd is six batches, one for each kind of part (skin, clothes, hair)
 * at each level of detail, each a BatchedMesh drawn in one call however many
 * bodies, outfits and hair styles it holds (#159). Every part is skinned in
 * the vertex shader from the bone animation texture, and each person reads
 * their two clips, the crossfade between them and their tints from their
 * batch's person texture. Every Dance Loop plays in beats of the Dance Clock
 * locked to the Lead Deck's Beat Grid, so it keeps the Track's tempo, in
 * half-time or double-time for very fast or slow Tracks, with each person
 * starting it on their own beat (#160, `crowd-dance.ts`). People blend
 * between the Energy Groups by Crowd Energy, boo after a Trainwreck, turn away in
 * Dead Air and stand at the side of a part-full floor. They stand where the
 * Mannequin Crowd stands, wear the Venue's clothes, cast the High preset's
 * shadows, and are thinned by the Graphics Preset and the FPS safeguard in
 * the same way. Under a Venue's blacklight, light and fluorescent clothes
 * glow at both levels of detail (#165).
 */
import { beatPosition } from '@dj-experience/audio-engine';
import { DEFAULT_GAME_PARAMS } from '@dj-experience/game';
import { useFrame } from '@react-three/fiber';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  AdditiveBlending,
  BatchedMesh,
  BoxGeometry,
  BufferGeometry,
  Color,
  ConeGeometry,
  InstancedMesh,
  MeshBasicMaterial,
  DataTexture,
  DoubleSide,
  FloatType,
  FrontSide,
  Group,
  Matrix4,
  MeshDepthMaterial,
  MeshStandardMaterial,
  NearestFilter,
  Quaternion,
  RGBADepthPacking,
  SphereGeometry,
  RGBAFormat,
  Vector3,
  type Material,
  type WebGLProgramParametersWithUniforms,
} from 'three';
import type { CrowdAssets, CrowdPart } from '../assets/crowd.ts';
import type { CrowdLod } from '../assets/manifest.ts';
import { engine } from '../engine.ts';
import { game } from '../game.ts';
import { DEFAULT_CROWD_BEHAVIOUR } from '../venue/config.ts';
import { CLOTHES, clearCrowdView, crowdView, DANCE_FLOOR_HEIGHT, emptyCrowdView, GREY_HAIR, HAIR, type CrowdProps, type CrowdView } from './Crowd.tsx';
import { crowdSkinTone, visitSkinRoll } from './skin-tone.ts';
import { faceFeatures } from './crowd-features.ts';
import { personMoment } from './crowd-moments.ts';
import { cheerLevel, updateLeadMoment } from './lead-moment.ts';
import { clipFor, DanceClock, danceTiming, dominant, FADE_SECONDS, hasStyle, PULSE_BPM, startBeat, stepMix, type ClipMix, type DanceTiming, type MixTarget } from './crowd-dance.ts';
import { MATRIX_FLOATS, sampleBone } from './crowd-bones.ts';
import { danceStyle, isDanceStyle, StyleShift } from './crowd-style.ts';
import { faceOf, IDLE_FACE, isFrowning, isSmiling, type Face } from './crowd-face.ts';
import { FACE_FUNCTIONS, FACE_NORMAL } from './crowd-face-shader.ts';
import {
  activeGroups,
  BOOTH,
  crowdDrift,
  DROP_FACE_SECONDS,
  facesFriends,
  floorFillPath,
  driftAt,
  friendsCentre,
  pairShare,
  pathLength,
  shoutPath,
  shouterFor,
  socialGroups,
  TURN_RATE,
  turnTowards,
  walkPlace,
  walkSpeed,
  yawTowards,
  type Walk,
} from './crowd-motion.ts';
import {
  ALWAYS_DRAWN_SHARE,
  approach,
  CROWD_AREA,
  CrowdSafeguard,
  crowdLayout,
  crowdSurfers,
  danceLevels,
  floorShare,
  isOnFloor,
  isTurnedAway,
  LIFE_SIZE_JITTER,
  lifeSizeArea,
  personRole,
  sidePlace,
  surferPlace,
  type CrowdFeel,
  type CrowdPerson,
  type PersonRole,
} from './crowd-pose.ts';
import {
  crowdBatches,
  danceTarget,
  dressPerson,
  handsUpIn,
  isMomentClip,
  jumps,
  packClip,
  packFace,
  packFeatures,
  packMix,
  packTints,
  partNode,
  partTints,
  PERSON_TEXELS,
  personLod,
  personScale,
  personTextureSize,
  TEXEL,
  type Activity,
  type PersonColours,
  type PlayedClip,
  type Rgb,
} from './people-crowd.ts';
import { uvGlow } from '../lighting/blacklight.ts';
import { isGlowing, UV_GLOW_FUNCTION, UvUniform, wardrobe, wardrobeGlow, type ClothesGlow } from './uv-glow.ts';

const ENERGY_EASE = 30;
const BOO_EASE = 3;
const UNEASY_EASE = 2;
/** How fast people get on to and off the crowd's hands: the share of the way a second, as the mannequins do. */
const SURF_RATE = 0.6;
/** The crowd-surf clip already lies the surfer back at about this height; the surfer's place only adds its bob. */
const SURF_CLIP_LIFT = 1.75;
/** A walker turns to face the way they're going quickly. */
const WALK_TURN_RATE = 5;
/** How long a guest shouts a Request at the Booth before walking back. */
const SHOUT_SECONDS = 5;
/** The walk clip's stride when the catalogue doesn't say. */
const WALK_STRIDE = 0.7;
/** Where a phone sits in the hand, and a lighter's flame above the hand, in metres from the hand's prop bone. */
const PHONE_IN_HAND = new Matrix4().makeTranslation(0, 0.06, 0);
const FLAME_ABOVE_HAND = 0.07;
/** A glowing headphone cup over each ear, from the head's prop bone. */
const EAR = { x: 0.09, y: 0.045, z: -0.005 };
/** The attachment bones: the right hand carries props and the head wears headphones. */
const HAND_BONE = 'prop-hand-r';
const HEAD_BONE = 'prop-head';
/** The whites of the eyes, the body's third tint slot. */
const EYE_WHITE = '#efe9e1';
/** Shoes, the outfit's third tint slot. */
const SHOES = ['#1a1a1c', '#2a2420', '#e8e4dc', '#3a3f4a'];
/** The lips' tint, from the catalogue's shading notes. */
const LIP = [0.8, 0.52, 0.54] as const;

const VERTEX_HEADER = /* glsl */ `
uniform highp sampler2D uCrowdBones;
uniform highp sampler2D uCrowdPeople;
uniform mat4 uCrowdRest;
uniform float uCrowdBeats;
attribute vec4 skinIndex;
attribute vec4 skinWeight;
attribute vec4 tintMask;
#ifdef CROWD_TINT
varying vec4 vCrowdMask;
varying vec3 vCrowdTintA;
varying vec3 vCrowdTintB;
varying vec3 vCrowdTintC;
varying vec3 vCrowdGlow;
varying vec2 vCrowdUv;
varying float vCrowdHeight;
varying vec3 vCrowdFeatures;
#endif

// One of a person's texels in the batch's person texture: their two clips, the crossfade, then the part's three tints (people-crowd.ts).
vec4 crowdPerson(int person, int texel) {
  int j = person * ${PERSON_TEXELS} + texel;
  int width = textureSize(uCrowdPeople, 0).x;
  return texelFetch(uCrowdPeople, ivec2(j % width, j / width), 0);
}

mat4 crowdBone(int row, float bone) {
  int column = int(bone) * 3;
  // The rows of the bone's 3x4 matrix; as columns they make its transpose, so v * m is m's transform of v.
  return mat4(texelFetch(uCrowdBones, ivec2(column, row), 0), texelFetch(uCrowdBones, ivec2(column + 1, row), 0), texelFetch(uCrowdBones, ivec2(column + 2, row), 0), vec4(0.0, 0.0, 0.0, 1.0));
}

mat4 crowdSkin(int row) {
  return crowdBone(row, skinIndex.x) * skinWeight.x + crowdBone(row, skinIndex.y) * skinWeight.y + crowdBone(row, skinIndex.z) * skinWeight.z + crowdBone(row, skinIndex.w) * skinWeight.w;
}

// The clip is vec4(first row, frames, beats, the beat the person starts it on); played in beats of the Dance Clock, so it
// keeps the Lead Deck's tempo, blending the two frames either side (crowd-dance.ts's clipFrame).
mat4 crowdClipSkin(vec4 clip) {
  float at = mod(uCrowdBeats + clip.w, clip.z) / clip.z * clip.y;
  float f0 = floor(at);
  float f1 = mod(f0 + 1.0, clip.y);
  float t = at - f0;
  return crowdSkin(int(clip.x + f0)) * (1.0 - t) + crowdSkin(int(clip.x + f1)) * t;
}

// Crossfades from clip a to clip b by w, sampling only the clips that show.
void crowdSample(vec4 a, vec4 b, float w, out vec3 p, out vec3 n) {
  mat4 skin;
  if (w <= 0.0) skin = crowdClipSkin(a);
  else if (w >= 1.0) skin = crowdClipSkin(b);
  else skin = crowdClipSkin(a) * (1.0 - w) + crowdClipSkin(b) * w;
  p = (uCrowdRest * vec4(position, 1.0) * skin).xyz;
  n = normalize((vec4(normal, 0.0) * skin).xyz);
}
`;

// The person this instance of the batch is: BatchedMesh's own index for it.
const SAMPLE = /* glsl */ `
int crowdId = int( getIndirectIndex( gl_DrawID ) );
vec3 crowdPosition;
vec3 crowdNormal;
crowdSample(crowdPerson(crowdId, ${TEXEL.clipA}), crowdPerson(crowdId, ${TEXEL.clipB}), crowdPerson(crowdId, ${TEXEL.mix}).x, crowdPosition, crowdNormal);
#ifdef CROWD_TINT
vCrowdMask = tintMask;
vec4 crowdTintA = crowdPerson(crowdId, ${TEXEL.tints});
vec4 crowdTintB = crowdPerson(crowdId, ${TEXEL.tints + 1});
vec4 crowdTintC = crowdPerson(crowdId, ${TEXEL.tints + 2});
vCrowdTintA = crowdTintA.rgb;
vCrowdTintB = crowdTintB.rgb;
vCrowdTintC = crowdTintC.rgb;
vCrowdGlow = vec3(crowdTintA.a, crowdTintB.a, crowdTintC.a);
#ifdef CROWD_SKIN
vCrowdUv = uv;
vCrowdFeatures = crowdPerson(crowdId, ${TEXEL.mix}).yzw;
#endif
vCrowdHeight = crowdPosition.y;
#endif
`;

// The catalogue's shading: a body is skin, with brows of its hair colour, eye whites and lips from the face map, and their
// face (vCrowdGlow, as a body never glows) over it; an outfit weighs its top, bottoms and shoes by the tint mask; hair is
// its colour. The mask's alpha shades each.
const FRAGMENT_TINT = /* glsl */ `
#if defined(CROWD_SKIN)
  vec3 crowdAlbedo = crowdSkin(uCrowdFace, vCrowdUv, vCrowdMask, vCrowdTintA, vCrowdTintB, vCrowdTintC, uCrowdLip, vCrowdGlow, vCrowdFeatures, uCrowdSeconds);
#elif defined(CROWD_CLOTH)
  vec3 crowdAlbedo = (vCrowdMask.r * vCrowdTintA + vCrowdMask.g * vCrowdTintB + vCrowdMask.b * vCrowdTintC) * vCrowdMask.a;
#else
  vec3 crowdAlbedo = vCrowdTintA * vCrowdMask.a;
#endif
#ifndef CROWD_SKIN
// The inside of a garment or of hair, seen through an opening, is in its own shade.
if (!gl_FrontFacing) crowdAlbedo *= 0.45;
#endif
vec4 diffuseColor = vec4( diffuse * crowdAlbedo, opacity );
`;

// Under the blacklight, each of an outfit's top, bottoms and shoes glows as its tint's alpha says (#165).
const FRAGMENT_UV = /* glsl */ `
#include <emissivemap_fragment>
#ifdef CROWD_CLOTH
totalEmissiveRadiance += (vCrowdMask.r * crowdUvGlow(vCrowdTintA, vCrowdGlow.x) + vCrowdMask.g * crowdUvGlow(vCrowdTintB, vCrowdGlow.y) + vCrowdMask.b * crowdUvGlow(vCrowdTintC, vCrowdGlow.z)) * mix(0.6, 1.0, vCrowdMask.a);
#endif
`;

// Light as it falls in a packed crowd, so each body reads as round and the rows stand apart (the shapes alone came out
// flat under a club's few lights). The ambient comes from above: undersides darker than shoulders and the tops of heads.
// The crowd around each person shades them from the floor up: legs in shadow, faces and raised arms in the light. And a
// rim of the venue's sky light catches every silhouette, as the room's lights catch the edges of a crowd.
const FRAGMENT_OCCLUSION = /* glsl */ `
#include <lights_fragment_end>
#ifdef CROWD_SKIN
// Light scatters under skin and comes out warmer, so a face's shadows are warm rather than grey.
reflectedLight.indirectDiffuse *= vec3(1.08, 0.97, 0.94);
#endif
vec3 crowdWorldNormal = inverseTransformDirection( normal, viewMatrix );
float crowdSky = mix( 0.42, 1.12, clamp( crowdWorldNormal.y * 0.5 + 0.5, 0.0, 1.0 ) );
float crowdDepth = mix( 0.38, 1.0, smoothstep( 0.15, 1.45, vCrowdHeight ) );
reflectedLight.indirectDiffuse *= crowdSky * crowdDepth;
reflectedLight.directDiffuse *= mix( 1.0, crowdDepth, 0.6 );
reflectedLight.indirectSpecular *= crowdDepth;
`;

const FRAGMENT_RIM = /* glsl */ `
#if NUM_HEMI_LIGHTS > 0
vec3 crowdRimLight = hemisphereLights[ 0 ].skyColor;
#else
vec3 crowdRimLight = vec3( 0.25 );
#endif
float crowdFacing = clamp( dot( normal, normalize( vViewPosition ) ), 0.0, 1.0 );
float crowdRim = pow( 1.0 - crowdFacing, 3.0 ) * smoothstep( 0.4, 1.3, vCrowdHeight );
outgoingLight += crowdRimLight * diffuseColor.rgb * crowdRim * 1.6;
#include <opaque_fragment>
`;

/** A uniform the frame loop moves on: the Dance Clock, in beats, locked to the Lead Deck's Beat Grid, or the clock people blink by, in seconds. */
class Beats {
  value = 0;
  set(value: number): void {
    this.value = value;
  }
}

interface Shared {
  uCrowdBones: { value: CrowdAssets['bones'] };
  uCrowdRest: { value: Matrix4 };
  uCrowdBeats: Beats;
  /** The clock people blink by, in seconds. */
  uCrowdSeconds: Beats;
  uCrowdFace: { value: CrowdAssets['face'] };
  uCrowdLip: { value: Vector3 };
  /** The blacklight: its colour and level, after the flash limiter (#165). */
  uCrowdUv: UvUniform;
}

/**
 * Patches a three.js material to skin a batch of the crowd from the bone
 * animation texture, each person reading their clip and tints from the
 * batch's person texture. Without a kind, it's the batch's shadow depth.
 */
function crowdMaterial<M extends Material>(material: M, shared: Shared, people: DataTexture, kind: CrowdPart['kind'] | null): M {
  material.defines = { ...material.defines, ...(kind ? { CROWD_TINT: '', [`CROWD_${kind.toUpperCase()}`]: '' } : {}) };
  material.onBeforeCompile = (shader: WebGLProgramParametersWithUniforms) => {
    Object.assign(shader.uniforms, shared, { uCrowdPeople: { value: people } });
    // Skins the vertex first thing, so every chunk after it, and the depth shader's (whose normal is behind an #ifdef), sees the posed body.
    shader.vertexShader = (VERTEX_HEADER + shader.vertexShader)
      .replace('void main() {', `void main() {\n${SAMPLE}`)
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = crowdNormal;\n#ifdef USE_TANGENT\nvec3 objectTangent = vec3( tangent.xyz );\n#endif')
      .replace('#include <begin_vertex>', 'vec3 transformed = crowdPosition;');
    if (kind) {
      shader.fragmentShader = `uniform sampler2D uCrowdFace;\nuniform vec3 uCrowdLip;\nuniform float uCrowdSeconds;\nvarying vec3 vCrowdFeatures;\nvarying vec4 vCrowdMask;\nvarying vec3 vCrowdTintA;\nvarying vec3 vCrowdTintB;\nvarying vec3 vCrowdTintC;\nvarying vec3 vCrowdGlow;\nvarying vec2 vCrowdUv;\nvarying float vCrowdHeight;\n${UV_GLOW_FUNCTION}${kind === 'skin' ? FACE_FUNCTIONS : ''}${shader.fragmentShader
        .replace('vec4 diffuseColor = vec4( diffuse, opacity );', FRAGMENT_TINT)
        .replace('#include <emissivemap_fragment>', FRAGMENT_UV)
        .replace('#include <lights_fragment_end>', FRAGMENT_OCCLUSION)
        .replace('#include <opaque_fragment>', FRAGMENT_RIM)
        .replace('#include <normal_fragment_begin>', kind === 'skin' ? FACE_NORMAL : '#include <normal_fragment_begin>')}`;
    }
  };
  material.customProgramCacheKey = () => `crowd-people-${kind ?? 'depth'}`;
  return material;
}

/**
 * One batch of the crowd: every part of one kind at one level of detail, in
 * one BatchedMesh, so it's one draw call (one more for the shadows). Each
 * person in it is an instance of their part's geometry.
 */
interface Batch {
  mesh: BatchedMesh;
  kind: CrowdPart['kind'];
  /** Each person's clip and tints, one slot an instance. */
  people: DataTexture;
  data: Float32Array;
  materials: Material[];
  /** The people drawn by it, by instance. */
  wearers: number[];
}

interface Built {
  root: Group;
  batches: Batch[];
  /** Where each person's instances are: [batch, instance] for each part they wear. */
  slots: [Batch, number][][];
  lods: CrowdLod[];
  /** How each person's top, bottoms and shoes glow under the blacklight. */
  clothesGlow: ClothesGlow[];
  /** How big each person is drawn. */
  scales: number[];
  /** Who holds a phone or a lighter, and the meshes for those and for headphones. */
  props: { phone: number[]; lighter: number[]; meshes: PropMeshes; channels: Color[] };
}

/** Phones, lighters' flames and glowing headphones, each one instanced mesh if the Venue's crowd has them. */
interface PropMeshes {
  phones: InstancedMesh | null;
  flames: InstancedMesh | null;
  headphones: InstancedMesh | null;
}

/** The clips each person crossfades between, and the face that goes with them, written to their instances only when they change, and who is drawn. */
class Playing {
  private readonly built: Built;
  readonly mixes: ClipMix<PlayedClip>[];
  /** Each person's face, from their clips. */
  readonly faces: Face[];
  private shown = -1;
  constructor(built: Built) {
    this.built = built;
    this.mixes = built.slots.map(() => ({ a: null, b: null, w: 0 }));
    this.faces = built.slots.map(() => IDLE_FACE);
  }

  /** Moves a person's crossfade on towards what they should be playing. */
  play(index: number, target: MixTarget<PlayedClip>, step: number): ClipMix<PlayedClip> {
    const before = this.mixes[index]!;
    const mix = stepMix(before, target, step);
    if (mix.a === before.a && mix.b === before.b && mix.w === before.w) return before;
    this.mixes[index] = mix;
    // Their face goes with what they're doing, so it crossfades with their clips.
    const face = (this.faces[index] = faceOf(mix));
    for (const [batch, slot] of this.built.slots[index]!) {
      packMix(batch.data, slot, mix);
      if (batch.kind === 'skin') packFace(batch.data, slot, face);
      batch.people.needsUpdate = true;
    }
    return mix;
  }

  /** Moves a person's parts to where they stand, turned and sized. */
  place(index: number, matrix: Matrix4): void {
    for (const [batch, slot] of this.built.slots[index]!) batch.mesh.setMatrixAt(slot, matrix);
  }

  /** Draws the first `shown` people in the layout, hiding the rest: the layout is shuffled, so they're spread over the floor. */
  show(shown: number): void {
    if (shown === this.shown) return;
    this.shown = shown;
    for (const batch of this.built.batches) batch.wearers.forEach((person, instance) => batch.mesh.setVisibleAt(instance, person < shown));
  }
}

export interface PeopleCrowdProps extends CrowdProps {
  assets: CrowdAssets;
}

/** Someone walking: on to or off the floor, or up to the Booth and back. */
interface Walker {
  walk: Walk;
  /** Where they're going: the floor, the side of it, or the Booth. */
  to: 'floor' | 'side' | 'booth';
}

/** The guest shouting a Request: walking up, shouting at the Booth, or walking back. */
interface Shout {
  index: number;
  stage: 'to' | 'shouting' | 'back';
  /** Seconds left shouting. */
  left: number;
}

/** Sends an instanced mesh's moved matrices and colours to the GPU. */
function uploadInstances(mesh: InstancedMesh): void {
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
}

/** Where everyone is and which way they face, moved on each frame. */
interface Motion {
  people: readonly CrowdPerson[];
  x: Float32Array;
  y: Float32Array;
  z: Float32Array;
  yaw: Float32Array;
  /** 0 on their feet, 1 on the crowd's hands. */
  surf: Float32Array;
  walkers: Map<number, Walker>;
  /** 1 for someone standing at the side of a part-full floor. */
  atSide: Uint8Array;
  /** False until the first frame has put everyone where they belong, rather than walking them there. */
  settled: boolean;
}

function createMotion(people: readonly CrowdPerson[]): Motion {
  return {
    people,
    x: Float32Array.from(people, (person) => person.x),
    y: new Float32Array(people.length),
    z: Float32Array.from(people, (person) => person.z),
    yaw: Float32Array.from(people, (person) => yawTowards(person, BOOTH)),
    surf: new Float32Array(people.length),
    walkers: new Map(),
    atSide: new Uint8Array(people.length),
    settled: false,
  };
}

export default function PeopleCrowd({
  assets,
  area: venueArea = CROWD_AREA,
  floor = DANCE_FLOOR_HEIGHT,
  clothes: venueClothes = CLOTHES,
  uvClothing = null,
  behaviour = DEFAULT_CROWD_BEHAVIOUR,
  shoutedRequests = false,
  density = 1,
  shadows = false,
}: PeopleCrowdProps) {
  const { catalogue } = assets;
  // Life-size people need more room than the mannequins the Venues' spacings were set for, so fewer stand on the same floor.
  const area = useMemo(() => lifeSizeArea(venueArea), [venueArea]);
  const people = useMemo(() => crowdLayout(area, undefined, LIFE_SIZE_JITTER), [area]);
  const roles = useMemo(() => people.map((person) => personRole(person, behaviour)), [people, behaviour]);
  // What people wear here, and how each piece glows under the blacklight (#165).
  const clothes = useMemo(() => wardrobe(venueClothes, uvClothing), [venueClothes, uvClothing]);
  const glows = useMemo(() => wardrobeGlow(clothes, uvClothing), [clothes, uvClothing]);
  const shared = useMemo<Shared>(
    () => ({
      uCrowdBones: { value: assets.bones },
      uCrowdRest: { value: assets.rest },
      uCrowdBeats: new Beats(),
      uCrowdSeconds: new Beats(),
      uCrowdFace: { value: assets.face },
      uCrowdLip: { value: new Vector3(...LIP) },
      uCrowdUv: new UvUniform(),
    }),
    [assets],
  );

  // Everyone's place, size, body, outfit, hair and colours, once; one batch, and one draw call, for each kind of part at each level of detail.
  // Built in a layout effect, not a memo, so whatever disposes the batches also builds them again: StrictMode, and a
  // Suspense boundary hiding and showing the crowd, run the cleanup and then the effect again on the same render, and a
  // memo would hand back the disposed batches, which three.js can no longer draw.
  const [built, setBuilt] = useState<Built | null>(null);
  useLayoutEffect(() => {
    const lods = people.map((person) => personLod(person, area));
    const dress = people.map((person, index) => dressPerson(person, roles[index]!.age, catalogue.bodies));
    const parts = dress.map((worn, index) => {
      const lod = lods[index]!;
      return { lod, nodes: [partNode(catalogue, 'body', worn.body.id, 'body', lod), partNode(catalogue, 'outfit', worn.body.id, worn.outfit, lod), partNode(catalogue, 'hair', worn.body.id, worn.hair, lod)] };
    });
    const colour = new Color();
    const rgb = (hex: string, scale = 1): Rgb => colour.set(hex).multiplyScalar(scale).toArray() as unknown as Rgb;
    const shoes = (person: (typeof people)[number]) => SHOES[person.clothes % SHOES.length]!;
    const clothesGlow = people.map((person): ClothesGlow =>
      uvClothing ? [glows[person.clothes % clothes.length]!, glows[(person.clothes * 7 + 3) % clothes.length]!, uvGlow(shoes(person))] : [0, 0, 0],
    );
    const colours = people.map((person, index): PersonColours => {
      const hairs = roles[index]!.age === 'older' ? GREY_HAIR : HAIR;
      return {
        skin: rgb(crowdSkinTone(index)),
        hair: rgb(hairs[person.hair % hairs.length]!),
        eyes: rgb(EYE_WHITE),
        top: rgb(clothes[person.clothes % clothes.length]!),
        bottoms: rgb(clothes[(person.clothes * 7 + 3) % clothes.length]!, 0.7),
        shoes: rgb(shoes(person)),
      };
    });

    const root = new Group();
    root.name = 'crowd-people';
    const slots: Built['slots'] = people.map(() => []);
    const matrix = new Matrix4();
    const rotation = new Quaternion();
    const roughness = { skin: 0.6, cloth: 0.85, hair: 0.55 } as const;
    const scales = people.map((person, index) => personScale(person, dress[index]!.body));
    const batches = crowdBatches(people, parts, (node) => assets.parts.get(node)?.kind ?? null).map(({ lod, kind, entries }): Batch => {
      // Each part's geometry once, however many people wear it.
      const geometries = new Map<string, BufferGeometry>();
      for (const { node } of entries) if (!geometries.has(node)) geometries.set(node, assets.parts.get(node)!.geometry);
      let vertices = 0;
      let indices = 0;
      for (const geometry of geometries.values()) {
        vertices += geometry.getAttribute('position').count;
        indices += geometry.index?.count ?? 0;
      }
      const size = personTextureSize(entries.length);
      const data = new Float32Array(size.width * size.height * 4);
      const texture = new DataTexture(data, size.width, size.height, RGBAFormat, FloatType);
      texture.minFilter = texture.magFilter = NearestFilter;
      texture.needsUpdate = true;
      // Clothes and hair are open shells (armholes, necklines, cuffs, hems and fringes): drawn from both sides, so their
      // insides show through an opening rather than the room behind. Skin is closed where it shows, so it culls its back.
      const side = kind === 'skin' ? FrontSide : DoubleSide;
      // Physically based at both levels of detail, so nobody changes look between the front rows and the rest.
      const material = crowdMaterial(new MeshStandardMaterial({ roughness: roughness[kind], metalness: 0, side }), shared, texture, kind);
      const depth = crowdMaterial(new MeshDepthMaterial({ depthPacking: RGBADepthPacking }), shared, texture, null);
      const mesh = new BatchedMesh(entries.length, vertices, indices, material);
      mesh.name = `crowd-${lod}-${kind}`;
      // People move away from their parts' rest bounds as they dance, so nothing is culled; they're added front row first, so they draw front to back.
      mesh.frustumCulled = false;
      mesh.perObjectFrustumCulled = false;
      mesh.sortObjects = false;
      mesh.castShadow = shadows;
      mesh.customDepthMaterial = depth;
      const ids = new Map<string, number>();
      for (const [node, geometry] of geometries) ids.set(node, mesh.addGeometry(geometry));
      const batch: Batch = { mesh, kind, people: texture, data, materials: [material, depth], wearers: [] };
      for (const { person: index, node } of entries) {
        const person = people[index]!;
        const instance = mesh.addInstance(ids.get(node)!);
        const scale = scales[index]!;
        mesh.setMatrixAt(instance, matrix.compose(new Vector3(person.x, floor, person.z), rotation, new Vector3(scale, scale, scale)));
        packTints(data, instance, partTints(kind, colours[index]!), kind === 'cloth' ? clothesGlow[index] : undefined);
        if (kind === 'skin') {
          packFace(data, instance, IDLE_FACE);
          packFeatures(data, instance, faceFeatures(index, visitSkinRoll(index)));
        }
        // Idle until the first frame picks their clips.
        const idle = clipFor('idle', person, catalogue.animations);
        if (idle) packClip(data, instance, idle, startBeat(person, idle));
        batch.wearers[instance] = index;
        slots[index]!.push([batch, instance]);
      }
      root.add(mesh);
      return batch;
    });
    // What people hold up and wear: phones and lighters in the right hand, glowing headphones on the head (#163).
    const phone: number[] = [];
    const lighter: number[] = [];
    roles.forEach((role, index) => {
      if (role.prop === 'phone') phone.push(index);
      if (role.prop === 'lighter') lighter.push(index);
    });
    const meshes: PropMeshes = { phones: null, flames: null, headphones: null };
    if (phone.length > 0) {
      // A lit screen: drawn at full colour, never shaded.
      meshes.phones = new InstancedMesh(new BoxGeometry(0.075, 0.14, 0.012), new MeshBasicMaterial({ color: '#cfe4ff', toneMapped: false }), phone.length);
      meshes.phones.name = 'crowd-phones';
    }
    if (lighter.length > 0) {
      const flame = new ConeGeometry(0.022, 0.08, 6);
      flame.translate(0, 0.04, 0);
      meshes.flames = new InstancedMesh(flame, new MeshBasicMaterial({ color: '#ffb347', toneMapped: false, transparent: true, blending: AdditiveBlending, depthWrite: false }), lighter.length);
      meshes.flames.name = 'crowd-lighters';
    }
    if (behaviour.headphones) {
      const cup = new SphereGeometry(0.045, 8, 6);
      cup.scale(0.55, 1, 1);
      meshes.headphones = new InstancedMesh(cup, new MeshBasicMaterial({ toneMapped: false }), people.length * 2);
      meshes.headphones.name = 'crowd-headphones';
    }
    const hiddenMatrix = new Matrix4().makeScale(0, 0, 0);
    for (const mesh of Object.values(meshes)) {
      if (!mesh) continue;
      mesh.frustumCulled = false;
      // Hidden until the first frame places them.
      for (let slot = 0; slot < mesh.count; slot += 1) mesh.setMatrixAt(slot, hiddenMatrix);
      root.add(mesh);
    }
    const props = { phone, lighter, meshes, channels: (behaviour.headphones?.colours ?? []).map((hex) => new Color(hex)) };

    const next: Built = { root, batches, slots, lods, clothesGlow, scales, props };
    // The batches are GPU resources that live as long as this effect, so the state follows it.
    // oxlint-disable-next-line react/set-state-in-effect
    setBuilt(next);
    return () => {
      for (const batch of next.batches) {
        batch.mesh.dispose();
        batch.people.dispose();
        for (const material of batch.materials) material.dispose();
      }
      for (const mesh of Object.values(next.props.meshes)) {
        if (!mesh) continue;
        mesh.geometry.dispose();
        (mesh.material as Material).dispose();
        mesh.dispose();
      }
    };
  }, [assets, catalogue, people, roles, area, floor, clothes, glows, uvClothing, shared, shadows, behaviour.headphones]);
  useEffect(() => () => clearCrowdView('people'), []);

  const feel = useRef<CrowdFeel>({ energy: DEFAULT_GAME_PARAMS.energy.start, boo: 0, uneasy: 0 });
  const safeguard = useMemo(() => new CrowdSafeguard(), []);
  const playing = useMemo(() => (built ? new Playing(built) : null), [built]);
  const clock = useMemo(() => new DanceClock(), []);
  // The Dance Style the crowd is moving into, from the Lead Deck's Genre, and who has switched to it (#164).
  const styles = useMemo(() => new StyleShift(), []);
  // How each age group dances the Track's tempo: as recorded, half-time or double-time.
  const timings = useRef<Record<PersonRole['age'], DanceTiming>>({ adult: null, child: null, older: null });

  // How everyone drifts and who's friends with whom, seeded from the layout (#161).
  const drift = useMemo(() => crowdDrift(people), [people]);
  // Friends among the people drawn, worked out again only when the preset or the FPS safeguard changes how many that is.
  const socialRef = useRef<{ people: readonly CrowdPerson[]; shown: number; groups: ReturnType<typeof socialGroups> } | null>(null);
  // Where everyone is and which way they face, moved on each frame.
  const motionRef = useRef<Motion | null>(null);
  const surferOrder = useMemo(() => new Set(crowdSurfers(people, behaviour.crowdSurfers, 1)), [people, behaviour.crowdSurfers]);
  const shout = useRef<Shout | null>(null);
  const pendingShout = useRef<number | null>(null);
  const dropped = useRef<{ pending: boolean; until: number }>({ pending: false, until: -Infinity });

  // A Drop turns everyone to the Booth; a shouted Request brings a guest up to it (the wedding).
  useEffect(
    () =>
      game.onEvent((event) => {
        if (event.type === 'DropLanded') dropped.current.pending = true;
        if (event.type === 'RequestMade' && shoutedRequests) pendingShout.current = event.seed;
      }),
    [shoutedRequests],
  );

  const scratch = useMemo(
    () => ({
      matrix: new Matrix4(),
      bone: new Matrix4(),
      prop: new Matrix4(),
      position: new Vector3(),
      scale: new Vector3(),
      quaternion: new Quaternion(),
      up: new Vector3(0, 1, 0),
      boneData: new Float32Array(MATRIX_FLOATS),
      colour: new Color(),
      hidden: new Matrix4().makeScale(0, 0, 0),
    }),
    [],
  );

  useFrame((state, delta) => {
    if (!built || !playing) return;
    const { props } = built;
    if (motionRef.current?.people !== people) motionRef.current = createMotion(people);
    const motion = motionRef.current;
    const snapshot = game.getSnapshot();
    const params = DEFAULT_GAME_PARAMS.crowd;
    const dt = Math.min(delta, 0.1);
    const current = feel.current;
    if (snapshot) {
      current.energy = approach(current.energy, snapshot.crowdEnergy, ENERGY_EASE, dt);
      current.boo = approach(current.boo, snapshot.crowd.booing ? 1 : 0, BOO_EASE, dt);
      current.uneasy = approach(current.uneasy, snapshot.crowd.uneasy ? 1 : 0, UNEASY_EASE, dt);
    }
    // The Lead Deck's beat, or the steady pulse with nothing playing on it.
    const deck = snapshot?.leadDeck ? engine.getSnapshot().decks[snapshot.leadDeck] : null;
    const lead = deck?.playing && deck.beatGrid && deck.bpm ? { beats: beatPosition(deck.beatGrid, deck.positionSeconds), bpm: deck.bpm } : null;
    // The real frame time, not the eased one, so the clock keeps time however slow the frames are.
    const beats = clock.advance(delta, lead);
    shared.uCrowdBeats.set(beats);
    shared.uCrowdSeconds.set(state.clock.elapsedTime);
    const bpm = lead?.bpm ?? PULSE_BPM;
    for (const age of ['adult', 'child', 'older'] as const) timings.current[age] = danceTiming(bpm, age, timings.current[age]);
    // The Lead Deck's Genre picks the Dance Style; a style the assets have no loops for keeps the general club style.
    const leadStyle = danceStyle(snapshot?.genreFit.leadGenre);
    styles.set(hasStyle(catalogue.animations, leadStyle) ? leadStyle : 'club', beats);
    const step = dt / FADE_SECONDS;
    const uv = shared.uCrowdUv.update();
    const share = floorShare(behaviour, snapshot?.genreFit.favoured ?? false);
    const seconds = state.clock.elapsedTime;
    // The Set's own time, so the same Set drifts the crowd the same way every time.
    const setSeconds = snapshot?.seconds ?? 0;
    const walkStride = catalogue.animations.clips['walk']?.metresPerBeat ?? WALK_STRIDE;
    const speed = walkSpeed(walkStride, bpm);

    if (safeguard.frame(delta)) console.info(`Crowd thinned to ${safeguard.density * 100}% to keep the frame rate up`);
    const presetDensity = Math.min(1, Math.max(0, density));
    const shown = Math.round(people.length * presetDensity * safeguard.density);

    // A Drop turns everyone to the Booth for a few seconds.
    if (dropped.current.pending) dropped.current = { pending: false, until: seconds + DROP_FACE_SECONDS };
    const dropping = seconds < dropped.current.until;
    if (socialRef.current?.people !== people || socialRef.current.shown !== shown) socialRef.current = { people, shown, groups: socialGroups(people.slice(0, shown)) };
    const social = socialRef.current.groups;
    const groups = activeGroups(social.groups, shown, pairShare(current.energy, params), dropping);
    // Crowd surfers once the crowd is jumping hard, and not while it boos.
    const surfLive = danceLevels(current.energy, params).jump >= 0.8 && current.boo < 0.5;

    // A shouted Request: someone from the front walks up to the Booth.
    if (pendingShout.current !== null) {
      const index = shouterFor(people, Math.floor(people.length * ALWAYS_DRAWN_SHARE), area, Math.abs(pendingShout.current));
      pendingShout.current = null;
      if (!shout.current || shout.current.index !== index) {
        shout.current = { index, stage: 'to', left: SHOUT_SECONDS };
        motion.atSide[index] = 0;
        motion.walkers.set(index, { walk: { points: shoutPath({ x: motion.x[index]!, z: motion.z[index]! }, area), travelled: 0 }, to: 'booth' });
      }
    }

    const view: CrowdView = {
      ...emptyCrowdView(),
      crowd: 'people',
      people: shown,
      total: people.length,
      density: presetDensity,
      safeguard: safeguard.density,
      drawCalls: built.batches.length + Object.values(props.meshes).filter(Boolean).length,
      uv,
      beat: { crowd: beats, lead: lead?.beats ?? null, bpm },
      danceStyle: styles.style,
    };
    // The Lead Deck's Music Moment and the game's cheer (ADR-0060). People start moving into a moment a crossfade early.
    const moment = updateLeadMoment();
    view.moment = moment.current ? { kind: moment.current.kind, source: moment.current.source } : null;
    const cheer = cheerLevel();
    const momentLead = (FADE_SECONDS * bpm) / 60;
    const momentLive = Boolean(moment.current || moment.next || moment.switched);
    const clipSet = new Set<string>();
    const { matrix, position, scale, quaternion, up } = scratch;
    // Where each person would stand on the floor now: their spot, drifted.
    const home = (index: number) => {
      const person = people[index]!;
      const moved = driftAt(drift, index, person, setSeconds);
      return { x: person.x + moved.x, z: person.z + moved.z, yaw: moved.yaw };
    };
    const homes: ({ x: number; z: number; yaw: number } | undefined)[] = Array.from({ length: shown });
    const homeOf = (index: number) => (homes[index] ??= home(index));
    const turnedAwayAt = (index: number) => (snapshot ? isTurnedAway(people[index]!, snapshot.crowd.turnedAway, snapshot.crowd.turnAwaySeed) : false);
    const free = (index: number) => index < shown && !motion.walkers.has(index) && motion.atSide[index] === 0 && motion.surf[index]! < 0.5 && shout.current?.index !== index;

    for (let index = 0; index < shown; index += 1) {
      const person = people[index]!;
      const role = roles[index]!;
      const isShouter = shout.current?.index === index;
      const spot = homeOf(index);

      // The Floor Fill: walk off to the side when the floor empties, and back on when it fills.
      const wantsSide = !isOnFloor(person, share) && !isShouter;
      const walker = motion.walkers.get(index);
      if (!motion.settled) {
        motion.atSide[index] = wantsSide ? 1 : 0;
      } else if (!isShouter && (walker ? (walker.to === 'side') !== wantsSide : (motion.atSide[index] === 1) !== wantsSide)) {
        const from = { x: motion.x[index]!, z: motion.z[index]! };
        const points = wantsSide ? floorFillPath(from, sidePlace(person, area), person.z, area) : floorFillPath(spot, from, person.z, area).toReversed();
        motion.walkers.set(index, { walk: { points, travelled: 0 }, to: wantsSide ? 'side' : 'floor' });
        motion.atSide[index] = 0;
      }

      // Crowd surfers, picked from those always drawn, lie back on the crowd's hands.
      const surfTarget = surfLive && surferOrder.has(index) && !isShouter && !motion.walkers.has(index) && motion.atSide[index] === 0 ? 1 : 0;
      const surf = (motion.surf[index] = approach(motion.surf[index]!, surfTarget, SURF_RATE, dt));

      let x: number;
      let z: number;
      let y = 0;
      let facing: number;
      let turnRate = TURN_RATE;
      let activity: Activity = 'floor';
      let pairedUp = false;
      const walking = motion.walkers.get(index);
      if (walking) {
        // Walking towards somewhere that moves (their drifting spot) keeps heading for where it is now.
        if (walking.to === 'floor') walking.walk.points[walking.walk.points.length - 1] = spot;
        walking.walk.travelled += speed * dt;
        const place = walkPlace(walking.walk);
        x = place.x;
        z = place.z;
        facing = place.yaw;
        turnRate = WALK_TURN_RATE;
        activity = 'walk';
        if (place.done) {
          motion.walkers.delete(index);
          if (walking.to === 'side') motion.atSide[index] = 1;
          if (walking.to === 'booth' && shout.current?.index === index) shout.current.stage = 'shouting';
          if (walking.to === 'floor' && shout.current?.index === index) shout.current = null;
          facing = yawTowards(place, BOOTH);
        }
      } else if (isShouter && shout.current!.stage === 'shouting') {
        x = motion.x[index]!;
        z = motion.z[index]!;
        facing = yawTowards({ x, z }, BOOTH);
        activity = 'shout';
        shout.current!.left -= dt;
        if (shout.current!.left <= 0) {
          shout.current!.stage = 'back';
          // Back the way they came, to their place on the floor.
          motion.walkers.set(index, { walk: { points: shoutPath(spot, area).toReversed().map((point, n) => (n === 0 ? { x, z } : point)), travelled: 0 }, to: 'floor' });
        }
      } else if (motion.atSide[index] === 1) {
        const place = sidePlace(person, area);
        x = place.x;
        z = place.z;
        facing = yawTowards(place, BOOTH);
        activity = 'side';
      } else {
        x = spot.x;
        z = spot.z;
        facing = yawTowards(spot, BOOTH) + spot.yaw;
        // Friends face each other at middling Crowd Energy, while they're all on the floor; turning away in Dead Air wins.
        if (facesFriends(social.groupOf, social.groups, groups, index, free, turnedAwayAt)) {
          facing = yawTowards(spot, friendsCentre(social.groups[social.groupOf[index]!]!, index, homeOf));
          pairedUp = true;
        }
        if (surf > 0) {
          const place = surferPlace(person, area, seconds);
          x += (place.x - x) * surf;
          z += (place.z - z) * surf;
          y = (place.lift - SURF_CLIP_LIFT) * surf;
          // Lying back, feet to the Booth, as they're passed towards it.
          facing *= 1 - surf;
          if (surf > 0.5 || surfTarget === 1) activity = 'surf';
        }
      }
      motion.x[index] = x;
      motion.z[index] = z;
      motion.y[index] = y;
      const yaw = (motion.yaw[index] = motion.settled ? turnTowards(motion.yaw[index]!, facing, turnRate, dt) : facing);

      const turnedAway = activity === 'floor' && turnedAwayAt(index);
      const style = styles.styleOf(person, beats);
      const jumper = role.prop === 'phone' || jumps(person, role, behaviour);
      const reaction = activity === 'floor' && momentLive ? personMoment(person, moment, { energy: current.energy, behaviour, role, jumper, lead: momentLead }) : [];
      const cheering = activity === 'floor' && person.keen > 0.25 && !turnedAway ? cheer : 0;
      const target = danceTarget(
        person,
        { feel: current, role, behaviour, thresholds: params, turnedAway, activity, style, cheer: cheering, moment: reaction, clockBeats: beats },
        catalogue.animations,
        timings.current[role.age],
      );
      const mix = playing.play(index, target, step);
      // What's on screen: the clip with the most weight in their crossfade.
      const shows = dominant(mix);
      const kind = shows?.kind ?? 'idle';

      const s = built.scales[index]!;
      matrix.compose(position.set(x, floor + y, z), quaternion.setFromAxisAngle(up, yaw), scale.set(s, s, s));
      playing.place(index, matrix);

      const face = playing.faces[index]!;
      if (isSmiling(face)) view.smiling += 1;
      if (isFrowning(face)) view.frowning += 1;
      if (kind === 'turn-away') view.facingAway += 1;
      if (pairedUp && !turnedAway) view.pairedUp += 1;
      if (kind === 'boo') view.booing += 1;
      if (kind === 'look-aside') view.lookingAside += 1;
      if (kind === 'murmur') view.murmuring += 1;
      if (kind === 'jump') view.jumping += 1;
      if (shows && handsUpIn(shows)) view.handsUp += 1;
      if (kind === 'groove') view.nodding += 1;
      if (kind === 'dance' || kind === 'idle' || kind === 'moment-sway' || kind === 'moment-sway-phone' || kind === 'moment-sway-lighter') view.swaying += 1;
      if (isMomentClip(kind) || (kind === 'jump' && reaction.some((weight) => weight.reaction === 'jump' && weight.weight > 0.5))) view.reacting += 1;
      if (kind === 'moment-clap') view.clapping += 1;
      if (kind === 'moment-crouch') view.crouching += 1;
      if (kind === 'cheer' && cheering > 0.5) view.cheering += 1;
      if (shows?.clip.timing === 'half-time') view.halfTime += 1;
      if (shows?.clip.timing === 'double-time') view.doubleTime += 1;
      view.styles[isDanceStyle(shows?.clip.style) ? shows.clip.style : 'club'] += 1;
      if (shows) clipSet.add(shows.clip.of ?? shows.clip.id);
      if (surf > 0.5) view.surfing += 1;
      if (activity === 'walk') view.walking += 1;
      const offFloor = activity === 'side' || (walking?.to === 'side' && walking.walk.travelled > 0.5 * pathLength(walking.walk.points));
      if (offFloor) view.offFloor += 1;
      else view.onFloor += 1;
      const near = built.lods[index] === 'near';
      if (near) view.near += 1;
      else view.far += 1;
      if (isGlowing(built.clothesGlow[index]!, uv)) {
        view.glowing += 1;
        if (near) view.glowingNear += 1;
        else view.glowingFar += 1;
      }
      if (role.age === 'child') view.children += 1;
      if (role.age === 'older') view.older += 1;
    }
    motion.settled = true;
    view.clips = [...clipSet].toSorted();
    playing.show(shown);
    view.shouting = shout.current !== null && shout.current.stage === 'shouting' && shout.current.index < shown;

    // Props, held in the right hand while its holding clip shows, and headphones on every head, from the bones (#163).
    const { table, rest } = assets.attachments;
    const { bone, prop, boneData, hidden, colour } = scratch;
    const boneMatrix = (index: number, name: string, mix: ClipMix<PlayedClip>) => {
      const restMatrix = rest.get(name);
      if (!restMatrix || !sampleBone(table, name, mix, beats, boneData)) return null;
      const d = boneData;
      bone.set(d[0]!, d[1]!, d[2]!, d[3]!, d[4]!, d[5]!, d[6]!, d[7]!, d[8]!, d[9]!, d[10]!, d[11]!, 0, 0, 0, 1);
      const s = built.scales[index]!;
      matrix.compose(position.set(motion.x[index]!, floor + motion.y[index]!, motion.z[index]!), quaternion.setFromAxisAngle(up, motion.yaw[index]!), scale.set(s, s, s));
      return prop.multiplyMatrices(matrix, bone).multiply(restMatrix);
    };
    for (const [mesh, holders_, kind] of [
      [props.meshes.phones, props.phone, 'phone'],
      [props.meshes.flames, props.lighter, 'lighter'],
    ] as const) {
      if (!mesh) continue;
      holders_.forEach((index, slot) => {
        const mix = index < shown ? playing.mixes[index] : undefined;
        const shows = mix ? dominant(mix) : null;
        // A Music Moment's sway holds the prop in the hand its clip says (#211).
        const swaying = shows?.kind === `moment-sway-${kind}`;
        const holding = mix && (shows?.kind === kind || swaying);
        const handBone = swaying ? (Object.entries(shows.clip.holds ?? {}).find(([, item]) => item === kind)?.[0] ?? HAND_BONE) : HAND_BONE;
        const at = holding ? boneMatrix(index, handBone, mix) : null;
        if (!at) {
          mesh.setMatrixAt(slot, hidden);
          return;
        }
        if (kind === 'phone') {
          mesh.setMatrixAt(slot, at.multiply(PHONE_IN_HAND));
          view.phones += 1;
        } else {
          // A flame burns upwards, whichever way the hand turns.
          position.setFromMatrixPosition(at);
          mesh.setMatrixAt(slot, matrix.compose(position.setY(position.y + FLAME_ABOVE_HAND * built.scales[index]!), quaternion.identity(), scale.setScalar(built.scales[index]!)));
          view.lighters += 1;
        }
      });
      uploadInstances(mesh);
    }
    const headphones = props.meshes.headphones;
    if (headphones && props.channels.length > 0) {
      const pulse = 0.75 + 0.6 * (1 - (beats - Math.floor(beats))) ** 2;
      let cups = 0;
      for (let index = 0; index < shown; index += 1) {
        const mix = playing.mixes[index];
        const head = mix ? boneMatrix(index, HEAD_BONE, mix) : null;
        if (!head) continue;
        const channel = props.channels[Math.floor(people[index]!.rolls.channel * props.channels.length)]!;
        colour.copy(channel).multiplyScalar(pulse);
        for (const side of [-1, 1] as const) {
          headphones.setMatrixAt(cups, scratch.matrix.multiplyMatrices(head, scratch.bone.makeTranslation(side * EAR.x, EAR.y, EAR.z)));
          headphones.setColorAt(cups, colour);
          cups += 1;
        }
        view.headphones += 1;
      }
      for (let cup = cups; cup < headphones.count; cup += 1) headphones.setMatrixAt(cup, hidden);
      uploadInstances(headphones);
    }
    crowdView.current = view;
  });

  return built ? <primitive object={built.root} /> : null;
}
