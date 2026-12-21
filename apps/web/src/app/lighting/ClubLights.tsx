/**
 * The Club Lights in 3D (ADR-0061): every fixture's body, lenses, glows,
 * beams, laser rays and the patterns they throw on the floor. Each kind is
 * data (`club-lights.ts`), so the whole rig, whatever the Venue hangs, is a
 * handful of instanced draw calls: three for the bodies (boxes, cylinders and
 * spheres), one each for the lenses, glows, beams and rays, and one per kind
 * of floor pattern in use.
 *
 * Like every fixture, nothing here decides how bright a light is: it reads its
 * channels from the lighting system, through the flash limiter (ADR-0016),
 * and draws them. The light show moves the fixtures (`motion.fixtures`).
 */
import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import {
  AdditiveBlending,
  CanvasTexture,
  Color,
  Euler,
  Matrix4,
  PlaneGeometry,
  Quaternion,
  SRGBColorSpace,
  Vector3,
  type BufferGeometry,
  type InstancedMesh,
} from 'three';
import type { GraphicsPresetId } from '../graphics/presets.ts';
import type { Vec3, VenueLightShow } from '../venue/config.ts';
import { beamOffset, cellOffset, CLUB_LIGHTS, emitterCells, fixtureBeams, type BodyPart, type ClubLightRig, type ClubLightSpec, type DecalSpec } from './club-lights.ts';
import { createBeamMaterial } from './beam-material.ts';
import { fadingCone, glowTexture } from './LightingRig.tsx';
import { FIXTURE_MOTION } from './program.ts';
import type { LightingSystem } from './system.ts';

/** How much of the rig each Graphics Preset draws: Low keeps the fixtures and their lenses but no beams or floor patterns. */
export const CLUB_LIGHT_BUDGETS: Readonly<Record<GraphicsPresetId, { fixtures: number; beams: boolean }>> = {
  low: { fixtures: 24, beams: false },
  medium: { fixtures: 64, beams: true },
  high: { fixtures: 160, beams: true },
};

const FINISHES: Record<BodyPart['finish'], string> = { black: '#16151b', grey: '#3b3a44', silver: '#8d8e9a', mirror: '#c9cbe0', white: '#cfd0d6' };
/** Where lasers and Booth-facing fixtures point: over the player's head, as the Venue's lasers do. */
const BOOTH_TARGET = new Vector3(0, 3.2, 2.5);
const DOWN = new Vector3(0, -1, 0);
/**
 * How bright each style of beam is drawn against its channel: a cone is light
 * scattered by haze, so it's a translucent shaft, never a solid tube; a laser
 * ray is thin, so it's drawn nearly at full.
 */
const BEAM_GAIN = { cone: 0.3, ray: 0.75, plume: 0.6 } as const;
/** How much brighter a lens is drawn than its channel, so a lit lens reads as a light source. */
const LENS_GAIN = 2.2;

/** A fixture, resolved once: its spec, where its axis points before it moves, and where its draws start. */
interface Placed {
  rig: ClubLightRig;
  spec: ClubLightSpec;
  /** Rotation from the head's frame (face down -y) to the world, before pan, tilt and spin. */
  base: Quaternion;
  channel: number;
  cells: number;
  beams: number;
  /** The index of this fixture in `motion.fixtures`. */
  motion: number;
}

/** The base aim of a fixture: which way its face looks before it moves. */
export function aimDirection(spec: ClubLightSpec, position: Vec3, crowdCentre: Vec3, balls: readonly Vec3[]): Vector3 {
  const from = new Vector3(...position);
  switch (spec.aim) {
    case 'down':
      return DOWN.clone();
    case 'up':
      return new Vector3(0, 1, 0);
    case 'wall':
      // Up the wall behind it, leaning a little into the room.
      return new Vector3(0, 1, 0.3).normalize();
    case 'crowd':
      return new Vector3(...crowdCentre).sub(from).normalize();
    case 'booth':
      return BOOTH_TARGET.clone().sub(from).normalize();
    case 'ball': {
      const nearest = balls.toSorted((a, b) => from.distanceTo(new Vector3(...a)) - from.distanceTo(new Vector3(...b)))[0];
      // A mirror ball hangs from its rigging point; its centre is 0.75 m below.
      return nearest ? new Vector3(nearest[0], nearest[1] - 0.75, nearest[2]).sub(from).normalize() : DOWN.clone();
    }
  }
}

