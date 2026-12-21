/**
 * The Club's lighting rig in 3D (PRD §7.2, §7.3): moving heads with beams,
 * lasers, strobes, blinders, LED walls, pixel bars, the light they throw on
 * the crowd and the screen glare. Most of it is faked with additive meshes and
 * sprites, instanced so each kind of fixture is one or two draw calls, plus
 * one real-time light for the crowd.
 *
 * None of these components decides how bright anything is. Each reads its
 * channels from the lighting system's output, which has already been through
 * the flash limiter (ADR-0016), and only draws it.
 */
import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import {
  AdditiveBlending,
  BufferAttribute,
  CanvasTexture,
  Color,
  CylinderGeometry,
  DoubleSide,
  Euler,
  Matrix4,
  Quaternion,
  SRGBColorSpace,
  Vector3,
  type InstancedMesh,
  type Mesh,
  type MeshBasicMaterial,
  type PointLight,
  type Sprite,
} from 'three';
import type { Vec3, VenueLightShow } from '../venue/config.ts';
import { LASER_LOOKS } from '../venue/config.ts';
import { createBeamMaterial } from './beam-material.ts';
import type { LightingSystem } from './system.ts';

/** Beam length, in metres: from the rig to below the dance floor. */
const BEAM_LENGTH = 6.5;
/** Laser ray length, in metres: across the room to the Booth. */
const LASER_LENGTH = 13;
/** Where the lasers aim by default: over the player's head, so they fly over the crowd towards the Booth. */
const LASER_TARGET: Vec3 = [0, 3.5, 2.5];

const scratchObjects = () => ({ matrix: new Matrix4(), quaternion: new Quaternion(), euler: new Euler(0, 0, 0, 'YXZ'), position: new Vector3(), scale: new Vector3(1, 1, 1), colour: new Color(), direction: new Vector3() });
const DOWN = new Vector3(0, -1, 0);

/** How bright a moving head's beam is drawn against its channel. */
const HEAD_BEAM_GAIN = 0.75;

/** The crowd flash light at full brightness. */
const CROWD_FLASH_INTENSITY = 26;
/** The screen glare at full brightness, in linear light: a faint veil (about 19% grey on screen), not a white-out. */
const GLARE_STRENGTH = 0.03;

/** A soft round glow, drawn once into a canvas. */
export function glowTexture(): CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const context = canvas.getContext('2d');
  if (!context) return null;
  const gradient = context.createRadialGradient(64, 64, 0, 64, 64, 64);
  gradient.addColorStop(0, 'rgba(255,255,255,0.9)');
  gradient.addColorStop(0.45, 'rgba(255,255,255,0.35)');
  gradient.addColorStop(1, 'rgba(255,255,255,0)');
  context.fillStyle = gradient;
  context.fillRect(0, 0, 128, 128);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

/** A cone pointing down from its tip, bright at the fixture and fading to nothing. */
export function fadingCone(top: number, bottom: number, length: number, segments: number): CylinderGeometry {
  const cone = new CylinderGeometry(top, bottom, length, segments, 1, true);
  cone.translate(0, -length / 2, 0);
  const positions = cone.getAttribute('position');
  const fade = new Float32Array(positions.count * 3);
  for (let i = 0; i < positions.count; i += 1) {
    const along = -positions.getY(i) / length;
    fade.fill((1 - along) ** 1.6, i * 3, i * 3 + 3);
  }
  cone.setAttribute('color', new BufferAttribute(fade, 3));
  return cone;
}

