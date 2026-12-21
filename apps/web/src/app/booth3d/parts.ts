/**
 * Parametric parts for the production gear (PRD §9.5, ADR-0045): rounded
 * boxes, turned knobs, rings and the surface finishes, built once and shared.
 * Every control or part of the same shape and size uses one geometry, and
 * every part of the same colour and finish one material, which keeps memory
 * and shader programs down.
 *
 * Metal and chrome need something to reflect, but the Venue is lit by baked
 * vertex colours with no environment map. Gear materials get their own small
 * studio environment (three's RoomEnvironment, prefiltered once), so the
 * reflections stay on the gear and cost the Venue nothing.
 */
import {
  BufferGeometry,
  CylinderGeometry,
  LatheGeometry,
  MeshStandardMaterial,
  PMREMGenerator,
  SphereGeometry,
  Vector2,
  type Texture,
  type WebGLRenderer,
} from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { Finish, MeshRef, PartManifest, Vec3 } from '../gear/manifest.ts';

/** Roughness and metalness for each finish. */
export const FINISH_SURFACES: Record<Finish, { roughness: number; metalness: number }> = {
  matte: { roughness: 0.72, metalness: 0.05 },
  gloss: { roughness: 0.22, metalness: 0.05 },
  metal: { roughness: 0.38, metalness: 0.85 },
  chrome: { roughness: 0.12, metalness: 1 },
  rubber: { roughness: 0.92, metalness: 0 },
};

/** Segments round a curved part: enough for a smooth silhouette at arm's length. */
export const ROUND_SEGMENTS = 40;
/** Segments round a small part, such as a knob or a spindle. */
export const SMALL_ROUND_SEGMENTS = 28;
/** Segments along a rounded box's edges. */
export const BEVEL_SEGMENTS = 3;

const geometries = new Map<string, BufferGeometry>();

function cached(key: string, build: () => BufferGeometry): BufferGeometry {
  let geometry = geometries.get(key);
  if (!geometry) {
    geometry = build();
    geometries.set(key, geometry);
  }
  return geometry;
}

export function roundedBoxGeometry([width, height, depth]: Vec3, radius: number): BufferGeometry {
  return cached(`rbox:${width}:${height}:${depth}:${radius}`, () => new RoundedBoxGeometry(width, height, depth, BEVEL_SEGMENTS, radius));
}

export function boxGeometry([width, height, depth]: Vec3): BufferGeometry {
  // A hairline bevel even on "plain" boxes, so edges catch the light.
  const radius = Math.min(width, height, depth) * 0.08;
  return cached(`box:${width}:${height}:${depth}`, () => new RoundedBoxGeometry(width, height, depth, 1, radius));
}

export function cylinderGeometry(radius: number, height: number, segments = ROUND_SEGMENTS): BufferGeometry {
  return cached(`cyl:${radius}:${height}:${segments}`, () => new CylinderGeometry(radius, radius, height, segments));
}

/** A flat ring (a washer), centred on its middle. */
export function ringGeometry(radius: number, innerRadius: number, height: number): BufferGeometry {
  return cached(`ring:${radius}:${innerRadius}:${height}`, () => {
    const h = height / 2;
    const profile = [new Vector2(innerRadius, -h), new Vector2(radius, -h), new Vector2(radius, h), new Vector2(innerRadius, h), new Vector2(innerRadius, -h)];
    return new LatheGeometry(profile, ROUND_SEGMENTS);
  });
}

export function sphereGeometry(radius: number): BufferGeometry {
  return cached(`sphere:${radius}`, () => new SphereGeometry(radius, SMALL_ROUND_SEGMENTS, SMALL_ROUND_SEGMENTS / 2));
}

/**
 * The profile of a turned knob, from its base up: a flared skirt with a
 * chamfer, a straight grip, and a rounded shoulder into the cap. Radii and
 * heights are fractions of the knob's.
 */
export const KNOB_PROFILE: readonly [number, number][] = [
  [0, 0],
  [1.16, 0],
  [1.18, 0.08],
  [1.12, 0.16],
  [0.98, 0.2],
  [0.96, 0.24],
  [0.96, 0.84],
  [0.92, 0.95],
  [0.84, 1],
  [0, 1],
];

/** A turned knob, centred on its middle so it sits like a cylinder of the same height. */
export function knobGeometry(radius: number, height: number): BufferGeometry {
  return cached(`knob:${radius}:${height}`, () => {
    const profile = KNOB_PROFILE.map(([r, y]) => new Vector2(r * radius, (y - 0.5) * height));
    return new LatheGeometry(profile, SMALL_ROUND_SEGMENTS);
  });
}

/** The geometry for a control's mesh: its parametric part. */
export function meshGeometry(mesh: MeshRef): BufferGeometry {
  switch (mesh.primitive) {
    case 'box':
      return boxGeometry(mesh.size);
    case 'roundedBox':
      return roundedBoxGeometry(mesh.size, mesh.radius);
    case 'knob':
      return knobGeometry(mesh.radius, mesh.height);
    default:
      return cylinderGeometry(mesh.radius, mesh.height, SMALL_ROUND_SEGMENTS);
  }
}

export function partGeometry(part: PartManifest): BufferGeometry {
  switch (part.shape) {
    case 'box':
      return boxGeometry(part.size!);
    case 'roundedBox':
      return roundedBoxGeometry(part.size!, part.radius!);
    case 'cylinder':
      return cylinderGeometry(part.radius!, part.height!);
    case 'ring':
      return ringGeometry(part.radius!, part.innerRadius!, part.height!);
    default:
      return sphereGeometry(part.radius!);
  }
}

/** The number of triangles in a geometry, for the per-model budgets. */
export function triangleCount(geometry: BufferGeometry): number {
  const index = geometry.getIndex();
  return (index ? index.count : (geometry.getAttribute('position')?.count ?? 0)) / 3;
}

let environment: Texture | null = null;

/** The gear's studio reflections, prefiltered once per renderer. */
export function gearEnvironment(renderer: WebGLRenderer): Texture {
  if (!environment) {
    const generator = new PMREMGenerator(renderer);
    environment = generator.fromScene(new RoomEnvironment(), 0.04).texture;
    generator.dispose();
  }
  return environment;
}

/** How strongly the gear reflects its studio environment: enough to read as metal, not so much that it glows in a dark club. */
export const GEAR_ENVIRONMENT_INTENSITY = 0.35;

const materials = new Map<string, MeshStandardMaterial>();

/**
 * A shared material for a static part. Controls that light up or highlight
 * on hover make their own, because they change colour.
 */
export function partMaterial(color: string, finish: Finish = 'matte', glow = false, envMap: Texture | null = null): MeshStandardMaterial {
  const key = `${color}:${finish}:${glow}:${envMap ? envMap.uuid : 'none'}`;
  let material = materials.get(key);
  if (!material) {
    material = new MeshStandardMaterial({ color, ...FINISH_SURFACES[finish], envMap, envMapIntensity: GEAR_ENVIRONMENT_INTENSITY });
    if (glow) {
      material.emissive.set(color);
      material.emissiveIntensity = 0.9;
    }
    materials.set(key, material);
  }
  return material;
}