/** A gobo, a water ripple, mirror-ball dots, a soft spot or a flower's petals, drawn once into a canvas. */
function decalTexture(kind: DecalSpec['texture']): CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext('2d');
  if (!context) return null;
  const centre = size / 2;
  // Deterministic speckle, so the patterns are the same every load.
  let seed = 7;
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const soft = (x: number, y: number, radius: number, alpha: number) => {
    const gradient = context.createRadialGradient(x, y, 0, x, y, radius);
    gradient.addColorStop(0, `rgba(255,255,255,${alpha})`);
    gradient.addColorStop(1, 'rgba(255,255,255,0)');
    context.fillStyle = gradient;
    context.beginPath();
    context.arc(x, y, radius, 0, Math.PI * 2);
    context.fill();
  };
  switch (kind) {
    case 'spot':
      soft(centre, centre, centre, 0.9);
      break;
    case 'gobo': {
      // A breakup gobo: a ring of leaves around a hub, with a soft edge.
      context.save();
      context.beginPath();
      context.arc(centre, centre, centre * 0.95, 0, Math.PI * 2);
      context.clip();
      soft(centre, centre, centre, 0.25);
      context.fillStyle = 'rgba(255,255,255,0.95)';
      for (let leaf = 0; leaf < 9; leaf += 1) {
        const around = (leaf / 9) * Math.PI * 2;
        context.beginPath();
        context.ellipse(centre + Math.cos(around) * centre * 0.55, centre + Math.sin(around) * centre * 0.55, centre * 0.32, centre * 0.12, around, 0, Math.PI * 2);
        context.fill();
      }
      context.beginPath();
      context.arc(centre, centre, centre * 0.18, 0, Math.PI * 2);
      context.fill();
      context.restore();
      break;
    }
    case 'water':
      // Caustics: overlapping soft rings.
      for (let ring = 0; ring < 60; ring += 1) {
        const x = centre + (random() - 0.5) * size * 0.8;
        const y = centre + (random() - 0.5) * size * 0.8;
        if (Math.hypot(x - centre, y - centre) > centre * 0.85) continue;
        context.strokeStyle = `rgba(255,255,255,${0.25 + random() * 0.4})`;
        context.lineWidth = 2 + random() * 5;
        context.beginPath();
        context.ellipse(x, y, 8 + random() * 22, 6 + random() * 16, random() * Math.PI, 0, Math.PI * 2);
        context.stroke();
      }
      break;
    case 'dots':
      // A mirror ball's specks: hundreds of small sharp dots.
      for (let dot = 0; dot < 220; dot += 1) {
        const around = random() * Math.PI * 2;
        const out = Math.sqrt(random()) * centre * 0.97;
        context.fillStyle = `rgba(255,255,255,${0.55 + random() * 0.45})`;
        context.beginPath();
        context.arc(centre + Math.cos(around) * out, centre + Math.sin(around) * out, 1.2 + random() * 1.8, 0, Math.PI * 2);
        context.fill();
      }
      break;
    case 'petals':
      // A derby's or moonflower's spots: a ring of hard-edged ovals.
      for (let petal = 0; petal < 12; petal += 1) {
        const around = (petal / 12) * Math.PI * 2;
        const out = centre * (petal % 2 === 0 ? 0.65 : 0.4);
        soft(centre + Math.cos(around) * out, centre + Math.sin(around) * out, centre * 0.13, 0.95);
      }
      break;
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

/** Hex colours to linear, for tinting a 'multi' fixture's beams per beam. */
const tint = (hex: string) => new Color(hex);

const scratch = () => ({
  matrix: new Matrix4(),
  quaternion: new Quaternion(),
  turn: new Quaternion(),
  euler: new Euler(0, 0, 0, 'YXZ'),
  position: new Vector3(),
  offset: new Vector3(),
  scale: new Vector3(),
  colour: new Color(),
  direction: new Vector3(),
  spin: new Quaternion(),
  beamTurn: new Quaternion(),
  offTurn: new Quaternion(),
  lit: new Color(),
  base: new Color(),
  yAxis: new Vector3(0, 1, 0),
});

interface Counts {
  box: number;
  cylinder: number;
  sphere: number;
  lenses: number;
  glows: number;
  beams: number;
  rays: number;
  decals: Partial<Record<DecalSpec['texture'], number>>;
}

/** What the rig draws for these fixtures, for the instance buffers and the browser tests. */
export function clubLightCounts(rig: readonly ClubLightRig[], beams: boolean): Counts {
  const counts: Counts = { box: 0, cylinder: 0, sphere: 0, lenses: 0, glows: 0, beams: 0, rays: 0, decals: {} };
  for (const fixture of rig) {
    const spec = CLUB_LIGHTS[fixture.kind];
    for (const piece of spec.body) counts[piece.shape] += 1;
    const cells = emitterCells(spec.emitters);
    counts.lenses += cells;
    if (spec.emitters.glow > 0) counts.glows += cells;
    if (!beams) continue;
    if (spec.beam?.style === 'ray') counts.rays += fixtureBeams(spec);
    else if (spec.beam) counts.beams += fixtureBeams(spec);
    if (spec.decal) counts.decals[spec.decal.texture] = (counts.decals[spec.decal.texture] ?? 0) + 1;
  }
  return counts;
}

/** The Club Lights a Venue hangs, drawn to the Graphics Preset's budget. */
export function ClubLights({ show, system, preset, hazy, crowdCentre, floor }: { show: VenueLightShow; system: LightingSystem; preset: GraphicsPresetId; hazy: boolean; crowdCentre: Vec3; floor: number }) {
  const budget = CLUB_LIGHT_BUDGETS[preset];
  const camera = useThree((state) => state.camera);
  const placed = useMemo<Placed[]>(() => {
    const balls = show.clubLights.filter((fixture) => fixture.kind === 'mirror-ball').map((fixture) => fixture.position);
    return show.clubLights.slice(0, budget.fixtures).map((rig, index) => {
      const spec = CLUB_LIGHTS[rig.kind];
      const base = new Quaternion().setFromUnitVectors(DOWN, aimDirection(spec, rig.position, crowdCentre, balls));
      // A bar or panel's turn about its own axis.
      base.multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), (rig.rotationY * Math.PI) / 180));
      const block = system.channels.clubLights[index]!;
      return { rig, spec, base, channel: block.start, cells: block.count, beams: fixtureBeams(spec), motion: index };
    });
  }, [show, system, budget, crowdCentre]);
  const counts = useMemo(() => clubLightCounts(placed.map((fixture) => fixture.rig), budget.beams), [placed, budget]);
  const palette = useMemo(() => show.palette.map(tint), [show]);

  const geometries = useMemo(() => {
    const cone = fadingCone(0.02, 1, 1, 18);
    const ray = fadingCone(0.3, 1, 1, 4);
    return { cone, ray, plane: new PlaneGeometry(1, 1).rotateX(-Math.PI / 2) };
  }, []);
  useEffect(() => () => [geometries.cone, geometries.ray, geometries.plane].forEach((geometry: BufferGeometry) => geometry.dispose()), [geometries]);
  const beamMaterial = useMemo(() => createBeamMaterial(1.6), []);
  useEffect(() => () => beamMaterial.dispose(), [beamMaterial]);
  const glow = useMemo(() => glowTexture(), []);
  useEffect(() => () => glow?.dispose(), [glow]);
  const decalKinds = useMemo(() => Object.keys(counts.decals) as DecalSpec['texture'][], [counts]);
  const decalTextures = useMemo(() => new Map(decalKinds.map((kind) => [kind, decalTexture(kind)])), [decalKinds]);
  useEffect(() => () => decalTextures.forEach((texture) => texture?.dispose()), [decalTextures]);

  const boxes = useRef<InstancedMesh>(null);
  const cylinders = useRef<InstancedMesh>(null);
  const spheres = useRef<InstancedMesh>(null);
  const lenses = useRef<InstancedMesh>(null);
  const glows = useRef<InstancedMesh>(null);
  const beams = useRef<InstancedMesh>(null);
  const rays = useRef<InstancedMesh>(null);
  const decals = useRef<Map<string, InstancedMesh | null>>(new Map());
  const s = useMemo(() => scratch(), []);
  const finishes = useMemo(() => Object.fromEntries(Object.entries(FINISHES).map(([name, hex]) => [name, new Color(hex)])) as Record<BodyPart['finish'], Color>, []);

  useFrame(() => {
    const { matrix, quaternion, turn, euler, position, offset, scale, colour, direction, spin, yAxis, beamTurn, offTurn, lit, base } = s;
    const motion = system.motion.fixtures;
    const air = hazy ? 1 : 0.55;
    const used = { box: 0, cylinder: 0, sphere: 0, lenses: 0, glows: 0, beams: 0, rays: 0 };
    const decalUsed = new Map<string, number>();
    const meshes = { box: boxes.current, cylinder: cylinders.current, sphere: spheres.current };
    for (const fixture of placed) {
      const { rig, spec } = fixture;
      const at = fixture.motion * FIXTURE_MOTION;
      const pan = motion[at]!;
      const tilt = motion[at + 1]!;
      const spun = motion[at + 2]!;
      const lift = motion[at + 3]!;
      const zoom = motion[at + 4]!;
      // The head: its base aim, then tilted off its axis and panned around it, then spun about its own axis.
      quaternion.copy(fixture.base).multiply(turn.setFromEuler(euler.set(tilt, pan, 0)));
      spin.setFromAxisAngle(yAxis, spun);
      const pivotY = rig.position[1] - lift;

      // Bodies: the yoke and base stay put; the head moves.
      for (const piece of spec.body) {
        const mesh = meshes[piece.shape];
        if (!mesh) continue;
        scale.set(...piece.size);
        if (piece.moves) {
          turn.copy(quaternion).multiply(spin);
          offset.set(...piece.offset).applyQuaternion(turn);
          position.set(rig.position[0] + offset.x, pivotY + offset.y, rig.position[2] + offset.z);
          matrix.compose(position, turn, scale);
        } else {
          turn.setFromAxisAngle(yAxis, (rig.rotationY * Math.PI) / 180);
          offset.set(...piece.offset).applyQuaternion(turn);
          position.set(rig.position[0] + offset.x, rig.position[1] + offset.y, rig.position[2] + offset.z);
          matrix.compose(position, turn, scale);
        }
        const index = used[piece.shape]++;
        mesh.setMatrixAt(index, matrix);
        mesh.setColorAt(index, finishes[piece.finish]);
      }

      // Lenses and their glows, each cell lit by its channel (or the fixture's one channel).
      const cells = emitterCells(spec.emitters);
      const lensSize = spec.emitters.size;
      turn.copy(quaternion).multiply(spin);
      let brightest = 0;
      for (let cell = 0; cell < cells; cell += 1) {
        system.reader.colour(fixture.channel + (fixture.cells > 1 ? cell : 0), colour);
        if (spec.colour === 'multi') colour.multiply(palette[(cell + rig.colour) % palette.length]!);
        const level = Math.max(colour.r, colour.g, colour.b);
        brightest = Math.max(brightest, level);
        offset.set(...cellOffset(spec.emitters, cell)).applyQuaternion(turn);
        position.set(rig.position[0] + offset.x, pivotY + offset.y, rig.position[2] + offset.z);
        const lens = used.lenses++;
        lenses.current?.setMatrixAt(lens, matrix.compose(position, turn, scale.set(lensSize, lensSize * 0.3, lensSize)));
        lenses.current?.setColorAt(lens, lit.copy(colour).multiplyScalar(LENS_GAIN).addScalar(0.015));
        if (spec.emitters.glow > 0) {
          const glowIndex = used.glows++;
          const size = level > 0.01 ? spec.emitters.glow * (0.55 + 0.45 * level) : 0;
          // Glows face the camera.
          glows.current?.setMatrixAt(glowIndex, matrix.compose(position, camera.quaternion, scale.set(size, size, size)));
          glows.current?.setColorAt(glowIndex, colour);
        }
      }

      if (!budget.beams || !spec.beam) continue;
      // Beams and rays, from the face or each lens.
      const beam = spec.beam;
      const isRay = beam.style === 'ray';
      const mesh = isRay ? rays.current : beams.current;
      system.reader.colour(fixture.channel, base);
      for (let index = 0; index < fixture.beams; index += 1) {
        const cell = beam.fan === 'cells' ? index : 0;
        if (beam.fan === 'cells' && fixture.cells > 1) system.reader.colour(fixture.channel + cell, colour);
        else colour.copy(base);
        if (spec.colour === 'multi') colour.multiply(palette[(index + rig.colour) % palette.length]!);
        const turnOff = beamOffset(beam, index, fixture.beams, spun);
        offset.set(...cellOffset(spec.emitters, beam.fan === 'cells' ? cell : 0)).applyQuaternion(turn);
        position.set(rig.position[0] + offset.x, pivotY + offset.y, rig.position[2] + offset.z);
        beamTurn.copy(turn).multiply(offTurn.setFromEuler(euler.set(turnOff.x, 0, turnOff.z)));
        const width = beam.radius * (spec.motion === 'zoom' ? zoom : 1);
        // A plume rises and spreads, flickering in height as it burns.
        const length = beam.style === 'plume' ? beam.length * Math.max(0.0001, Math.min(1, Math.max(colour.r, colour.g, colour.b) * 1.4)) : beam.length;
        const index2 = isRay ? used.rays++ : used.beams++;
        mesh?.setMatrixAt(index2, matrix.compose(position, beamTurn, scale.set(width, length, width)));
        mesh?.setColorAt(index2, colour.multiplyScalar(beam.strength * air * BEAM_GAIN[beam.style]));
      }
      // The pattern it throws where its axis meets the floor.
      if (spec.decal && brightest > 0.002) {
        direction.copy(DOWN).applyQuaternion(quaternion);
        if (direction.y < -0.15) {
          const distance = (pivotY - floor) / -direction.y;
          if (distance > 0 && distance < 30) {
            position.set(rig.position[0] + direction.x * distance, floor + 0.012 + fixture.motion * 0.0004, rig.position[2] + direction.z * distance);
            const radius = spec.decal.spread * distance;
            const decalMesh = decals.current.get(spec.decal.texture);
            const index = decalUsed.get(spec.decal.texture) ?? 0;
            decalUsed.set(spec.decal.texture, index + 1);
            system.reader.colour(fixture.channel, colour);
            decalMesh?.setMatrixAt(index, matrix.compose(position, turn.setFromAxisAngle(yAxis, spun), scale.set(radius * 2, 1, radius * 2 * (1 / Math.max(0.35, -direction.y)))));
            decalMesh?.setColorAt(index, colour.multiplyScalar(0.7));
          }
        }
      }
    }
    const finish = (mesh: InstancedMesh | null | undefined, count: number) => {
      if (!mesh) return;
      mesh.count = count;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    };
    finish(boxes.current, used.box);
    finish(cylinders.current, used.cylinder);
    finish(spheres.current, used.sphere);
    finish(lenses.current, used.lenses);
    finish(glows.current, used.glows);
    finish(beams.current, used.beams);
    finish(rays.current, used.rays);
    for (const [kind, mesh] of decals.current) finish(mesh, decalUsed.get(kind) ?? 0);
  });

  if (placed.length === 0) return null;
  const additive = { transparent: true, blending: AdditiveBlending, depthWrite: false, fog: false, toneMapped: false } as const;
  return (
    <group name="club-lights">
      <instancedMesh key={`box-${counts.box}`} ref={boxes} args={[undefined, undefined, Math.max(1, counts.box)]} name="club-light-boxes">
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial roughness={0.45} metalness={0.5} />
      </instancedMesh>
      <instancedMesh key={`cylinder-${counts.cylinder}`} ref={cylinders} args={[undefined, undefined, Math.max(1, counts.cylinder)]} name="club-light-cylinders">
        <cylinderGeometry args={[0.5, 0.5, 1, 16]} />
        <meshStandardMaterial roughness={0.4} metalness={0.55} />
      </instancedMesh>
      <instancedMesh key={`sphere-${counts.sphere}`} ref={spheres} args={[undefined, undefined, Math.max(1, counts.sphere)]} name="club-light-spheres">
        <icosahedronGeometry args={[0.5, 2]} />
        <meshStandardMaterial roughness={0.15} metalness={0.9} flatShading />
      </instancedMesh>
      <instancedMesh key={`lenses-${counts.lenses}`} ref={lenses} args={[undefined, undefined, Math.max(1, counts.lenses)]} name="club-light-lenses" frustumCulled={false}>
        <cylinderGeometry args={[0.5, 0.5, 1, 12]} />
        <meshBasicMaterial toneMapped={false} fog={false} />
      </instancedMesh>
      {glow && (
        <instancedMesh key={`glows-${counts.glows}`} ref={glows} args={[undefined, undefined, Math.max(1, counts.glows)]} name="club-light-glows" frustumCulled={false}>
          <planeGeometry args={[1, 1]} />
          <meshBasicMaterial map={glow} {...additive} />
        </instancedMesh>
      )}
      {budget.beams && counts.beams > 0 && (
        <instancedMesh key={`beams-${counts.beams}`} ref={beams} args={[geometries.cone, beamMaterial, counts.beams]} name="club-light-beams" frustumCulled={false} />
      )}
      {budget.beams && counts.rays > 0 && (
        <instancedMesh key={`rays-${counts.rays}`} ref={rays} args={[geometries.ray, undefined, counts.rays]} name="club-light-rays" frustumCulled={false}>
          <meshBasicMaterial vertexColors {...additive} />
        </instancedMesh>
      )}
      {budget.beams &&
        decalKinds.map((kind) => {
          const texture = decalTextures.get(kind);
          if (!texture) return null;
          return (
            <instancedMesh
              key={`decal-${kind}-${counts.decals[kind]}`}
              ref={(mesh) => {
                decals.current.set(kind, mesh);
              }}
              args={[geometries.plane, undefined, counts.decals[kind]!]}
              name={`club-light-floor-${kind}`}
              frustumCulled={false}
            >
              <meshBasicMaterial map={texture} {...additive} />
            </instancedMesh>
          );
        })}
    </group>
  );
}