/** The moving heads: a beam each, an additive cone, all in one instanced mesh, swept by the light show. */
export function MovingHeads({ show, system, count, hazy }: { show: VenueLightShow; system: LightingSystem; count: number; hazy: boolean }) {
  const shown = Math.min(count, show.beams.length);
  const beams = useRef<InstancedMesh>(null);
  const heads = useRef<InstancedMesh>(null);
  const geometry = useMemo(() => fadingCone(0.05, 0.75, BEAM_LENGTH, 20), []);
  useEffect(() => () => geometry.dispose(), [geometry]);
  const material = useMemo(() => createBeamMaterial(1.6), []);
  useEffect(() => () => material.dispose(), [material]);
  const scratch = useMemo(() => scratchObjects(), []);

  useLayoutEffect(() => {
    const { matrix } = scratch;
    show.beams.slice(0, shown).forEach((beam, index) => heads.current?.setMatrixAt(index, matrix.makeTranslation(beam.position[0], beam.position[1] + 0.12, beam.position[2])));
    if (heads.current) heads.current.instanceMatrix.needsUpdate = true;
  }, [show, shown, scratch]);

  useFrame(() => {
    const { matrix, quaternion, euler, position, scale, colour } = scratch;
    // A beam is light scattered by haze: a translucent shaft, never a solid tube (ADR-0061). Without haze there's less to catch it.
    const air = (hazy ? 1 : 0.55) * HEAD_BEAM_GAIN;
    const { heads: aims } = system.motion;
    for (let index = 0; index < shown; index += 1) {
      quaternion.setFromEuler(euler.set(aims[index * 2 + 1]!, aims[index * 2]!, 0));
      beams.current?.setMatrixAt(index, matrix.compose(position.set(...show.beams[index]!.position), quaternion, scale));
      beams.current?.setColorAt(index, system.reader.colour(system.channels.heads.start + index, colour).multiplyScalar(air));
    }
    if (beams.current) {
      beams.current.instanceMatrix.needsUpdate = true;
      if (beams.current.instanceColor) beams.current.instanceColor.needsUpdate = true;
    }
  });

  return (
    <group name="moving-heads">
      <instancedMesh key={`beams-${shown}`} ref={beams} args={[geometry, material, Math.max(1, shown)]} count={shown} frustumCulled={false} />
      <instancedMesh key={`heads-${shown}`} ref={heads} args={[undefined, undefined, Math.max(1, shown)]} count={shown}>
        <boxGeometry args={[0.22, 0.24, 0.22]} />
        <meshLambertMaterial color="#1c1b22" />
      </instancedMesh>
    </group>
  );
}

/** Aims a ray from `from` with yaw and pitch (radians) into `direction`. */
function aimRay(direction: Vector3, yaw: number, pitch: number): Vector3 {
  return direction.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
}

/** Where a laser points with no look applied: towards the Booth. */
export function laserBaseAim(position: Vec3): { yaw: number; pitch: number } {
  const dx = LASER_TARGET[0] - position[0];
  const dy = LASER_TARGET[1] - position[1];
  const dz = LASER_TARGET[2] - position[2];
  return { yaw: Math.atan2(dx, dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)) };
}

/**
 * One ray's offset from the laser's base aim, for a look: a flat fan, a
 * turning cone (tunnel) or a scrolling lattice (pattern).
 */
export function laserRay(look: (typeof LASER_LOOKS)[number], ray: number, rays: number, turn: number, spread: number): { yaw: number; pitch: number } {
  switch (look) {
    case 'fan': {
      const across = rays > 1 ? ray / (rays - 1) - 0.5 : 0;
      return { yaw: across * spread * 1.4 + Math.sin(turn) * 0.25, pitch: 0.05 * Math.sin(turn * 2) };
    }
    case 'tunnel': {
      const around = turn + (ray / rays) * Math.PI * 2;
      const radius = 0.08 + 0.12 * spread;
      return { yaw: radius * Math.cos(around), pitch: radius * Math.sin(around) };
    }
    case 'pattern': {
      const columns = 4;
      const rowsCount = Math.max(1, Math.ceil(rays / columns));
      const column = ray % columns;
      const row = Math.floor(ray / columns);
      const scroll = (((column / columns + turn * 0.1) % 1) + 1) % 1;
      return { yaw: (scroll - 0.5) * spread * 1.6, pitch: (rowsCount > 1 ? row / (rowsCount - 1) - 0.5 : 0) * 0.16 };
    }
  }
}

