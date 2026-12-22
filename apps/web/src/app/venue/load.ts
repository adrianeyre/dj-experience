/**
 * Lazy Venue loading (PRD §9.4): a Venue's configuration is its own chunk,
 * fetched only when the player enters it, and its environment is built and
 * its lighting baked while a loading screen shows the progress. The baked
 * environment is merged into one mesh, so the whole room is one draw call.
 */
import { BoxGeometry, BufferAttribute, CylinderGeometry, Euler, Matrix4, Quaternion, SphereGeometry, Vector3, type BufferGeometry } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { bakeVertexColours, segmentsFor, type BakeLighting } from './bake.ts';
import { parseVenueConfig, type VenueConfig, type VenuePart } from './config.ts';
import { VENUES, type VenueId } from './venues.ts';

export { DEFAULT_VENUE, VENUE_NAMES, VENUES, type VenueId } from './venues.ts';

export interface VenueProgress {
  /** 0 to 1. */
  fraction: number;
  /** What's happening, for the loading screen. */
  step: string;
}

export interface LoadedVenue {
  config: VenueConfig;
  /** The whole environment, with its lighting baked into vertex colours. */
  environment: BufferGeometry;
}

/** Lets the browser paint the loading screen between steps. */
const nextFrame = () => new Promise<void>((resolve) => (typeof requestAnimationFrame === 'function' ? requestAnimationFrame(() => resolve()) : setTimeout(resolve, 0)));

/** Segments around a round part this wide: enough to look round, and a vertex about every half metre of its rim for the bake. */
export function radialSegmentsFor(width: number): number {
  return Math.max(12, Math.min(48, Math.round((Math.PI * width) / 0.5)));
}

/** A part's geometry at the origin, unit-scaled for round shapes so `size` can stretch it into an oval. */
function shapeGeometry(part: VenuePart): { geometry: BufferGeometry; scale: Vector3 } {
  const [width, height, depth] = part.size;
  const round = Math.max(width, depth);
  switch (part.shape ?? 'box') {
    case 'box':
      return { geometry: new BoxGeometry(width, height, depth, segmentsFor(width), segmentsFor(height), segmentsFor(depth)), scale: new Vector3(1, 1, 1) };
    case 'cylinder':
      return { geometry: new CylinderGeometry(0.5, 0.5, 1, radialSegmentsFor(round), segmentsFor(height)), scale: new Vector3(width, height, depth) };
    case 'sphere':
      return { geometry: new SphereGeometry(0.5, radialSegmentsFor(round), Math.max(8, Math.round(radialSegmentsFor(round) / 2))), scale: new Vector3(width, height, depth) };
  }
}

/** A part in the Venue's space, with its baked vertex colours and nothing else. */
export function buildPart(part: VenuePart, lighting: BakeLighting): BufferGeometry {
  const { geometry, scale } = shapeGeometry(part);
  geometry.deleteAttribute('uv');
  const rotation = new Quaternion().setFromEuler(new Euler(0, ((part.rotationY ?? 0) * Math.PI) / 180, 0));
  // Non-uniform scale bends normals; three.js corrects them with the normal matrix.
  geometry.applyMatrix4(new Matrix4().compose(new Vector3(...part.position), rotation, scale));
  const colours = bakeVertexColours(geometry.getAttribute('position').array, geometry.getAttribute('normal').array, part.colour, part.glow ?? false, lighting);
  geometry.setAttribute('color', new BufferAttribute(colours, 3));
  return geometry;
}

/**
 * Loads a Venue: fetches its configuration chunk, checks it, then builds and
 * bakes each part, reporting progress as it goes.
 */
export async function loadVenue(id: VenueId, onProgress: (progress: VenueProgress) => void = () => {}): Promise<LoadedVenue> {
  onProgress({ fraction: 0, step: 'Fetching the Venue' });
  const json = await VENUES[id]();
  onProgress({ fraction: 0.15, step: 'Reading the Venue' });
  const parsed = parseVenueConfig(json);
  if (!parsed.ok) throw new Error(`The ${id} Venue's configuration is broken: ${parsed.message}`);
  const config = parsed.venue;
  const { environment } = config;
  const lighting: BakeLighting = {
    ambient: environment.ambient,
    lights: environment.bakedLights,
    occlusion: environment.occlusion,
    floor: config.crowd.floor,
  };

  const parts: BufferGeometry[] = [];
  for (const [index, part] of environment.parts.entries()) {
    if (index % 4 === 0) {
      onProgress({ fraction: 0.2 + 0.7 * (index / environment.parts.length), step: `Building ${config.name} and baking its lighting` });
      await nextFrame();
    }
    parts.push(buildPart(part, lighting));
  }
  onProgress({ fraction: 0.92, step: 'Putting it together' });
  await nextFrame();
  const merged = mergeGeometries(parts, false);
  for (const part of parts) part.dispose();
  if (!merged) throw new Error(`The ${id} Venue's parts couldn't be merged`);
  merged.computeBoundingSphere();
  onProgress({ fraction: 1, step: 'Ready' });
  return { config, environment: merged };
}