/** The lasers: thin additive rays in fans, tunnels and patterns, all in one instanced mesh. */
export function Lasers({ show, system, count, rays }: { show: VenueLightShow; system: LightingSystem; count: number; rays: number }) {
  const shown = Math.min(count, show.lasers.length);
  const total = shown * rays;
  const mesh = useRef<InstancedMesh>(null);
  const heads = useRef<InstancedMesh>(null);
  const geometry = useMemo(() => fadingCone(0.005, 0.012, LASER_LENGTH, 4), []);
  useEffect(() => () => geometry.dispose(), [geometry]);
  const scratch = useMemo(() => scratchObjects(), []);
  const bases = useMemo(() => show.lasers.map((laser) => laserBaseAim(laser.position)), [show]);

  useLayoutEffect(() => {
    const { matrix } = scratch;
    show.lasers.slice(0, shown).forEach((laser, index) => heads.current?.setMatrixAt(index, matrix.makeTranslation(...laser.position)));
    if (heads.current) heads.current.instanceMatrix.needsUpdate = true;
  }, [show, shown, scratch]);

  useFrame(() => {
    const instanced = mesh.current;
    if (!instanced) return;
    const { matrix, quaternion, position, scale, colour, direction } = scratch;
    const { look, turn, spread, yaw, pitch } = system.motion.lasers;
    let lit = false;
    for (let laser = 0; laser < shown; laser += 1) {
      system.reader.colour(system.channels.lasers.start + laser, colour);
      if (colour.r + colour.g + colour.b > 0.001) lit = true;
      const base = bases[laser]!;
      // In a Laser Show each laser swings to an angle of its own.
      const showYaw = base.yaw + yaw[laser]!;
      const showPitch = base.pitch + pitch[laser]!;
      position.set(...show.lasers[laser]!.position);
      for (let ray = 0; ray < rays; ray += 1) {
        const offset = laserRay(LASER_LOOKS[look[laser]!] ?? 'fan', ray, rays, turn[laser]!, spread[laser]!);
        quaternion.setFromUnitVectors(DOWN, aimRay(direction, showYaw + offset.yaw, showPitch + offset.pitch));
        instanced.setMatrixAt(laser * rays + ray, matrix.compose(position, quaternion, scale));
        instanced.setColorAt(laser * rays + ray, colour);
      }
    }
    // Dark lasers draw nothing, so they cost no fill.
    instanced.count = lit ? total : 0;
    instanced.instanceMatrix.needsUpdate = true;
    if (instanced.instanceColor) instanced.instanceColor.needsUpdate = true;
  });

  return (
    <group name="lasers">
      <instancedMesh key={`rays-${total}`} ref={mesh} args={[geometry, undefined, Math.max(1, total)]} count={0} frustumCulled={false}>
        <meshBasicMaterial vertexColors transparent blending={AdditiveBlending} depthWrite={false} fog={false} toneMapped={false} />
      </instancedMesh>
      <instancedMesh key={`laser-heads-${shown}`} ref={heads} args={[undefined, undefined, Math.max(1, shown)]} count={shown}>
        <boxGeometry args={[0.3, 0.16, 0.3]} />
        <meshLambertMaterial color="#202027" />
      </instancedMesh>
    </group>
  );
}

/**
 * Strobes and blinders: a fixture each, with a lamp face and a glow that
 * light up when the light show fires them on a Drop, and the real-time light
 * they throw over the crowd.
 */
export function FlashFixtures({ show, system, crowdCentre }: { show: VenueLightShow; system: LightingSystem; crowdCentre: Vec3 }) {
  const texture = useMemo(() => glowTexture(), []);
  useEffect(() => () => texture?.dispose(), [texture]);
  const fixtures = useMemo(
    () => [
      ...show.strobes.map((strobe, index) => ({ kind: 'strobe' as const, position: strobe.position, channel: system.channels.strobes.start + index, glow: 1.6 })),
      ...show.blinders.map((blinder, index) => ({ kind: 'blinder' as const, position: blinder.position, channel: system.channels.blinders.start + index, glow: 2.6 })),
    ],
    [show, system],
  );
  const faces = useRef<(Mesh | null)[]>([]);
  const glows = useRef<(Sprite | null)[]>([]);
  const crowdLight = useRef<PointLight>(null);
  const colour = useMemo(() => new Color(), []);
  const target = useMemo(() => new Vector3(...crowdCentre), [crowdCentre]);

  useLayoutEffect(() => {
    // Each fixture faces the middle of the crowd.
    fixtures.forEach((_, index) => faces.current[index]?.parent?.lookAt(target));
  }, [fixtures, target]);

  useFrame(() => {
    fixtures.forEach((fixture, index) => {
      system.reader.colour(fixture.channel, colour);
      const level = Math.max(colour.r, colour.g, colour.b);
      const face = faces.current[index];
      if (face) (face.material as MeshBasicMaterial).color.copy(colour).multiplyScalar(2).addScalar(0.04);
      const glow = glows.current[index];
      if (glow) {
        glow.visible = level > 0.002;
        (glow.material as { color: Color }).color.copy(colour);
        glow.scale.setScalar(fixture.glow * (0.6 + 0.4 * level));
      }
    });
    if (crowdLight.current) crowdLight.current.intensity = system.reader.brightness(system.channels.crowdFlash.start) * CROWD_FLASH_INTENSITY;
  });

  return (
    <group name="flash-fixtures">
      {fixtures.map((fixture, index) => (
        <group key={`${fixture.kind}-${index}`} position={fixture.position} name={fixture.kind}>
          <mesh>
            <boxGeometry args={fixture.kind === 'strobe' ? [0.5, 0.14, 0.18] : [0.5, 0.28, 0.16]} />
            <meshLambertMaterial color="#1b1a20" />
          </mesh>
          {/* The lamp face, on the side facing the crowd (the group looks at it along +z). */}
          <mesh
            position={[0, 0, 0.085]}
            ref={(mesh) => {
              faces.current[index] = mesh;
            }}
          >
            <planeGeometry args={fixture.kind === 'strobe' ? [0.44, 0.09] : [0.44, 0.22]} />
            <meshBasicMaterial color="#0a0a0a" toneMapped={false} fog={false} />
          </mesh>
          {texture && (
            <sprite
              position={[0, 0, 0.2]}
              visible={false}
              ref={(sprite) => {
                glows.current[index] = sprite;
              }}
            >
              <spriteMaterial map={texture} transparent blending={AdditiveBlending} depthWrite={false} fog={false} toneMapped={false} />
            </sprite>
          )}
        </group>
      ))}
      {/* The one real-time light for the flashes: it lights the crowd (and the gear) when strobes and blinders fire. */}
      <pointLight ref={crowdLight} position={[crowdCentre[0], crowdCentre[1] + 2.6, crowdCentre[2]]} intensity={0} distance={9} decay={1.6} color="#ffffff" />
    </group>
  );
}

/** The tallest a pyro flame gets, in metres. */
const PYRO_HEIGHT = 3.2;

/**
 * Pyro: flame jets along the stage, fired on big Drops (PRD §6.3, §7.1). Each
 * flame is an additive cone, its height and colour read from its channel, all
 * in one instanced mesh; the stage is lit by the crowd flash light.
 */
export function Pyro({ show, system }: { show: VenueLightShow; system: LightingSystem }) {
  const mesh = useRef<InstancedMesh>(null);
  const geometry = useMemo(() => {
    const cone = new CylinderGeometry(0.02, 0.32, 1, 10, 1, true);
    // The flame rises from its jet.
    cone.translate(0, 0.5, 0);
    return cone;
  }, []);
  useEffect(() => () => geometry.dispose(), [geometry]);
  const scratch = useMemo(() => scratchObjects(), []);
  useFrame((state) => {
    const instanced = mesh.current;
    if (!instanced) return;
    const { matrix, quaternion, position, scale, colour } = scratch;
    show.pyro.forEach((jet, index) => {
      system.reader.colour(system.channels.pyro.start + index, colour);
      const level = Math.max(colour.r, colour.g, colour.b);
      // A flame flickers as it burns.
      const flicker = 1 + 0.12 * Math.sin(state.clock.elapsedTime * 31 + index * 2.1);
      scale.set(1 + level * 0.4, Math.max(0.0001, level * PYRO_HEIGHT * flicker), 1 + level * 0.4);
      instanced.setMatrixAt(index, matrix.compose(position.set(...jet.position), quaternion.identity(), scale));
      instanced.setColorAt(index, colour.multiplyScalar(2.2));
    });
    instanced.instanceMatrix.needsUpdate = true;
    if (instanced.instanceColor) instanced.instanceColor.needsUpdate = true;
  });
  if (show.pyro.length === 0) return null;
  return (
    <group name="pyro">
      {show.pyro.map((jet, index) => (
        <mesh key={index} position={[jet.position[0], jet.position[1] - 0.15, jet.position[2]]}>
          <boxGeometry args={[0.45, 0.3, 0.45]} />
          <meshLambertMaterial color="#1b1a20" />
        </mesh>
      ))}
      <instancedMesh ref={mesh} args={[geometry, undefined, show.pyro.length]} frustumCulled={false} name="pyro-flames">
        <meshBasicMaterial transparent blending={AdditiveBlending} depthWrite={false} side={DoubleSide} toneMapped={false} />
      </instancedMesh>
    </group>
  );
}

/** A full-screen glare, in front of the camera, for when the blinders and strobes light up the room. */
export function ScreenGlare({ system }: { system: LightingSystem }) {
  const camera = useThree((state) => state.camera);
  const mesh = useRef<Mesh>(null);
  const colour = useMemo(() => new Color(), []);
  useFrame(() => {
    const glare = mesh.current;
    if (!glare) return;
    system.reader.colour(system.channels.glare.start, colour);
    const level = Math.max(colour.r, colour.g, colour.b);
    glare.visible = level > 0.002;
    if (!glare.visible) return;
    glare.position.copy(camera.position);
    glare.quaternion.copy(camera.quaternion);
    glare.translateZ(-0.05);
    (glare.material as MeshBasicMaterial).color.copy(colour).multiplyScalar(GLARE_STRENGTH);
  });
  return (
    <mesh ref={mesh} name="screen-glare" visible={false} renderOrder={1000} frustumCulled={false}>
      <planeGeometry args={[0.4, 0.4]} />
      <meshBasicMaterial transparent blending={AdditiveBlending} depthTest={false} depthWrite={false} fog={false} toneMapped={false} />
    </mesh>
  );
}

/** LED walls: a grid of pixels each, one instanced mesh per wall, playing the light show's chases. */
export function LedWalls({ show, system }: { show: VenueLightShow; system: LightingSystem }) {
  return (
    <group name="led-walls">
      {show.ledWalls.map((wall, index) => (
        <LedWall key={index} wall={wall} system={system} start={system.channels.ledWalls[index]!.start} />
      ))}
    </group>
  );
}

function LedWall({ wall, system, start }: { wall: VenueLightShow['ledWalls'][number]; system: LightingSystem; start: number }) {
  const mesh = useRef<InstancedMesh>(null);
  const count = wall.columns * wall.rows;
  const cell = useMemo<[number, number]>(() => [wall.size[0] / wall.columns, wall.size[1] / wall.rows], [wall]);
  const colour = useMemo(() => new Color(), []);
  useLayoutEffect(() => {
    const matrix = new Matrix4();
    for (let row = 0; row < wall.rows; row += 1) {
      for (let column = 0; column < wall.columns; column += 1) {
        const x = -wall.size[0] / 2 + (column + 0.5) * cell[0];
        const y = -wall.size[1] / 2 + (row + 0.5) * cell[1];
        mesh.current?.setMatrixAt(row * wall.columns + column, matrix.makeTranslation(x, y, 0.02));
      }
    }
    if (mesh.current) mesh.current.instanceMatrix.needsUpdate = true;
  }, [wall, cell]);
  useFrame(() => {
    const instanced = mesh.current;
    if (!instanced) return;
    for (let pixel = 0; pixel < count; pixel += 1) instanced.setColorAt(pixel, system.reader.colour(start + pixel, colour).multiplyScalar(1.4));
    if (instanced.instanceColor) instanced.instanceColor.needsUpdate = true;
  });
  return (
    <group position={wall.position} rotation={[0, ((wall.rotationY ?? 0) * Math.PI) / 180, 0]}>
      <mesh>
        <boxGeometry args={[wall.size[0] + 0.12, wall.size[1] + 0.12, 0.04]} />
        <meshBasicMaterial color="#050507" />
      </mesh>
      <instancedMesh ref={mesh} args={[undefined, undefined, count]} name="led-wall-pixels">
        <planeGeometry args={[cell[0] * 0.82, cell[1] * 0.82]} />
        <meshBasicMaterial toneMapped={false} />
      </instancedMesh>
    </group>
  );
}

/** Pixel bars: a line of pixels each, all bars in one instanced mesh. */
export function PixelBars({ show, system }: { show: VenueLightShow; system: LightingSystem }) {
  const mesh = useRef<InstancedMesh>(null);
  const total = show.pixelBars.reduce((sum, bar) => sum + bar.pixels, 0);
  const colour = useMemo(() => new Color(), []);
  useLayoutEffect(() => {
    const matrix = new Matrix4();
    const turn = new Matrix4();
    let instance = 0;
    for (const bar of show.pixelBars) {
      turn.makeRotationY(((bar.rotationY ?? 0) * Math.PI) / 180);
      for (let pixel = 0; pixel < bar.pixels; pixel += 1) {
        const along = -bar.length / 2 + ((pixel + 0.5) / bar.pixels) * bar.length;
        matrix.makeTranslation(along, 0, 0).premultiply(turn);
        matrix.elements[12] += bar.position[0];
        matrix.elements[13] += bar.position[1];
        matrix.elements[14] += bar.position[2];
        mesh.current?.setMatrixAt(instance, matrix);
        instance += 1;
      }
    }
    if (mesh.current) mesh.current.instanceMatrix.needsUpdate = true;
  }, [show]);
  useFrame(() => {
    const instanced = mesh.current;
    if (!instanced) return;
    let instance = 0;
    show.pixelBars.forEach((bar, index) => {
      const start = system.channels.pixelBars[index]!.start;
      for (let pixel = 0; pixel < bar.pixels; pixel += 1) {
        instanced.setColorAt(instance, system.reader.colour(start + pixel, colour).multiplyScalar(1.6));
        instance += 1;
      }
    });
    if (instanced.instanceColor) instanced.instanceColor.needsUpdate = true;
  });
  if (total === 0) return null;
  return (
    <instancedMesh ref={mesh} args={[undefined, undefined, total]} name="pixel-bars">
      <boxGeometry args={[0.16, 0.05, 0.05]} />
      <meshBasicMaterial toneMapped={false} />
    </instancedMesh>
  );
}
